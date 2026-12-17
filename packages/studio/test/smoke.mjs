import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"

const require = createRequire(import.meta.url)
const root = mkdtempSync(join(tmpdir(), "studio-smoke-"))
writeFileSync(join(root, "package.json"), JSON.stringify({ name: "smoke-bot" }))
mkdirSync(join(root, "commands"))
writeFileSync(join(root, "commands", "ping.ds"), "Pong!")
mkdirSync(join(root, "node_modules", "@bydefeat"), { recursive: true })
const ds = dirname(dirname(realpathSync(require.resolve("@bydefeat/defeatscript"))))
symlinkSync(ds, join(root, "node_modules", "@bydefeat", "defeatscript"), "junction")

const entry = pathToFileURL(require.resolve("@bydefeat/defeat.studio")).href
const { startStudio } = await import(entry)
const studio = await startStudio({ root, port: 0, open: false })
const base = `http://127.0.0.1:${studio.port}`
try {
  const login = await fetch(`${base}/?t=${studio.token}`, { redirect: "manual" })
  assert.equal(login.status, 302)
  const cookie = login.headers.get("set-cookie").split(";")[0]
  const headers = { cookie, origin: base, "content-type": "application/json" }
  const get = (path) => fetch(base + path, { headers }).then((r) => r.json())
  const post = (path, body) =>
    fetch(base + path, { method: "POST", headers, body: JSON.stringify(body) }).then((r) => r.json())

  assert.equal((await fetch(`${base}/api/project`)).status, 401)
  const info = await get("/api/project")
  assert.equal(info.name, "smoke-bot")
  assert.match(info.defeatscript, /^\d/)
  assert.deepEqual((await post("/api/check", { code: "$title[ok]" })).errors, [])
  assert.equal((await post("/api/check", { code: "$nope" })).errors[0].code, "unknown-function")
  await post("/api/sim/start", { code: "Hi $username" })
  assert.deepEqual((await post("/api/sim/say", { text: "!test" })).replies.at(-1), { content: "Hi alice" })
  assert.deepEqual((await post("/api/sim/say", { text: "!ping" })).replies.at(-1), { content: "Pong!" })
  console.log("smoke ok")
} finally {
  await studio.close()
  rmSync(root, { recursive: true, force: true })
}
