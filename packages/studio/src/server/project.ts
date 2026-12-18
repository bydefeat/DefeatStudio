import { lstatSync, readFileSync, realpathSync } from "node:fs"
import { mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path"
import { compileFlow, flowFiles, nodeAt } from "../core/flow"
import type { FlowDoc, FlowError, FlowResult } from "../core/types"

export class HttpError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const DIRS = ["flows", "messages", "commands", "slash"]
const PLAYGROUND = "<playground>"
const NOT_EXTENSIONS = new Set([
  "@bydefeat/defeatscript",
  "@bydefeat/defeat.studio",
  "@bydefeat/defeat.sim",
  "@bydefeat/defeat.preview",
])
const SIM_EXTENSIONS = new Set([
  "@bydefeat/defeat.db",
  "@bydefeat/defeat.canvas",
  "@bydefeat/defeat.music",
  "@bydefeat/defeat.linked",
  "@bydefeat/defeat.minecraft",
])

interface DefeatErrorLike {
  reason: string
  span?: { start: number; end: number }
  code?: string
}

interface DS {
  Registry: new (...modules: unknown[]) => { replace(...functions: unknown[]): void }
  stdlib: unknown[]
  builtinModules: unknown[]
  parse(code: string): unknown
  check(ast: unknown, registry: unknown, code: string, options: object): DefeatErrorLike[]
  locate(code: string, offset: number): { line: number; col: number }
  DefeatError: new (...args: never[]) => DefeatErrorLike
}

export interface CodeError {
  message: string
  start: number
  end: number
  line: number
  col: number
  code?: string
}

const inside = (root: string, path: string) => path === root || path.startsWith(root + sep)
const exists = (path: string) => {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}
const real = (path: string) => {
  try {
    return realpathSync(path)
  } catch {
    return undefined
  }
}

type DocKind = { kind: "message" | "modal" } | { broken: true }
type FileInfo = { path: string; size: number; mtime: number } & Partial<{ kind: "message" | "modal"; broken: true }>

const isMessageDoc = (path: string) => path.startsWith("messages/") && path.endsWith(".message.json")

export const docKind = (content: string): DocKind => {
  try {
    const doc = JSON.parse(content)
    if (doc?.version !== 1) return { broken: true }
    if (doc.kind === "message" && doc.message && typeof doc.message === "object") return { kind: "message" }
    if (doc.kind === "modal" && Array.isArray(doc.modal?.components)) return { kind: "modal" }
  } catch {}
  return { broken: true }
}

export class Project {
  readonly root: string
  private flows: Promise<unknown> = Promise.resolve()
  private kinds = new Map<string, { mtime: number; size: number; kind: Promise<DocKind> }>()

  constructor(root: string) {
    this.root = realpathSync(root)
  }

  resolve(rel: unknown): string {
    if (typeof rel !== "string" || !rel || rel.includes("\0")) throw new HttpError(400, "Missing or invalid path")
    const norm = rel.replaceAll("\\", "/")
    if (isAbsolute(rel) || norm.startsWith("/") || /^[a-zA-Z]:/.test(norm))
      throw new HttpError(400, "Paths must be relative to the project")
    const parts = norm.split("/")
    if (parts.includes("..")) throw new HttpError(400, "Paths cannot contain ..")
    const clean = parts.filter((p) => p && p !== ".")
    if (!DIRS.includes(clean[0] ?? "")) throw new HttpError(403, `Only ${DIRS.join(", ")} can be accessed`)
    const full = join(this.root, ...clean)
    let probe = full
    while (!exists(probe)) probe = dirname(probe)
    const target = real(probe)
    if (!target || !inside(this.root, target)) throw new HttpError(403, "Path leaves the project")
    return full
  }

  rel(full: string) {
    return relative(this.root, full).split(sep).join("/")
  }

  async list(dir?: string) {
    const out: FileInfo[] = []
    const seen = new Set<string>()
    const walk = async (full: string) => {
      const dir = await realpath(full).catch(() => undefined)
      if (!dir || seen.has(dir)) return
      seen.add(dir)
      const entries = await readdir(full, { withFileTypes: true }).catch(() => [])
      for (const e of entries) {
        if (e.name === "node_modules" || e.name === ".git") continue
        const path = join(full, e.name)
        const real = await stat(path)
          .then(() => realpathSync(path))
          .catch(() => undefined)
        if (!real || !inside(this.root, real)) continue
        const s = await stat(path)
        if (s.isDirectory()) await walk(path)
        else out.push({ path: this.rel(path), size: s.size, mtime: s.mtimeMs })
      }
    }
    for (const d of dir ? [dir] : DIRS) await walk(this.resolve(d))
    await Promise.all(out.filter((f) => isMessageDoc(f.path)).map(async (f) => Object.assign(f, await this.kindOf(f))))
    return out.sort((a, b) => a.path.localeCompare(b.path))
  }

  private kindOf(f: FileInfo) {
    const hit = this.kinds.get(f.path)
    if (hit && hit.mtime === f.mtime && hit.size === f.size) return hit.kind
    const kind = readFile(join(this.root, f.path), "utf8").then(docKind, (): DocKind => ({ broken: true }))
    this.kinds.set(f.path, { mtime: f.mtime, size: f.size, kind })
    return kind
  }

  forget(path: string) {
    this.kinds.delete(path)
  }

  async read(rel: unknown) {
    const full = this.resolve(rel)
    const s = await stat(full).catch(() => undefined)
    if (!s?.isFile()) throw new HttpError(404, "File not found")
    return readFile(full, "utf8")
  }

  async write(rel: unknown, content: unknown, create = false) {
    if (typeof content !== "string") throw new HttpError(400, "content must be a string")
    const full = this.resolve(rel)
    await mkdir(dirname(full), { recursive: true })
    this.resolve(rel)
    await writeFile(full, content, create ? { flag: "wx" } : undefined).catch((e: NodeJS.ErrnoException) => {
      throw e.code === "EEXIST" ? new HttpError(409, "A file with this name already exists") : e
    })
    return this.rel(full)
  }

  async move(from: unknown, to: unknown) {
    const src = this.resolve(from)
    const dst = this.resolve(to)
    const s = await stat(src).catch(() => undefined)
    if (!s?.isFile()) throw new HttpError(404, "File not found")
    const d = await stat(dst).catch(() => undefined)
    if (d && (d.ino !== s.ino || d.dev !== s.dev)) throw new HttpError(409, "A file with this name already exists")
    await mkdir(dirname(dst), { recursive: true })
    this.resolve(to)
    await rename(src, dst)
    return this.rel(dst)
  }

  async search(query: unknown, limit = 100) {
    if (typeof query !== "string" || !query.trim()) throw new HttpError(400, "q must be a non-empty string")
    const needle = query.toLowerCase()
    const results: { path: string; line: number; col: number; text: string }[] = []
    for (const f of await this.list()) {
      if (f.size > 1_000_000 || !/\.(ds|m?js|ts|json)$/.test(f.path)) continue
      const lines = (await readFile(join(this.root, f.path), "utf8").catch(() => "")).split("\n")
      for (let i = 0; i < lines.length; i++) {
        const line = (lines[i] as string).replace(/\r$/, "")
        const at = line.toLowerCase().indexOf(needle)
        if (at === -1) continue
        if (results.length === limit) return { results, truncated: true }
        const from = Math.max(0, at - 50)
        results.push({
          path: f.path,
          line: i + 1,
          col: at + 1,
          text: `${from ? "…" : ""}${line.slice(from, from + 200).trim()}`,
        })
      }
    }
    return { results, truncated: false }
  }

  async remove(rel: unknown) {
    const full = this.resolve(rel)
    const s = await stat(full).catch(() => undefined)
    if (!s) return false
    if (s.isDirectory()) throw new HttpError(400, "Cannot delete a folder")
    await rm(full)
    return true
  }

  packageJson(): { name?: unknown; dependencies?: Record<string, string>; devDependencies?: Record<string, string> } {
    try {
      return JSON.parse(readFileSync(join(this.root, "package.json"), "utf8"))
    } catch {
      return {}
    }
  }

  installed(name: string): string | undefined {
    try {
      return JSON.parse(readFileSync(join(this.root, "node_modules", name, "package.json"), "utf8")).version
    } catch {
      return undefined
    }
  }

  extensions() {
    const pkg = this.packageJson()
    const deps = { ...pkg.devDependencies, ...pkg.dependencies } as Record<string, string>
    return Object.keys(deps)
      .filter((n) => n.startsWith("@bydefeat/") && !NOT_EXTENSIONS.has(n))
      .sort()
      .map((name) => ({ name, version: this.installed(name) ?? (deps[name] as string) }))
  }

  info(studio: string) {
    const pkg = this.packageJson()
    return {
      root: this.root,
      name: typeof pkg.name === "string" ? pkg.name : basename(this.root),
      defeatscript: this.installed("@bydefeat/defeatscript") ?? null,
      extensions: this.extensions(),
      studio,
    }
  }

  private require() {
    return createRequire(join(this.root, "package.json"))
  }

  defeatscript(): DS {
    try {
      return this.require()("@bydefeat/defeatscript")
    } catch {
      throw new HttpError(409, "DefeatScript is not installed in this project, run npm i @bydefeat/defeatscript")
    }
  }

  registry(ds: DS) {
    const reg = new ds.Registry(...ds.stdlib, ...ds.builtinModules)
    for (const { name } of this.extensions()) {
      try {
        const mod = this.require()(name) as { definitions?: () => { functions?: unknown[] } }
        if (typeof mod.definitions === "function") reg.replace(...(mod.definitions().functions ?? []))
      } catch {}
    }
    return reg
  }

  check(code: unknown, options: { allowUnsafe?: boolean; sandbox?: boolean } = {}): CodeError[] {
    if (typeof code !== "string") throw new HttpError(400, "code must be a string")
    const ds = this.defeatscript()
    const errors: DefeatErrorLike[] = []
    try {
      errors.push(...ds.check(ds.parse(code), this.registry(ds), code, options))
    } catch (e) {
      if (!(e instanceof ds.DefeatError)) throw e
      errors.push(e)
    }
    return errors.map((err) => {
      const span = err.span ?? { start: 0, end: 0 }
      const at = ds.locate(code, span.start)
      return { message: err.reason, start: span.start, end: span.end, ...at, ...(err.code ? { code: err.code } : {}) }
    })
  }

  compileFlow(flow: unknown): FlowResult & { checked: boolean } {
    if (!flow || typeof flow !== "object" || !Array.isArray((flow as FlowDoc).nodes))
      throw new HttpError(400, "flow must be a flow document")
    const result = compileFlow(flow as FlowDoc)
    let checked = false
    try {
      const errors: FlowError[] = this.check(result.code).map((e) => {
        const nodeId = nodeAt(result.map, e.start)
        const span = { start: e.start, end: e.end }
        return nodeId ? { nodeId, message: e.message, span } : { message: e.message, span }
      })
      result.errors.push(...errors)
      checked = true
    } catch (e) {
      if (!(e instanceof HttpError)) throw e
    }
    return { ...result, checked }
  }

  private serial<T>(task: () => Promise<T>): Promise<T> {
    const run = this.flows.then(task, task)
    this.flows = run.catch(() => {})
    return run
  }

  saveFlow(flow: unknown) {
    return this.serial(() => this.writeFlow(flow))
  }

  private async writeFlow(flow: unknown) {
    const result = this.compileFlow(flow)
    const name = (flow as FlowDoc).name
    if (typeof name !== "string" || !/^[\w-]{1,64}$/.test(name))
      throw new HttpError(400, "Flow names are 1-64 letters, digits, - or _")
    const saved = [await this.write(`flows/${name}.flow.json`, `${JSON.stringify(flow, null, 2)}\n`)]
    const removed: string[] = []
    if (!result.errors.length && result.file) {
      saved.push(await this.write(result.file.path, result.file.content))
      for (const other of flowFiles(name))
        if (other !== result.file.path && (await this.remove(other))) removed.push(other)
    }
    return { ...result, saved, removed }
  }

  deleteFlow(name: unknown) {
    if (typeof name !== "string" || !/^[\w-]{1,64}$/.test(name)) throw new HttpError(400, "Invalid flow name")
    return this.serial(async () => {
      const removed: string[] = []
      for (const path of [`flows/${name}.flow.json`, ...flowFiles(name)])
        if (await this.remove(path)) removed.push(path)
      return { removed }
    })
  }

  async simCommands(adhoc?: { code: string; name?: string; type?: string }) {
    const commands: Record<string, unknown>[] = []
    const applicationCommands: Record<string, unknown>[] = []
    const warnings: string[] = []
    const files = await this.list().catch(() => [])
    const flowOutputs = new Set<string>()
    for (const f of files.filter((f) => f.path.startsWith("flows/") && f.path.endsWith(".flow.json"))) {
      try {
        const flow = JSON.parse(await this.read(f.path)) as FlowDoc
        const r = this.compileFlow(flow)
        if (r.errors.length) {
          warnings.push(`${f.path}: ${r.errors[0]?.message} (fix the flow to run it)`)
          continue
        }
        if (!r.file) continue
        flowOutputs.add(r.file.path)
        const value = JSON.parse(r.file.content.replace(/^export default /, ""))
        if (r.file.path.startsWith("slash/")) applicationCommands.push({ ...value, path: f.path })
        else commands.push({ ...value, path: f.path })
      } catch (e) {
        warnings.push(`${f.path}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    for (const f of files) {
      if (flowOutputs.has(f.path) || f.path.includes("/flows/")) continue
      const top = f.path.split("/")[0]
      if (top !== "commands" && top !== "slash") continue
      try {
        if (top === "commands" && f.path.endsWith(".ds")) {
          commands.push({ name: basename(f.path, ".ds"), code: (await this.read(f.path)).trimEnd(), path: f.path })
          continue
        }
        if (!/\.(m?js|ts)$/.test(f.path) || f.path.endsWith(".d.ts")) continue
        ;(top === "slash" ? applicationCommands : commands).push({ import: f.path })
      } catch (e) {
        warnings.push(`${f.path}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    if (typeof adhoc?.code === "string") {
      const name = adhoc.name ?? (adhoc.type ? undefined : "test")
      commands.push({
        ...(name ? { name } : {}),
        ...(adhoc.type ? { type: adhoc.type } : {}),
        code: adhoc.code,
        path: PLAYGROUND,
      })
    }
    const extensions = this.extensions()
      .map((e) => e.name)
      .filter((n) => SIM_EXTENSIONS.has(n))
    return { commands, applicationCommands, extensions, warnings }
  }
}
