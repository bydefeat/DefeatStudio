import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"
import { chromium, type Page } from "playwright"

const UI_DIR = resolve(fileURLToPath(new URL(".", import.meta.url)), "..")
const REPO = resolve(UI_DIR, "../..")
const DEFEATSCRIPT = resolve(process.env.DEFEATSCRIPT_DIR ?? join(REPO, "../DefeatScript"))
let PORT = Number(process.env.E2E_PORT ?? 0)
const SHOTS = process.env.E2E_SHOTS
const VITE = join(dirname(createRequire(import.meta.url).resolve("vite/package.json")), "bin/vite.js")

type Reply = Record<string, unknown>
type Example = { input: string; code: string; reply: Reply[] }

const GUIDES = JSON.parse(readFileSync(join(UI_DIR, "e2e/guides.json"), "utf8")) as Record<string, Example>
const guide = (file: string, fn: string, index: number) => GUIDES[`${file}/${fn}/${index}`] as Example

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

const tmp = mkdtempSync(join(tmpdir(), "defeat-studio-e2e-"))
const project = join(tmp, "project")
const ui = join(tmp, "ui")

const FAKE_BOT = `import { appendFileSync, mkdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { compile, Registry, run, stdlib } from "@bydefeat/defeatscript/core"

const registry = new Registry(...stdlib)
const file = resolve("commands/ping.ds")
mkdirSync(".defeat", { recursive: true })
console.log("Logged in as FakeBot#0001 (no Discord connection)")
let n = 0
const tick = async () => {
  n++
  const program = compile(readFileSync(file, "utf8").trimEnd(), registry)
  const out = await run(program, {
    trace: process.env.DEFEAT_TRACE
      ? { command: "ping", file, emit: (e) => appendFileSync(".defeat/trace.jsonl", JSON.stringify(e) + "\\n") }
      : undefined,
  })
  console.log("[" + n + "] !ping -> " + out)
  if (n === 2) console.error("warning: fake rate limit reached")
}
await tick()
setInterval(tick, 600)
`

const setup = () => {
  mkdirSync(join(project, "commands"), { recursive: true })
  mkdirSync(join(project, "node_modules/@bydefeat"), { recursive: true })
  symlinkSync(DEFEATSCRIPT, join(project, "node_modules/@bydefeat/defeatscript"), "junction")
  symlinkSync(join(REPO, "packages/studio"), join(project, "node_modules/@bydefeat/defeat.studio"), "junction")
  writeFileSync(
    join(project, "package.json"),
    JSON.stringify({
      name: "e2e-bot",
      private: true,
      type: "module",
      scripts: { start: "node bot.mjs" },
      dependencies: { "@bydefeat/defeatscript": "*" },
    }),
  )
  writeFileSync(join(project, "bot.mjs"), FAKE_BOT)
  writeFileSync(join(project, "commands/ping.ds"), "$let[x;21]\nPong! $math[$get[x] * 2]\n")
  const handler = (name: string, code: string) =>
    `export default ${JSON.stringify({ type: "interactionCreate", name, code })}\n`
  writeFileSync(join(project, "commands/yes.js"), handler("yes", guide("interaction", "$customID", 1).code))
  writeFileSync(
    join(project, "commands/color.js"),
    handler("color", guide("interaction", "$interactionUpdate", 1).code),
  )
}

const build = () => {
  const r = spawnSync("node", [VITE, "build", "--outDir", ui, "--emptyOutDir", "--logLevel", "error"], {
    cwd: UI_DIR,
    stdio: "inherit",
  })
  if (r.status !== 0) throw new Error("vite build failed")
}

