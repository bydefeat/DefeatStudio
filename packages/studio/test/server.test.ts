import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { request } from "node:http"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { WebSocket } from "ws"
import type { FlowDoc } from "../src/core/types"
import { type Studio, startStudio } from "../src/server/index"

let studio: Studio
let root: string
let outside: string
let cookie: string
let origin: string

type Res = { status: number; headers: Record<string, string | string[] | undefined>; body: string }
type Options = { method?: string; headers?: Record<string, string>; body?: unknown }

const send = (path: string, o: Options = {}) =>
  new Promise<Res>((resolve, reject) => {
    const data = o.body === undefined ? undefined : JSON.stringify(o.body)
    const req = request(
      {
        host: "127.0.0.1",
        port: studio.port,
        path,
        method: o.method ?? "GET",
        headers: {
          host: `127.0.0.1:${studio.port}`,
          ...(data ? { "content-type": "application/json" } : {}),
          ...o.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on("data", (c) => chunks.push(c))
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString() }),
        )
      },
    )
    req.on("error", reject)
    req.end(data)
  })

const authed = (path: string, o: Options = {}) =>
  send(path, { ...o, headers: { cookie, ...(o.method && o.method !== "GET" ? { origin } : {}), ...o.headers } })

const api = async (path: string, o: Options = {}) => {
  const r = await authed(path, o)
  return { status: r.status, json: JSON.parse(r.body) }
}

const socket = (headers: Record<string, string>) => new WebSocket(`ws://127.0.0.1:${studio.port}/ws`, { headers })

type Msg = {
  type: string
  stream?: string
  path?: string
  kind?: string
  line?: string
  running?: boolean
  startedAt?: number
  code?: number | null
  stopped?: boolean
  event?: { id?: number; run?: string; command?: string; file?: string }
}

const nextMessage = (ws: WebSocket, match: (m: Msg) => boolean, ms = 5000) =>
  new Promise<Msg>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no message matching ${match}`)), ms)
    ws.on("message", (raw) => {
      const m = JSON.parse(raw.toString()) as Msg
      if (match(m)) {
        clearTimeout(timer)
        resolve(m)
      }
    })
  })

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "studio-test-"))
  outside = mkdtempSync(join(tmpdir(), "studio-outside-"))
  writeFileSync(join(outside, "secret.txt"), "secret")
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "my-bot",
      scripts: { start: `node -e "console.log('bot up');setInterval(()=>{},1000)"` },
      dependencies: { "@bydefeat/defeatscript": "^1.4.0" },
    }),
  )
  for (const d of ["flows", "messages", "commands", ".defeat"]) mkdirSync(join(root, d))
  writeFileSync(join(root, "commands", "ping.ds"), "Pong!")
  writeFileSync(join(root, "commands", "js.mjs"), 'export default { name: "js", code: "From JS" }\n')
  symlinkSync(outside, join(root, "flows", "escape"), "junction")
  const ds = realpathSync(dirname(createRequire(import.meta.url).resolve("@bydefeat/defeatscript")))
  mkdirSync(join(root, "node_modules", "@bydefeat"), { recursive: true })
  symlinkSync(dirname(ds), join(root, "node_modules", "@bydefeat", "defeatscript"), "junction")
  studio = await startStudio({ root, port: 0, open: false })
  origin = `http://127.0.0.1:${studio.port}`
})

afterAll(async () => {
  await studio.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  rmSync(outside, { recursive: true, force: true })
})

