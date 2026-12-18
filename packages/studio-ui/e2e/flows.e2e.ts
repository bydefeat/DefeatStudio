import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import type { FlowDoc, FlowNode } from "@bydefeat/defeat.studio/core"
import { chromium, type Page } from "playwright"
import { TEMPLATES } from "../src/flows/templates"

const UI_DIR = resolve(fileURLToPath(new URL(".", import.meta.url)), "..")
const REPO = resolve(UI_DIR, "../..")
const DEFEATSCRIPT = resolve(process.env.DEFEATSCRIPT_DIR ?? join(REPO, "../DefeatScript"))
let PORT = Number(process.env.E2E_PORT ?? 0)
const SHOTS = process.env.E2E_SHOTS
const VITE = join(dirname(createRequire(import.meta.url).resolve("vite/package.json")), "bin/vite.js")

const failures: string[] = []
let passed = 0
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (ok) {
    passed++
    console.log(`  ok   ${name}`)
  } else {
    failures.push(name)
    console.log(`  FAIL ${name}${detail === undefined ? "" : `\n       ${JSON.stringify(detail).slice(0, 600)}`}`)
  }
}

const tmp = mkdtempSync(join(tmpdir(), "defeat-flows-e2e-"))
const project = join(tmp, "project")
const ui = join(tmp, "ui")

const setup = () => {
  mkdirSync(join(project, "flows"), { recursive: true })
  mkdirSync(join(project, "node_modules/@bydefeat"), { recursive: true })
  symlinkSync(DEFEATSCRIPT, join(project, "node_modules/@bydefeat/defeatscript"), "junction")
  symlinkSync(join(REPO, "packages/studio"), join(project, "node_modules/@bydefeat/defeat.studio"), "junction")
  writeFileSync(
    join(project, "package.json"),
    JSON.stringify({
      name: "flows-e2e-bot",
      private: true,
      type: "module",
      scripts: { start: "node index.js" },
      dependencies: { "@bydefeat/defeatscript": "*" },
    }),
  )
  writeFileSync(join(project, "index.js"), 'console.log("bot")\n')
}

const build = () => {
  const r = spawnSync("node", [VITE, "build", "--outDir", ui, "--emptyOutDir", "--logLevel", "error"], {
    cwd: UI_DIR,
    stdio: "inherit",
  })
  if (r.status !== 0) throw new Error("vite build failed")
}

const startServer = () =>
  new Promise<{ child: ChildProcess; url: string }>((done, fail) => {
    const child = spawn(
      "node",
      [join(DEFEATSCRIPT, "dist/cli.js"), "studio", "--no-open", "--port", process.env.E2E_PORT ?? "0"],
      {
        cwd: project,
        env: { ...process.env, DEFEAT_STUDIO_UI: ui },
        stdio: ["ignore", "pipe", "pipe"],
      },
    )
    let out = ""
    const timer = setTimeout(() => fail(new Error(`server did not start:\n${out}`)), 30000)
    const read = (b: Buffer) => {
      out += b.toString()
      const m = /http:\/\/127\.0\.0\.1:(\d+)\/\?t=[0-9a-f]+/.exec(out)
      if (m) {
        clearTimeout(timer)
        if (process.env.E2E_PORT && Number(m[1]) !== PORT)
          fail(new Error(`port ${PORT} is busy, the server took ${m[1]}`))
        PORT = Number(m[1])
        done({ child, url: m[0] })
      }
    }
    child.stdout?.on("data", read)
    child.stderr?.on("data", read)
    child.on("exit", (code) => fail(new Error(`server exited with ${code}:\n${out}`)))
    server = child
  })

const killTree = (child?: ChildProcess) => {
  if (!child?.pid || child.exitCode !== null) return
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" })
  else child.kill("SIGTERM")
}

let server: ChildProcess | undefined
let base = ""
let cookie = ""
const api = async <T>(method: string, path: string, body?: unknown) => {
  const r = await fetch(base + path, {
    method,
    headers: { cookie, origin: base, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const json = (await r.json()) as T & { error?: string }
  if (!r.ok) throw new Error(`${method} ${path}: ${json.error ?? r.status}`)
  return json
}

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `flows-${name}.png`) })
}

const until = async (fn: () => boolean | Promise<boolean>, ms = 8000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const ok = await Promise.resolve()
      .then(fn)
      .catch(() => false)
    if (ok) return true
    await new Promise((r) => setTimeout(r, 50))
  }
  return false
}

