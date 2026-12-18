import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"
import { chromium, type Page } from "playwright"
import { TEMPLATES } from "../src/flows/templates"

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
  const pong = await say(page, "!ping")
  await page.getByText("The code in the editor has problems").last().waitFor()
  check("compile errors in the editor still run the project's commands", pong.at(-1)?.content === "Pong! 42", pong)
  check(
    "the status says the editor code is not loaded",
    await page.locator('[data-status="Editor code not loaded"]').isVisible(),
  )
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

const templates = async (page: Page) => {
  console.log("Templates in the Playground")
  await page.evaluate(() => {
    location.hash = "#/flows"
  })
  await page.getByRole("button", { name: "Templates", exact: true }).click()
  await page.getByRole("dialog", { name: "Flow templates" }).getByRole("button", { name: /^Shop/ }).click()
  await page.waitForFunction(() => location.hash === "#/flows/shop", null, { timeout: 15000 })
  await page.getByRole("button", { name: "Run in Playground" }).click()
  await page.waitForFunction(() => location.hash === "#/playground")
  const composer = page.getByRole("textbox", { name: "Message", exact: true })
  check(
    "Run in Playground prefills the flow's command",
    await until(async () => (await composer.inputValue()) === "/shop", 15000),
    await composer.inputValue(),
  )
  const chips = await page.locator("[data-commands] ~ span").count()
  check(
    "Run in Playground loads the new flows into the session",
    (await page.locator("[data-commands]").getAttribute("data-commands")) === String(chips),
    { commands: await page.locator("[data-commands]").innerText(), chips },
  )
  check(
    "no reload is needed after Run in Playground",
    !(await page.getByRole("button", { name: /Files changed/ }).count()),
  )
  const shop = await act(page, () => composer.press("Enter"))
  check("/shop replies with the shop", JSON.stringify(shop).includes('"title":"Shop"'), shop)
  const select = lastTurn(page).locator(".dc-box").first()
  await select.click()
  const menu = page.locator('[role="listbox"]').last()
  await menu.waitFor()
  const room = await page.evaluate(() => {
    const list = document.querySelectorAll('[role="listbox"]')
    const box = list[list.length - 1]?.getBoundingClientRect()
    const input = document.querySelector('textarea[aria-label="Message"]')?.getBoundingClientRect()
    return box && input ? { bottom: box.bottom, top: box.top, composer: input.top } : null
  })
  check(
    "a select menu near the composer opens upward and stays visible",
    !!room && room.bottom <= room.composer && room.top >= 0,
    room,
  )
  check("select options show their emoji and description", (await menu.innerText()).includes("100 coins"))
  const bought = await act(page, () => menu.getByRole("option", { name: /Sword/ }).click())
  check(
    "buying the sword charges its price",
    JSON.stringify(bought).includes("You bought a **sword** for 100 coins. 150 coins left."),
    bought,
  )
  const size = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    inner: innerWidth,
    chat: document.querySelector('textarea[aria-label="Message"]')?.getBoundingClientRect().right ?? 0,
  }))
  check(
    "long trace rows never widen the page",
    size.width <= size.inner && size.chat <= size.inner && size.chat > 0,
    size,
  )
  await shot(page, "shop")
  await page.getByRole("tab", { name: /^Trace/ }).click()
  check(
    "a slash flow's trace names its flow file",
    await until(async () => (await page.locator('[data-run-file="flows/shop.flow.json"]').count()) > 0),
    await page.locator("[data-run-file]").allInnerTexts(),
  )
  check(
    "a component flow's trace names its flow file",
    (await page.locator('[data-run-file="flows/shop-buy.flow.json"]').count()) > 0,
  )

  const api = (path: string, body?: unknown) =>
    page.evaluate(
      async ([p, b]) => {
        const r = await fetch(p as string, {
          method: b === undefined ? "DELETE" : "POST",
          headers: { "content-type": "application/json" },
          body: b === undefined ? undefined : JSON.stringify(b),
        })
        return (await r.json()) as { replies?: Reply[]; error?: string }
      },
      [path, body] as const,
    )
  for (const t of TEMPLATES)
    for (const flow of t.flows) {
      const saved = await page.evaluate(
        (f) =>
          fetch("/api/flow", { method: "PUT", headers: { "content-type": "application/json" }, body: f }).then((r) =>
            r.json(),
          ),
        JSON.stringify({ flow }),
      )
      check(`${t.id}: ${flow.name} saves with no problems`, saved.errors?.length === 0, saved.error ?? saved.errors)
    }
  await api("/api/sim/start", {})
  type Step = [string, Record<string, unknown>, string | RegExp | null]
  const SCENARIOS: Record<string, Step[]> = {
    welcome: [
      [
        "event",
        { name: "guildMemberAdd" },
        /Welcome <@\d+>!.*"title":"Welcome to [^"]+".*Glad to have you here, \*\*\w+\*\*\. You are member number \d+\./,
      ],
    ],
    ticket: [
      ["say", { text: "!ticket" }, '"custom_id":"ticket-open"'],
      ["click", { target: "ticket-open" }, '"custom_id":"ticket-form"'],
      [
        "submit",
        { values: { topic: "My bot is offline" }, customId: "ticket-form" },
        /opened this ticket: My bot is offline","channel":"ticket-alice".*Your ticket is open: <#\d+>/,
      ],
    ],
    leveling: [
      ["say", { text: "!rank" }, /"title":"Level 0".*\*\*10\*\* XP, 90 XP to the next level/],
      ...Array.from(
        { length: 9 },
        (_, i): Step => ["say", { text: `hello ${i}` }, i === 8 ? "reached level **1**" : null],
      ),
      ["say", { text: "!rank" }, /"title":"Level 1".*\*\*110\*\* XP, 90 XP to the next level/],
    ],
    shop: [
      ["slash", { input: "/shop" }, "You have **250** coins."],
      ["pick", { customId: "shop-buy", values: ["sword"] }, "You bought a **sword** for 100 coins. 150 coins left."],
      ["pick", { customId: "shop-buy", values: ["shield"] }, "You bought a **shield** for 80 coins. 70 coins left."],
      ["pick", { customId: "shop-buy", values: ["potion"] }, "You bought a **potion** for 20 coins. 50 coins left."],
      ["pick", { customId: "shop-buy", values: ["sword"] }, "You need 100 coins for that, you have 50."],
      ["slash", { input: "/shop" }, "You have **50** coins."],
    ],
    poll: [
      ["say", { text: "!poll" }, "Usage: `!poll <question>`"],
      [
        "say",
        { text: "!poll Pizza tonight?" },
        /Poll by \*\*alice\*\*.*"question":\{"text":"Pizza tonight\?"\}.*"Yes".*"No"/,
      ],
    ],
    verification: [
      ["say", { text: "!verify-setup" }, "Verify yourself"],
      ["click", { target: "verify", user: "dana" }, "You are verified, welcome in!"],
      ["click", { target: "verify", user: "dana" }, "You are already verified."],
    ],
    moderation: [
      ["slash", { input: "/kick user:@charlie reason:spam", user: "bob" }, "You need the Kick Members permission."],
      ["slash", { input: "/kick user:@alice" }, "You cannot kick yourself."],
      ["slash", { input: "/kick user:@charlie reason:spam" }, /"title":"Member kicked".*was kicked by.*"value":"spam"/],
    ],
    "reaction-roles": [
      ["say", { text: "!reaction-roles" }, /"title":"Pick your roles".*"reactions":\["✅","🎮"\]/],
      ["event", { name: "messageReactionAdd" }, /<@\d+> now has the Member role\./],
    ],
    giveaway: [
      ["say", { text: "!gend" }, "Nobody entered the giveaway."],
      ["say", { text: "!giveaway Nitro" }, "Giveaway: Nitro"],
      ["click", { target: "giveaway-enter" }, "You are in! Good luck."],
      ["click", { target: "giveaway-enter" }, "You already entered."],
      ["say", { text: "!gend" }, /Drawing in 3….*Drawing in 2….*Drawing in 1….*won \*\*Nitro\*\*!/],
    ],
    suggestion: [
      ["say", { text: "!suggest" }, "Usage: `!suggest <idea>`"],
      [
        "say",
        { text: "!suggest Add a music channel" },
        /"title":"New suggestion","description":"Add a music channel".*"reactions":\["👍","👎"\]/,
      ],
    ],
  }
  for (const t of TEMPLATES) {
    const steps = SCENARIOS[t.id]
    check(`${t.id}: has a scenario`, !!steps)
    await api("/api/sim/reset", {})
    let seen = 0
    for (const [action, body, want] of steps ?? []) {
      let r = await api(`/api/sim/${action}`, body)
      const done = () => {
        const fresh = JSON.stringify((r.replies ?? []).slice(seen))
        return !want || (typeof want === "string" ? fresh.includes(want) : want.test(fresh))
      }
      for (let tick = 0; !done() && tick < 12; tick++) {
        await new Promise((ok) => setTimeout(ok, 400))
        r = await api("/api/sim/event", { name: "shardResume" })
      }
      const ok = done()
      const fresh = (r.replies ?? []).slice(seen)
      seen = r.replies?.length ?? seen
      if (want) check(`${t.id}: ${action} ${JSON.stringify(body)}`, ok, r.error ?? fresh)
    }
  }
  for (const t of TEMPLATES) for (const flow of t.flows) await api(`/api/flow?name=${flow.name}`)
  await api("/api/sim/stop", {})
  await page.getByRole("button", { name: "Clear", exact: true }).first().click()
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
  await templates(page)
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