describe("security", () => {
  test("token exchange sets a strict HttpOnly cookie and strips the query", async () => {
    expect((await send("/?t=nope")).status).toBe(401)
    const r = await send(`/flows?x=1&t=${studio.token}`)
    expect(r.status).toBe(302)
    expect(r.headers.location).toBe("/flows?x=1")
    const set = String(r.headers["set-cookie"])
    expect(set).toContain("HttpOnly")
    expect(set).toContain("SameSite=Strict")
    cookie = set.split(";")[0] as string
  })

  test("requests without the cookie are rejected", async () => {
    expect((await send("/api/project")).status).toBe(401)
    expect((await send("/")).status).toBe(401)
    expect((await send("/api/project", { headers: { cookie: `defeat_studio_${studio.port}=wrong` } })).status).toBe(401)
  })

  test("unknown Host headers are rejected", async () => {
    expect((await authed("/api/project", { headers: { host: `evil.example:${studio.port}` } })).status).toBe(403)
    expect((await authed("/api/project", { headers: { host: "127.0.0.1:1" } })).status).toBe(403)
    expect((await send(`/?t=${studio.token}`, { headers: { host: `evil.example:${studio.port}` } })).status).toBe(403)
    expect((await authed("/api/project", { headers: { host: `defeat-studio.localhost:${studio.port}` } })).status).toBe(
      200,
    )
    expect((await authed("/api/project", { headers: { host: `localhost:${studio.port}` } })).status).toBe(200)
  })

  test("mutating requests need a matching Origin", async () => {
    const body = { path: "messages/x.message.json", content: "{}" }
    expect((await send("/api/file", { method: "PUT", body, headers: { cookie } })).status).toBe(403)
    expect(
      (await send("/api/file", { method: "PUT", body, headers: { cookie, origin: "http://evil.example" } })).status,
    ).toBe(403)
    const otherPort = `http://localhost:${studio.port + 1}`
    expect((await send("/api/file", { method: "PUT", body, headers: { cookie, origin: otherPort } })).status).toBe(403)
    expect((await authed("/api/file", { method: "PUT", body })).status).toBe(200)
    expect((await send("/api/bot/start", { method: "POST", headers: { cookie } })).status).toBe(403)
  })

  test("paths cannot leave the project folders", async () => {
    const status = async (p: string) => (await authed(`/api/file?path=${encodeURIComponent(p)}`)).status
    expect(await status("../package.json")).toBe(400)
    expect(await status("flows/../../package.json")).toBe(400)
    expect(await status("flows\\..\\..\\package.json")).toBe(400)
    expect(await status(join(root, "flows", "a.flow.json"))).toBe(400)
    expect(await status("/etc/passwd")).toBe(400)
    expect(await status("C:/Windows/win.ini")).toBe(400)
    expect(await status("")).toBe(400)
    expect(await status("package.json")).toBe(403)
    expect(await status("node_modules/x")).toBe(403)
    expect(await status("flows/escape/secret.txt")).toBe(403)
    const write = await authed("/api/file", { method: "PUT", body: { path: "flows/escape/new.txt", content: "x" } })
    expect(write.status).toBe(403)
    expect((await authed(`/api/file?path=${encodeURIComponent("../x")}`, { method: "DELETE" })).status).toBe(400)
  })

  test("a dangling junction cannot create folders outside the project", async () => {
    symlinkSync(join(outside, "made"), join(root, "flows", "dangling"), "junction")
    try {
      const write = await authed("/api/file", {
        method: "PUT",
        body: { path: "flows/dangling/new.json", content: "x" },
      })
      expect(write.status).toBe(403)
      expect(existsSync(join(outside, "made"))).toBe(false)
    } finally {
      rmSync(join(root, "flows", "dangling"))
    }
  })

  test("request bodies over 5 MB get a 413 answer", async () => {
    const r = await authed("/api/file", {
      method: "PUT",
      body: { path: "messages/big.json", content: "x".repeat(6 * 1024 * 1024) },
    })
    expect(r.status).toBe(413)
    expect(JSON.parse(r.body)).toEqual({ error: "Request body is too large" })
    expect(existsSync(join(root, "messages", "big.json"))).toBe(false)
  })

  test("WebSocket needs the cookie and a matching Origin", async () => {
    const refused = (headers: Record<string, string>) =>
      new Promise<number>((resolve) => {
        const ws = socket(headers)
        ws.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0))
        ws.on("open", () => {
          ws.close()
          resolve(101)
        })
        ws.on("error", () => {})
      })
    expect(await refused({ origin })).toBe(401)
    expect(await refused({ cookie, origin: "http://evil.example" })).toBe(403)
    expect(await refused({ cookie })).toBe(403)
    expect(await refused({ cookie, origin })).toBe(101)
  })
})