const readFlow = (name: string) =>
  JSON.parse(readFileSync(join(project, "flows", `${name}.flow.json`), "utf8")) as FlowDoc
const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
const handle = (page: Page, id: string, port: string) =>
  page.locator(`.react-flow__handle[data-nodeid="${id}"][data-handleid="${port}"]`)
const nodes = (page: Page) => page.locator(".react-flow__node").count()
const edges = (page: Page) => page.locator(".react-flow__edge").count()

const wire = async (page: Page, from: string, port: string, to: string) => {
  const a = await handle(page, from, port).boundingBox()
  const b = await handle(page, to, "in").boundingBox()
  if (!a || !b) throw new Error(`no handle ${from}:${port} or ${to}:in`)
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + 60, a.y + 30, { steps: 5 })
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(150)
}

const dropNode = async (page: Page, label: string, x: number, y: number) => {
  const pane = page.locator(".react-flow__pane")
  await page.locator("[data-flow-picker] button", { hasText: label }).first().dragTo(pane, { targetPosition: { x, y } })
  await page.waitForTimeout(150)
}

const status = (page: Page) => page.locator("[data-flow-status]").innerText()
const settle = async (page: Page) => {
  await page.waitForFunction(() => document.querySelector("[data-flow-status]")?.textContent !== "Checking", null, {
    timeout: 15000,
  })
  await page.waitForTimeout(100)
}