const startServer = (cwd = project) =>
  new Promise<{ child: ChildProcess; url: string }>((done, fail) => {
    const child = spawn(
      "node",
      [join(DEFEATSCRIPT, "dist/cli.js"), "studio", "--no-open", "--port", process.env.E2E_PORT ?? "0"],
      {
        cwd,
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
  })

const killTree = (child?: ChildProcess) => {
  if (!child?.pid || child.exitCode !== null) return
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" })
  else child.kill("SIGTERM")
}

const ACTION = /\/api\/sim\/(say|slash|click|pick|submit|event)$/

const act = async (page: Page, doIt: () => Promise<unknown>) => {
  const res = page.waitForResponse((r) => ACTION.test(new URL(r.url()).pathname), { timeout: 60000 })
  await doIt()
  const r = await res
  return ((await r.json()) as { replies?: Reply[]; error?: string }).replies ?? []
}

const setCode = async (page: Page, code: string) => {
  await page.locator(".cm-content").click()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.press("Delete")
  await page.keyboard.insertText(code)
}

const choose = async (page: Page, label: string, option: string | RegExp) => {
  await page.getByLabel(label, { exact: true }).click()
  await page.getByRole("option", { name: option, exact: typeof option === "string" }).click()
}

const setTrigger = async (page: Page, type: string, name?: string) => {
  await choose(
    page,
    "Trigger",
    type === "" ? "Prefix command" : type === "interactionCreate" ? "Interaction or slash command" : type,
  )
  if (name !== undefined) await page.getByLabel(type === "" ? "Command name" : "Custom ID or command name").fill(name)
}

const say = (page: Page, text: string) =>
  act(page, async () => {
    const box = page.getByLabel("Message")
    await box.fill(text)
    await box.press("Enter")
  })

const lastTurn = (page: Page) => page.locator("[data-turn]").last()
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `e2e-${name}.png`) })
}

const example = async (page: Page, label: string, ex: Example, type = "", name?: string) => {
  await setTrigger(page, type, name ?? (type === "" ? (/^!(\S+)/.exec(ex.input)?.[1] ?? "test") : ""))
  await setCode(page, ex.code)
  const replies = await say(page, ex.input)
  check(`${label}: replies match the guide`, isDeepStrictEqual(replies, ex.reply), { got: replies, want: ex.reply })
  return replies
}

