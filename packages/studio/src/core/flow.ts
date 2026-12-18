import { findFunction, getCatalog } from "./catalog"
import { validateMessage } from "./limits"
import { escapeCode, escapeText, messageContent, messageSetup, modalLines } from "./message"
import type { CodeMap, FlowDoc, FlowError, FlowFile, FlowNode, FlowResult, Trigger } from "./types"

export const ports = (node: FlowNode): string[] => {
  switch (node.type) {
    case "if":
      return [...node.data.conditions.map((_, i) => `branch:${i}`), ...(node.data.else ? ["else"] : []), "next"]
    case "switch":
      return [...node.data.cases.map((_, i) => `case:${i}`), ...(node.data.default ? ["default"] : []), "next"]
    case "loop":
      return ["body", "next"]
    default:
      return ["next"]
  }
}

const INTERACTION_TRIGGERS: Trigger["kind"][] = ["slash", "context", "component"]
const NAME = /^[\w-]{1,64}$/
const SLASH_NAME = /^[-_\p{Ll}\p{Lo}\p{N}]{1,32}$/u

const triggerErrors = (t: Trigger | undefined): string[] => {
  if (!t) return ["The flow has no trigger settings"]
  switch (t.kind) {
    case "prefix":
      return t.name?.trim() ? [] : ["The command needs a name"]
    case "slash":
      return [
        ...(SLASH_NAME.test(t.name ?? "") ? [] : ["Slash command names are 1-32 lowercase letters, digits, - or _"]),
        ...(t.description?.trim() ? [] : ["Slash commands need a description"]),
        ...(t.description && [...t.description].length > 100 ? ["The description is over 100 characters"] : []),
      ]
    case "context":
      return t.name?.trim() && [...t.name].length <= 32 ? [] : ["Context menu names are 1-32 characters"]
    case "component":
      return t.customId?.trim() && t.customId.length <= 100 ? [] : ["The custom ID must be 1-100 characters"]
    case "event":
      return getCatalog().events.some((e) => e.name === t.event && e.package === "@bydefeat/defeatscript")
        ? []
        : [`Unknown Discord event "${t.event ?? ""}"`]
    case "extension":
      return t.event?.trim() ? [] : ["Pick the extension event"]
    default:
      return ["Unknown trigger kind"]
  }
}

const nodeErrors = (node: FlowNode, trigger: Trigger | undefined): string[] => {
  switch (node.type) {
    case "if":
      if (!node.data.conditions.length) return ["Add a condition"]
      return node.data.conditions.flatMap((c, i) => (c.trim() ? [] : [`Condition ${i + 1} is empty`]))
    case "switch":
      return [
        ...(node.data.value.trim() ? [] : ["The value to compare is empty"]),
        ...(node.data.cases.length || node.data.default ? [] : ["Add a case"]),
        ...node.data.cases.flatMap((c, i) => (c === "default" ? [`Case ${i + 1} cannot be named "default"`] : [])),
      ]
    case "loop":
      return node.data.times.trim() ? [] : ["Set how many times to loop"]
    case "call":
      return findFunction(node.data.fn) ? [] : [`Unknown function ${node.data.fn}`]
    case "message": {
      const { doc } = node.data
      const out = validateMessage(doc).map((i) => `Message${i.path ? ` ${i.path}` : ""}: ${i.message}`)
      const interaction = !!trigger && INTERACTION_TRIGGERS.includes(trigger.kind)
      if (doc.kind === "modal" && !interaction)
        out.push("A modal can only be shown in reply to a slash command, context menu or component")
      if (doc.kind === "message" && node.data.send === "interaction" && !interaction)
        out.push("Replying to an interaction needs a slash command, context menu or component trigger")
      return out
    }
    default:
      return []
  }
}