const editor = async (page: Page) => {
  console.log("Editor")
  await page.getByRole("button", { name: "New", exact: true }).click()
  await page.getByRole("button", { name: /Prefix command/ }).click()
  await page.getByLabel("Flow name").fill("e2e")
  await page.getByRole("button", { name: "Create flow" }).click()
  await page.waitForFunction(() => location.hash === "#/flows/e2e")
  await page.waitForSelector('.react-flow__node[data-id="n1"]')
  check("new flow starts with a trigger and a message", (await nodes(page)) === 2 && (await edges(page)) === 1)
  check("the trigger has no input port", (await handle(page, "trigger", "in").count()) === 0)

  const before = await node(page, "n1").boundingBox()
  if (!before) throw new Error("n1 is not visible")
  await page.mouse.move(before.x + 40, before.y + 16)
  await page.mouse.down()
  await page.mouse.move(before.x + 140, before.y + 120, { steps: 12 })
  await page.mouse.up()
  const after = await node(page, "n1").boundingBox()
  check("drag moves a node", !!after && Math.abs(after.y - before.y) > 50)
  await page.keyboard.press("ControlOrMeta+z")
  await page.waitForTimeout(100)
  const undone = await node(page, "n1").boundingBox()
  check("one undo puts the dragged node back", !!undone && Math.abs(undone.y - before.y) < 2, { before, undone })
  await page.keyboard.press("ControlOrMeta+Shift+z")
  await page.waitForTimeout(100)
  const redone = await node(page, "n1").boundingBox()
  check("redo moves it again", !!redone && !!after && Math.abs(redone.y - after.y) < 2)

  await page.getByRole("button", { name: "Nodes", exact: true }).click()
  const pane = (await page.locator(".react-flow__pane").boundingBox()) ?? { x: 0, y: 0, width: 800, height: 600 }
  await dropNode(page, "Code", pane.width * 0.62, pane.height * 0.2)
  check("a node dragged from the palette lands on the canvas", (await node(page, "n2").count()) === 1)
  await wire(page, "n1", "next", "n2")
  check("dragging from a port to a node connects them", (await edges(page)) === 2)
  await wire(page, "n2", "next", "n1")
  check("a wire that makes a cycle is refused", (await edges(page)) === 2)
  await dropNode(page, "Code", pane.width * 0.62, pane.height * 0.75)
  check("second dropped node gets a fresh id", (await node(page, "n3").count()) === 1)
  await wire(page, "n1", "next", "n3")
  check(
    "the replaced wire now points at the new node",
    (await page.locator('.react-flow__edge[data-id="n1:next"]').getAttribute("aria-label"))?.endsWith("to n3") === true,
  )
  check("an output keeps one wire, reconnecting replaces it", (await edges(page)) === 2)
  await page.keyboard.press("ControlOrMeta+z")
  await page.keyboard.press("ControlOrMeta+z")
  await page.waitForTimeout(100)
  check("undo removes the replacement wire and the dropped node", (await node(page, "n3").count()) === 0)
  await page.keyboard.press("ControlOrMeta+y")
  await page.waitForTimeout(100)
  check("Ctrl+Y redoes", (await node(page, "n3").count()) === 1)
  await shot(page, "wired")
  await page.getByRole("button", { name: "Nodes", exact: true }).click()

  await page.locator(".react-flow__pane").click({ position: { x: pane.width * 0.45, y: pane.height - 12 } })
  await page.keyboard.press("/")
  const search = page.getByLabel("Search nodes and functions").last()
  await search.fill("sendmessage")
  check(
    "palette search finds a function by name",
    (await page.locator("[data-flow-picker] button").first().innerText()).includes("$sendMessage"),
  )
  await search.press("Enter")
  await page.waitForSelector(".react-flow__node-call")
  const call = (await page.locator(".react-flow__node-call").getAttribute("data-id")) ?? ""
  check("Enter adds the picked function", call === "n4", call)
  const inspector = page.getByRole("complementary", { name: "Inspector" })
  check("the inspector opens on the new node", (await inspector.innerText()).includes("$sendMessage"))
  const first = inspector.locator("textarea, input:not([type=hidden])").first()
  await first.fill("$channelID")
  const second = inspector.locator("textarea").nth(1)
  await second.fill("Ping from the e2e flow")
  await page.waitForTimeout(150)
  check("inspector edits show on the node", (await node(page, call).innerText()).includes("Ping from the e2e flow"))
  await shot(page, "inspector")

  await node(page, "n2").click()
  const code = inspector.locator(".cm-content").first()
  await code.click()
  await page.keyboard.insertText("$let[x")
  await settle(page)
  check("a compile error lands on its node", (await node(page, "n2").locator("[data-node-error]").count()) === 1)
  check("the status shows the problem count", /problem/.test(await status(page)), await status(page))
  await shot(page, "error")
  await code.click()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.insertText("$let[x;1]")
  await settle(page)
  check("fixing the code clears the node error", (await node(page, "n2").locator("[data-node-error]").count()) === 0)

  await page.locator(".react-flow__pane").click({ position: { x: pane.width * 0.45, y: pane.height - 12 } })
  check("unsaved changes are flagged", await page.getByText("Unsaved", { exact: true }).isVisible())
  await page.keyboard.press("ControlOrMeta+s")
  await page.keyboard.press("ControlOrMeta+s")
  await page
    .getByText(/^Saved /)
    .first()
    .waitFor({ timeout: 15000 })
  const saved = readFlow("e2e")
  check(
    "save writes the flow file",
    saved.nodes.length === 5 &&
      saved.edges.some((e) => e.from === "n1" && e.port === "next" && e.to === "n2") &&
      saved.nodes.some((n) => n.id === "n4" && n.type === "call"),
    saved,
  )
  check("save writes the command file", existsSync(join(project, "commands/flows/e2e.js")))
  check("the unsaved flag clears", (await page.getByText("Unsaved", { exact: true }).count()) === 0)

  await page.reload()
  await page.waitForSelector('.react-flow__node[data-id="n4"]')
  check("reopening shows the saved graph", (await nodes(page)) === 5 && (await edges(page)) === 2)

  const disk = readFlow("e2e")
  writeFileSync(
    join(project, "flows/e2e.flow.json"),
    JSON.stringify({ ...disk, nodes: disk.nodes.filter((n: FlowNode) => n.id !== "n3") }, null, 2),
  )
  await page.waitForFunction(() => !document.querySelector('.react-flow__node[data-id="n3"]'), null, {
    timeout: 10000,
  })
  check("an external edit reloads a clean flow", (await nodes(page)) === 4)

  await page.evaluate(() => {
    const w = window as unknown as { reads: number }
    w.reads = 0
    navigator.clipboard.readText = () => {
      w.reads++
      return Promise.reject(new Error("blocked"))
    }
  })
  await node(page, "n2").click()
  await page.keyboard.press("ControlOrMeta+c")
  await page.locator(".react-flow__pane").click({ position: { x: pane.width * 0.45, y: pane.height - 12 } })
  await page.keyboard.press("ControlOrMeta+v")
  await page.waitForTimeout(150)
  check("paste adds a copy with a new id", (await node(page, "n5").count()) === 1 && (await nodes(page)) === 5)
  check(
    "Ctrl+V never asks the browser for clipboard access",
    (await page.evaluate(() => (window as unknown as { reads: number }).reads)) === 0,
  )
  await node(page, "n5").click()
  await page.keyboard.press("Delete")
  await page.waitForTimeout(100)
  check("Delete removes the selected node", (await node(page, "n5").count()) === 0)

  console.log("Context menus")
  const item = (name: string) => page.getByRole("menuitem", { name: new RegExp(`^${name}`) })
  const menuOn = async (id: string) => {
    const b = await node(page, id).boundingBox()
    if (!b) throw new Error(`node ${id} is not visible`)
    await node(page, id).dispatchEvent("contextmenu", { clientX: b.x + 12, clientY: b.y + 12, button: 2 })
  }
  await menuOn("n2")
  check("right-clicking a node opens our menu", await item("Duplicate").isVisible())
  await shot(page, "node-menu")
  await item("Duplicate").click()
  await page.waitForTimeout(150)
  check("Duplicate from the node menu adds a copy", (await node(page, "n6").count()) === 1)
  await menuOn("n6")
  await item("Delete").click()
  await page.waitForTimeout(150)
  check("Delete from the node menu removes it", (await node(page, "n6").count()) === 0)
  await menuOn("n1")
  await item("Disconnect").click()
  await page.waitForTimeout(150)
  check("Disconnect removes the node's wires", (await edges(page)) === 0)
  await page.keyboard.press("ControlOrMeta+z")
  await page.waitForTimeout(100)
  check("undo brings the wires back", (await edges(page)) === 2)
  await page
    .locator(".react-flow__pane")
    .click({ button: "right", position: { x: pane.width * 0.45, y: pane.height - 12 } })
  check("right-clicking the canvas opens our menu", await item("Add a node here").isVisible())
  await shot(page, "pane-menu")
  await item("Add a node here").click()
  check("Add a node here opens the node search", await page.getByLabel("Search nodes and functions").last().isVisible())
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: /^e2e/ }).click({ button: "right" })
  check("right-clicking a flow in the sidebar opens our menu", await item("Duplicate").isVisible())
  await shot(page, "sidebar-menu")
  await item("Duplicate").click()
  await page.waitForFunction(() => location.hash === "#/flows/e2e-copy", null, { timeout: 15000 })
  check("Duplicate from the sidebar creates a copy", existsSync(join(project, "flows/e2e-copy.flow.json")))
  await page.getByRole("button", { name: /^e2e-copy/ }).click({ button: "right" })
  await item("Rename").click()
  await page.getByLabel("New name for e2e-copy").fill("E2E-Copy")
  await page.getByLabel("New name for e2e-copy").press("Enter")
  check(
    "a case-only flow rename keeps the file",
    await until(() => readdirSync(join(project, "flows")).includes("E2E-Copy.flow.json")),
    readdirSync(join(project, "flows")),
  )
  await page
    .getByRole("button", { name: /^e2e\b/ })
    .first()
    .click({ button: "right" })
  await item("Rename").click()
  await page.getByLabel("New name for e2e", { exact: true }).fill("e2e-COPY")
  await page.getByLabel("New name for e2e", { exact: true }).press("Enter")
  check(
    "renaming onto a name that differs only in case is refused",
    await page.getByText("That name is taken").isVisible(),
  )
  await page.getByLabel("New name for e2e", { exact: true }).press("Escape")
  check("the refused rename keeps both flows", existsSync(join(project, "flows/e2e.flow.json")))
  await api("DELETE", "/api/flow?name=E2E-Copy")
}

