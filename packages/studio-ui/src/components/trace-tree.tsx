import type { TraceEvent } from "@bydefeat/defeatscript"
import { ChevronRight, Copy, Crosshair, ListTree, Trash2 } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { type MenuItem, Select, toast, useContextMenu } from "./ui"

export interface TraceRun {
  key: string
  run: string
  command: string
  file?: string
  at: number
  events: TraceEvent[]
}

const MAX_RUNS = 300

export function useTraceRuns() {
  const [runs, setRuns] = useState<TraceRun[]>([])
  const queue = useRef<[TraceEvent, string][]>([])
  const frame = useRef(0)
  const flush = useCallback(() => {
    frame.current = 0
    const batch = queue.current.splice(0)
    if (!batch.length) return
    setRuns((old) => {
      const next = [...old]
      const index = new Map(next.map((r, i) => [r.key, i]))
      for (const [e, epoch] of batch) {
        const key = `${epoch}:${e.run}`
        const i = index.get(key)
        const run = i === undefined ? undefined : next[i]
        if (run && i !== undefined) next[i] = { ...run, events: [...run.events, e] }
        else {
          index.set(key, next.length)
          next.push({ key, run: e.run, command: e.command, file: e.file, at: Date.now(), events: [e] })
        }
      }
      return next.length > MAX_RUNS ? next.slice(-MAX_RUNS) : next
    })
  }, [])
  const push = useCallback(
    (event: TraceEvent, epoch = "") => {
      queue.current.push([event, epoch])
      if (!frame.current) frame.current = requestAnimationFrame(flush)
    },
    [flush],
  )
  const clear = useCallback(() => {
    queue.current = []
    setRuns([])
  }, [])
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  return { runs, push, clear }
}

const ms = (n: number) => (n < 10 ? `${n.toFixed(2)} ms` : `${Math.round(n)} ms`)
export const clock = (t: number) => new Date(t).toTimeString().slice(0, 8)

export const runLabel = (run: TraceRun) => run.command || "script"

export const lineCol = (source: string, offset: number) => {
  const before = source.slice(0, Math.max(0, offset))
  const line = before.split("\n").length
  return `${line}:${offset - before.lastIndexOf("\n")}`
}

export interface TraceTreeProps {
  runs: TraceRun[]
  onClear?: () => void
  onSelect?: (event: TraceEvent, run: TraceRun) => void
  selected?: { key: string; id: number } | null
  where?: (event: TraceEvent, run: TraceRun) => string | undefined
  describe?: (run: TraceRun) => ReactNode
  empty?: ReactNode
  toolbar?: ReactNode
  title?: ReactNode
}

type Node = { event: TraceEvent; children: Node[] }

const treeOf = (events: TraceEvent[]) => {
  const ids = new Set(events.map((e) => e.id))
  const children = new Map<number, TraceEvent[]>()
  for (const e of events) {
    const key = ids.has(e.parent) && e.parent !== e.id ? e.parent : 0
    const list = children.get(key) ?? []
    list.push(e)
    children.set(key, list)
  }
  const build = (parent: number): Node[] =>
    (children.get(parent) ?? []).sort((a, b) => a.id - b.id).map((event) => ({ event, children: build(event.id) }))
  return build(0)
}

const hasError = (n: Node): boolean => n.event.error !== undefined || n.children.some(hasError)

function Outcome({ event }: { event: TraceEvent }) {
  if (event.error !== undefined)
    return (
      <span className="min-w-0 truncate text-danger" data-tip={event.error}>
        ✗ {event.error}
      </span>
    )
  if (event.signal) return <span className="shrink-0 text-amber-600 dark:text-amber-400">⇢ {event.signal}</span>
  return (
    <span className="min-w-0 truncate text-muted-foreground" data-tip={event.result}>
      <span className="text-muted-foreground/60">→ </span>
      {event.result === undefined || event.result === "" ? (
        <span className="text-muted-foreground/60 italic">empty</span>
      ) : (
        <span className="text-foreground/80">{event.result}</span>
      )}
    </span>
  )
}