export function checkFlow(flow: FlowDoc): FlowError[] {
  const errors: FlowError[] = []
  const fail = (message: string, nodeId?: string) =>
    errors.push(nodeId === undefined ? { message } : { nodeId, message })
  if (!NAME.test(flow.name ?? "")) fail("Flow names are 1-64 letters, digits, - or _")
  const byId = new Map<string, FlowNode>()
  for (const n of flow.nodes) {
    if (!/^[\w-]+$/.test(n.id)) fail(`Node ID "${n.id}" can only have letters, digits, - and _`, n.id)
    else if (byId.has(n.id)) fail(`Node ID "${n.id}" is used twice`, n.id)
    else byId.set(n.id, n)
  }
  const triggers = flow.nodes.filter((n) => n.type === "trigger")
  if (triggers.length === 0) fail("Add a trigger")
  for (const t of triggers.slice(1)) fail("A flow has only one trigger", t.id)
  for (const message of triggerErrors(flow.trigger)) fail(message, triggers[0]?.id)

  const wired = new Set<string>()
  const incoming = new Map<string, number>()
  const valid: { from: string; port: string; to: string }[] = []
  for (const e of flow.edges) {
    const from = byId.get(e.from)
    const to = byId.get(e.to)
    if (!from || !to) {
      fail(`A wire connects to a missing node (${from ? e.to : e.from})`, from?.id ?? to?.id)
      continue
    }
    if (!ports(from).includes(e.port)) {
      fail(`Node has no output "${e.port}"`, from.id)
      continue
    }
    if (to.type === "trigger") {
      fail("Nothing can connect into the trigger", from.id)
      continue
    }
    const key = `${e.from}\u0000${e.port}`
    if (wired.has(key)) {
      fail(`Output "${e.port}" has more than one wire, chain the nodes one after another instead`, from.id)
      continue
    }
    wired.add(key)
    incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1)
    valid.push(e)
  }
  for (const [id, n] of incoming)
    if (n > 1) fail("Two wires lead into this node: paths cannot merge and branches cannot leave their block", id)

  const out = new Map<string, string[]>()
  for (const e of valid) out.set(e.from, [...(out.get(e.from) ?? []), e.to])
  const state = new Map<string, 1 | 2>()
  const cyclic = new Set<string>()
  const visit = (id: string, stack: string[]) => {
    state.set(id, 1)
    for (const next of out.get(id) ?? []) {
      if (state.get(next) === 1) for (const s of stack.slice(stack.indexOf(next))) cyclic.add(s)
      else if (!state.has(next)) visit(next, [...stack, next])
    }
    state.set(id, 2)
  }
  for (const n of byId.keys()) if (!state.has(n)) visit(n, [n])
  for (const id of cyclic) fail("This node is part of a loop of wires, use a Loop node to repeat", id)

  const reached = new Set<string>()
  const reach = (id: string) => {
    if (reached.has(id)) return
    reached.add(id)
    for (const next of out.get(id) ?? []) reach(next)
  }
  if (triggers[0]) reach(triggers[0].id)
  for (const n of byId.values()) {
    if (n.type !== "trigger" && !reached.has(n.id)) fail("This node is not connected to the trigger", n.id)
    for (const message of nodeErrors(n, flow.trigger)) fail(message, n.id)
  }
  return errors
}

const RAW_KINDS = ["lazy", "lazyExpr", "expr", "source"]

const callCode = (flow: FlowDoc, node: FlowNode & { type: "call" }): string => {
  const def = findFunction(node.data.fn)
  const name = def?.name ?? (node.data.fn.startsWith("$") ? node.data.fn : `$${node.data.fn}`)
  const specs = def?.args ?? []
  const args = node.data.args.map((a, i) => {
    const spec = specs[Math.min(i, specs.length - 1)]
    if (!spec || !RAW_KINDS.includes(spec.kind)) return escapeText(a)
    return spec.kind === "lazy" || spec.kind === "source" ? escapeCode(a) : a
  })
  while (args.length && args[args.length - 1] === "") args.pop()
  const code = def?.brackets === "none" || !args.length ? name : `${name}[${args.join(";")}]`
  const ref = `$get[${node.id}]`
  const used = flow.nodes.some((n) => n.id !== node.id && JSON.stringify(n.data ?? {}).includes(ref))
  const prints = !!def?.returns && !specs.some((s) => s.kind === "lazy" || s.kind === "source")
  return used || prints ? `$let[${node.id};${code}]` : code
}