const gallery = async (page: Page) => {
  console.log("Templates in the UI")
  await page.getByRole("button", { name: "Templates", exact: true }).click()
  await page.getByRole("dialog", { name: "Flow templates" }).getByRole("button", { name: /^Poll/ }).click()
  await page.waitForFunction(() => location.hash === "#/flows/poll", null, { timeout: 15000 })
  await page.waitForSelector(".react-flow__node-call")
  await settle(page)
  check("a template opens and compiles", (await status(page)) === "Compiles", await status(page))
  await shot(page, "template")
}

type Reply = Record<string, unknown>
type Step = [action: "say" | "click" | "pick" | "submit" | "slash" | "event", ...args: unknown[]]
const SIM: Record<string, [Step, string][]> = {
  welcome: [[["event", "guildMemberAdd"], "Glad to have you here"]],
  ticket: [
    [["say", "!ticket"], "Need help?"],
    [["click", "Open a ticket"], "ticket-form"],
    [["submit", { topic: "My bot is offline" }], "Your ticket is open"],
  ],
  leveling: [
    [["say", "!rank"], "Level 0"],
    ...Array.from({ length: 9 }, (_, i): [Step, string] => [["say", `message ${i}`], i === 8 ? "reached level" : ""]),
    [["say", "!rank"], "Level 1"],
  ],
  shop: [
    [["slash", "/shop"], "Shop"],
    [["pick", "shop-buy", ["potion"]], "You bought"],
  ],
  poll: [
    [["say", "!poll"], "Usage"],
    [["say", "!poll Pizza tonight?"], "Poll by"],
  ],
  verification: [
    [["say", "!verify-setup"], "Verify yourself"],
    [["click", "Verify", "dana"], "You are verified"],
    [["click", "Verify", "dana"], "already verified"],
  ],
  moderation: [
    [["slash", "/kick user:@charlie reason:spam"], "Member kicked"],
    [["slash", "/kick user:@alice", "bob"], "Kick Members permission"],
  ],
  "reaction-roles": [
    [["say", "!reaction-roles"], "Pick your roles"],
    [["event", "messageReactionAdd"], "now has the Member role"],
  ],
  giveaway: [
    [["say", "!giveaway Nitro"], "Giveaway: Nitro"],
    [["click", "Enter"], "You are in"],
    [["click", "Enter"], "already entered"],
    [["say", "!gend"], "won **Nitro**"],
  ],
  suggestion: [
    [["say", "!suggest"], "Usage"],
    [["say", "!suggest Add a music channel"], "New suggestion"],
  ],
}