function Row({
  node,
  depth,
  run,
  props,
  timed,
}: {
  node: Node
  depth: number
  run: TraceRun
  props: TraceTreeProps
  timed: boolean
}) {
  const [open, setOpen] = useState(true)
  const { event, children } = node
  const menu = useContextMenu((): MenuItem[] => {
    const copy = (label: string, text: string) => () =>
      navigator.clipboard
        .writeText(text)
        .then(() => toast.success(`${label} copied`))
        .catch(() => {})
    const call = event.args.length ? `${event.fn}[${event.args.join(";")}]` : event.fn
    return [
      ...(props.onSelect
        ? [{ key: "show", label: "Show in code", icon: Crosshair, onSelect: () => props.onSelect?.(event, run) }]
        : []),
      { key: "call", label: "Copy call", icon: Copy, onSelect: copy("Call", call) },
      event.error !== undefined
        ? { key: "error", label: "Copy error", icon: Copy, onSelect: copy("Error", event.error) }
        : {
            key: "result",
            label: "Copy result",
            icon: Copy,
            disabled: !event.result,
            onSelect: copy("Result", event.result ?? ""),
          },
      ...(children.length
        ? [
            { type: "separator" as const },
            { key: "toggle", label: open ? "Collapse" : "Expand", icon: ChevronRight, onSelect: () => setOpen(!open) },
          ]
        : []),
    ]
  })
  if (event.fn === "truncated")
    return (
      <div className="py-1 text-muted-foreground italic" style={{ paddingLeft: depth * 16 + 28 }}>
        Trace stopped after 5000 calls
      </div>
    )
  const selected = props.selected?.key === run.key && props.selected.id === event.id
  const where = props.where?.(event, run)
  const failed = event.error !== undefined && !children.some(hasError)
  return (
    <>
      <div
        role="treeitem"
        aria-selected={selected}
        aria-expanded={children.length ? open : undefined}
        tabIndex={props.onSelect ? 0 : -1}
        onClick={() => props.onSelect?.(event, run)}
        onKeyDown={(e) => {
          if (e.key === "Enter") props.onSelect?.(event, run)
        }}
        onContextMenu={menu}
        data-fn={event.fn}
        className={`group relative flex h-6 cursor-default items-center gap-1.5 pr-3 outline-none focus-visible:ring-2 focus-visible:ring-brand/50 focus-visible:ring-inset ${
          selected ? "bg-brand/12" : failed ? "bg-danger/6 hover:bg-danger/10" : "hover:bg-accent/70"
        } ${props.onSelect ? "cursor-pointer" : ""}`}
        style={{ paddingLeft: depth * 16 + 8 }}
      >
        {depth > 0 && (
          <span
            className="absolute inset-y-0 left-0"
            style={{
              width: depth * 16,
              backgroundImage: "repeating-linear-gradient(to right, transparent 0 15px, var(--border) 15px 16px)",
            }}
          />
        )}
        {selected && <span className="absolute inset-y-0 left-0 w-0.5 bg-brand" />}
        <button
          type="button"
          aria-label={open ? "Collapse" : "Expand"}
          onClick={(e) => {
            e.stopPropagation()
            setOpen(!open)
          }}
          className={`grid size-4 shrink-0 place-items-center rounded text-muted-foreground hover:bg-accent ${
            children.length ? "" : "invisible"
          }`}
        >
          <ChevronRight className={`size-3 transition-transform ${open ? "rotate-90" : ""}`} />
        </button>
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5 overflow-hidden whitespace-nowrap">
          <span className="shrink-0 font-medium text-brand">{event.fn}</span>
          {event.args.length > 0 && (
            <span className="min-w-0 max-w-[45%] shrink truncate text-muted-foreground" data-tip={event.args.join(";")}>
              <span className="text-muted-foreground/50">[</span>
              {event.args.join(";")}
              <span className="text-muted-foreground/50">]</span>
            </span>
          )}
          <Outcome event={event} />
        </span>
        {where && <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{where}</span>}
        {timed && (
          <span className="w-14 shrink-0 text-right text-[11px] text-muted-foreground tabular-nums">
            {ms(event.ms)}
          </span>
        )}
      </div>
      {open &&
        children.map((c) => <Row key={c.event.id} node={c} depth={depth + 1} run={run} props={props} timed={timed} />)}
    </>
  )
}

function Run({ run, props, initiallyOpen }: { run: TraceRun; props: TraceTreeProps; initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen)
  const tree = useMemo(() => treeOf(run.events), [run.events])
  const total = tree.reduce((sum, n) => sum + (n.event.fn === "truncated" ? 0 : n.event.ms), 0)
  const errors = run.events.filter((e) => e.error !== undefined).length
  const calls = run.events.filter((e) => e.fn !== "truncated").length
  const timed = run.events.some((e) => e.ms > 0)
  return (
    <section className="border-b last:border-b-0" data-run={run.key}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="sticky top-0 z-10 flex h-8 w-full items-center gap-2 bg-panel/95 px-2 text-left backdrop-blur hover:bg-accent/60"
      >
        <ChevronRight
          className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
        />
        <span className={`size-1.5 shrink-0 rounded-full ${errors ? "bg-danger" : "bg-ok"}`} />
        <span className="font-medium">{runLabel(run)}</span>
        {props.describe?.(run)}
        <span className="text-muted-foreground tabular-nums">
          {calls} {calls === 1 ? "call" : "calls"}
        </span>
        {errors > 0 && (
          <span className="rounded bg-danger/12 px-1.5 text-[11px] font-medium text-danger tabular-nums">
            {errors} {errors === 1 ? "error" : "errors"}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-3 text-[11px] text-muted-foreground tabular-nums">
          {timed && <span>{ms(total)}</span>}
          <span>{clock(run.at)}</span>
        </span>
      </button>
      {open && (
        <div role="tree" className="pb-1.5">
          {tree.map((n) => (
            <Row key={n.event.id} node={n} depth={0} run={run} props={props} timed={timed} />
          ))}
        </div>
      )}
    </section>
  )
}

export function TraceTree(props: TraceTreeProps) {
  const { runs, onClear, empty, toolbar, title } = props
  const [command, setCommand] = useState("")
  const commands = useMemo(() => [...new Set(runs.map(runLabel))].sort(), [runs])
  const shown = useMemo(() => runs.filter((r) => !command || runLabel(r) === command).reverse(), [runs, command])
  return (
    <div className="flex h-full min-h-0 flex-col text-[12.5px]">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-2">
        {title}
        <Select
          aria-label="Filter by command"
          value={command}
          onChange={setCommand}
          className="h-6 w-auto max-w-48 text-xs"
          options={[{ value: "", label: "All commands" }, ...commands.map((c) => ({ value: c, label: c }))]}
        />
        <span className="text-xs text-muted-foreground tabular-nums">
          {shown.length} {shown.length === 1 ? "run" : "runs"}
        </span>
        <div className="ml-auto flex items-center gap-1">
          {toolbar}
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              disabled={!runs.length}
              className="flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
            >
              <Trash2 className="size-3.5" />
              Clear
            </button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {shown.length ? (
          shown.map((r, i) => <Run key={r.key} run={r} props={props} initiallyOpen={i < 5} />)
        ) : (
          <div className="grid h-full place-items-center p-6 text-center text-muted-foreground">
            {empty ?? (
              <div className="grid justify-items-center gap-2">
                <ListTree className="size-5 opacity-60" />
                No runs traced yet.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