describe("API", () => {
  test("project info", async () => {
    const { json } = await api("/api/project")
    expect(json.name).toBe("my-bot")
    expect(json.defeatscript).toMatch(/^\d+\.\d+\.\d+/)
    expect(json.extensions).toEqual([])
    expect(json.root).toBe(realpathSync(root))
    expect(json.studio).toBe(createRequire(import.meta.url)("../package.json").version)
  })

  test("catalog", async () => {
    const { json } = await api("/api/catalog")
    expect(json.functions.length).toBeGreaterThan(1000)
    expect(json.events.some((e: { name: string }) => e.name === "guildMemberAdd")).toBe(true)
  })

  test("file read, write, list and delete", async () => {
    const content = JSON.stringify({ version: 1, kind: "message", name: "hello", message: { content: "Hi" } })
    const path = "messages/hello.message.json"
    expect((await api("/api/file", { method: "PUT", body: { path, content } })).json).toEqual({ path })
    expect((await api(`/api/file?path=${path}`)).json.content).toBe(content)
    const files = (await api("/api/files")).json.files.map((f: { path: string }) => f.path)
    expect(files).toContain(path)
    expect(files).toContain("commands/ping.ds")
    expect(files.some((f: string) => f.includes("secret"))).toBe(false)
    const commands = (await api("/api/files?dir=commands")).json.files.map((f: { path: string }) => f.path)
    expect(commands).toEqual(["commands/js.mjs", "commands/ping.ds"])
    expect((await api(`/api/file?path=${path}`, { method: "DELETE" })).json).toEqual({ deleted: true })
    expect((await api(`/api/file?path=${path}`)).status).toBe(404)
    expect((await api("/api/file", { method: "PUT", body: { path: "slash/new/deep.js", content: "x" } })).status).toBe(
      200,
    )
    expect((await api("/api/file?path=slash/new/deep.js", { method: "DELETE" })).json).toEqual({ deleted: true })
    expect((await api("/api/file?path=slash/new", { method: "DELETE" })).status).toBe(400)
    expect((await api("/api/file", { method: "PUT", body: { path: "messages/a.json", content: 5 } })).status).toBe(400)
  })

  test("the file list carries each message file's kind and follows rewrites", async () => {
    const put = (path: string, content: unknown) =>
      api("/api/file", { method: "PUT", body: { path, content: JSON.stringify(content) } })
    const kinds = async () =>
      Object.fromEntries(
        (await api("/api/files?dir=messages")).json.files.map((f: { path: string; kind?: string; broken?: true }) => [
          f.path,
          f.kind ?? (f.broken ? "broken" : "none"),
        ]),
      )
    await put("messages/k1.message.json", { version: 1, kind: "message", message: { content: "a" } })
    await put("messages/k2.message.json", { version: 1, kind: "modal", modal: { title: "t", components: [] } })
    await put("messages/k3.message.json", { version: 1, kind: "message" })
    await put("messages/k4.json", { version: 1, kind: "message", message: {} })
    expect(await kinds()).toMatchObject({
      "messages/k1.message.json": "message",
      "messages/k2.message.json": "modal",
      "messages/k3.message.json": "broken",
      "messages/k4.json": "none",
    })
    await put("messages/k1.message.json", { version: 1, kind: "modal", modal: { components: [] } })
    await put("messages/k3.message.json", { version: 1, kind: "message", message: { content: "fixed" } })
    expect(await kinds()).toMatchObject({ "messages/k1.message.json": "modal", "messages/k3.message.json": "message" })
    for (const n of ["k1.message", "k2.message", "k3.message", "k4"])
      await api(`/api/file?path=messages/${n}.json`, { method: "DELETE" })
  })

  test("create refuses to overwrite, move renames inside the project", async () => {
    const put = (path: string, content: string, create?: boolean) =>
      api("/api/file", { method: "PUT", body: { path, content, create } })
    const move = (from: string, to: string) => api("/api/file/move", { method: "POST", body: { from, to } })
    expect((await put("commands/a.ds", "A", true)).status).toBe(200)
    expect((await put("commands/a.ds", "again", true)).status).toBe(409)
    expect(readFileSync(join(root, "commands", "a.ds"), "utf8")).toBe("A")
    expect((await move("commands/a.ds", "commands/ping.ds")).status).toBe(409)
    expect((await move("commands/nope.ds", "commands/b.ds")).status).toBe(404)
    expect((await move("commands/a.ds", "../outside.ds")).status).toBe(400)
    expect((await move("commands/a.ds", "messages/../../x.ds")).status).toBe(400)
    expect((await move("commands/a.ds", "slash/sub/b.ds")).json).toEqual({ path: "slash/sub/b.ds" })
    expect(existsSync(join(root, "commands", "a.ds"))).toBe(false)
    expect((await move("slash/sub/b.ds", "slash/sub/B.ds")).json).toEqual({ path: "slash/sub/B.ds" })
    expect((await api("/api/file?path=slash/sub/B.ds")).json.content).toBe("A")
    await api("/api/file?path=slash/sub/B.ds", { method: "DELETE" })
  })

  test("search finds lines across project files, capped and case-insensitive", async () => {
    writeFileSync(join(root, "commands", "find.ds"), "first line\r\n  $title[Needle here]\nnothing")
    try {
      const { json } = await api("/api/search?q=NEEDLE")
      expect(json.truncated).toBe(false)
      expect(json.results).toEqual([{ path: "commands/find.ds", line: 2, col: 10, text: "$title[Needle here]" }])
      expect((await api("/api/search?q=pong")).json.results[0]).toMatchObject({ path: "commands/ping.ds", line: 1 })
      expect((await api("/api/search?q=")).status).toBe(400)
      writeFileSync(join(root, "commands", "many.ds"), "hit\n".repeat(150))
      const many = (await api("/api/search?q=hit")).json
      expect(many.results).toHaveLength(100)
      expect(many.truncated).toBe(true)
      expect((await api("/api/search?q=secret")).json.results).toEqual([])
    } finally {
      rmSync(join(root, "commands", "find.ds"))
      rmSync(join(root, "commands", "many.ds"), { force: true })
    }
  })

  test("a junction loop inside the project is listed once", async () => {
    symlinkSync(join(root, "commands"), join(root, "commands", "self"), "junction")
    try {
      const files = (await api("/api/files?dir=commands")).json.files.map((f: { path: string }) => f.path)
      expect(files).toEqual(["commands/js.mjs", "commands/ping.ds"])
    } finally {
      rmSync(join(root, "commands", "self"))
    }
  })

  test("concurrent saves of one flow leave only the file of the saved trigger", async () => {
    const at = { x: 0, y: 0 }
    const base = {
      version: 1,
      name: "race",
      nodes: [
        { id: "t", type: "trigger", position: at },
        { id: "a", type: "code", position: at, data: { code: "Hi" } },
      ],
      edges: [{ from: "t", port: "next", to: "a" }],
    }
    const prefix = { ...base, trigger: { kind: "prefix", name: "race" } }
    const slash = { ...base, trigger: { kind: "slash", name: "race", description: "Race" } }
    for (let i = 0; i < 10; i++) {
      await Promise.all([
        api("/api/flow", { method: "PUT", body: { flow: prefix } }),
        api("/api/flow", { method: "PUT", body: { flow: slash } }),
      ])
      const kind = JSON.parse(readFileSync(join(root, "flows", "race.flow.json"), "utf8")).trigger.kind
      expect([
        existsSync(join(root, "commands", "flows", "race.js")),
        existsSync(join(root, "slash", "flows", "race.js")),
      ]).toEqual([kind === "prefix", kind === "slash"])
    }
    await api("/api/flow?name=race", { method: "DELETE" })
  })

  test("check returns errors with spans", async () => {
    const { json } = await api("/api/check", { method: "POST", body: { code: "Hi\n$nope[x]" } })
    expect(json.errors).toHaveLength(1)
    expect(json.errors[0]).toMatchObject({ start: 3, end: 11, line: 2, col: 1, code: "unknown-function" })
    expect((await api("/api/check", { method: "POST", body: { code: "$title[ok]" } })).json.errors).toEqual([])
    const unclosed = (await api("/api/check", { method: "POST", body: { code: "$title[x" } })).json.errors
    expect(unclosed[0]).toMatchObject({ message: "Unclosed [", start: 0, line: 1, col: 1 })
  })

  test("saving a flow writes the generated command, compile errors stay on their node", async () => {
    const good: FlowDoc = {
      version: 1,
      name: "hello",
      trigger: { kind: "prefix", name: "hello" },
      nodes: [
        { id: "t", type: "trigger", position: { x: 0, y: 0 } },
        { id: "a", type: "code", position: { x: 0, y: 0 }, data: { code: "Hello!" } },
      ],
      edges: [{ from: "t", port: "next", to: "a" }],
    }
    const saved = (await api("/api/flow", { method: "PUT", body: { flow: good } })).json
    expect(saved.errors).toEqual([])
    expect(saved.saved).toEqual(["flows/hello.flow.json", "commands/flows/hello.js"])
    const js = (await api("/api/file?path=commands/flows/hello.js")).json.content
    const expected = { name: "hello", type: "messageCreate", code: "Hello!" }
    expect(js).toBe(`export default ${JSON.stringify(expected, null, 2)}\n`)

    const slash = { ...good, trigger: { kind: "slash", name: "hello", description: "Say hello" } }
    const moved = (await api("/api/flow", { method: "PUT", body: { flow: slash } })).json
    expect(moved.saved).toEqual(["flows/hello.flow.json", "slash/flows/hello.js"])
    expect(moved.removed).toEqual(["commands/flows/hello.js"])

    const bad = { ...slash, nodes: [good.nodes[0], { ...good.nodes[1], data: { code: "$broken[" } }] }
    const r = (await api("/api/flow/compile", { method: "POST", body: { flow: bad } })).json
    expect(r.checked).toBe(true)
    expect(r.errors).toEqual([{ nodeId: "a", message: "Unclosed [", span: { start: 0, end: 8 } }])
    const kept = (await api("/api/flow", { method: "PUT", body: { flow: bad } })).json
    expect(kept.saved).toEqual(["flows/hello.flow.json"])
    expect((await api("/api/file?path=slash/flows/hello.js")).status).toBe(200)

    expect((await api("/api/flow?name=hello", { method: "DELETE" })).json.removed).toEqual([
      "flows/hello.flow.json",
      "slash/flows/hello.js",
    ])
    expect((await api("/api/flow", { method: "PUT", body: { flow: { ...good, name: "../x" } } })).status).toBe(400)
    expect((await api("/api/flow/compile", { method: "POST", body: { flow: 1 } })).status).toBe(400)
  })

  test("static UI falls back to a placeholder page", async () => {
    const r = await authed("/some/page")
    expect(r.status).toBe(200)
    expect(r.body).toContain("not built")
  })

  test("unknown routes and bad bodies", async () => {
    expect((await api("/api/nope")).status).toBe(404)
    expect((await api("/api/check", { method: "POST", body: "not an object" })).status).toBe(400)
    expect((await api("/api/check", { method: "POST", body: {} })).status).toBe(400)
    expect((await api("/api/sim/say", { method: "POST", body: { text: "!x" } })).status).toBe(409)
    expect((await api("/api/bot")).json).toEqual({ running: false, logs: [] })
  })
})