const body = ([action, ...a]: Step) =>
  action === "say"
    ? { text: a[0], user: a[1] }
    : action === "click"
      ? { target: a[0], user: a[1] }
      : action === "slash"
        ? { input: a[0], user: a[1] }
        : action === "submit"
          ? { values: a[0], user: a[1] }
          : action === "pick"
            ? { customId: a[0], values: a[1], user: a[2] }
            : { name: a[0], data: a[1] }

const panels = async (page: Page) => {
  console.log("Panels")
  await page.goto(`${base}/#/flows/e2e`)
  await page.waitForSelector('.react-flow__node[data-id="n1"]')
  const list = page.getByRole("complementary", { name: "Flows" })
  const inspector = page.getByRole("complementary", { name: "Inspector" })
  const width = async () => (await page.locator(".react-flow").boundingBox())?.width ?? 0
  check(
    "a wide window shows the flow list and the inspector",
    (await list.isVisible()) && (await inspector.isVisible()),
  )
  const full = await width()
  await page.getByRole("button", { name: "Hide flow list" }).click()
  await page.getByRole("button", { name: "Hide inspector" }).click()
  check("hiding both panels gives the canvas their room", await until(async () => (await width()) > full + 500))
  await page.reload()
  await page.waitForSelector('.react-flow__node[data-id="n1"]')
  check("hidden panels stay hidden after a reload", !(await list.isVisible()) && !(await inspector.isVisible()))
  await page.getByRole("button", { name: "Show flow list" }).click()
  await page.getByRole("button", { name: "Show inspector" }).click()
  check("both panels come back", (await list.isVisible()) && (await inspector.isVisible()))
  await page.evaluate(() => {
    localStorage.removeItem("flows.list")
    localStorage.removeItem("flows.inspector")
  })
  await page.setViewportSize({ width: 820, height: 700 })
  await page.reload()
  await page.waitForSelector('.react-flow__node[data-id="n1"]')
  check("a narrow window starts with the flow list hidden", !(await list.isVisible()) && (await inspector.isVisible()))
  check("a narrow window keeps the canvas usable", (await width()) >= 400, await width())
  await shot(page, "narrow")
  await page.setViewportSize({ width: 1480, height: 900 })
  await page.evaluate(() => localStorage.removeItem("flows.list"))
  await page.reload()
  await page.waitForSelector('.react-flow__node[data-id="n1"]')
}

