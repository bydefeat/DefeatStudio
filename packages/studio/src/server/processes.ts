import { type ChildProcess, fork, spawn, spawnSync } from "node:child_process"
import { type FSWatcher, watch } from "node:fs"
import { open, stat } from "node:fs/promises"
import { createRequire } from "node:module"
import { join, sep } from "node:path"
import { createInterface } from "node:readline"
import type { Readable } from "node:stream"

export type Push = (message: Record<string, unknown>) => void

const lines = (stream: Readable | null, each: (line: string) => void) => {
  if (stream) createInterface({ input: stream }).on("line", each)
}

const killTree = (child: ChildProcess) => {
  if (child.pid === undefined || child.exitCode !== null) return
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" })
  else
    try {
      process.kill(-child.pid, "SIGTERM")
    } catch {
      child.kill("SIGTERM")
    }
}

const exited = (child: ChildProcess, ms: number) =>
  new Promise<void>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve()
    const timer = setTimeout(resolve, ms)
    child.once("exit", () => {
      clearTimeout(timer)
      resolve()
    })
  })

export class Bot {
  child?: ChildProcess
  startedAt?: number
  logs: { stream: string; line: string }[] = []
  private stopping?: ChildProcess
  private readonly root: string
  private readonly push: Push

  constructor(root: string, push: Push) {
    this.root = root
    this.push = push
  }

  get running() {
    return !!this.child
  }

  private log(stream: string, line: string) {
    this.logs.push({ stream, line })
    if (this.logs.length > 1000) this.logs.splice(0, this.logs.length - 1000)
    this.push({ type: "log", stream, line })
  }

  start() {
    if (this.child) return
    const child = spawn("npm start", {
      cwd: this.root,
      shell: true,
      detached: process.platform !== "win32",
      env: { ...process.env, DEFEAT_TRACE: "*" },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    })
    this.child = child
    this.startedAt = Date.now()
    this.logs = []
    lines(child.stdout, (l) => this.log("stdout", l))
    lines(child.stderr, (l) => this.log("stderr", l))
    child.on("error", (e) => this.log("stderr", e.message))
    child.on("exit", (code) => {
      if (this.child === child) this.stopped(child, code)
    })
    this.push({ type: "bot", running: true, startedAt: this.startedAt })
  }

  private stopped(child: ChildProcess, code: number | null) {
    const stopped = this.stopping === child
    this.child = undefined
    this.startedAt = undefined
    this.stopping = undefined
    this.push({ type: "bot", running: false, code: stopped ? null : code, ...(stopped ? { stopped } : {}) })
  }

  async stop() {
    const child = this.child
    if (!child) return
    this.stopping = child
    killTree(child)
    await exited(child, 5000)
    if (this.child === child) this.stopped(child, null)
  }

  kill() {
    if (this.child) killTree(this.child)
  }
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }

export class SimWorker {
  child?: ChildProcess
  ready = false
  private seq = 0
  private readonly pending = new Map<number, Pending>()
  private readonly root: string
  private readonly push: Push

  constructor(root: string, push: Push) {
    this.root = root
    this.push = push
  }

  private spawn() {
    const worker = createRequire(import.meta.url).resolve("@bydefeat/defeat.sim/worker")
    const child = fork(worker, [], { cwd: this.root, stdio: ["ignore", "pipe", "pipe", "ipc"] })
    this.child = child
    lines(child.stdout, (line) => this.push({ type: "sim-log", line }))
    lines(child.stderr, (line) => this.push({ type: "sim-log", line }))
    child.on("message", (m: { id?: number; result?: unknown; error?: string; event?: string; data?: unknown }) => {
      if (m.event === "trace") return this.push({ type: "sim-trace", event: m.data })
      if (m.event === "log") return this.push({ type: "sim-log", line: m.data })
      const p = m.id === undefined ? undefined : this.pending.get(m.id)
      if (!p) return
      this.pending.delete(m.id as number)
      clearTimeout(p.timer)
      if (m.error !== undefined) p.reject(new Error(m.error))
      else p.resolve(m.result)
    })
    child.on("exit", () => {
      if (this.child === child) {
        this.child = undefined
        this.ready = false
      }
      for (const [id, p] of this.pending) {
        clearTimeout(p.timer)
        p.reject(new Error("The simulator stopped"))
        this.pending.delete(id)
      }
    })
    return child
  }