describe("WebSocket pushes", () => {
  test("file changes, deletes and new trace lines", async () => {
    const ws = socket({ cookie, origin })
    const hello = nextMessage(ws, (m) => m.type === "bot")
    await new Promise((r) => ws.once("open", r))
    expect(await hello).toEqual({ type: "bot", running: false })
    await new Promise((r) => setTimeout(r, 200))
    const changed = nextMessage(ws, (m) => m.type === "file" && m.path === "messages/ws.message.json")
    writeFileSync(join(root, "messages", "ws.message.json"), "{}")
    expect(await changed).toEqual({ type: "file", path: "messages/ws.message.json", kind: "change" })
    const deleted = nextMessage(ws, (m) => m.type === "file" && m.kind === "delete")
    rmSync(join(root, "messages", "ws.message.json"))
    expect(await deleted).toEqual({ type: "file", path: "messages/ws.message.json", kind: "delete" })
    const event = {
      run: "r1",
      command: "ping",
      id: 1,
      parent: 0,
      fn: "$title",
      span: { start: 0, end: 5 },
      depth: 0,
      args: [],
      ms: 1,
    }
    const traced = nextMessage(ws, (m) => m.type === "trace")
    appendFileSync(join(root, ".defeat", "trace.jsonl"), `${JSON.stringify(event)}\n`)
    expect(await traced).toEqual({ type: "trace", event })
    const second = nextMessage(ws, (m) => m.type === "trace" && m.event?.id === 2)
    appendFileSync(join(root, ".defeat", "trace.jsonl"), `${JSON.stringify({ ...event, id: 2 })}\n`)
    expect((await second).event?.id).toBe(2)
    const rotated = nextMessage(ws, (m) => m.type === "trace" && m.event?.id === 3)
    writeFileSync(join(root, ".defeat", "trace.jsonl"), `${JSON.stringify({ ...event, id: 3 })}\n`)
    expect((await rotated).event?.id).toBe(3)
    rmSync(join(root, "slash"), { recursive: true, force: true })
    await new Promise((r) => setTimeout(r, 200))
    mkdirSync(join(root, "slash"))
    await new Promise((r) => setTimeout(r, 200))
    const created = nextMessage(ws, (m) => m.type === "file" && m.path === "slash/late.js")
    writeFileSync(join(root, "slash", "late.js"), "export default {}")
    expect(await created).toEqual({ type: "file", path: "slash/late.js", kind: "change" })
    rmSync(join(root, "slash", "late.js"))
    ws.close()
  })
})

