import { type CatalogFunction, catalog, findFunction, type Issue } from "@bydefeat/defeat.studio/core"
import { Braces, Search, X } from "lucide-react"
import {
  createContext,
  type KeyboardEvent,
  use,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { cx, Field, Input, Popover, Switch, Textarea } from "../components/ui"
import { hexColor, num, parseColor } from "./model"

export class IssueStore {
  issues: Issue[] = []
  listeners = new Set<() => void>()
  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => {
      this.listeners.delete(l)
    }
  }
  set(issues: Issue[]) {
    this.issues = issues
    for (const l of this.listeners) l()
  }
}

export const IssuesContext = createContext(new IssueStore())
export const IdContext = createContext<(base: string) => string>((base) => base)

const EMPTY: string[] = []

export const useErrors = (path: string) => {
  const store = use(IssuesContext)
  const joined = useSyncExternalStore(store.subscribe, () =>
    store.issues
      .filter((i) => i.path === path)
      .map((i) => i.message)
      .join("\n"),
  )
  return useMemo(() => (joined ? joined.split("\n") : EMPTY), [joined])
}

export const useNested = (path: string) => {
  const store = use(IssuesContext)
  return useSyncExternalStore(store.subscribe, () =>
    store.issues.some((i) => i.path === path || i.path.startsWith(`${path}.`) || i.path.startsWith(`${path}[`)),
  )
}

const COMMON = [
  "$username",
  "$userDisplayName",
  "$authorID",
  "$userAvatar",
  "$guildName",
  "$guildMemberCount",
  "$guildIcon",
  "$channelName",
  "$mentioned",
  "$getUserVar",
  "$getServerVar",
  "$discordTimestamp",
  "$ping",
]

const snippet = (f: CatalogFunction) => (f.brackets === "required" ? `${f.name}[]` : f.name)

let index: { f: CatalogFunction; name: string; description: string }[] | undefined

export function search(query: string) {
  const q = query.trim().replace(/^\$/, "").toLowerCase()
  if (!q) return COMMON.map((n) => findFunction(n)).filter((f): f is CatalogFunction => !!f)
  index ??= catalog.functions.map((f) => ({
    f,
    name: f.name.slice(1).toLowerCase(),
    description: f.description.toLowerCase(),
  }))
  const hits: [number, CatalogFunction][] = []
  for (const e of index) {
    const s = e.name === q ? 0 : e.name.startsWith(q) ? 1 : e.name.includes(q) ? 2 : e.description.includes(q) ? 3 : 9
    if (s < 9) hits.push([s, e.f])
  }
  return hits
    .sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length)
    .slice(0, 60)
    .map(([, f]) => f)
}

export function VariablePicker({ onPick, onClose }: { onPick: (text: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const results = useMemo(() => search(query), [query])
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])
  const pick = (f?: CatalogFunction) => f && onPick(snippet(f))
  const key = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      const next = Math.max(0, Math.min(results.length - 1, active + (e.key === "ArrowDown" ? 1 : -1)))
      setActive(next)
      list.current?.children[next]?.scrollIntoView({ block: "nearest" })
    } else if (e.key === "Enter") {
      e.preventDefault()
      pick(results[active])
    } else if (e.key === "Escape") {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
  }
  return (
    <div className="flex max-h-80 w-[340px] flex-col">
      <div className="flex items-center gap-2 border-b px-2.5">
        <Search className="size-3.5 shrink-0 text-muted-foreground" />
        <input
          ref={input}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
          }}
          onKeyDown={key}
          placeholder="Search 1,440 functions"
          aria-label="Search functions"
          aria-controls={id}
          aria-activedescendant={results[active] ? `${id}-${active}` : undefined}
          className="h-9 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground/60"
        />
      </div>
      {!query && <div className="px-3 pt-2 pb-1 text-[11px] font-medium text-muted-foreground">Common</div>}
      <div ref={list} id={id} role="listbox" aria-label="Functions" className="min-h-0 flex-1 overflow-y-auto p-1">
        {results.map((f, i) => (
          <button
            type="button"
            key={f.name}
            id={`${id}-${i}`}
            role="option"
            tabIndex={-1}
            aria-selected={i === active}
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(f)}
            className={cx("grid w-full gap-0.5 rounded-md px-2 py-1.5 text-left", i === active && "bg-accent")}
          >
            <div className="flex items-baseline gap-2">
              <span className="font-medium text-brand">{f.name}</span>
              {f.package !== "@bydefeat/defeatscript" && (
                <span className="truncate text-[11px] text-muted-foreground">
                  {f.package.replace("@bydefeat/", "")}
                </span>
              )}
            </div>
            <span className="line-clamp-2 text-[11.5px] leading-4 text-muted-foreground">{f.description}</span>
          </button>
        ))}
        {!results.length && (
          <p className="px-2 py-6 text-center text-[12px] text-muted-foreground">No function matches “{query}”</p>
        )}
      </div>
    </div>
  )
}

type TextProps = {
  label: string
  value: string | undefined
  onChange: (value: string) => void
  path: string
  limit?: number
  multiline?: boolean
  placeholder?: string
  vars?: boolean
  className?: string
  hint?: string
}