const playground = async (page: Page) => {
  console.log("Playground")
  await page.waitForSelector('[data-status="Live"]', { timeout: 60000 })
  check("session starts live", true)
  check(
    "project commands listed",
    (await page.locator("[data-commands]").getAttribute("data-commands")) === "4" &&
      (await page.locator('[data-tip="commands/ping.ds"]').count()) === 1,
  )

  writeFileSync(join(project, "commands/hello.ds"), "Hello from a file")
  await page.getByRole("button", { name: "Files changed, reload project" }).waitFor({ timeout: 10000 })
  check("file changes are noticed", true)
  await page.getByRole("button", { name: "Files changed, reload project" }).click()
  await page.waitForSelector('[data-commands="5"]', { timeout: 30000 })
  check("reload project loads the new file", await page.locator('[data-tip="commands/hello.ds"]').isVisible())
  const hello = await say(page, "!hello")
  check("project .ds command runs", hello.at(-1)?.content === "Hello from a file", hello)

  const embed = guide("embed", "$description", 1)
  await example(page, "embed", embed)
  check(
    "embed rendered",
    await lastTurn(page).getByText("Server maintenance tonight at 22:00", { exact: true }).isVisible(),
  )
  check("user message shown", await lastTurn(page).getByText(embed.input, { exact: true }).isVisible())
  await shot(page, "embed")

  const buttons = guide("component", "$addActionRow", 1)
  const vote = await example(page, "buttons", buttons)
  const clicked = await act(page, () => lastTurn(page).getByRole("button", { name: "Agree" }).click())
  const agreed = guide("interaction", "$customID", 1).reply
  check("button click reply", isDeepStrictEqual(clicked.slice(vote.length), agreed), clicked)
  check("click shown as an action", await lastTurn(page).getByText("clicks the Agree button").isVisible())
  check("click reply rendered", await lastTurn(page).getByText("You agreed", { exact: true }).isVisible())

  const select = guide("component", "$addStringSelectMenu", 1)
  const menu = await example(page, "select", select)
  await lastTurn(page).getByRole("button", { name: "Pick a color" }).click()
  const picked = await act(page, () => lastTurn(page).getByRole("option", { name: "Red" }).click())
  check(
    "select pick reply",
    isDeepStrictEqual(picked.slice(menu.length), [{ edited: true, content: "You chose red" }]),
    picked,
  )
  check(
    "pick rendered",
    await lastTurn(page)
      .getByText(/^You chose red/)
      .isVisible(),
  )
  await shot(page, "select")

  const modal = guide("interaction", "$awaitModalSubmit", 1)
  const shown = await example(page, "modal", { ...modal, reply: modal.reply.slice(0, 1) }, "interactionCreate", "")
  check("modal shown", shown.length === 1 && "modal" in (shown[0] ?? {}))
  const dialog = page
    .getByText("Your name", { exact: true })
    .locator("xpath=ancestor::div[contains(@class,'max-w-')][1]")
  await dialog.locator("input").fill("Alice")
  await shot(page, "modal")
  const submitted = await act(page, () => dialog.getByRole("button", { name: "Submit" }).click())
  check("modal submit replies match the guide", isDeepStrictEqual(submitted, modal.reply), submitted)
  check("modal reply rendered", await lastTurn(page).getByText("Hi Alice!", { exact: true }).isVisible())

  const slash = guide("interaction", "$option", 1)
  await example(page, "slash", slash, "interactionCreate", "")
  check("slash rendered", await lastTurn(page).getByText("Hello Alice! Shout: true", { exact: true }).isVisible())

  const loop = guide("control", "$loop", 1)
  await example(page, "loop", loop)
  const loopRow = page.locator('[data-fn="$loop"]').first()
  await loopRow.waitFor()
  const getRows = page.locator("[data-run]").first().locator('[data-fn="$get"]')
  check("trace shows nested $get calls under $loop", (await getRows.count()) === 5, await getRows.count())
  const pad = async (l: ReturnType<Page["locator"]>) =>
    Number.parseInt(await l.evaluate((e) => getComputedStyle(e).paddingLeft), 10)
  check("nested rows are indented", (await pad(getRows.first())) > (await pad(loopRow)))
  await loopRow.click()
  const span = (await page.locator(".cm-trace-span").allTextContents()).join("")
  check(
    "clicking a call selects its span in the editor",
    span === loop.code.slice(0, span.length) && span.startsWith("$loop["),
    span,
  )
  check(
    "trace row shows line:col",
    (await loopRow.textContent())?.includes("1:1") ?? false,
    await loopRow.textContent(),
  )
  await shot(page, "loop-trace")

  const before = await page.locator("[data-turn]").count()
  const again = await act(page, () => page.keyboard.press("ControlOrMeta+Enter"))
  check(
    "Ctrl+Enter runs the last input again",
    (await page.locator("[data-turn]").count()) === before + 1 && again.length === 2,
  )

  await choose(page, "Filter by command", "countdown")
  const runs = page.locator("[data-run]")
  check("trace filter by command", (await runs.count()) === 2, await runs.count())
  await choose(page, "Filter by command", "All commands")

  const tryEx = guide("control", "$try", 1)
  await example(page, "error caught by $try", tryEx)
  await page.locator('[data-fn="$jsonParse"]').first().waitFor()
  check(
    "trace marks the failing call",
    ((await page.locator('[data-fn="$jsonParse"]').first().textContent()) ?? "").includes("Invalid JSON"),
  )

  await setTrigger(page, "", "boom")
  await setCode(page, "$jsonParse[oops] after")
  const boom = await say(page, "!boom")
  check("uncaught runtime error gives no reply", boom.length === 0, boom)
  check("no reply shown", await lastTurn(page).getByText("No reply").isVisible())
  await page.waitForTimeout(300)
  check("trace run has an error badge", await page.locator("[data-run]").first().getByText("1 error").isVisible())

  await setCode(page, "$nope[1] Hi")
  await page.waitForSelector('[data-problems="1"]', { timeout: 10000 })
  check("lint shows the unknown function", await page.locator(".cm-lintRange-error").first().isVisible())
  let calls = 0
  const count = (r: { url: () => string }) => {
    if (ACTION.test(new URL(r.url()).pathname)) calls++
  }
  page.on("request", count)
  await page.getByLabel("Message").fill("!boom")
  await page.getByLabel("Message").press("Enter")
  await page.getByText("Fix the errors in the editor first").last().waitFor()
  page.off("request", count)
  check("compile errors block the reload and explain why", calls === 0)
  await shot(page, "errors")

  await setTrigger(page, "", "who")
  await setCode(page, "I am $username")
  await choose(page, "Acting user", /bob/i)
  const who = await say(page, "!who")
  check("user switcher acts as bob", who.at(-1)?.content === "I am bob", who)
  await choose(page, "Acting user", /alice/i)

  await setTrigger(page, "", "log")
  await setCode(page, "$log[hello from the log]logged")
  await say(page, "!log")
  await page.getByRole("tab", { name: /Logs/ }).click()
  await page.getByText("hello from the log").first().waitFor({ timeout: 10000 })
  check("sim logs shown", true)
  await page.getByRole("tab", { name: /Trace/ }).click()

  const voice = guide("channel", "$channelVoiceMemberIDs", 1)
  await setTrigger(page, "voiceStateUpdate")
  await setCode(page, voice.code)
  await page.getByLabel("Message").click()
  const fired = await act(page, async () => {
    await page.getByRole("button", { name: "Fire event" }).click()
    await page.getByLabel("Search events").fill("voiceState")
    await page.getByRole("button", { name: /^voiceStateUpdate/ }).click()
    await page.getByRole("button", { name: "Fire voiceStateUpdate" }).click()
  })
  check("event replies match the guide", isDeepStrictEqual(fired, voice.reply), fired)
  check("event shown in the channel", await lastTurn(page).getByText("event fired").isVisible())

  const turns = await page.locator("[data-turn]").count()
  await page.getByRole("button", { name: "Reset" }).click()
  await page.waitForFunction(() => document.querySelectorAll("[data-turn]").length === 0)
  check("reset clears the channel", turns > 0)
  await page.getByRole("button", { name: "Clear" }).first().click()
  check("trace clear", (await page.locator("[data-run]").count()) === 0)
}

