import type {
  Catalog,
  CatalogArg,
  CatalogFunction,
  DesignerDoc,
  FlowDoc,
  FlowNode,
  SlashOption,
  Trigger,
} from "@bydefeat/defeat.studio/core"
import { ArrowDown, ArrowUp, CircleAlert, Copy, MessageSquare, Pencil, Plus, Search, Trash2, X } from "lucide-react"
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { CodeEditor } from "../components/code-editor"
import { Button, cx, IconButton, Input, Segmented, Select, Switch } from "../components/ui"
import { MessageEditor } from "../designer/editor"
import { CodeField, Label, TextVar, type Var, VarsContext, variables } from "./fields"
import { dropPort, fieldCount, isInteraction, shiftPorts, TRIGGER_KINDS, updateNode } from "./graph"
import { NODE_META, nodeIcon, packageLabel, TRIGGER_ICONS } from "./meta"
import { createNode } from "./palette"
import { BLANK_TRIGGERS } from "./templates"

type Change = (doc: FlowDoc, key?: string) => void

function Section({ title, children, aside }: { title?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 border-b px-4 py-4 last:border-b-0">
      {(title || aside) && (
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h3 className="shrink-0 text-[12px] font-semibold">{title}</h3>
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

function Item({
  label,
  hint,
  children,
  help,
}: {
  label: ReactNode
  hint?: ReactNode
  children: ReactNode
  help?: ReactNode
}) {
  return (
    <div className="grid min-w-0 gap-1.5">
      <Label hint={hint}>{label}</Label>
      {children}
      {help && <p className="text-[11.5px] leading-4 text-muted-foreground">{help}</p>}
    </div>
  )
}

function ListControls({
  index,
  length,
  onMove,
  onRemove,
}: {
  index: number
  length: number
  onMove: (to: number) => void
  onRemove: () => void
}) {
  return (
    <div className="flex shrink-0 items-center">
      <IconButton
        icon={ArrowUp}
        label="Move up"
        disabled={index === 0}
        onClick={() => onMove(index - 1)}
        className="size-6"
      />
      <IconButton
        icon={ArrowDown}
        label="Move down"
        disabled={index === length - 1}
        onClick={() => onMove(index + 1)}
        className="size-6"
      />
      <IconButton icon={X} label="Remove" onClick={onRemove} className="size-6 hover:text-danger" />
    </div>
  )
}

const swap = <T,>(list: T[], a: number, b: number) => {
  const out = [...list]
  ;[out[a], out[b]] = [out[b] as T, out[a] as T]
  return out
}

const slots = <T,>(list: T[]) => list.map((item, i) => ({ item, i, key: `slot-${i}` }))

const portSwap = (a: number, b: number) => (j: number) => (j === a ? b : j === b ? a : j)
const portDrop = (i: number) => (j: number) => (j === i ? null : j > i ? j - 1 : j)

const SLASH_TYPES: [number, string][] = [
  [3, "Text"],
  [4, "Integer"],
  [10, "Number"],
  [5, "True / false"],
  [6, "User"],
  [7, "Channel"],
  [8, "Role"],
  [9, "Mentionable"],
  [11, "Attachment"],
]

const SLASH_TYPE_OPTIONS = SLASH_TYPES.map(([value, label]) => ({ value, label }))

function SlashOptions({ options, onChange }: { options: SlashOption[]; onChange: (o: SlashOption[]) => void }) {
  const set = (i: number, patch: Partial<SlashOption>) =>
    onChange(options.map((o, j) => (j === i ? ({ ...o, ...patch } as SlashOption) : o)))
  return (
    <div className="grid gap-2">
      {slots(options).map(({ item: o, i, key }) => (
        <div key={key} className="grid gap-2 rounded-lg border bg-background/60 p-2.5">
          <div className="flex items-center gap-2">
            <Select
              aria-label="Option type"
              value={o.type}
              onChange={(type) => set(i, { type })}
              options={SLASH_TYPE_OPTIONS}
              className="w-32"
            />
            <Input
              aria-label="Option name"
              value={o.name}
              placeholder="name"
              onChange={(e) => set(i, { name: e.target.value.toLowerCase().replace(/\s+/g, "-") })}
            />
            <ListControls
              index={i}
              length={options.length}
              onMove={(to) => onChange(swap(options, i, to))}
              onRemove={() => onChange(options.filter((_, j) => j !== i))}
            />
          </div>
          <Input
            aria-label="Option description"
            value={o.description}
            placeholder="Description shown in Discord"
            onChange={(e) => set(i, { description: e.target.value })}
          />
          <Switch label="Required" checked={!!o.required} onChange={(required) => set(i, { required })} />
        </div>
      ))}
      <Button
        icon={Plus}
        onClick={() =>
          onChange([
            ...options,
            { type: 3, name: `option${options.length + 1}`, description: "Describe this option", required: false },
          ])
        }
        className="justify-self-start"
      >
        Add option
      </Button>
    </div>
  )
}

function EventPicker({
  events,
  value,
  onChange,
}: {
  events: Catalog["events"]
  value: string
  onChange: (name: string) => void
}) {
  const [q, setQ] = useState("")
  const shown = events.filter(
    (e) =>
      !q || e.name.toLowerCase().includes(q.toLowerCase()) || e.description.toLowerCase().includes(q.toLowerCase()),
  )
  return (
    <div className="overflow-hidden rounded-lg border">
      <label className="flex h-8 items-center gap-2 border-b px-2.5">
        <Search className="size-3.5 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={`Search ${events.length} events`}
          aria-label="Search events"
          className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-muted-foreground/60"
        />
      </label>
      <div className="max-h-72 overflow-y-auto p-1" role="listbox" aria-label="Events">
        {shown.map((e) => (
          <button
            key={`${e.package}${e.name}`}
            type="button"
            role="option"
            aria-selected={e.name === value}
            onClick={() => onChange(e.name)}
            className={cx(
              "grid w-full gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-accent",
              e.name === value && "bg-brand/10 hover:bg-brand/15",
            )}
          >
            <span className={cx("text-[12.5px] font-medium", e.name === value && "text-brand")}>{e.name}</span>
            <span className="line-clamp-2 text-[11.5px] text-muted-foreground">{e.description}</span>
            {e.package !== "@bydefeat/defeatscript" && (
              <span className="text-[11px] text-muted-foreground">{packageLabel(e.package)}</span>
            )}
          </button>
        ))}
        {!shown.length && <p className="px-2 py-4 text-center text-muted-foreground">No event matches.</p>}
      </div>
    </div>
  )
}

const SCOPE_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Global (default)" },
  { value: "global", label: "Global" },
  { value: "guild", label: "Each server" },
  { value: "all", label: "Global and each server" },
]

function TriggerForm({
  trigger,
  catalog,
  onChange,
}: {
  trigger: Trigger
  catalog?: Catalog
  onChange: (t: Trigger, key?: string) => void
}) {
  const scope = (t: Extract<Trigger, { scope?: unknown }>) => (
    <Item label="Registered" help="Guild commands update instantly while you develop.">
      <Select
        aria-label="Registered"
        value={t.scope ?? ""}
        options={SCOPE_OPTIONS}
        onChange={(value) => {
          const { scope: _, ...rest } = t
          onChange(value ? ({ ...rest, scope: value } as Trigger) : (rest as Trigger))
        }}
      />
    </Item>
  )
  return (
    <>
      <Section title="Starts when">
        <div className="grid grid-cols-2 gap-1.5">
          {TRIGGER_KINDS.map((k) => {
            const Icon = TRIGGER_ICONS[k.kind]
            const on = k.kind === trigger.kind
            return (
              <button
                key={k.kind}
                type="button"
                aria-pressed={on}
                data-tip={k.description}
                onClick={() => !on && onChange(BLANK_TRIGGERS[k.kind])}
                className={cx(
                  "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-[12px] transition-colors",
                  on
                    ? "border-brand bg-brand/8 text-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <Icon className={cx("size-3.5 shrink-0", on && "text-brand")} />
                <span className="truncate">{k.label}</span>
              </button>
            )
          })}
        </div>
        <p className="text-[11.5px] leading-4 text-muted-foreground">
          {TRIGGER_KINDS.find((k) => k.kind === trigger.kind)?.description}.
        </p>
      </Section>
      <Section title="Settings">
        {trigger.kind === "prefix" && (
          <>
            <Item label="Command name" help={`Users type !${trigger.name || "name"} with your bot's prefix.`}>
              <TextVar
                vars={false}
                value={trigger.name}
                placeholder="ticket"
                onChange={(name) => onChange({ ...trigger, name: name.replace(/\s+/g, "") }, "trigger.name")}
              />
            </Item>
            <Item label="Aliases" hint="comma separated">
              <TextVar
                vars={false}
                value={(trigger.aliases ?? []).join(", ")}
                placeholder="t, help"
                onChange={(v) => {
                  const aliases = v
                    .split(",")
                    .map((a) => a.trim())
                    .filter(Boolean)
                  const { aliases: _, ...rest } = trigger
                  onChange(aliases.length ? { ...rest, aliases } : rest, "trigger.aliases")
                }}
              />
            </Item>
          </>
        )}
        {trigger.kind === "slash" && (
          <>
            <Item label="Command name" hint="lowercase, no spaces">
              <TextVar
                vars={false}
                value={trigger.name}
                placeholder="rank"
                onChange={(name) =>
                  onChange({ ...trigger, name: name.toLowerCase().replace(/\s+/g, "-") }, "trigger.name")
                }
              />
            </Item>
            <Item label="Description" hint={`${[...(trigger.description ?? "")].length}/100`}>
              <TextVar
                vars={false}
                value={trigger.description}
                placeholder="Shown under the command in Discord"
                onChange={(description) => onChange({ ...trigger, description }, "trigger.description")}
              />
            </Item>
            {scope(trigger)}
            <Item label="Options" hint="read them with $option[name]">
              <SlashOptions
                options={trigger.options ?? []}
                onChange={(options) => {
                  const { options: _, ...rest } = trigger
                  onChange(options.length ? { ...rest, options } : rest, "trigger.options")
                }}
              />
            </Item>
          </>
        )}
        {trigger.kind === "context" && (
          <>
            <Item label="Shown on">
              <Segmented
                label="Context menu target"
                value={trigger.target}
                options={[
                  { value: "user", label: "Users" },
                  { value: "message", label: "Messages" },
                ]}
                onChange={(target) => onChange({ ...trigger, target })}
              />
            </Item>
            <Item label="Menu label" hint="1-32 characters">
              <TextVar
                vars={false}
                value={trigger.name}
                placeholder="Report message"
                onChange={(name) => onChange({ ...trigger, name }, "trigger.name")}
              />
            </Item>
            {scope(trigger)}
          </>
        )}
        {trigger.kind === "component" && (
          <Item
            label="Custom ID"
            help="Give a button, select menu or modal in another message this same custom ID. The flow runs every time it is used."
          >
            <TextVar
              vars={false}
              value={trigger.customId}
              placeholder="ticket-open"
              onChange={(customId) => onChange({ ...trigger, customId }, "trigger.customId")}
            />
          </Item>
        )}
        {trigger.kind === "event" && (
          <EventPicker
            events={(catalog?.events ?? []).filter((e) => e.package === "@bydefeat/defeatscript")}
            value={trigger.event}
            onChange={(event) => onChange({ ...trigger, event })}
          />
        )}
        {trigger.kind === "extension" && (
          <>
            <EventPicker
              events={(catalog?.events ?? []).filter((e) => e.package !== "@bydefeat/defeatscript")}
              value={trigger.event}
              onChange={(event) => onChange({ ...trigger, event })}
            />
            <Item label="Or type an event name">
              <TextVar
                vars={false}
                value={trigger.event}
                placeholder="myEvent"
                onChange={(event) => onChange({ ...trigger, event }, "trigger.event")}
              />
            </Item>
          </>
        )}
      </Section>
    </>
  )
}

function ArgField({ spec, value, onChange }: { spec: CatalogArg; value: string; onChange: (v: string) => void }) {
  switch (spec.kind) {
    case "bool":
      return (
        <Switch
          label={
            <span className="text-muted-foreground">
              {value === "true" ? "Yes" : value === "false" ? "No" : "Default"}
            </span>
          }
          checked={value === "true"}
          onChange={(on) => onChange(on ? "true" : spec.optional ? "" : "false")}
        />
      )
    case "enum": {
      const values = spec.values ?? []
      return (
        <Select
          aria-label={spec.name}
          value={value}
          onChange={onChange}
          options={[
            ...(spec.optional ? [{ value: "", label: "Default" }] : []),
            ...(value && !values.includes(value) ? [{ value, label: value }] : []),
            ...values.map((v) => ({ value: v, label: v })),
          ]}
          placeholder="Pick one"
        />
      )
    }
    case "lazy":
    case "lazyExpr":
    case "expr":
    case "source":
      return (
        <CodeField
          value={value}
          onChange={onChange}
          lines={spec.kind === "lazy" || spec.kind === "source" ? 3 : 1}
          placeholder={spec.kind === "lazy" ? "DefeatScript code" : "$get[x] > 1"}
        />
      )
    case "number":
      return (
        <TextVar value={value} onChange={onChange} inputMode="decimal" placeholder={spec.optional ? "Optional" : "0"} />
      )
    default:
      return <TextVar value={value} onChange={onChange} multiline placeholder={spec.optional ? "Optional" : ""} />
  }
}

function CallForm({
  node,
  fn,
  onArgs,
}: {
  node: FlowNode & { type: "call" }
  fn?: CatalogFunction
  onArgs: (a: string[]) => void
}) {
  const args = node.data.args
  const [shown, setShown] = useState(0)
  const set = (i: number, v: string) => {
    const next = [...args]
    while (next.length < i) next.push("")
    next[i] = v
    while (next.length && next[next.length - 1] === "") next.pop()
    onArgs(next)
  }
  if (!fn)
    return (
      <Section>
        <p className="flex gap-2 text-danger">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          {node.data.fn} is not in the function catalog.
        </p>
      </Section>
    )
  const specs = fn.args
  const restAt = specs.findIndex((s) => s.rest)
  const fixed = restAt === -1 ? specs : specs.slice(0, restAt)
  const rest = restAt === -1 ? undefined : specs[restAt]
  const restCount = rest ? Math.max(1, args.length - restAt, shown) : 0
  const field = (spec: CatalogArg, i: number, label: ReactNode, extra?: ReactNode) => (
    <div key={i} className="grid gap-1.5">
      <div className="flex min-h-5 items-center gap-1.5">
        <Label hint={spec.optional ? "optional" : undefined}>{label}</Label>
        <span className="ml-auto">{extra}</span>
      </div>
      <ArgField spec={spec} value={args[i] ?? ""} onChange={(v) => set(i, v)} />
      {spec.description && <p className="text-[11.5px] leading-4 text-muted-foreground">{spec.description}</p>}
    </div>
  )
  return (
    <Section
      title="Arguments"
      aside={
        <span className="min-w-0 truncate text-[11px] text-muted-foreground" data-tip={fn.usage.split("\n").at(-1)}>
          {fn.usage.split("\n").at(-1)}
        </span>
      }
    >
      {specs.length === 0 && <p className="text-muted-foreground">This function takes no arguments.</p>}
      {fixed.map((s, i) => field(s, i, s.name))}
      {rest &&
        Array.from({ length: restCount }, (_, k) =>
          field(
            rest,
            restAt + k,
            `${rest.name} ${k + 1}`,
            restCount > 1 && (
              <IconButton
                icon={X}
                label="Remove"
                className="size-5"
                onClick={() => {
                  setShown(restCount - 1)
                  onArgs(args.filter((_, j) => j !== restAt + k))
                }}
              />
            ),
          ),
        )}
      {rest && (
        <Button icon={Plus} className="justify-self-start" onClick={() => setShown(restCount + 1)}>
          Add {rest.name}
        </Button>
      )}
    </Section>
  )
}

function MessageDialog({
  doc,
  onChange,
  onClose,
  title,
}: {
  doc: DesignerDoc
  onChange: (d: DesignerDoc) => void
  onClose: () => void
  title: string
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !e.defaultPrevented &&
        !(e.target as HTMLElement).closest("input,textarea,select,[contenteditable]")
      )
        onClose()
    }
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 grid bg-black/30 p-4 backdrop-blur-[2px] md:p-8" data-flow-dialog>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex min-h-0 min-w-0 overflow-hidden rounded-xl border bg-background shadow-[0_24px_64px_-16px_rgb(0_0_0/0.4)]"
      >
        <MessageEditor
          doc={doc}
          onChange={onChange}
          start={<span className="mr-2 truncate text-[13px] font-semibold">{title}</span>}
          end={
            <Button variant="brand" onClick={onClose} className="ml-1">
              Done
            </Button>
          }
        />
      </div>
    </div>
  )
}

function MessageForm({
  node,
  trigger,
  onData,
}: {
  node: FlowNode & { type: "message" }
  trigger: Trigger
  onData: (d: (FlowNode & { type: "message" })["data"], key?: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const { doc } = node.data
  const interaction = isInteraction(trigger)
  const send = node.data.send ?? (interaction ? "interaction" : "channel")
  const m = doc.kind === "message" ? doc.message : undefined
  return (
    <>
      <Section title="Kind">
        <Segmented
          label="Message kind"
          value={doc.kind}
          options={[
            { value: "message", label: "Message", icon: MessageSquare },
            { value: "modal", label: "Modal form" },
          ]}
          onChange={(kind) => {
            if (kind === doc.kind) return
            const fresh = createNode(
              { kind: "node", type: kind === "modal" ? "modal" : "message" },
              node.id,
              node.position,
            )
            if (fresh.type === "message") onData({ doc: fresh.data.doc })
          }}
        />
        {doc.kind === "modal" && !interaction && (
          <p className="text-[11.5px] text-danger">Modals need a slash command, context menu or component trigger.</p>
        )}
      </Section>
      <Section
        title={doc.kind === "modal" ? "Form" : "Message"}
        aside={
          <Button icon={Pencil} onClick={() => setEditing(true)}>
            Edit in Designer
          </Button>
        }
      >
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="grid gap-1 rounded-lg border bg-background/60 p-3 text-left text-[12.5px] hover:border-foreground/20"
        >
          {doc.kind === "modal" ? (
            <>
              <span className="font-medium">{doc.modal.title || "Untitled"}</span>
              <span className="text-muted-foreground">
                {fieldCount(doc.modal.components.length)}, custom ID {doc.modal.custom_id}
              </span>
            </>
          ) : (
            <>
              <span className="line-clamp-3 whitespace-pre-wrap">
                {m?.content || <i className="text-muted-foreground">No text</i>}
              </span>
              <span className="text-[11.5px] text-muted-foreground">
                {[
                  m?.embeds?.length && `${m.embeds.length} embed${m.embeds.length === 1 ? "" : "s"}`,
                  m?.components?.length &&
                    `${m.components.length} component row${m.components.length === 1 ? "" : "s"}`,
                  m?.flags && (m.flags & 64 ? "ephemeral" : ""),
                ]
                  .filter(Boolean)
                  .join(", ") || "Text only"}
              </span>
            </>
          )}
        </button>
      </Section>
      {doc.kind === "message" && (
        <Section title="Send">
          {(interaction || send === "interaction") && (
            <Segmented
              label="Where to send"
              value={send}
              options={[
                {
                  value: "interaction",
                  label: "Reply to interaction",
                  title: interaction ? undefined : "Needs an interaction trigger",
                },
                { value: "channel", label: "Send to a channel" },
              ]}
              onChange={(s) => onData({ ...node.data, send: s })}
            />
          )}
          {send === "channel" && (
            <Item label="Channel" help="Leave empty to send where the flow was triggered.">
              <TextVar
                value={node.data.channel ?? ""}
                placeholder="$channelID"
                onChange={(channel) => {
                  const { channel: _, ...rest } = node.data
                  onData(channel ? { ...rest, channel } : rest, `msg.channel.${node.id}`)
                }}
              />
            </Item>
          )}
        </Section>
      )}
      {editing && (
        <MessageDialog
          doc={doc}
          title={`${doc.kind === "modal" ? "Modal" : "Message"} for ${node.id}`}
          onChange={(d) => onData({ ...node.data, doc: d }, `msg.doc.${node.id}`)}
          onClose={() => setEditing(false)}
        />
      )}
    </>
  )
}

function NodeForm({
  doc,
  node,
  onChange,
  catalog,
  fn,
}: {
  doc: FlowDoc
  node: FlowNode
  onChange: Change
  catalog?: Catalog
  fn: (n: string) => CatalogFunction | undefined
}) {
  const put = (next: FlowNode, key?: string) =>
    onChange(
      updateNode(doc, node.id, () => next),
      key,
    )
  switch (node.type) {
    case "trigger":
      return (
        <TriggerForm
          trigger={doc.trigger}
          catalog={catalog}
          onChange={(trigger, key) => onChange({ ...doc, trigger }, key)}
        />
      )
    case "if": {
      const { conditions } = node.data
      return (
        <Section title="Conditions">
          {slots(conditions).map(({ item: c, i, key }) => (
            <div key={key} className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <Label>{i ? "Else if" : "If"}</Label>
                <ListControls
                  index={i}
                  length={conditions.length}
                  onMove={(to) =>
                    onChange(
                      shiftPorts(
                        updateNode(doc, node.id, () => ({
                          ...node,
                          data: { ...node.data, conditions: swap(conditions, i, to) },
                        })),
                        node.id,
                        "branch",
                        portSwap(i, to),
                      ),
                    )
                  }
                  onRemove={() =>
                    onChange(
                      shiftPorts(
                        updateNode(doc, node.id, () => ({
                          ...node,
                          data: { ...node.data, conditions: conditions.filter((_, j) => j !== i) },
                        })),
                        node.id,
                        "branch",
                        portDrop(i),
                      ),
                    )
                  }
                />
              </div>
              <CodeField
                value={c}
                placeholder="$get[n1] > 5"
                onChange={(v) =>
                  put(
                    { ...node, data: { ...node.data, conditions: conditions.map((x, j) => (j === i ? v : x)) } },
                    `if.${node.id}.${i}`,
                  )
                }
              />
            </div>
          ))}
          <Button
            icon={Plus}
            className="justify-self-start"
            onClick={() => put({ ...node, data: { ...node.data, conditions: [...conditions, ""] } })}
          >
            Add condition
          </Button>
          <p className="text-[11.5px] leading-4 text-muted-foreground">
            Compare with ==, !=, &gt;, &lt;, &gt;=, &lt;= and join with &amp;&amp; or ||. The first true condition runs
            its branch.
          </p>
          <Switch
            label="Else branch, when nothing matches"
            checked={!!node.data.else}
            onChange={(on) => {
              const next = updateNode(doc, node.id, () => ({ ...node, data: { ...node.data, else: on || undefined } }))
              onChange(on ? next : dropPort(next, node.id, "else"))
            }}
          />
        </Section>
      )
    }
    case "switch": {
      const { cases } = node.data
      return (
        <>
          <Section title="Value">
            <TextVar
              value={node.data.value}
              placeholder="$get[item]"
              onChange={(value) => put({ ...node, data: { ...node.data, value } }, `sw.${node.id}`)}
            />
          </Section>
          <Section title="Cases">
            {slots(cases).map(({ item: c, i, key }) => (
              <div key={key} className="flex items-center gap-1.5">
                <span className="w-5 shrink-0 text-[11.5px] text-muted-foreground">is</span>
                <Input
                  aria-label={`Case ${i + 1}`}
                  value={c}
                  onChange={(e) =>
                    put(
                      { ...node, data: { ...node.data, cases: cases.map((x, j) => (j === i ? e.target.value : x)) } },
                      `sw.${node.id}.${i}`,
                    )
                  }
                />
                <ListControls
                  index={i}
                  length={cases.length}
                  onMove={(to) =>
                    onChange(
                      shiftPorts(
                        updateNode(doc, node.id, () => ({
                          ...node,
                          data: { ...node.data, cases: swap(cases, i, to) },
                        })),
                        node.id,
                        "case",
                        portSwap(i, to),
                      ),
                    )
                  }
                  onRemove={() =>
                    onChange(
                      shiftPorts(
                        updateNode(doc, node.id, () => ({
                          ...node,
                          data: { ...node.data, cases: cases.filter((_, j) => j !== i) },
                        })),
                        node.id,
                        "case",
                        portDrop(i),
                      ),
                    )
                  }
                />
              </div>
            ))}
            <Button
              icon={Plus}
              className="justify-self-start"
              onClick={() => put({ ...node, data: { ...node.data, cases: [...cases, ""] } })}
            >
              Add case
            </Button>
            <Switch
              label="Otherwise branch, when no case matches"
              checked={!!node.data.default}
              onChange={(on) => {
                const next = updateNode(doc, node.id, () => ({
                  ...node,
                  data: { ...node.data, default: on || undefined },
                }))
                onChange(on ? next : dropPort(next, node.id, "default"))
              }}
            />
          </Section>
        </>
      )
    }
    case "loop":
      return (
        <Section title="Repeat">
          <Item label="Times">
            <TextVar
              value={node.data.times}
              inputMode="decimal"
              placeholder="3"
              onChange={(times) => put({ ...node, data: { ...node.data, times } }, `loop.${node.id}.times`)}
            />
          </Item>
          <Item
            label="Counter variable"
            hint="optional"
            help={node.data.variable ? `Read it with $get[${node.data.variable}] inside the loop.` : undefined}
          >
            <TextVar
              vars={false}
              value={node.data.variable ?? ""}
              placeholder="i"
              onChange={(v) => {
                const { variable: _, ...rest } = node.data
                put({ ...node, data: v ? { ...rest, variable: v.replace(/[^\w]/g, "") } : rest }, `loop.${node.id}.var`)
              }}
            />
          </Item>
          <Switch
            label="Count up from 1"
            checked={!!node.data.ascending}
            onChange={(on) => put({ ...node, data: { ...node.data, ascending: on || undefined } })}
          />
        </Section>
      )
    case "code":
      return (
        <Section title="DefeatScript">
          <div className="h-72 overflow-hidden rounded-md border bg-panel focus-within:border-brand">
            <CodeEditor
              value={node.data.code}
              placeholder="$sendMessage[$channelID;Hi]"
              onChange={(code) => put({ ...node, data: { code } }, `code.${node.id}`)}
              className="h-full"
            />
          </div>
          <p className="text-[11.5px] leading-4 text-muted-foreground">
            Runs as written. Anything it prints becomes part of the reply. Type $ for function suggestions.
          </p>
        </Section>
      )
    case "call":
      return (
        <CallForm
          node={node}
          fn={fn(node.data.fn)}
          onArgs={(args) => put({ ...node, data: { ...node.data, args } }, `call.${node.id}`)}
        />
      )
    case "message":
      return <MessageForm node={node} trigger={doc.trigger} onData={(data, key) => put({ ...node, data }, key)} />
  }
}

export interface InspectorProps {
  doc: FlowDoc
  selected: string[]
  errors: Map<string, string[]>
  catalog?: Catalog
  fn: (n: string) => CatalogFunction | undefined
  onChange: Change
  onDelete: (ids: string[]) => void
  children?: ReactNode
}

export function Inspector({ doc, selected, errors, catalog, fn, onChange, onDelete, children }: InspectorProps) {
  const node = selected.length === 1 ? doc.nodes.find((n) => n.id === selected[0]) : undefined
  const last = useRef<Var[]>([])
  const vars = useMemo(() => {
    const next = node ? variables(doc, node.id, catalog, fn) : []
    if (JSON.stringify(next) !== JSON.stringify(last.current)) last.current = next
    return last.current
  }, [doc, node, catalog, fn])
  if (!node)
    return (
      <aside className="flex w-[340px] shrink-0 flex-col overflow-y-auto border-l bg-panel" aria-label="Inspector">
        {selected.length > 1 ? (
          <Section title={`${selected.length} nodes selected`}>
            <p className="text-muted-foreground">Drag to move them together, Ctrl+C to copy, Delete to remove.</p>
            <Button
              icon={Trash2}
              variant="default"
              className="justify-self-start hover:text-danger"
              onClick={() => onDelete(selected)}
            >
              Delete {selected.length} nodes
            </Button>
          </Section>
        ) : (
          children
        )}
      </aside>
    )
  const meta = NODE_META[node.type]
  const Icon = nodeIcon(node, doc.trigger)
  const f = node.type === "call" ? fn(node.data.fn) : undefined
  const own = errors.get(node.id)
  return (
    <aside className="flex w-[340px] shrink-0 flex-col border-l bg-panel" aria-label="Inspector">
      <header className="flex shrink-0 items-start gap-3 border-b px-4 py-3.5">
        <span
          style={{ color: meta.color, backgroundColor: `color-mix(in oklch, ${meta.color} 12%, transparent)` }}
          className={cx(
            "grid size-9 shrink-0 place-items-center",
            node.type === "trigger" ? "rounded-full" : "rounded-lg",
          )}
        >
          <Icon className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[14px] font-semibold">
            {f?.name ?? (node.type === "call" ? node.data.fn : meta.label)}
          </h2>
          <p className="text-[12px] leading-4 text-muted-foreground">{f?.description ?? meta.description}</p>
          {f && (
            <p className="mt-1 text-[11px] text-muted-foreground">
              {f.moduleTitle} in {packageLabel(f.package)}
              {f.tier !== "safe" && <span className="text-danger">, {f.tier} tier</span>}
            </p>
          )}
        </div>
        {node.type !== "trigger" && (
          <IconButton
            icon={Trash2}
            label="Delete node"
            onClick={() => onDelete([node.id])}
            className="hover:text-danger"
          />
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!!own?.length && (
          <div className="grid gap-1 border-b bg-danger/6 px-4 py-3 text-[12px] text-danger">
            {own.map((e) => (
              <p key={e} className="flex gap-1.5">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                {e}
              </p>
            ))}
          </div>
        )}
        {node.type === "call" && f?.returns && (
          <div className="flex items-center gap-2 border-b px-4 py-2.5 text-[12px]">
            <span className="text-muted-foreground">Result</span>
            <span className="rounded bg-accent px-1.5 py-0.5 text-[12px] font-medium">$get[{node.id}]</span>
            <IconButton
              icon={Copy}
              label="Copy"
              className="size-6"
              onClick={() => navigator.clipboard?.writeText(`$get[${node.id}]`).catch(() => {})}
            />
            <span className="ml-auto truncate text-[11px] text-muted-foreground" data-tip={f.returns}>
              {f.returns}
            </span>
          </div>
        )}
        <VarsContext value={vars}>
          <NodeForm key={node.id} doc={doc} node={node} onChange={onChange} catalog={catalog} fn={fn} />
        </VarsContext>
      </div>
    </aside>
  )
}
