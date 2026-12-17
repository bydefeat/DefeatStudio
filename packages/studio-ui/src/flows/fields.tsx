import type { Catalog, FlowDoc } from "@bydefeat/defeat.studio/core"
import { Variable } from "lucide-react"
import { createContext, type ReactNode, use, useRef, useState } from "react"
import { CodeEditor } from "../components/code-editor"
import { cx, field, Popover } from "../components/ui"
import { ancestors } from "./graph"
import { Snippet } from "./nodes"

export interface Var {
  code: string
  label: string
  group: string
}

export const focusOnMount = (el: HTMLElement | null) => el?.focus()

export const VarsContext = createContext<Var[]>([])

const COMMON: [string, string][] = [
  ["$authorID", "ID of the user who ran it"],
  ["$username", "Their username"],
  ["$channelID", "Current channel ID"],
  ["$guildID", "Current server ID"],
  ["$guildName", "Server name"],
]

export function variables(
  doc: FlowDoc,
  nodeId: string,
  catalog: Catalog | undefined,
  fn: (n: string) => unknown,
): Var[] {
  const out: Var[] = []
  for (const n of ancestors(doc, nodeId)) {
    if (n.type === "call" && fn(n.data.fn))
      out.push({ code: `$get[${n.id}]`, label: `Result of ${n.data.fn} (${n.id})`, group: "Earlier nodes" })
    if (n.type === "loop" && n.data.variable)
      out.push({ code: `$get[${n.data.variable}]`, label: `Loop counter of ${n.id}`, group: "Earlier nodes" })
  }
  const t = doc.trigger
  const add = (code: string, label: string) => out.push({ code, label, group: "This trigger" })
  if (t.kind === "prefix") {
    add("$message", "Everything after the command")
    add("$message[1]", "First word after the command")
    add("$mentioned[1]", "First mentioned user")
  }
  if (t.kind === "slash")
    for (const o of t.options ?? []) add(`$option[${o.name}]`, o.description || `Option ${o.name}`)
  if (t.kind === "component") {
    add("$customID", "Custom ID that was used")
    add("$selectMenuValues", "Values picked in a select menu")
    add("$input[field]", "A field of the submitted modal")
  }
  if (t.kind === "event" && t.event.startsWith("messageReaction")) {
    add("$reactionEmoji", "The reaction emoji")
    add("$reactionAuthorID", "Who reacted")
    add("$reactionMessageID", "The message that got the reaction")
  }
  if (t.kind === "event" && t.event === "messageCreate") add("$message", "The message text")
  for (const [code, label] of COMMON) out.push({ code, label, group: "Common" })
  const known = new Set((catalog?.functions ?? []).map((f) => f.name.toLowerCase()))
  return out.filter((v) => v.code.startsWith("$get[") || known.has(v.code.replace(/\[.*$/, "").toLowerCase()))
}

export function VarPicker({ onPick, className }: { onPick: (code: string) => void; className?: string }) {
  const vars = use(VarsContext)
  const [open, setOpen] = useState(false)
  const groups = [...new Set(vars.map((v) => v.group))]
  return (
    <div className={className ?? "relative"}>
      <button
        type="button"
        aria-label="Insert a variable"
        data-tip="Insert a variable"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen(!open)}
        className={cx(
          "grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground",
          open && "bg-accent text-foreground",
        )}
      >
        <Variable className="size-3.5" />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} className="top-7 right-0 w-72">
        <div className="max-h-80 overflow-y-auto p-1">
          {groups.map((g) => (
            <div key={g} className="pb-1">
              <div className="px-2 pt-1.5 pb-1 text-[11px] font-medium text-muted-foreground">{g}</div>
              {vars
                .filter((v) => v.group === g)
                .map((v) => (
                  <button
                    key={v.code}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onPick(v.code)
                      setOpen(false)
                    }}
                    className="grid w-full gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-accent"
                  >
                    <Snippet text={v.code} className="text-[12px] font-medium" />
                    <span className="truncate text-[11.5px] text-muted-foreground">{v.label}</span>
                  </button>
                ))}
            </div>
          ))}
        </div>
      </Popover>
    </div>
  )
}

export function Label({ children, hint, htmlFor }: { children: ReactNode; hint?: ReactNode; htmlFor?: string }) {
  return (
    <div className="flex min-h-5 items-baseline gap-1.5">
      <label htmlFor={htmlFor} className="text-[12px] font-medium">
        {children}
      </label>
      {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
    </div>
  )
}

export function TextVar({
  value,
  onChange,
  placeholder,
  multiline,
  id,
  inputMode,
  vars = true,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  multiline?: boolean
  id?: string
  inputMode?: "decimal" | "text"
  vars?: boolean
}) {
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const insert = (code: string) => {
    const el = ref.current
    const start = el?.selectionStart ?? value.length
    const end = el?.selectionEnd ?? value.length
    onChange(value.slice(0, start) + code + value.slice(end))
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + code.length, start + code.length)
    })
  }
  const props = {
    id,
    ref,
    value,
    placeholder,
    spellCheck: false,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  }
  return (
    <div className="relative">
      {multiline ? (
        <textarea
          {...props}
          rows={1}
          className={cx(field, "field-sizing-content block min-h-7 resize-none py-1 pr-8")}
        />
      ) : (
        <input {...props} inputMode={inputMode} className={cx(field, "h-7 pr-8")} />
      )}
      {vars && <VarPicker onPick={insert} className="absolute top-0.5 right-0.5" />}
    </div>
  )
}

export function CodeField({
  value,
  onChange,
  placeholder,
  lines = 1,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  lines?: number
}) {
  return (
    <div
      className={cx(
        "relative rounded-md border bg-panel transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-3 focus-within:ring-brand/15",
        "[&_.cm-activeLine]:bg-transparent! [&_.cm-content]:py-1! [&_.cm-gutters]:hidden! [&_.cm-line]:pr-8! [&_.cm-line]:pl-2!",
      )}
      style={{ minHeight: `${lines * 21 + 10}px` }}
    >
      <CodeEditor value={value} onChange={onChange} placeholder={placeholder} />
      <VarPicker onPick={(code) => onChange(value + code)} className="absolute top-0.5 right-0.5 z-10" />
    </div>
  )
}