const worker = (() => {
  try {
    return createRequire(import.meta.url).resolve("@bydefeat/defeat.sim/worker")
  } catch {
    return undefined
  }
})()

describe("bot process", () => {
  test("start streams logs, stop kills the process tree", async () => {
    const ws = socket({ cookie, origin })
    await new Promise((r) => ws.once("open", r))
    const up = nextMessage(ws, (m) => m.type === "log" && m.line === "bot up", 20000)
    const running = nextMessage(ws, (m) => m.type === "bot" && m.running === true)
    const before = Date.now()
    expect((await api("/api/bot/start", { method: "POST" })).json).toEqual({ running: true })
    const { startedAt } = await running
    expect(startedAt).toBeGreaterThanOrEqual(before)
    expect(startedAt).toBeLessThanOrEqual(Date.now())
    expect(await up).toEqual({ type: "log", stream: "stdout", line: "bot up" })
    const state = (await api("/api/bot")).json
    expect(state.startedAt).toBe(startedAt)
    expect(state.logs).toContainEqual({ stream: "stdout", line: "bot up" })
    const down = nextMessage(ws, (m) => m.type === "bot" && m.running === false, 10000)
    expect((await api("/api/bot/stop", { method: "POST" })).json).toEqual({ running: false })
    expect(await down).toEqual({ type: "bot", running: false, code: null, stopped: true })
    expect((await api("/api/bot")).json.startedAt).toBeUndefined()
    ws.close()
  }, 30000)
})