class Writer {
  out = ""
  map: CodeMap = []
  private readonly flow: FlowDoc
  private readonly byId: Map<string, FlowNode>
  private readonly next = new Map<string, string>()
  private readonly seen = new Set<string>()

  constructor(flow: FlowDoc) {
    this.flow = flow
    this.byId = new Map(flow.nodes.map((n) => [n.id, n]))
    for (const e of flow.edges) {
      const key = `${e.from}\u0000${e.port}`
      if (!this.next.has(key)) this.next.set(key, e.to)
    }
  }

  target(id: string, port: string) {
    return this.next.get(`${id}\u0000${port}`)
  }

  chain(start: string | undefined, indent: string) {
    for (let id = start; id; ) {
      const node = this.byId.get(id)
      if (!node || this.seen.has(id)) return
      this.seen.add(id)
      this.node(node, indent)
      id = this.target(id, "next")
    }
  }

  line(indent: string, text: string) {
    this.out += `${indent}${text}\n`
  }

  branch(open: string, id: string, port: string, indent: string, close = "]") {
    this.out += `${indent}${open}\n`
    this.chain(this.target(id, port), `${indent}  `)
    this.out += `${indent}${close}\n`
  }

  node(node: FlowNode, indent: string) {
    const start = this.out.length
    const inner = `${indent}  `
    switch (node.type) {
      case "if": {
        const { conditions } = node.data
        this.line(indent, "$ifx[")
        conditions.forEach((c, i) => {
          this.branch(`${i === 0 ? "$if" : "$elseIf"}[${c};`, node.id, `branch:${i}`, inner)
        })
        if (node.data.else) this.branch("$else[", node.id, "else", inner)
        this.line(indent, "]")
        break
      }
      case "switch": {
        this.line(indent, `$switch[${escapeText(node.data.value)};`)
        node.data.cases.forEach((c, i) => {
          this.branch(`$case[${escapeText(c)};`, node.id, `case:${i}`, inner)
        })
        if (node.data.default) this.branch("$case[default;", node.id, "default", inner)
        this.line(indent, "]")
        break
      }
      case "loop": {
        const { times, variable, ascending } = node.data
        const tail = [variable ? escapeText(variable) : "", ascending ? "true" : ""]
        while (tail.length && tail[tail.length - 1] === "") tail.pop()
        this.branch(`$loop[${escapeText(times)};`, node.id, "body", indent, tail.length ? `;${tail.join(";")}]` : "]")
        break
      }
      case "message": {
        const { doc } = node.data
        if (doc.kind === "modal") {
          for (const l of modalLines(doc.modal)) this.line(indent, l)
          break
        }
        for (const l of messageSetup(doc.message)) this.line(indent, l)
        const interaction = INTERACTION_TRIGGERS.includes(this.flow.trigger?.kind)
        const content = messageContent(doc.message)
        if ((node.data.send ?? (interaction ? "interaction" : "channel")) === "interaction")
          this.line(indent, content ? `$interactionReply[${content}]` : "$interactionReply")
        else
          this.line(
            indent,
            `$sendMessage[${node.data.channel ? escapeText(node.data.channel) : "$channelID"}${content ? `;${content}` : ""}]`,
          )
        break
      }
      case "code":
        this.line(indent, indent ? escapeCode(node.data.code) : node.data.code)
        break
      case "call":
        this.line(indent, callCode(this.flow, node))
        break
      default:
        break
    }
    let end = this.out.length
    while (end > start && this.out[end - 1] === "\n") end--
    if (end > start) this.map.push([start, end, node.id])
  }
}