const templates = async () => {
  console.log("Templates compile and run on the simulator")
  for (const t of TEMPLATES)
    for (const flow of t.flows) {
      const r = await api<{ errors: unknown[]; saved: string[] }>("PUT", "/api/flow", { flow })
      check(`${t.id}: ${flow.name} compiles with no errors`, !r.errors.length && r.saved.length > 0, r.errors)
    }
  await api("DELETE", "/api/flow?name=e2e")
  const start = await api<{ commands: number; warnings: string[] }>("POST", "/api/sim/start", {})
  check("the simulator loads every flow", !start.warnings.length, start.warnings)
  for (const t of TEMPLATES) {
    await api("POST", "/api/sim/reset", {})
    let seen = 0
    for (const [step, want] of SIM[t.id] ?? []) {
      let r = await api<{ replies: Reply[] }>("POST", `/api/sim/${step[0]}`, body(step))
      for (let tick = 0; want && tick < 8 && !JSON.stringify(r.replies.slice(seen)).includes(want); tick++)
        r = await api<{ replies: Reply[] }>("POST", "/api/sim/event", { name: "shardResume" })
      const fresh = r.replies.slice(seen)
      seen = r.replies.length
      if (!want) continue
      const ok = JSON.stringify(fresh).includes(want)
      check(`${t.id}: ${step[0]} ${JSON.stringify(step[1])} replies with "${want}"`, ok, fresh)
    }
  }
}

