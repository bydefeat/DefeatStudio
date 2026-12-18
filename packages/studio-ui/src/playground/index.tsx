import type { DiscordComponent, Modal, ModalValues } from "@bydefeat/defeat.preview"
import type { TraceEvent } from "@bydefeat/defeatscript"
import { AlertCircle, CheckCircle2, Copy, FileCode2, RefreshCw, Workflow } from "lucide-react"
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { CodeEditor, type CodeSpan } from "../components/code-editor"
import { clock, lineCol, type TraceRun, TraceTree, useTraceRuns } from "../components/trace-tree"
import { Select, toast } from "../components/ui"
import { ApiError, api, type CheckError, type FileInfo, type SimReplies, type SimStart } from "../lib/api"
import { consume, useIntent } from "../lib/intent"
import { useProject } from "../lib/project"
import { load, save } from "../lib/storage"
import { useServer } from "../lib/ws"
import { Channel, type Turn } from "./channel"

const KEY = "studio.playground."
const saved = (key: string, fallback: string) => load(KEY + key) ?? fallback

const DEFAULT_CODE = `$c[Send !test in the channel on the right]
$title[Hello $username!]
$description[This reply comes from the code on the left. Edit it and send the command again.]
$color[#5865F2]
$addField[Server;$guildName;true]
$addField[Members;$guildMemberCount;true]`