const fileFor = (flow: FlowDoc, code: string): FlowFile | undefined => {
  const t = flow.trigger
  if (!t) return undefined
  const js = (value: unknown) => `export default ${JSON.stringify(value, null, 2)}\n`
  if (t.kind === "slash" || t.kind === "context") {
    const data =
      t.kind === "slash"
        ? { name: t.name, description: t.description, ...(t.options?.length ? { options: t.options } : {}) }
        : { name: t.name, type: t.target === "user" ? 2 : 3 }
    return {
      path: `slash/flows/${flow.name}.js`,
      content: js({ data, ...(t.scope ? { type: t.scope } : {}), independent: true, code }),
    }
  }
  const command =
    t.kind === "prefix"
      ? { name: t.name, ...(t.aliases?.length ? { aliases: t.aliases } : {}), type: "messageCreate", code }
      : t.kind === "component"
        ? { name: t.customId, type: "interactionCreate", code }
        : { type: t.event, code }
  return { path: `commands/flows/${flow.name}.js`, content: js(command) }
}

export const flowFiles = (name: string) => [`commands/flows/${name}.js`, `slash/flows/${name}.js`]

const commandBase = (t: Trigger) => (t.kind === "context" ? `context:${t.target}` : t.kind)

export function commandKeys(t: Trigger | undefined): string[] {
  if (!t) return []
  const key = (name: string | undefined) => (name?.trim() ? [`${commandBase(t)}:${name.trim().toLowerCase()}`] : [])
  switch (t.kind) {
    case "prefix":
      return [...new Set([t.name, ...(t.aliases ?? [])].flatMap(key))]
    case "slash":
    case "context":
      return key(t.name)
    case "component":
      return t.customId?.trim() ? [`component:${t.customId.trim()}`] : []
    default:
      return []
  }
}

export function triggerClashes(flows: { name: string; trigger?: Trigger }[]): Map<string, string[]> {
  const owners = new Map<string, string[]>()
  for (const f of flows) for (const k of commandKeys(f.trigger)) owners.set(k, [...(owners.get(k) ?? []), f.name])
  const out = new Map<string, string[]>()
  for (const names of owners.values())
    if (names.length > 1)
      for (const n of names) out.set(n, [...new Set([...(out.get(n) ?? []), ...names.filter((o) => o !== n)])])
  return out
}

export function freeTrigger(t: Trigger, used: Set<string>): Trigger {
  let out = t
  if (t.kind === "prefix" || t.kind === "slash" || t.kind === "context") {
    const taken = (name: string) => used.has(`${commandBase(t)}:${name.trim().toLowerCase()}`)
    let name = t.name
    for (let i = 2; taken(name); i++) name = `${t.name}-${i}`
    out = { ...t, name }
    if (out.kind === "prefix" && out.aliases)
      out = { ...out, aliases: out.aliases.filter((a) => !taken(a) && a.toLowerCase() !== name.toLowerCase()) }
  }
  for (const k of commandKeys(out)) used.add(k)
  return out
}

export function compileFlow(flow: FlowDoc): FlowResult {
  const errors = checkFlow(flow)
  const w = new Writer(flow)
  const trigger = flow.nodes.find((n) => n.type === "trigger")
  if (trigger) w.chain(w.target(trigger.id, "next"), "")
  const code = w.out.replace(/\n$/, "")
  const file = fileFor(flow, code)
  return { code, map: w.map, errors, ...(file ? { file } : {}) }
}

export function nodeAt(map: CodeMap, offset: number): string | undefined {
  let best: [number, number, string] | undefined
  for (const m of map)
    if (
      offset >= m[0] &&
      (offset < m[1] || (offset === m[0] && m[0] === m[1])) &&
      (!best || m[1] - m[0] < best[1] - best[0])
    )
      best = m
  return best?.[2]
}