const perf = async (page: Page) => {
  console.log("Performance with 300 nodes")
  await api("POST", "/api/sim/stop", {})
  const list: FlowNode[] = [{ id: "trigger", type: "trigger", position: { x: 0, y: 0 } } as FlowNode]
  const links: FlowDoc["edges"] = []
  for (let i = 1; i < 300; i++) {
    const position = { x: (i % 20) * 320, y: Math.floor(i / 20) * 200 }
    list.push(
      (i % 2
        ? { id: `n${i}`, type: "code", position, data: { code: `$let[v${i};$math[${i} * 2]]` } }
        : {
            id: `n${i}`,
            type: "call",
            position,
            data: { fn: "$setUserVar", args: ["xp", `$math[${i}+1]`] },
          }) as FlowNode,
    )
    links.push({ from: i === 1 ? "trigger" : `n${i - 1}`, port: "next", to: `n${i}` })
  }
  const big: FlowDoc = { version: 1, name: "big", trigger: { kind: "prefix", name: "big" }, nodes: list, edges: links }
  writeFileSync(join(project, "flows/big.flow.json"), JSON.stringify(big))
  await page.goto(`${base}/#/flows/big`)
  await page.waitForSelector('.react-flow__node[data-id="n299"]', { state: "attached", timeout: 30000 })
  await settle(page)
  check("a 300-node chain compiles", (await status(page)) === "Compiles", await status(page))
  await page.waitForTimeout(500)

  type W = { f: number[]; lt: number[]; run: boolean; po: PerformanceObserver }
  const measure = async (act: () => Promise<void>) => {
    await page.evaluate(() => {
      const w = window as unknown as W
      w.f = []
      w.lt = []
      w.run = true
      let last = performance.now()
      const tick = (t: number) => {
        w.f.push(t - last)
        last = t
        if (w.run) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
      w.po = new PerformanceObserver((l) => {
        for (const e of l.getEntries()) w.lt.push(e.duration)
      })
      w.po.observe({ type: "longtask" })
    })
    await act()
    const r = await page.evaluate(() => {
      const w = window as unknown as W
      w.run = false
      w.po.disconnect()
      return { f: w.f.slice(1), lt: w.lt }
    })
    const sorted = [...r.f].sort((x, y) => x - y)
    const at = (q: number) => +(sorted[Math.floor(sorted.length * q)] ?? 0).toFixed(1)
    return { median: at(0.5), p95: at(0.95), frames: r.f.length, longest: Math.round(Math.max(0, ...r.lt)) }
  }
  const attempt = async (
    name: string,
    ok: (m: Awaited<ReturnType<typeof measure>>) => boolean,
    act: () => Promise<void>,
  ) => {
    const runs = []
    for (let i = 0; i < 3; i++) {
      const m = await measure(act)
      runs.push(m)
      console.log(
        `       ${name}: median ${m.median} ms, p95 ${m.p95} ms, ${m.frames} frames, longest task ${m.longest} ms`,
      )
      if (ok(m)) break
    }
    return runs
  }
  const visibleNode = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll<HTMLElement>(".react-flow__node-code")].find((e) => {
          const r = e.getBoundingClientRect()
          return (
            r.left > 300 &&
            r.right < 1000 &&
            r.top > 80 &&
            r.bottom < 800 &&
            document
              .elementFromPoint(r.left + r.width / 2, r.top + Math.min(20, r.height / 3))
              ?.closest(".react-flow__node") === e
          )
        })?.dataset.id,
    )
  const smooth = (m: { p95: number }) => m.p95 < 20

  const drag = await attempt("drag one node", smooth, async () => {
    const id = await visibleNode()
    const box = id ? await node(page, id).boundingBox() : null
    if (!box) throw new Error("no visible node to drag")
    await page.mouse.move(box.x + box.width / 2, box.y + Math.min(20, box.height / 3))
    await page.mouse.down()
    const t0 = Date.now()
    for (let k = 0; Date.now() - t0 < 2000; k++) {
      await page.mouse.move(
        box.x + box.width / 2 + Math.sin(k / 10) * 160,
        box.y + Math.min(20, box.height / 3) + Math.cos(k / 10) * 100,
      )
      await page.waitForTimeout(8)
    }
    await page.mouse.up()
  })
  check("dragging a node in a 300-node flow keeps p95 frame time under 20 ms", drag.some(smooth), drag)

  const p = (await page.locator(".react-flow__pane").boundingBox()) ?? { x: 0, y: 0, width: 800, height: 600 }
  const pan = await attempt("pan", smooth, async () => {
    const spot = await page.evaluate(({ x, y, width, height }) => {
      for (let gy = y + height - 40; gy > y + 40; gy -= 23)
        for (let gx = x + 40; gx < x + width - 200; gx += 37)
          if (document.elementFromPoint(gx, gy)?.classList.contains("react-flow__pane")) return { x: gx, y: gy }
      return null
    }, p)
    if (!spot) throw new Error("no empty canvas spot to pan from")
    await page.mouse.move(spot.x, spot.y)
    await page.mouse.down()
    const t1 = Date.now()
    for (let k = 0; Date.now() - t1 < 2000; k++) {
      await page.mouse.move(spot.x + Math.sin(k / 10) * 150, spot.y + Math.cos(k / 10) * 100)
      await page.waitForTimeout(8)
    }
    await page.mouse.up()
  })
  check("panning a 300-node flow keeps p95 frame time under 20 ms", pan.some(smooth), pan)

  const zoom = await attempt("zoom", smooth, async () => {
    await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2)
    for (let i = 0; i < 16; i++) {
      await page.mouse.wheel(0, i < 8 ? -120 : 120)
      await page.waitForTimeout(80)
    }
  })
  check("zooming a 300-node flow keeps p95 frame time under 20 ms", zoom.some(smooth), zoom)

  const typed = await attempt(
    "typing in the inspector",
    (m) => m.longest <= 50,
    async () => {
      const id = await visibleNode()
      if (!id) throw new Error("no visible node to edit")
      const b = await node(page, id).boundingBox()
      if (!b) throw new Error("node is not visible")
      await page.mouse.click(b.x + b.width / 2, b.y + Math.min(20, b.height / 3))
      await page.getByRole("complementary", { name: "Inspector" }).locator(".cm-content").first().click()
      await page.keyboard.press("End")
      await page.keyboard.type(" $username typed", { delay: 30 })
      await page.waitForTimeout(400)
    },
  )
  check(
    "typing in the inspector has no long task over 50 ms",
    typed.some((m) => m.longest <= 50),
    typed,
  )
}

let code = 0
try {
  setup()
  build()
  const started = await startServer()
  base = new URL(started.url).origin
  const res = await fetch(started.url, { redirect: "manual" })
  cookie = (res.headers.get("set-cookie") ?? "").split(";")[0] ?? ""
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1480, height: 900 } })
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.goto(started.url)
  await page.goto(`${base}/#/flows`)
  await page.getByText("Build a bot with Flows").waitFor({ timeout: 30000 })
  check("an empty project shows the template gallery", true)
  await editor(page)
  await panels(page)
  await gallery(page)
  await templates()
  await perf(page)
  check("no page errors", !errors.length, errors)
  await browser.close()
} catch (e) {
  failures.push(String(e))
  console.error(e)
} finally {
  killTree(server)
  try {
    rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
  } catch (e) {
    console.log(`could not remove ${tmp}: ${(e as Error).message}`)
  }
}
console.log(`\n${passed} passed, ${failures.length} failed`)
if (failures.length) code = 1
process.exit(code)
