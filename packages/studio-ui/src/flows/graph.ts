import { type FlowDoc, type FlowEdge, type FlowNode, ports, type Trigger } from "@bydefeat/defeat.studio/core"

export const FLOW_NAME = /^[\w-]{1,64}$/
export const flowPath = (name: string) => `flows/${name}.flow.json`
export const nameOf = (path: string) => path.replace(/^flows\//, "").replace(/\.flow\.json$/, "")

export const edgeId = (e: FlowEdge) => `${e.from}:${e.port}`

export const freshIds = (doc: FlowDoc, count: number) => {
  let max = 0
  const ids = [...doc.nodes.map((n) => n.id), ...Array.from(JSON.stringify(doc).matchAll(/\$get\[(n\d+)\]/g), (m) => m[1] as string)]
  for (const id of ids) if (/^n\d+$/.test(id)) max = Math.max(max, Number(id.slice(1)))
  return Array.from({ length: count }, (_, i) => `n${max + i + 1}`)
}

export const nextId = (doc: FlowDoc) => freshIds(doc, 1)[0] as string

const reaches = (edges: FlowEdge[], from: string, to: string) => {
  const seen = new Set<string>()
  const stack = [from]
  while (stack.length) {
    const id = stack.pop() as string
    if (id === to) return true
    if (seen.has(id)) continue
    seen.add(id)
    for (const e of edges) if (e.from === id) stack.push(e.to)
  }
  return false
}

export function connect(doc: FlowDoc, from: string, port: string, to: string): FlowDoc | null {
  const source = doc.nodes.find((n) => n.id === from)
  const target = doc.nodes.find((n) => n.id === to)
  if (!source || !target || from === to || target.type === "trigger") return null
  if (!ports(source).includes(port)) return null
  const edges = doc.edges.filter((e) => !(e.from === from && e.port === port) && e.to !== to)
  if (reaches(edges, to, from)) return null
  return { ...doc, edges: [...edges, { from, port, to }] }
}

export function removeNodes(doc: FlowDoc, ids: Iterable<string>): FlowDoc {
  let out = doc
  for (const id of ids) {
    if (out.nodes.find((n) => n.id === id)?.type !== "trigger" && out.nodes.some((n) => n.id === id)) {
      const into = out.edges.find((e) => e.to === id)
      const after = out.edges.find((e) => e.from === id && e.port === "next")
      const edges = out.edges.filter((e) => e.from !== id && e.to !== id)
      if (into && after) edges.push({ from: into.from, port: into.port, to: after.to })
      out = { ...out, nodes: out.nodes.filter((n) => n.id !== id), edges }
    }
  }
  return out
}

export const removeEdges = (doc: FlowDoc, ids: Set<string>): FlowDoc => ({
  ...doc,
  edges: doc.edges.filter((e) => !ids.has(edgeId(e))),
})

export const updateNode = (doc: FlowDoc, id: string, fn: (n: FlowNode) => FlowNode): FlowDoc => ({
  ...doc,
  nodes: doc.nodes.map((n) => (n.id === id ? fn(n) : n)),
})

export function shiftPorts(doc: FlowDoc, id: string, prefix: string, map: (i: number) => number | null): FlowDoc {
  const edges: FlowEdge[] = []
  for (const e of doc.edges) {
    if (e.from !== id || !e.port.startsWith(`${prefix}:`)) {
      edges.push(e)
      continue
    }
    const i = map(Number(e.port.slice(prefix.length + 1)))
    if (i !== null) edges.push({ ...e, port: `${prefix}:${i}` })
  }
  return { ...doc, edges }
}

export const dropPort = (doc: FlowDoc, id: string, port: string): FlowDoc => ({
  ...doc,
  edges: doc.edges.filter((e) => !(e.from === id && e.port === port)),
})

export function ancestors(doc: FlowDoc, id: string): FlowNode[] {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]))
  const out: FlowNode[] = []
  for (let e = doc.edges.find((x) => x.to === id); e; e = doc.edges.find((x) => x.to === e?.from)) {
    const n = byId.get(e.from)
    if (!n || out.includes(n)) break
    out.unshift(n)
  }
  return out
}