describe.skipIf(!worker)("simulator through the server", () => {
  test("runs project commands, flows and ad-hoc code", async () => {
    const at = { x: 0, y: 0 }
    const roll: FlowDoc = {
      version: 1,
      name: "roll",
      trigger: { kind: "prefix", name: "roll" },
      nodes: [
        { id: "t", type: "trigger", position: at },
        { id: "n", type: "call", position: at, data: { fn: "$sum", args: ["2", "3"] } },
        { id: "if", type: "if", position: at, data: { conditions: ["$get[n] == 5"], else: true } },
        {
          id: "yes",
          type: "message",
          position: at,
          data: {
            doc: {
              version: 1,
              kind: "message",
              name: "y",
              message: { content: "Total: $get[n]; [ok]", embeds: [{ title: "Dice", color: 0xff0000 }] },
            },
          },
        },
        { id: "no", type: "code", position: at, data: { code: "$sendMessage[$channelID;wrong]" } },
        { id: "loop", type: "loop", position: at, data: { times: "2", variable: "i", ascending: true } },
        { id: "body", type: "code", position: at, data: { code: "$sendMessage[$channelID;Loop $get[i]]" } },
      ],
      edges: [
        { from: "t", port: "next", to: "n" },
        { from: "n", port: "next", to: "if" },
        { from: "if", port: "branch:0", to: "yes" },
        { from: "if", port: "else", to: "no" },
        { from: "if", port: "next", to: "loop" },
        { from: "loop", port: "body", to: "body" },
      ],
    }
    const form: FlowDoc = {
      version: 1,
      name: "form",
      trigger: { kind: "component", customId: "open" },
      nodes: [
        { id: "t", type: "trigger", position: at },
        {
          id: "m",
          type: "message",
          position: at,
          data: {
            doc: {
              version: 1,
              kind: "modal",
              name: "f",
              modal: {
                custom_id: "f",
                title: "Form",
                components: [{ type: 18, label: "Name", component: { type: 4, custom_id: "n", style: 1 } }],
              },
            },
          },
        },
      ],
      edges: [{ from: "t", port: "next", to: "m" }],
    }
    const greet: FlowDoc = {
      version: 1,
      name: "greet",
      trigger: { kind: "slash", name: "greet", description: "Greet" },
      nodes: [
        { id: "t", type: "trigger", position: at },
        { id: "c", type: "code", position: at, data: { code: "Hi $username" } },
      ],
      edges: [{ from: "t", port: "next", to: "c" }],
    }
    for (const flow of [roll, form, greet])
      expect((await api("/api/flow", { method: "PUT", body: { flow } })).json.errors).toEqual([])
    const ws = socket({ cookie, origin })
    await new Promise((r) => ws.once("open", r))
    const traces: NonNullable<Msg["event"]>[] = []
    ws.on("message", (raw) => {
      const m = JSON.parse(raw.toString()) as Msg
      if (m.type === "sim-trace" && m.event) traces.push(m.event)
    })
    const started = (await api("/api/sim/start", { method: "POST", body: { code: "Hello $username" } })).json
    expect(started.warnings).toEqual([])
    expect(started.world.guild.id).toBeString()
    const say = async (text: string) =>
      (await api("/api/sim/say", { method: "POST", body: { text } })).json.replies.at(-1)
    expect(await say("!test")).toEqual({ content: "Hello alice" })
    expect(await say("!ping")).toEqual({ content: "Pong!" })
    expect(await say("!js")).toEqual({ content: "From JS" })
    const replies = (await api("/api/sim/say", { method: "POST", body: { text: "!roll" } })).json.replies
    expect(replies.slice(-3)).toEqual([
      { content: "Total: 5; [ok]", embeds: [{ title: "Dice", color: 0xff0000 }] },
      { content: "Loop 1" },
      { content: "Loop 2" },
    ])
    const clicked = (await api("/api/sim/click", { method: "POST", body: { target: "open" } })).json.replies.at(-1)
    expect(clicked).toEqual({
      modal: {
        custom_id: "f",
        title: "Form",
        components: [{ type: 18, label: "Name", component: { type: 4, custom_id: "n", style: 1, required: false } }],
      },
    })
    expect(
      (await api("/api/sim/slash", { method: "POST", body: { input: "/greet" } })).json.replies.at(-1).content,
    ).toBe("Hi alice")
    await new Promise((r) => setTimeout(r, 200))
    const fileOf = (command: string) => new Set(traces.filter((e) => e.command === command).map((e) => e.file))
    expect(fileOf("test")).toEqual(new Set(["<playground>"]))
    expect(fileOf("roll")).toEqual(new Set(["flows/roll.flow.json"]))
    expect(fileOf("open")).toEqual(new Set(["flows/form.flow.json"]))
    expect(fileOf("greet")).toEqual(new Set(["flows/greet.flow.json"]))
    for (const code of ["$nope", "$title[oops"]) {
      const broken = await api("/api/sim/start", { method: "POST", body: { code } })
      expect(broken.status).toBe(200)
      expect(broken.json.editorErrors).toBeGreaterThan(0)
      expect(broken.json.warnings).toEqual([])
      expect(await say("!ping")).toEqual({ content: "Pong!" })
      expect((await api("/api/sim/slash", { method: "POST", body: { input: "/greet" } })).json.replies.at(-1)).toEqual({
        content: "Hi alice",
      })
    }
    writeFileSync(join(root, "commands", "broken.ds"), "$title[oops")
    try {
      const started = await api("/api/sim/start", { method: "POST", body: { code: "Fine" } })
      expect(started.status).toBe(200)
      expect(started.json.editorErrors).toBe(0)
      expect(started.json.warnings).toHaveLength(1)
      expect(started.json.warnings[0]).toStartWith("commands/broken.ds: ")
      expect(await say("!test")).toEqual({ content: "Fine" })
    } finally {
      rmSync(join(root, "commands", "broken.ds"), { force: true })
    }
    writeFileSync(join(root, "commands", "broken.mjs"), `export default { name: "broken", code: "$title[oops" }\n`)
    writeFileSync(
      join(root, "slash", "broken.mjs"),
      `export default { data: { name: "broken", description: "x" }, code: "$title[oops" }\n`,
    )
    try {
      const started = await api("/api/sim/start", { method: "POST", body: { code: "Fine" } })
      expect(started.status).toBe(200)
      expect(started.json.warnings).toHaveLength(2)
      expect(started.json.warnings[0]).toStartWith("commands/broken.mjs: ")
      expect(started.json.warnings[1]).toStartWith("slash/broken.mjs: ")
      expect(await say("!test")).toEqual({ content: "Fine" })
      expect((await api("/api/sim/slash", { method: "POST", body: { input: "/greet" } })).json.replies.at(-1)).toEqual({
        content: "Hi alice",
      })
    } finally {
      rmSync(join(root, "commands", "broken.mjs"), { force: true })
      rmSync(join(root, "slash", "broken.mjs"), { force: true })
    }
    expect((await api("/api/sim/start", { method: "POST", body: {} })).status).toBe(200)
    expect(await say("!ping")).toEqual({ content: "Pong!" })
    expect((await api("/api/sim/stop", { method: "POST" })).status).toBe(200)
    expect((await api("/api/sim/say", { method: "POST", body: { text: "!ping" } })).status).toBe(409)
    ws.close()
  }, 60000)

  test("command files run their top-level code in the simulator's process, not the server", async () => {
    const pidFile = join(root, ".defeat", "where.txt")
    writeFileSync(
      join(root, "commands", "where.mjs"),
      `import { writeFileSync } from "node:fs"\nwriteFileSync(${JSON.stringify(pidFile)}, String(process.pid))\nexport default { name: "where", code: "here" }\n`,
    )
    try {
      const started = await api("/api/sim/start", { method: "POST", body: {} })
      expect(started.status).toBe(200)
      expect(started.json.warnings).toEqual([])
      expect(started.json.commands).toBeGreaterThanOrEqual(3)
      expect(Number(readFileSync(pidFile, "utf8"))).not.toBe(process.pid)
      const replies = (await api("/api/sim/say", { method: "POST", body: { text: "!where" } })).json.replies
      expect(replies.at(-1)).toEqual({ content: "here" })
      writeFileSync(join(root, "commands", "bad.mjs"), "throw new Error('boom')\n")
      const warned = (await api("/api/sim/start", { method: "POST", body: {} })).json.warnings
      expect(warned).toEqual(["commands/bad.mjs: boom"])
    } finally {
      rmSync(join(root, "commands", "where.mjs"), { force: true })
      rmSync(join(root, "commands", "bad.mjs"), { force: true })
      rmSync(pidFile, { force: true })
      await api("/api/sim/stop", { method: "POST" })
    }
  }, 60000)
})
