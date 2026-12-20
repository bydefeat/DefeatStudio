import type { Reply, World } from "@bydefeat/defeat.preview"
import type { Catalog, FlowDoc, FlowError, FlowResult } from "@bydefeat/defeat.studio/core"

export class ApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
  const res = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new ApiError(data.error ?? res.statusText, res.status)
  return data
}

export interface Project {
  root: string
  name: string
  defeatscript: string | null
  extensions: { name: string; version: string }[]
  studio: string
}

export interface FileInfo {
  path: string
  size: number
  mtime: number
  kind?: "message" | "modal"
  broken?: true
}

export interface CheckError {
  message: string
  start: number
  end: number
  line: number
  col: number
  code?: string
}

export interface SearchHit {
  path: string
  line: number
  col: number
  text: string
}

export type SearchResults = { results: SearchHit[]; truncated: boolean }

export type ServerFlowError = FlowError & { span?: { start: number; end: number } }
export type CompiledFlow = Omit<FlowResult, "errors"> & { errors: ServerFlowError[]; checked: boolean }
export type SavedFlow = CompiledFlow & { saved: string[]; removed: string[] }
export type SimStart = { world: World; commands: number; warnings: string[]; editorErrors: number }
export type SimReplies = { replies: Reply[] }
export type LogLine = { stream: "stdout" | "stderr"; line: string }

const q = (path: string) => encodeURIComponent(path)

export const api = {
  project: () => call<Project>("GET", "/api/project"),
  catalog: () => call<Catalog>("GET", "/api/catalog"),
  files: (dir?: string) =>
    call<{ files: FileInfo[] }>("GET", `/api/files${dir ? `?dir=${q(dir)}` : ""}`).then((r) => r.files),
  read: (path: string) =>
    call<{ path: string; content: string }>("GET", `/api/file?path=${q(path)}`).then((r) => r.content),
  write: (path: string, content: string) => call<{ path: string }>("PUT", "/api/file", { path, content }),
  create: (path: string, content: string) =>
    call<{ path: string }>("PUT", "/api/file", { path, content, create: true }),
  move: (from: string, to: string) => call<{ path: string }>("POST", "/api/file/move", { from, to }),
  search: (query: string) => call<SearchResults>("GET", `/api/search?q=${q(query)}`),
  remove: (path: string) => call<{ deleted: boolean }>("DELETE", `/api/file?path=${q(path)}`),
  check: (code: string, allowUnsafe?: boolean) =>
    call<{ errors: CheckError[] }>("POST", "/api/check", { code, allowUnsafe }).then((r) => r.errors),
  compileFlow: (flow: FlowDoc) => call<CompiledFlow>("POST", "/api/flow/compile", { flow }),
  saveFlow: (flow: FlowDoc) => call<SavedFlow>("PUT", "/api/flow", { flow }),
  deleteFlow: (name: string) => call<{ removed: string[] }>("DELETE", `/api/flow?name=${q(name)}`),
  sim: {
    start: (body: { code?: string; name?: string; type?: string } = {}) =>
      call<SimStart>("POST", "/api/sim/start", body),
    say: (text: string, user?: string) => call<SimReplies>("POST", "/api/sim/say", { text, user }),
    click: (target: string, user?: string) => call<SimReplies>("POST", "/api/sim/click", { target, user }),
    pick: (customId: string, values: string[], user?: string) =>
      call<SimReplies>("POST", "/api/sim/pick", { customId, values, user }),
    submit: (values: Record<string, unknown>, customId?: string, user?: string) =>
      call<SimReplies>("POST", "/api/sim/submit", { values, customId, user }),
    slash: (input: string, user?: string) => call<SimReplies>("POST", "/api/sim/slash", { input, user }),
    event: (name: string, data?: unknown) => call<SimReplies>("POST", "/api/sim/event", { name, data }),
    reset: () => call<SimReplies>("POST", "/api/sim/reset", {}),
    stop: () => call<object>("POST", "/api/sim/stop", {}),
  },
  bot: {
    status: () => call<{ running: boolean; startedAt?: number; logs: LogLine[] }>("GET", "/api/bot"),
    start: () => call<{ running: boolean }>("POST", "/api/bot/start", {}),
    stop: () => call<{ running: boolean }>("POST", "/api/bot/stop", {}),
  },
}