const bot = async (page: Page) => {
  console.log("Bot")
  await page.goto(page.url().replace(/#.*$/, "#/bot"))
  await page.getByRole("button", { name: "Start bot" }).click()
  await page.waitForSelector('[data-bot-status="running"]', { timeout: 30000 })
  check("bot running", true)
  await page.getByText("Logged in as FakeBot#0001").waitFor({ timeout: 30000 })
  check("stdout logs stream in", true)
  await page.locator('[data-stream="stderr"]').first().waitFor({ timeout: 30000 })
  check(
    "stderr lines styled",
    (await page.locator('[data-stream="stderr"]').first().textContent())?.includes("rate limit") ?? false,
  )
  await page.locator('[data-fn="$math"]').first().waitFor({ timeout: 30000 })
  check("live trace shows runs", true)
  const math = (await page.locator('[data-fn="$math"]').first().textContent()) ?? ""
  check("trace shows line:col from the .ds file", math.includes("2:7"), math)
  check(
    "trace header shows the file",
    await page.locator("[data-run]").first().getByText("commands/ping.ds").isVisible(),
  )
  check("nested call under $math", (await page.locator('[data-fn="$get"]').count()) > 0)
  await page.getByLabel("Filter logs").fill("rate limit")
  check("log filter", (await page.locator("[data-logs] > div").count()) === 1)
  await page.getByLabel("Filter logs").fill("")
  await shot(page, "bot-running")
  await page.getByRole("button", { name: "Stop bot" }).click()
  await page.waitForSelector('[data-bot-status="stopped"]', { timeout: 30000 })
  check("bot stops", (await page.locator('[data-bot-status="stopped"]').textContent())?.startsWith("Stopped") ?? false)
  const status = await page.evaluate(() => fetch("/api/bot").then((r) => r.json()))
  check("server reports the bot stopped", status.running === false)
  await shot(page, "bot-stopped")
}

let server: ChildProcess | undefined
let code = 0
const browser = await chromium.launch()
try {
  setup()
  build()
  const started = await startServer()
  server = started.child
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on("pageerror", (e) => check(`no page error: ${e.message}`, false))
  await page.goto(`${started.url}#/playground`)
  await playground(page)
  await bot(page)
  killTree(server)
  await new Promise((r) => setTimeout(r, 800))
  console.log("Without DefeatScript")
  const bare = join(tmp, "bare")
  mkdirSync(join(bare, "node_modules/@bydefeat"), { recursive: true })
  symlinkSync(join(REPO, "packages/studio"), join(bare, "node_modules/@bydefeat/defeat.studio"), "junction")
  writeFileSync(
    join(bare, "package.json"),
    JSON.stringify({ name: "bare", private: true, dependencies: { "@bydefeat/defeatscript": "*" } }),
  )
  const second = await startServer(bare)
  server = second.child
  await page.goto(`${second.url}#/playground`)
  await page.getByText("DefeatScript is not installed in this project").waitFor({ timeout: 30000 })
  check("missing DefeatScript explained", await page.getByText("npm i @bydefeat/defeatscript").isVisible())
  check(
    "code check explains the missing package",
    await page.getByText("Install DefeatScript to check this code").isVisible(),
  )
  await shot(page, "not-installed")
} catch (e) {
  failures.push(String(e))
  console.error(e)
} finally {
  await browser.close()
  killTree(server)
  await new Promise((r) => setTimeout(r, 500))
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  console.log(`\n${passed} passed, ${failures.length} failed`)
  if (failures.length) code = 1
}
process.exit(code)
