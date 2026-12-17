import type { TraceEvent } from "@bydefeat/defeatscript"
import { ArrowDown, Check, Copy, KeyRound, Play, Search, Square, Trash2 } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { clock, lineCol, type TraceRun, TraceTree, useTraceRuns } from "../components/trace-tree"
import { api, type LogLine } from "../lib/api"
import { useProject } from "../lib/project"
import { useServer } from "../lib/ws"

type Line = LogLine & { id: number; at?: number }
type State = { running: boolean; since?: number; code?: number | null; stopped?: number }

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g")
const MAX_LINES = 5000

const duration = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const pad = (n: number) => String(n).padStart(2, "0")
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`
}

const normalize = (p: string) => p.replace(/\\/g, "/")

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}

function Mark({ text, query }: { text: string; query: string }) {
  if (!query) return text
  const parts = text.split(new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi"))
  let offset = 0
  return parts.map((p, i) => {
    const at = offset
    offset += p.length
    return i % 2 ? (
      <mark key={at} className="rounded-sm bg-amber-300/60 text-inherit dark:bg-amber-400/35">
        {p}
      </mark>
    ) : (
      p
    )
  })
}

const Title = ({ children }: { children: string }) => (
  <h2 className="mr-1 shrink-0 pl-1 text-xs font-semibold">{children}</h2>
)

function Logs({ lines, onClear }: { lines: Line[]; onClear: () => void }) {
  const [query, setQuery] = useState("")
  const [follow, setFollow] = useState(true)
  const [copied, setCopied] = useState(false)
  const [unread, setUnread] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const count = useRef(lines.length)
  const shown = useMemo(() => {
    const q = query.toLowerCase()
    return q ? lines.filter((l) => l.line.toLowerCase().includes(q)) : lines
  }, [lines, query])

  useEffect(() => {
    const added = lines.length - count.current
    count.current = lines.length
    const el = box.current
    if (!el) return
    if (follow) el.scrollTop = el.scrollHeight
    else if (added > 0) setUnread((n) => n + added)
  }, [lines, follow])

  const jump = () => {
    setFollow(true)
    setUnread(0)
    const el = box.current
    if (el) el.scrollTop = el.scrollHeight
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b px-2">
        <Title>Output</Title>
        <label className="flex h-6 w-56 items-center gap-1.5 rounded-md border bg-background px-1.5 focus-within:border-brand">
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter logs"
            aria-label="Filter logs"
            className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
          />
        </label>
        <span className="text-xs text-muted-foreground tabular-nums">
          {query ? `${shown.length} of ${lines.length}` : `${lines.length} ${lines.length === 1 ? "line" : "lines"}`}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            disabled={!shown.length}
            onClick={() => {
              void navigator.clipboard?.writeText(shown.map((l) => l.line).join("\n"))
              setCopied(true)
              setTimeout(() => setCopied(false), 1200)
            }}
            className="flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
          >
            {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <button
            type="button"
            disabled={!lines.length}
            onClick={onClear}
            className="flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
          >
            <Trash2 className="size-3.5" />
            Clear
          </button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        <div
          ref={box}
          data-logs
          onScroll={(e) => {
            const el = e.currentTarget
            const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24
            if (bottom !== follow) setFollow(bottom)
            if (bottom) setUnread(0)
          }}
          className="h-full overflow-auto py-1.5 text-[12px] leading-5"
        >
          {shown.length ? (
            shown.map((l) => (
              <div
                key={l.id}
                data-stream={l.stream}
                className={`flex gap-3 border-l-2 pr-3 pl-2.5 ${
                  l.stream === "stderr"
                    ? "border-danger bg-danger/6 text-danger"
                    : "border-transparent hover:bg-accent/50"
                }`}
              >
                <span className="w-14 shrink-0 text-muted-foreground/70 tabular-nums">{l.at ? clock(l.at) : ""}</span>
                <span className="min-w-0 break-all whitespace-pre-wrap">
                  <Mark text={l.line} query={query} />
                </span>
              </div>
            ))
          ) : (
            <div className="grid h-full place-items-center p-6 text-center text-muted-foreground">
              {lines.length ? "No line matches the filter." : "Start the bot to see its output here."}
            </div>
          )}
        </div>
        {!follow && (
          <button
            type="button"
            onClick={jump}
            className="absolute right-4 bottom-3 flex h-7 items-center gap-1.5 rounded-full border bg-panel px-3 text-xs shadow-md hover:bg-accent"
          >
            <ArrowDown className="size-3.5" />
            {unread ? `${unread} new ${unread === 1 ? "line" : "lines"}` : "Follow output"}
          </button>
        )}
      </div>
    </div>
  )
}

export function Bot() {
  const { project } = useProject()
  const [state, setState] = useState<State>({ running: false })
  const [lines, setLines] = useState<Line[]>([])
  const [pending, setPending] = useState<"start" | "stop" | null>(null)
  const [error, setError] = useState("")
  const [sources, setSources] = useState<Record<string, string | null>>({})
  const trace = useTraceRuns()
  const ids = useRef(0)
  const stopping = useRef(false)
  const now = useNow(state.running)

  useEffect(() => {
    api.bot
      .status()
      .then((s) => {
        setState((old) => ({ ...old, running: s.running, since: s.running ? old.since : undefined }))
        setLines(s.logs.map((l) => ({ ...l, line: l.line.replace(ANSI, ""), id: ++ids.current })))
      })
      .catch((e: Error) => setError(e.message))
  }, [])

  const root = project ? normalize(project.root).replace(/\/$/, "") : ""
  const relative = useCallback(
    (file?: string) => {
      if (!file) return undefined
      const f = normalize(file)
      const win = /^[a-z]:\//i.test(f)
      const prefix = `${root}/`
      return (win ? f.toLowerCase().startsWith(prefix.toLowerCase()) : f.startsWith(prefix))
        ? f.slice(prefix.length)
        : f
    },
    [root],
  )

  const load = useCallback((path: string) => {
    setSources((s) => (path in s ? s : { ...s, [path]: null }))
    api
      .read(path)
      .then((content) => setSources((s) => ({ ...s, [path]: content.trimEnd() })))
      .catch(() => {})
  }, [])

  useServer((m) => {
    if (m.type === "log")
      setLines((l) => [
        ...(l.length >= MAX_LINES ? l.slice(-MAX_LINES + 1) : l),
        { stream: m.stream, line: m.line.replace(ANSI, ""), id: ++ids.current, at: Date.now() },
      ])
    else if (m.type === "bot")
      setState((old) =>
        m.running
          ? { running: true, since: old.running ? old.since : Date.now() }
          : {
              running: false,
              code: stopping.current ? null : m.code,
              stopped: old.running ? Date.now() : old.stopped,
              since: old.since,
            },
      )
    else if (m.type === "trace") {
      trace.push(m.event)
      const rel = relative(m.event.file)
      if (rel?.startsWith("commands/") && rel.endsWith(".ds") && !(rel in sources)) load(rel)
    } else if (m.type === "file" && m.path in sources) load(m.path)
  })

  const toggle = async () => {
    setError("")
    const stop = state.running
    setPending(stop ? "stop" : "start")
    stopping.current = stop
    try {
      if (stop) await api.bot.stop()
      else {
        setLines([])
        await api.bot.start()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setPending(null)
    }
  }

  const where = useCallback(
    (e: TraceEvent) => {
      const rel = relative(e.file)
      const source = rel ? sources[rel] : undefined
      return typeof source === "string" ? lineCol(source, e.span.start) : undefined
    },
    [relative, sources],
  )

  const describe = useCallback(
    (r: TraceRun) => {
      const rel = relative(r.file)
      return rel ? <span className="truncate text-xs text-muted-foreground">{rel}</span> : null
    },
    [relative],
  )

  const status = state.running
    ? pending === "stop"
      ? "Stopping"
      : state.since
        ? `Running for ${duration(now - state.since)}`
        : "Running"
    : pending === "start"
      ? "Starting"
      : state.stopped
        ? state.code === null || state.code === undefined
          ? `Stopped at ${clock(state.stopped)}`
          : `Exited with code ${state.code} at ${clock(state.stopped)}`
        : "Not running"

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-3 border-b bg-panel px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="relative grid size-3 place-items-center">
            {state.running && (
              <span className="absolute inset-0 animate-ping rounded-full bg-ok/50 motion-reduce:hidden" />
            )}
            <span
              className={`size-2.5 rounded-full ${
                state.running ? "bg-ok" : state.code ? "bg-danger" : "bg-muted-foreground/40"
              }`}
            />
          </span>
          <div className="grid">
            <span className="text-[15px] font-semibold tracking-tight">{project?.name ?? "Bot"}</span>
            <span
              data-bot-status={state.running ? "running" : "stopped"}
              className={`text-xs tabular-nums ${state.code ? "text-danger" : "text-muted-foreground"}`}
            >
              {status}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void toggle()}
          disabled={!!pending}
          className={`flex h-8 items-center gap-2 rounded-md px-3.5 text-[13px] font-medium disabled:opacity-60 ${
            state.running
              ? "border bg-background hover:bg-accent"
              : "bg-primary text-primary-foreground hover:opacity-90"
          }`}
        >
          {state.running ? <Square className="size-3.5 fill-current" /> : <Play className="size-3.5 fill-current" />}
          {state.running ? "Stop bot" : "Start bot"}
        </button>
        <p className="flex max-w-xl min-w-64 flex-1 items-start gap-2 text-xs leading-relaxed text-muted-foreground">
          <KeyRound className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Runs <span className="font-medium text-foreground">npm start</span> in the project folder with tracing on,
            so every command it runs appears in the trace. The bot reads its token from{" "}
            <span className="font-medium text-foreground">.env</span> itself: Studio never reads, stores or sends it.
          </span>
        </p>
        {error && <span className="w-full text-xs text-danger">{error}</span>}
      </div>
      <div className="grid min-h-0 flex-1 grid-rows-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-rows-1">
        <section className="flex min-h-0 flex-col border-b xl:border-r xl:border-b-0" aria-label="Logs">
          <div className="min-h-0 flex-1 bg-panel">
            <Logs lines={lines} onClear={() => setLines([])} />
          </div>
        </section>
        <section className="flex min-h-0 flex-col" aria-label="Trace">
          <div className="min-h-0 flex-1 bg-panel">
            <TraceTree
              runs={trace.runs}
              onClear={trace.clear}
              title={<Title>Trace</Title>}
              where={where}
              describe={describe}
              empty={
                <span>
                  Each command the bot runs shows up here,
                  <br />
                  read live from .defeat/trace.jsonl.
                </span>
              }
            />
          </div>
        </section>
      </div>
    </div>
  )
}