  call(method: string, params: unknown = {}, ms = 60000): Promise<unknown> {
    const child = this.child ?? this.spawn()
    const id = ++this.seq
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`The simulator did not answer ${method} in time`))
      }, ms)
      this.pending.set(id, { resolve, reject, timer })
      child.send({ id, method, params })
    })
  }

  async start(params: unknown) {
    this.ready = false
    const result = await this.call("start", params)
    this.ready = true
    return result
  }

  async stop() {
    this.ready = false
    const child = this.child
    if (!child) return
    await this.call("stop", {}, 5000).catch(() => {})
    await exited(child, 2000)
    child.kill()
  }

  kill() {
    this.child?.kill()
  }
}

const TRACE = ".defeat/trace.jsonl"
const WATCHED = ["flows", "messages", "commands", "slash", ".defeat"]

export function watchProject(root: string, push: Push): () => void {
  let offset = 0
  let ino: number | undefined
  let reading = false
  let again = false
  let rest = ""
  const trace = join(root, TRACE)
  stat(trace).then(
    (s) => {
      offset = s.size
      ino = s.ino
    },
    () => {},
  )
  const readTrace = async () => {
    if (reading) {
      again = true
      return
    }
    reading = true
    try {
      const s = await stat(trace).catch(() => undefined)
      if (!s || s.size < offset || s.ino !== ino) {
        ino = s?.ino
        offset = 0
        rest = ""
      }
      if (s && s.size > offset) {
        const fh = await open(trace, "r")
        try {
          const buf = Buffer.alloc(s.size - offset)
          await fh.read(buf, 0, buf.length, offset)
          offset = s.size
          const text = rest + buf.toString("utf8")
          const parts = text.split("\n")
          rest = parts.pop() ?? ""
          for (const line of parts) {
            if (!line.trim()) continue
            try {
              push({ type: "trace", event: JSON.parse(line) })
            } catch {}
          }
        } finally {
          await fh.close()
        }
      }
    } finally {
      reading = false
      if (again) {
        again = false
        void readTrace()
      }
    }
  }

  let traceTimer: ReturnType<typeof setTimeout> | undefined
  const traceSoon = () => {
    clearTimeout(traceTimer)
    traceTimer = setTimeout(readTrace, 30)
  }

  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const changed = (path: string) => {
    clearTimeout(timers.get(path))
    timers.set(
      path,
      setTimeout(() => {
        timers.delete(path)
        stat(join(root, path)).then(
          (s) => s.isFile() && push({ type: "file", path, kind: "change" }),
          () => push({ type: "file", path, kind: "delete" }),
        )
      }, 30),
    )
  }

  const onPath = (path: string) => {
    const parts = path.split("/")
    if (parts.includes("node_modules")) return
    if (path === TRACE) return traceSoon()
    if (parts[0] === ".defeat") return
    changed(path)
  }

  const watchers = new Map<string, FSWatcher>()
  const attach = (dir: string) => {
    watchers.get(dir)?.close()
    watchers.delete(dir)
    try {
      const w = watch(join(root, dir), { recursive: true }, (_event, filename) => {
        if (filename) onPath(`${dir}/${filename.toString().split(sep).join("/")}`)
      })
      w.on("error", () => {
        w.close()
        if (watchers.get(dir) === w) watchers.delete(dir)
      })
      watchers.set(dir, w)
    } catch {}
  }
  for (const dir of WATCHED) attach(dir)
  let top: FSWatcher | undefined
  try {
    top = watch(root, (event, filename) => {
      const name = filename?.toString()
      if (name && WATCHED.includes(name) && (event === "rename" || !watchers.has(name))) {
        attach(name)
        if (name === ".defeat") traceSoon()
      }
    })
    top.on("error", () => {})
  } catch {}
  return () => {
    top?.close()
    for (const w of watchers.values()) w.close()
    for (const t of timers.values()) clearTimeout(t)
    clearTimeout(traceTimer)
  }
}