type Session = SimStart & { code: string; name: string; type: string }
type Log = { id: number; line: string; at: number }
type Action = { turn: { input?: string; event?: string }; call: (user: string) => Promise<SimReplies> }

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const fnAt = (source: string, e: TraceEvent) =>
  source
    .slice(e.span.start, e.span.end)
    .replace(/^\$[!#]*/, "$")
    .toLowerCase()
    .startsWith(e.fn.toLowerCase())
const isProjectFile = (p: string) =>
  ((p.startsWith("commands/") || p.startsWith("slash/")) && !p.includes("/flows/")) ||
  (p.startsWith("flows/") && p.endsWith(".flow.json"))
const commandName = (p: string) =>
  p
    .split("/")
    .pop()
    ?.replace(/\.(ds|m?js|ts)$|\.flow\.json$/, "") ?? p

function Install() {
  const command = "npm i @bydefeat/defeatscript"
  return (
    <div className="grid max-w-sm justify-items-center gap-3 text-center">
      <AlertCircle className="size-6 text-(--dc-muted)" />
      <div className="text-base font-semibold text-(--dc-header)">DefeatScript is not installed in this project</div>
      <p className="text-sm text-(--dc-muted)">
        The playground runs your code with the project's own DefeatScript. Install it, then reload Studio.
      </p>
      <button
        type="button"
        onClick={() =>
          navigator.clipboard
            ?.writeText(command)
            .then(() => toast.success("Command copied"))
            .catch(() => {})
        }
        className="flex items-center gap-2 rounded-md bg-(--dc-input) px-3 py-1.5 text-sm text-(--dc-header) hover:brightness-95"
        data-tip="Copy"
      >
        {command}
        <Copy className="size-3.5 text-(--dc-muted)" />
      </button>
    </div>
  )
}

function useSplit(key: string, initial: number) {
  const [size, setSize] = useState(() => Number(saved(key, String(initial))) || initial)
  useEffect(() => save(KEY + key, String(Math.round(size))), [key, size])
  const start = (e: ReactPointerEvent<HTMLElement>) => {
    const container = e.currentTarget.parentElement?.parentElement
    if (!container) return
    e.preventDefault()
    const box = container.getBoundingClientRect()
    const move = (m: PointerEvent) => setSize(Math.max(120, Math.min(box.bottom - m.clientY, box.height - 160)))
    const up = () => {
      removeEventListener("pointermove", move)
      removeEventListener("pointerup", up)
      document.body.style.cursor = ""
    }
    document.body.style.cursor = "row-resize"
    addEventListener("pointermove", move)
    addEventListener("pointerup", up)
  }
  return [size, start] as const
}

export function Playground() {
  const { project, catalog } = useProject()
  const [code, setCode] = useState(() => saved("code", DEFAULT_CODE))
  const [name, setName] = useState(() => saved("name", "test"))
  const [type, setType] = useState(() => saved("type", ""))
  const [session, setSession] = useState<Session>()
  const [starting, setStarting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const [user, setUser] = useState("")
  const [errors, setErrors] = useState<CheckError[]>([])
  const [checked, setChecked] = useState<"idle" | "checking" | "done" | "missing" | "failed">("idle")
  const [logs, setLogs] = useState<Log[]>([])
  const [tab, setTab] = useState<"trace" | "logs">("trace")
  const [selected, setSelected] = useState<{ key: string; id: number } | null>(null)
  const [highlight, setHighlight] = useState<CodeSpan | null>(null)
  const [files, setFiles] = useState<FileInfo[]>([])
  const [sources, setSources] = useState<Record<string, string>>({})
  const [changed, setChanged] = useState(false)
  const [history, setHistory] = useState<string[]>([])
  const [draft, setDraft] = useState<{ id: number; text: string }>()
  const intent = useIntent()
  const [panel, resize] = useSplit("panel", 280)
  const trace = useTraceRuns()
  const epoch = useRef(0)
  const epochCode = useRef(new Map<number, string>())
  const seen = useRef(0)
  const ids = useRef(0)
  const last = useRef<Action | null>(null)
  const latest = useRef({ code, name, type, session, user, busy, changed })
  latest.current = { code, name, type, session, user, busy, changed }
  const installed = !project || !!project.defeatscript
  const starts = useRef(0)
  const booting = useRef<Promise<boolean> | null>(null)
  const signature = useRef<string | null>(null)
  const checks = useRef(0)

  useEffect(() => {
    const t = setTimeout(() => {
      save(`${KEY}code`, code)
      save(`${KEY}name`, name)
      save(`${KEY}type`, type)
    }, 250)
    return () => clearTimeout(t)
  }, [code, name, type])

  const note = useCallback((text: ReactNode, tone?: "danger") => {
    setTurns((t) => [...t, { id: ++ids.current, kind: "note", text, tone }])
  }, [])

  const listing = useRef(0)
  const read = useRef(new Map<string, { mtime: number; size: number; text: string }>())
  const listed = useRef<Promise<void> | null>(null)
  const loadFiles = useCallback(() => {
    const id = ++listing.current
    const p = (async () => {
      const list = (await api.files().catch(() => [] as FileInfo[])).filter((f) => isProjectFile(f.path))
      if (id !== listing.current) return
      const next = list.map((f) => `${f.path}@${f.mtime}`).join("|")
      if (signature.current !== null && signature.current !== next && latest.current.session) setChanged(true)
      signature.current = next
      setFiles(list)
      const ds = list.filter((f) => f.path.endsWith(".ds"))
      const contents = await Promise.all(
        ds.map(async (f) => {
          const hit = read.current.get(f.path)
          if (hit && hit.mtime === f.mtime && hit.size === f.size) return hit.text
          const text = await api.read(f.path).catch(() => undefined)
          if (text === undefined) return ""
          read.current.set(f.path, { mtime: f.mtime, size: f.size, text })
          return text
        }),
      )
      if (id !== listing.current) return
      const keep = new Set(ds.map((f) => f.path))
      for (const path of read.current.keys()) if (!keep.has(path)) read.current.delete(path)
      setSources(Object.fromEntries(ds.map((f, i) => [commandName(f.path), (contents[i] ?? "").trimEnd()])))
    })().finally(() => {
      if (listed.current === p) listed.current = null
    })
    listed.current = p
    return p
  }, [])

  const start = useCallback(
    async (reason?: string) => {
      const { code, name, type } = latest.current
      const id = ++starts.current
      setStarting(true)
      try {
        const command = name.trim()
        const r = await api.sim.start({
          code,
          ...(type === ""
            ? { name: command || "test" }
            : { type, ...(type === "interactionCreate" && command ? { name: command } : {}) }),
        })
        if (id !== starts.current) return false
        epochCode.current.set(++epoch.current, code)
        seen.current = 0
        setSession({ ...r, code, name, type })
        setChanged(false)
        latest.current.changed = false
        setUser((u) => u || r.world.author.name)
        if (r.editorErrors)
          note("The code in the editor has problems, so it is not loaded. The project's commands still run.", "danger")
        else if (reason) note(reason)
        return true
      } catch (err) {
        if (id !== starts.current) return false
        note(
          /error\(s\)/.test(message(err))
            ? `Fix the errors in the editor first: ${message(err).replace(/^[^:]*: \d+ error\(s\):\s*/, "")}`
            : `Could not start the simulator: ${message(err)}`,
          "danger",
        )
        return false
      } finally {
        if (id === starts.current) setStarting(false)
      }
    },
    [note],
  )

  useEffect(() => {
    if (!project?.defeatscript || latest.current.session || booting.current) return
    booting.current = start().finally(() => {
      booting.current = null
    })
  }, [project?.defeatscript, start])

  useEffect(() => {
    void loadFiles()
  }, [loadFiles])

  const handled = useRef(0)
  useEffect(() => {
    if (intent?.type !== "run-flow" || handled.current === intent.id) return
    handled.current = intent.id
    consume(intent.id)
    void (async () => {
      if (booting.current) await booting.current
      else {
        await loadFiles()
        if (!(await start(`Project reloaded to run the ${intent.flow} flow`))) return
      }
      if (intent.input) setDraft({ id: intent.id, text: intent.input })
    })()
  }, [intent, loadFiles, start])

  const refresh = useRef<ReturnType<typeof setTimeout>>(undefined)
  useServer((m) => {
    if (m.type === "sim-trace") trace.push(m.event, String(epoch.current))
    else if (m.type === "sim-log")
      setLogs((l) => [...l.slice(-1999), { id: ++ids.current, line: m.line, at: Date.now() }])
    else if (m.type === "reconnect") void loadFiles()
    else if (m.type === "file" && isProjectFile(m.path)) {
      clearTimeout(refresh.current)
      refresh.current = setTimeout(() => void loadFiles(), 200)
    }
  })

  useEffect(() => {
    if (!installed) {
      setChecked("missing")
      return
    }
    setChecked("checking")
    const id = ++checks.current
    const timer = setTimeout(() => {
      api
        .check(code)
        .then((list) => {
          if (id !== checks.current) return
          setErrors(list)
          setChecked("done")
        })
        .catch((e) => {
          if (id !== checks.current) return
          setErrors([])
          setChecked(e instanceof ApiError && e.status === 409 ? "missing" : "failed")
        })
    }, 350)
    return () => clearTimeout(timer)
  }, [code, installed])

  const dirty = !!session && (session.code !== code || session.name !== name || session.type !== type)

  const run = useCallback(
    async (action: Action) => {
      if (latest.current.busy) return
      latest.current.busy = true
      last.current = action
      setBusy(true)
      try {
        if (booting.current) await booting.current
        if (listed.current) await listed.current
        const { session, code, name, type, changed } = latest.current
        const stale = !session || session.code !== code || session.name !== name || session.type !== type
        if (
          (stale || changed) &&
          !(await start(
            session
              ? stale
                ? "Session reloaded with your edits"
                : "Session reloaded with the changed files"
              : undefined,
          ))
        )
          return
        const who = latest.current.user
        const id = ++ids.current
        setTurns((t) => [...t, { id, kind: "turn", user: who, replies: [], ...action.turn }])
        const settle = (r: SimReplies) => {
          const fresh = r.replies.length < seen.current ? r.replies : r.replies.slice(seen.current)
          seen.current = r.replies.length
          setTurns((t) => t.map((x) => (x.id === id ? { ...x, replies: fresh, done: true } : x)))
        }
        try {
          settle(await action.call(who))
        } catch (err) {
          let failure = err
          if (err instanceof ApiError && (err.status === 409 || /simulator stopped/i.test(err.message))) {
            if (await start("The simulator had stopped, so a new session was started")) {
              try {
                settle(await action.call(who))
                return
              } catch (again) {
                failure = again
              }
            }
          }
          const text = message(failure)
          setTurns((t) => t.map((x) => (x.id === id ? { ...x, error: text, done: true } : x)))
        }
      } finally {
        latest.current.busy = false
        setBusy(false)
      }
    },
    [start],
  )

  const send = useCallback(
    (text: string) => {
      setHistory((h) => [...h.filter((x) => x !== text), text].slice(-50))
      const click = /^\(clicks? (?:the )?(.+?)(?: button)?\)$/i.exec(text)
      if (click) {
        const target = click[1] as string
        return void run({ turn: { input: text }, call: (u) => api.sim.click(target, u) })
      }
      if (/^\(submits\b/i.test(text))
        return void run({ turn: { input: text }, call: (u) => api.sim.submit({}, undefined, u) })
      if (text.startsWith("/")) return void run({ turn: { input: text }, call: (u) => api.sim.slash(text, u) })
      void run({ turn: { input: text }, call: (u) => api.sim.say(text, u) })
    },
    [run],
  )

  const world = session?.world
  const nameOf = useCallback(
    (id: string) => {
      if (!world) return id
      const u = [world.author, world.bot, ...world.users].find((x) => x.id === id)
      if (u) return `@${u.displayName ?? u.name}`
      const r = world.roles.find((x) => x.id === id)
      if (r) return `@${r.name}`
      const c = world.channels.find((x) => x.id === id)
      return c ? `#${c.name}` : id
    },
    [world],
  )

  const reset = async () => {
    if (latest.current.busy) return
    latest.current.busy = true
    setBusy(true)
    try {
      setTurns([])
      if (dirty || !session) {
        await start()
        return
      }
      await api.sim.reset()
      epochCode.current.set(++epoch.current, session.code)
      seen.current = 0
    } catch (err) {
      note(`Could not reset: ${message(err)}`, "danger")
    } finally {
      latest.current.busy = false
      setBusy(false)
    }
  }

  const resetRef = useRef(reset)
  resetRef.current = reset
  const actions = useMemo(
    () => ({
      send,
      reset: () => void resetRef.current(),
      click: (c: DiscordComponent) => {
        const target = c.custom_id ?? c.label ?? c.emoji?.name ?? ""
        const label = c.label || c.emoji?.name || c.custom_id
        void run({ turn: { input: `(clicks the ${label} button)` }, call: (u) => api.sim.click(target, u) })
      },
      pick: (c: DiscordComponent, values: string[]) => {
        const labels = values.map((v) => c.options?.find((o) => (o.value ?? o.label) === v)?.label ?? nameOf(v))
        void run({
          turn: { input: `(picks ${labels.join(", ") || "nothing"})` },
          call: (u) => api.sim.pick(c.custom_id ?? "", values, u),
        })
      },
      submit: (m: Modal, values: ModalValues) => {
        void run({
          turn: { input: `(submits ${m.title})` },
          call: (u) => api.sim.submit(values as Record<string, string>, m.custom_id, u),
        })
      },
      fire: (event: string, data?: unknown) => {
        void run({ turn: { event }, call: () => api.sim.event(event, data) })
      },
    }),
    [send, run, nameOf],
  )

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return
      e.preventDefault()
      e.stopPropagation()
      if (last.current) void run(last.current)
      else void start("Session reloaded")
    }
    addEventListener("keydown", key, true)
    return () => removeEventListener("keydown", key, true)
  }, [run, start])

  const adhocName = type === "" ? name.trim() || "test" : undefined
  const isAdhoc = useCallback(
    (r: TraceRun) => {
      const source = epochCode.current.get(Number(r.key.split(":")[0]))
      if (source === undefined) return false
      if (r.command in sources && r.command !== adhocName) return false
      return r.events.every((e) => e.fn === "truncated" || fnAt(source, e))
    },
    [sources, adhocName],
  )

  const where = useCallback(
    (e: TraceEvent, r: TraceRun) => {
      const source = isAdhoc(r) ? epochCode.current.get(Number(r.key.split(":")[0])) : sources[r.command]
      return source === undefined ? undefined : lineCol(source, e.span.start)
    },
    [isAdhoc, sources],
  )

  const describe = useCallback(
    (r: TraceRun) => {
      const file = isAdhoc(r) ? "editor" : (r.file ?? files.find((f) => commandName(f.path) === r.command)?.path)
      return file ? (
        <span className="min-w-0 truncate text-xs text-muted-foreground" data-run-file={file}>
          {file}
        </span>
      ) : null
    },
    [isAdhoc, files],
  )

  const select = useCallback(
    (e: TraceEvent, r: TraceRun) => {
      setSelected({ key: r.key, id: e.id })
      setHighlight(isAdhoc(r) && fnAt(latest.current.code, e) ? { start: e.span.start, end: e.span.end } : null)
    },
    [isAdhoc],
  )

  const triggerEvents = useMemo(() => {
    const ok = new Set(["@bydefeat/defeatscript", ...(project?.extensions ?? []).map((e) => e.name)])
    return (catalog?.events ?? [])
      .filter((e) => ok.has(e.package) && e.name !== "messageCreate" && e.name !== "interactionCreate")
      .map((e) => e.name)
      .sort()
  }, [catalog, project])

  const hint =
    type === ""
      ? `Send !${name.trim() || "test"} to run your command.`
      : type === "interactionCreate"
        ? "Run a /command, click a button in a reply, or type (clicks the Yes button)."
        : `Fire ${type} from the event menu to run your code.`

  const status = starting
    ? { tone: "bg-amber-500 animate-pulse", text: "Loading session" }
    : !installed
      ? { tone: "bg-muted-foreground/40", text: "DefeatScript not installed" }
      : !session
        ? { tone: "bg-muted-foreground/40", text: "No session" }
        : dirty
          ? { tone: "bg-amber-500", text: "Edited, reloads on the next message" }
          : session.editorErrors
            ? { tone: "bg-danger", text: "Editor code not loaded" }
            : { tone: "bg-ok", text: "Live" }

  const commandFiles = files.filter((f) => !f.path.startsWith("flows/"))
  const flowFiles = files.filter((f) => f.path.startsWith("flows/"))

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-visible">
      <section className="flex min-h-[max(85vh,560px)] min-w-0 shrink-0 flex-col border-b lg:min-h-0 lg:flex-1 lg:shrink lg:border-r lg:border-b-0">
        <div className="flex h-11 shrink-0 items-center gap-2 border-b bg-panel px-3">
          <Select
            aria-label="Trigger"
            value={type}
            onChange={setType}
            searchable
            className="w-auto max-w-56"
            options={[
              { value: "", label: "Prefix command" },
              { value: "interactionCreate", label: "Interaction or slash command" },
              ...triggerEvents.map((e) => ({ value: e, label: e, group: "Events" })),
            ]}
          />
          {(type === "" || type === "interactionCreate") && (
            <label className="flex h-7 min-w-0 items-center rounded-md border bg-background pl-2 focus-within:border-brand">
              {type === "" && <span className="text-muted-foreground">!</span>}
              <input
                aria-label={type === "" ? "Command name" : "Custom ID or command name"}
                value={name}
                onChange={(e) => setName(e.target.value.replace(/\s/g, ""))}
                placeholder={type === "" ? "test" : "any interaction"}
                className="h-full w-32 min-w-0 bg-transparent pr-2 outline-none placeholder:text-muted-foreground/70"
              />
            </label>
          )}
          <span
            className="ml-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground"
            data-status={status.text}
          >
            <span className={`size-1.5 shrink-0 rounded-full ${status.tone}`} />
            <span className="truncate">{status.text}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              void loadFiles()
              void start("Project reloaded")
            }}
            disabled={starting || !installed}
            className={`ml-auto flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs hover:bg-accent disabled:opacity-40 ${
              changed ? "bg-brand/10 text-brand" : "text-muted-foreground hover:text-foreground"
            }`}
            data-tip="Load the project's commands and flows again, with the code in the editor"
            aria-label={changed ? "Files changed, reload project" : "Reload project"}
          >
            <RefreshCw className={`size-3.5 ${starting ? "animate-spin" : ""}`} />
            <span className={changed ? undefined : "hidden xl:inline"}>
              {changed ? "Files changed, reload project" : "Reload project"}
            </span>
          </button>
        </div>

        <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 text-xs text-muted-foreground">
          <span className="text-foreground/80 tabular-nums" data-commands={session?.commands ?? 0}>
            {session ? `${session.commands} ${session.commands === 1 ? "command" : "commands"} loaded` : "Not loaded"}
          </span>
          <span
            className={`flex items-center gap-1 ${session?.editorErrors ? "text-danger line-through" : ""}`}
            data-tip={session?.editorErrors ? "Not loaded, fix the problems in the editor" : undefined}
          >
            <FileCode2 className={`size-3 ${session?.editorErrors ? "" : "text-brand"}`} />
            editor
          </span>
          {commandFiles.map((f) => (
            <span key={f.path} className="flex items-center gap-1" data-tip={f.path}>
              <FileCode2 className="size-3" />
              {f.path.replace(/^commands\//, "")}
            </span>
          ))}
          {flowFiles.map((f) => (
            <span key={f.path} className="flex items-center gap-1" data-tip={f.path}>
              <Workflow className="size-3" />
              {commandName(f.path)}
            </span>
          ))}
          {session?.warnings.map((w) => (
            <span key={w} className="flex w-full items-start gap-1 text-danger">
              <AlertCircle className="mt-px size-3 shrink-0" />
              {w}
            </span>
          ))}
        </div>

        <div className="relative min-h-0 flex-1 bg-panel">
          <CodeEditor
            value={code}
            onChange={setCode}
            errors={errors}
            highlight={highlight}
            placeholder="Write DefeatScript here, such as Hello $username!"
            className="absolute inset-0"
          />
        </div>

        <div className="flex h-7 shrink-0 items-center gap-2 border-t bg-panel px-3 text-xs">
          {checked === "missing" ? (
            <span className="text-muted-foreground">Install DefeatScript to check this code</span>
          ) : checked === "failed" ? (
            <span className="text-muted-foreground">Could not check the code</span>
          ) : errors.length ? (
            <>
              <AlertCircle className="size-3.5 shrink-0 text-danger" />
              <span className="shrink-0 font-medium text-danger tabular-nums" data-problems={errors.length}>
                {errors.length} {errors.length === 1 ? "problem" : "problems"}
              </span>
              <button
                type="button"
                onClick={() => setHighlight({ start: errors[0]?.start ?? 0, end: errors[0]?.end ?? 0 })}
                className="min-w-0 truncate text-left text-muted-foreground hover:text-foreground"
              >
                <span className="tabular-nums">
                  {errors[0]?.line}:{errors[0]?.col}
                </span>{" "}
                {errors[0]?.message}
              </button>
            </>
          ) : (
            <span className="flex items-center gap-1.5 text-muted-foreground" data-problems={0}>
              <CheckCircle2 className={`size-3.5 ${checked === "done" ? "text-ok" : "opacity-40"}`} />
              {checked === "checking" ? "Checking" : "No problems"}
            </span>
          )}
        </div>

        <div className="relative flex shrink-0 flex-col border-t bg-panel" style={{ height: panel }}>
          <button
            type="button"
            aria-label="Resize panel"
            onPointerDown={resize}
            className="absolute inset-x-0 -top-1 z-20 h-2 cursor-row-resize hover:bg-brand/20"
          />
          <div className="flex h-8 shrink-0 items-end gap-1 border-b px-2" role="tablist">
            {(["trace", "logs"] as const).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`relative flex h-8 items-center gap-1.5 px-2 text-xs ${
                  tab === t ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {t === "trace" ? "Trace" : "Logs"}
                <span className="rounded bg-accent px-1 text-[10px] text-muted-foreground tabular-nums">
                  {t === "trace" ? trace.runs.length : logs.length}
                </span>
                {tab === t && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-brand" />}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1">
            {tab === "trace" ? (
              <TraceTree
                runs={trace.runs}
                onClear={() => {
                  trace.clear()
                  setSelected(null)
                  setHighlight(null)
                }}
                onSelect={select}
                selected={selected}
                where={where}
                describe={describe}
                empty="Run a command to see each call it made, with its arguments and result."
              />
            ) : (
              <div className="flex h-full flex-col">
                <div className="flex h-9 shrink-0 items-center border-b px-2">
                  <span className="text-xs text-muted-foreground">
                    Console output of your scripts and the simulator
                  </span>
                  <button
                    type="button"
                    onClick={() => setLogs([])}
                    disabled={!logs.length}
                    className="ml-auto h-6 rounded-md px-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
                  >
                    Clear
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-auto py-1 text-[12px] leading-5">
                  {logs.length ? (
                    logs.map((l) => (
                      <div key={l.id} className="flex gap-3 px-3 hover:bg-accent/50">
                        <span className="shrink-0 text-muted-foreground/70 tabular-nums">{clock(l.at)}</span>
                        <span className="break-all whitespace-pre-wrap">{l.line}</span>
                      </div>
                    ))
                  ) : (
                    <div className="grid h-full place-items-center text-muted-foreground">
                      Nothing logged yet. Console output of your scripts shows up here.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="flex h-[70vh] min-h-0 w-full shrink-0 flex-col lg:h-auto lg:w-[min(48%,760px)] lg:min-w-[420px]">
        <Channel
          world={world}
          turns={turns}
          user={user}
          setUser={setUser}
          busy={busy || starting}
          disabled={installed ? undefined : <Install />}
          hint={hint}
          history={history}
          draft={draft}
          {...actions}
        />
      </section>
    </div>
  )
}