export function downstream(doc: FlowDoc, start: string): Set<string> {
  const out = new Set<string>()
  const stack = [start]
  while (stack.length) {
    const id = stack.pop() as string
    if (out.has(id)) continue
    out.add(id)
    for (const e of doc.edges) if (e.from === id) stack.push(e.to)
  }
  return out
}

export function insertAt(doc: FlowDoc, from: { id: string; port: string } | undefined, node: FlowNode): FlowDoc {
  const withNode = { ...doc, nodes: [...doc.nodes, node] }
  if (!from) return withNode
  const old = doc.edges.find((e) => e.from === from.id && e.port === from.port)
  let next = connect(withNode, from.id, from.port, node.id) ?? withNode
  if (old && old.to !== node.id && ports(node).includes("next")) {
    const moved = downstream(doc, old.to)
    const target = doc.nodes.find((n) => n.id === old.to)
    const dx = target ? node.position.x + 328 - target.position.x : 0
    next = connect(next, node.id, "next", old.to) ?? next
    if (dx > 0)
      next = {
        ...next,
        nodes: next.nodes.map((n) =>
          moved.has(n.id) ? ({ ...n, position: { x: n.position.x + dx, y: n.position.y } } as FlowNode) : n,
        ),
      }
  }
  return next
}

export function chainEnd(doc: FlowDoc): FlowNode | undefined {
  let node: FlowNode | undefined = doc.nodes.find((n) => n.type === "trigger")
  const seen = new Set<string>()
  while (node && !seen.has(node.id)) {
    seen.add(node.id)
    const e = doc.edges.find((x) => x.from === node?.id && x.port === "next")
    const next = e && doc.nodes.find((n) => n.id === e.to)
    if (!next) return node
    node = next
  }
  return node
}

export interface Clip {
  nodes: FlowNode[]
  edges: FlowEdge[]
}

export function paste(doc: FlowDoc, clip: Clip, offset: number): { doc: FlowDoc; ids: string[] } {
  const fresh = freshIds(doc, clip.nodes.length)
  const ids = new Map(clip.nodes.map((n, i) => [n.id, fresh[i] as string]))
  const remap = (text: string) =>
    text.replace(/\$get\[([^\]]+)\]/g, (m, id: string) => (ids.has(id) ? `$get[${ids.get(id)}]` : m))
  const nodes = clip.nodes.map(
    (n) =>
      ({
        ...JSON.parse(remap(JSON.stringify(n))),
        id: ids.get(n.id),
        position: { x: n.position.x + offset, y: n.position.y + offset },
      }) as FlowNode,
  )
  const edges = clip.edges
    .filter((e) => ids.has(e.from) && ids.has(e.to))
    .map((e) => ({ ...e, from: ids.get(e.from) as string, to: ids.get(e.to) as string }))
  return { doc: { ...doc, nodes: [...doc.nodes, ...nodes], edges: [...doc.edges, ...edges] }, ids: [...ids.values()] }
}

export const TRIGGER_KINDS: { kind: Trigger["kind"]; label: string; description: string }[] = [
  { kind: "prefix", label: "Prefix command", description: "Runs when someone types !name in a channel" },
  { kind: "slash", label: "Slash command", description: "A /command with typed options" },
  { kind: "context", label: "Context menu", description: "Apps menu on a user or a message" },
  {
    kind: "component",
    label: "Button, menu or modal",
    description: "Runs when a component with this custom ID is used",
  },
  { kind: "event", label: "Discord event", description: "A member joins, a reaction is added, the bot starts..." },
  { kind: "extension", label: "Extension event", description: "A custom event from an installed extension" },
]

export const triggerLabel = (t: Trigger | undefined) =>
  TRIGGER_KINDS.find((k) => k.kind === t?.kind)?.label ?? "Trigger"

export function triggerSummary(t: Trigger | undefined): string {
  if (!t) return "Not set"
  switch (t.kind) {
    case "prefix":
      return `!${t.name || "…"}`
    case "slash":
      return `/${t.name || "…"}`
    case "context":
      return `${t.target === "message" ? "Message" : "User"} › ${t.name || "…"}`
    case "component":
      return t.customId || "No custom ID"
    default:
      return t.event || "No event"
  }
}

export const isInteraction = (t: Trigger | undefined) =>
  t?.kind === "slash" || t?.kind === "context" || t?.kind === "component"