export function TextField({
  label,
  value = "",
  onChange,
  path,
  limit,
  multiline,
  placeholder,
  vars = true,
  className,
  hint,
}: TextProps) {
  const id = useId()
  const errors = useErrors(path)
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const [open, setOpen] = useState(false)
  const insert = (text: string) => {
    const el = ref.current
    const start = el?.selectionStart ?? value.length
    const end = el?.selectionEnd ?? value.length
    onChange(value.slice(0, start) + text + value.slice(end))
    setOpen(false)
    const caret = start + (text.endsWith("[]") ? text.length - 1 : text.length)
    el?.focus()
    requestAnimationFrame(() => el?.setSelectionRange(caret, caret))
  }
  const props = {
    id,
    ref,
    value,
    placeholder,
    "aria-invalid": errors.length > 0 || undefined,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    onKeyDown: (e: KeyboardEvent) => {
      if (vars && e.key === " " && (e.ctrlKey || e.metaKey)) {
        e.preventDefault()
        setOpen(true)
      }
    },
    className: vars ? "pr-8" : undefined,
  }
  return (
    <Field
      label={label}
      id={id}
      path={path}
      errors={errors}
      hint={hint}
      className={className}
      count={limit ? [[...value].length, limit] : undefined}
    >
      <div className="group/text relative">
        {multiline ? <Textarea rows={2} {...props} /> : <Input {...props} />}
        {vars && (
          <button
            type="button"
            tabIndex={-1}
            aria-label={`Insert variable into ${label}`}
            title="Insert variable (Ctrl+Space)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpen(!open)}
            className={cx(
              "absolute top-1 right-1 grid size-5 place-items-center rounded text-muted-foreground transition-opacity hover:bg-accent hover:text-brand",
              open
                ? "bg-accent text-brand opacity-100"
                : "opacity-0 group-focus-within/text:opacity-100 group-hover/text:opacity-100",
            )}
          >
            <Braces className="size-3.5" />
          </button>
        )}
        <Popover open={open} onClose={() => setOpen(false)} className="top-full right-0 mt-1">
          <VariablePicker
            onPick={insert}
            onClose={() => {
              setOpen(false)
              ref.current?.focus()
            }}
          />
        </Popover>
      </div>
    </Field>
  )
}

export function NumberField({
  label,
  value,
  onChange,
  path,
  min,
  max,
  placeholder,
  className,
}: {
  label: string
  value: number | undefined
  onChange: (value: number | undefined) => void
  path: string
  min?: number
  max?: number
  placeholder?: string
  className?: string
}) {
  const id = useId()
  const errors = useErrors(path)
  return (
    <Field label={label} id={id} path={path} errors={errors} className={className}>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value ?? ""}
        placeholder={placeholder}
        aria-invalid={errors.length > 0 || undefined}
        onChange={(e) => onChange(num(e.target.value))}
        className="tabular-nums"
      />
    </Field>
  )
}

const SWATCHES = [0x5865f2, 0x57f287, 0xfee75c, 0xeb459e, 0xed4245, 0x3ba55d, 0xf0b232, 0x23272a]

export function ColorField({
  label,
  value,
  onChange,
  path,
  className,
}: {
  label: string
  value: number | null | undefined
  onChange: (value: number | undefined) => void
  path: string
  className?: string
}) {
  const id = useId()
  const errors = useErrors(path)
  const [draft, setDraft] = useState<string | null>(null)
  const hex = hexColor(value)
  return (
    <Field label={label} id={id} path={path} errors={errors} className={className}>
      <div className="flex items-center gap-1.5">
        <label
          className="relative size-7 shrink-0 cursor-pointer overflow-hidden rounded-md border bg-[repeating-conic-gradient(var(--color-accent)_0_25%,transparent_0_50%)] bg-[length:8px_8px]"
          style={hex ? { background: hex } : undefined}
          title="Pick a color"
        >
          <input
            type="color"
            aria-label={`${label} picker`}
            value={hex || "#5865f2"}
            onChange={(e) => onChange(parseColor(e.target.value))}
            className="absolute inset-0 cursor-pointer opacity-0"
          />
        </label>
        <div className="relative min-w-0 flex-1">
          <Input
            id={id}
            value={draft ?? hex}
            placeholder="None"
            aria-invalid={errors.length > 0 || undefined}
            onChange={(e) => {
              setDraft(e.target.value)
              const c = parseColor(e.target.value)
              if (c !== undefined || !e.target.value.trim()) onChange(c)
            }}
            onBlur={() => setDraft(null)}
            className="pr-7 tabular-nums"
          />
          {hex && (
            <button
              type="button"
              aria-label={`Clear ${label}`}
              onClick={() => onChange(undefined)}
              className="absolute top-1 right-1 grid size-5 place-items-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      </div>
      <div className="flex gap-1 pt-0.5">
        {SWATCHES.map((c) => (
          <button
            key={c}
            type="button"
            aria-label={`Use ${hexColor(c)}`}
            onClick={() => onChange(c)}
            className={cx(
              "size-3.5 rounded-full ring-offset-1 ring-offset-panel transition-transform hover:scale-125",
              value === c && "ring-2 ring-foreground/40",
            )}
            style={{ background: hexColor(c) }}
          />
        ))}
      </div>
    </Field>
  )
}

const local = (iso?: string) => {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export function DateField({
  label,
  value,
  onChange,
  path,
  className,
}: {
  label: string
  value: string | undefined
  onChange: (value: string | undefined) => void
  path: string
  className?: string
}) {
  const id = useId()
  const errors = useErrors(path)
  return (
    <Field label={label} id={id} path={path} errors={errors} className={className}>
      <div className="flex gap-1.5">
        <Input
          id={id}
          type="datetime-local"
          value={local(value)}
          onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : undefined)}
          className="tabular-nums"
        />
        <button
          type="button"
          onClick={() => onChange(new Date().toISOString())}
          className="h-7 shrink-0 rounded-md border px-2 text-[12px] hover:bg-accent"
        >
          Now
        </button>
      </div>
    </Field>
  )
}

export function Check({
  label,
  checked,
  onChange,
  className,
}: {
  label: string
  checked: boolean | undefined
  onChange: (checked: boolean) => void
  className?: string
}) {
  return <Switch label={label} checked={!!checked} onChange={onChange} className={cx("h-7", className)} />
}
