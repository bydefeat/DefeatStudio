import { spawn } from "node:child_process"
import { randomBytes, timingSafeEqual } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { readFile, stat } from "node:fs/promises"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { extname, join, normalize, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { type WebSocket, WebSocketServer } from "ws"
import { catalog } from "../core/catalog"
import { Bot, SimWorker, watchProject } from "./processes"
import { HttpError, Project } from "./project"

export interface StudioOptions {
  root: string
  port?: number
  open?: boolean
}

export interface Studio {
  url: string
  port: number
  token: string
  close(): Promise<void>
}

const VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version as string
  } catch {
    return "0.0.0"
  }
})()

const UI = process.env.DEFEAT_STUDIO_UI
  ? resolve(process.env.DEFEAT_STUDIO_UI)
  : fileURLToPath(new URL("../ui/", import.meta.url))
const MAX_BODY = 5 * 1024 * 1024
const SIM_METHODS = new Set(["say", "click", "pick", "submit", "slash", "event", "reset"])
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
}
const PLACEHOLDER = `<!doctype html><meta charset="utf-8"><title>DefeatStudio</title>
<body style="font-family:system-ui;background:#1e1f22;color:#dbdee1;display:grid;place-items:center;height:100vh;margin:0">
<div><h1>DefeatStudio</h1><p>The server is running, but the user interface is not built.</p>
<p>Build it with <code>bun run build:ui</code> in packages/studio.</p></div></body>`

const same = (a: string | undefined, b: string) =>
  a !== undefined && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

const cookies = (req: IncomingMessage) =>
  Object.fromEntries(
    (req.headers.cookie ?? "").split(";").flatMap((c) => {
      const at = c.indexOf("=")
      return at === -1 ? [] : [[c.slice(0, at).trim(), c.slice(at + 1).trim()]]
    }),
  ) as Record<string, string>

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  })
  res.end(JSON.stringify(body))
}

const text = (res: ServerResponse, status: number, body: string) => {
  res.writeHead(status, { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" })
  res.end(body)
}

const body = (req: IncomingMessage): Promise<Record<string, unknown>> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on("data", (c: Buffer) => {
      if (size > MAX_BODY) return
      size += c.length
      if (size <= MAX_BODY) return void chunks.push(c)
      chunks.length = 0
      reject(new HttpError(413, "Request body is too large"))
    })
    req.on("end", () => {
      if (size > MAX_BODY) return
      const raw = Buffer.concat(chunks).toString("utf8")
      if (!raw) return resolve({})
      try {
        const v = JSON.parse(raw)
        if (v && typeof v === "object" && !Array.isArray(v)) resolve(v)
        else reject(new HttpError(400, "Body must be a JSON object"))
      } catch {
        reject(new HttpError(400, "Body is not valid JSON"))
      }
    })
    req.on("error", reject)
  })

const listen = (server: Server, port: number) =>
  new Promise<number>((resolve, reject) => {
    const tryPort = (p: number, left: number) => {
      const fail = (e: NodeJS.ErrnoException) => {
        server.off("listening", ok)
        if (e.code === "EADDRINUSE" && left > 0 && p !== 0) tryPort(p + 1, left - 1)
        else reject(e)
      }
      const ok = () => {
        server.off("error", fail)
        const addr = server.address()
        resolve(typeof addr === "object" && addr ? addr.port : p)
      }
      server.once("error", fail)
      server.once("listening", ok)
      server.listen(p, "127.0.0.1")
    }
    tryPort(port, 50)
  })

const openBrowser = (url: string) => {
  const [cmd, args] =
    process.platform === "win32"
      ? ["cmd", ["/c", "start", '""', `"${url}"`]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]]
  try {
    spawn(cmd as string, args as string[], {
      stdio: "ignore",
      detached: true,
      windowsVerbatimArguments: true,
      windowsHide: true,
    })
      .on("error", () => {})
      .unref()
  } catch {}
}

export async function startStudio({ root, port = 4747, open = true }: StudioOptions): Promise<Studio> {
  const project = new Project(root)
  const token = randomBytes(24).toString("hex")
  const session = randomBytes(32).toString("hex")
  const clients = new Set<WebSocket>()
  const push = (message: Record<string, unknown>) => {
    const data = JSON.stringify(message)
    for (const c of clients) if (c.readyState === c.OPEN) c.send(data)
  }
  const bot = new Bot(project.root, push)
  const sim = new SimWorker(project.root, push)
  let hosts = new Set<string>()
  let origins = new Set<string>()
  let cookie = ""

  const api = async (req: IncomingMessage, res: ServerResponse, url: URL) => {
    const route = `${req.method} ${url.pathname}`
    const q = (name: string) => url.searchParams.get(name) ?? undefined
    switch (route) {
      case "GET /api/project":
        return json(res, 200, project.info(VERSION))
      case "GET /api/catalog":
        return json(res, 200, catalog)
      case "GET /api/files":
        return json(res, 200, { files: await project.list(q("dir")) })
      case "GET /api/file":
        return json(res, 200, { path: q("path"), content: await project.read(q("path")) })
      case "PUT /api/file": {
        const b = await body(req)
        return json(res, 200, { path: await project.write(b.path, b.content, b.create === true) })
      }
      case "POST /api/file/move": {
        const b = await body(req)
        return json(res, 200, { path: await project.move(b.from, b.to) })
      }
      case "GET /api/search":
        return json(res, 200, await project.search(q("q")))
      case "DELETE /api/file":
        return json(res, 200, { deleted: await project.remove(q("path")) })
      case "POST /api/check": {
        const b = await body(req)
        return json(res, 200, { errors: project.check(b.code, { allowUnsafe: !!b.allowUnsafe, sandbox: !!b.sandbox }) })
      }
      case "POST /api/flow/compile":
        return json(res, 200, project.compileFlow((await body(req)).flow))
      case "PUT /api/flow":
        return json(res, 200, await project.saveFlow((await body(req)).flow))
      case "DELETE /api/flow":
        return json(res, 200, await project.deleteFlow(q("name")))
      case "GET /api/bot":
        return json(res, 200, { running: bot.running, startedAt: bot.startedAt, logs: bot.logs })
      case "POST /api/bot/start":
        bot.start()
        return json(res, 200, { running: bot.running })
      case "POST /api/bot/stop":
        await bot.stop()
        return json(res, 200, { running: bot.running })
      case "POST /api/sim/start": {
        const b = await body(req)
        const errorsIn = (code: string) => {
          try {
            return project.check(code, { allowUnsafe: true })
          } catch (e) {
            if (e instanceof HttpError && e.status === 409) return []
            throw e
          }
        }
        const editorErrors = typeof b.code === "string" ? errorsIn(b.code).length : 0
        const { commands, applicationCommands, extensions, warnings } = await project.simCommands(
          typeof b.code === "string" && !editorErrors
            ? {
                code: b.code,
                ...(typeof b.name === "string" ? { name: b.name } : {}),
                ...(typeof b.type === "string" ? { type: b.type } : {}),
              }
            : undefined,
        )
        const expanded = (await sim.call("expand", { root: project.root, commands, applicationCommands })) as {
          commands: Record<string, unknown>[]
          applicationCommands: Record<string, unknown>[]
          warnings: string[]
        }
        warnings.push(...expanded.warnings)
        const runnable = (list: Record<string, unknown>[]) =>
          list.filter((c) => {
            if (typeof c.code !== "string") return true
            const [error] = errorsIn(c.code)
            if (error) warnings.push(`${c.path}: ${error.message} at ${error.line}:${error.col} (fix it to run it)`)
            return !error
          })
        const result = (await sim.start({
          root: project.root,
          commands: runnable(expanded.commands),
          applicationCommands: runnable(expanded.applicationCommands),
          extensions,
        })) as Record<string, unknown>
        return json(res, 200, {
          ...result,
          editorErrors,
          warnings: [...warnings, ...((result.warnings as string[]) ?? [])],
        })
      }
      case "POST /api/sim/stop":
        await sim.stop()
        return json(res, 200, {})
    }
    const method = url.pathname.startsWith("/api/sim/") ? url.pathname.slice(9) : ""
    if (req.method === "POST" && SIM_METHODS.has(method)) {
      if (!sim.ready) throw new HttpError(409, "Start the simulator first")
      return json(res, 200, await sim.call(method, await body(req)))
    }
    throw new HttpError(404, "Unknown API route")
  }

  const serveStatic = async (res: ServerResponse, url: URL) => {
    const index = join(UI, "index.html")
    if (!existsSync(index)) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" })
      return res.end(PLACEHOLDER)
    }
    let path = normalize(join(UI, decodeURIComponent(url.pathname)))
    if (!path.startsWith(UI.endsWith(sep) ? UI : UI + sep)) path = index
    const s = await stat(path).catch(() => undefined)
    if (!s?.isFile()) path = extname(url.pathname) ? "" : index
    if (!path) return text(res, 404, "Not found")
    res.writeHead(200, {
      "content-type": MIME[extname(path)] ?? "application/octet-stream",
      "x-content-type-options": "nosniff",
      "cache-control": path === index ? "no-store" : "no-cache",
    })
    res.end(await readFile(path))
  }

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const host = req.headers.host ?? ""
    if (!hosts.has(host)) return text(res, 403, "Forbidden host")
    const url = new URL(req.url ?? "/", `http://${host}`)
    const t = url.searchParams.get("t")
    if (t !== null) {
      if (!same(t, token)) return text(res, 401, "Invalid token, open the link printed in the terminal")
      url.searchParams.delete("t")
      res.writeHead(302, {
        "set-cookie": `${cookie}=${session}; HttpOnly; SameSite=Strict; Path=/`,
        location: url.pathname + url.search,
        "cache-control": "no-store",
      })
      return res.end()
    }
    if (!same(cookies(req)[cookie], session))
      return text(res, 401, "Not signed in, open the link printed in the terminal")
    if (req.method !== "GET" && req.method !== "HEAD" && !origins.has(req.headers.origin ?? ""))
      return text(res, 403, "Forbidden origin")
    if (url.pathname.startsWith("/api/")) return api(req, res, url)
    if (req.method !== "GET" && req.method !== "HEAD") return text(res, 405, "Method not allowed")
    return serveStatic(res, url)
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      if (res.headersSent) return res.destroy()
      if (e instanceof HttpError) json(res, e.status, { error: e.message })
      else json(res, 500, { error: e instanceof Error ? e.message : String(e) })
    })
  })

  const wss = new WebSocketServer({ noServer: true })
  server.on("upgrade", (req, socket, head) => {
    const deny = (status: string) => {
      socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
    }
    const url = new URL(req.url ?? "/", "http://x")
    if (!hosts.has(req.headers.host ?? "")) return deny("403 Forbidden")
    if (!same(cookies(req)[cookie], session)) return deny("401 Unauthorized")
    if (!origins.has(req.headers.origin ?? "")) return deny("403 Forbidden")
    if (url.pathname !== "/ws") return deny("404 Not Found")
    wss.handleUpgrade(req, socket, head, (ws) => {
      clients.add(ws)
      ws.on("close", () => clients.delete(ws))
      ws.on("error", () => clients.delete(ws))
      ws.send(JSON.stringify({ type: "bot", running: bot.running, startedAt: bot.startedAt }))
    })
  })

  const actual = await listen(server, port)
  hosts = new Set([`defeat-studio.localhost:${actual}`, `127.0.0.1:${actual}`, `localhost:${actual}`])
  origins = new Set([...hosts].map((h) => `http://${h}`))
  cookie = `defeat_studio_${actual}`
  const stopWatching = watchProject(project.root, (m) => {
    if (m.type === "file" && typeof m.path === "string") project.forget(m.path)
    push(m)
  })

  const url = `http://defeat-studio.localhost:${actual}/?t=${token}`
  console.log(`DefeatStudio: ${url}`)
  console.log(`  or http://127.0.0.1:${actual}/?t=${token}`)
  if (open) openBrowser(url)

  let closing: Promise<void> | undefined
  const onExit = () => {
    bot.kill()
    sim.kill()
  }
  const onSignal = () => {
    void close().then(() => process.exit(0))
  }
  const close = () => {
    closing ??= (async () => {
      process.off("SIGINT", onSignal)
      process.off("SIGTERM", onSignal)
      process.off("exit", onExit)
      stopWatching()
      for (const c of clients) c.terminate()
      wss.close()
      await Promise.all([bot.stop(), sim.stop()])
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    })()
    return closing
  }
  process.on("SIGINT", onSignal)
  process.on("SIGTERM", onSignal)
  process.on("exit", onExit)

  return { url, port: actual, token, close }
}
