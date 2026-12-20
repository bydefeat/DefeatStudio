import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import type { FlowDoc } from "@bydefeat/defeat.studio/core"
import { chromium, type Locator, type Page } from "playwright"
import { TEMPLATES as MESSAGES } from "../src/designer/templates"
import { build as buildFlow, TEMPLATES as FLOWS } from "../src/flows/templates"

const UI_DIR = resolve(fileURLToPath(new URL(".", import.meta.url)), "..")
const REPO = resolve(UI_DIR, "../..")
const DEFEATSCRIPT = resolve(process.env.DEFEATSCRIPT_DIR ?? join(REPO, "../DefeatScript"))
const VITE = join(dirname(createRequire(import.meta.url).resolve("vite/package.json")), "bin/vite.js")
const OUT = resolve(process.argv[2] ?? "shots")
const ONLY = process.env.SHOTS_ONLY?.split(",")
const THEMES = (process.env.SHOTS_THEME?.split(",") ?? ["light", "dark"]) as ("light" | "dark")[]

const tmp = mkdtempSync(join(tmpdir(), "defeat-studio-shots-"))
const ui = process.env.DEFEAT_STUDIO_UI ?? join(tmp, "ui")
const failures: string[] = []
const taken: string[] = []

const BOT = `import { createRequire } from "node:module"
import { resolve } from "node:path"
import { createSim } from "@bydefeat/defeat.sim"

const require = createRequire(import.meta.url)
const DefeatScript = require("@bydefeat/defeatscript")
if (process.env.DEFEAT_TRACE) process.env.DEFEAT_TRACE_FILE ??= resolve(".defeat/trace.jsonl")

const load = (dir) => DefeatScript.loadCommands(resolve(dir)).catch(() => [])
const commands = await load("commands")
const applicationCommands = await load("slash")

const sim = await createSim()
const bot = await sim.session({ DefeatScript, commands, applicationCommands })
console.log(\`Logged in as \${sim.world.bot.name} on \${sim.world.guild.name}\`)
console.log(\`Loaded \${commands.length + applicationCommands.length} commands\`)

const show = (r) =>
  r.modal ? \`modal "\${r.modal.title}"\` : r.content || (r.embeds?.[0] ? \`embed "\${r.embeds[0].title}"\` : "a message")
let seen = 0
const run = async (label, action) => {
  const { replies } = await action()
  console.log(label)
  for (const r of replies.slice(seen)) console.log(\`  replied \${show(r)}\`)
  seen = replies.length
}
await run("alice: !ping", () => bot.say("!ping"))
await run("alice: !rank", () => bot.say("!rank"))
const chat = ["hi all", "anyone up for a game?", "gg", "that was close", "one more?", "brb", "back", "lol", "nice", "gn"]
for (const text of chat) await run(\`bob: \${text}\`, () => bot.say(text, "bob"))
await run("bob: !rank", () => bot.say("!rank", "bob"))
await run("charlie: /shop", () => bot.slash("/shop", "charlie"))
await run("charlie picks Sword", () => bot.pick("shop-buy", ["sword"], "charlie"))
await run("charlie: !coins", () => bot.say("!coins", "charlie"))
console.log("Listening for messages")
`

const setup = (root: string) => {
  for (const dir of ["messages", "flows", "commands", "node_modules/@bydefeat"])
    mkdirSync(join(root, dir), { recursive: true })
  symlinkSync(DEFEATSCRIPT, join(root, "node_modules/@bydefeat/defeatscript"), "junction")
  symlinkSync(join(REPO, "packages/studio"), join(root, "node_modules/@bydefeat/defeat.studio"), "junction")
  symlinkSync(join(REPO, "packages/sim"), join(root, "node_modules/@bydefeat/defeat.sim"), "junction")
  writeFileSync(
    join(root, "package.json"),
    `${JSON.stringify(
      {
        name: "my-bot",
        private: true,
        type: "module",
        scripts: { start: "node --env-file-if-exists=.env index.js", studio: "defeat studio" },
        dependencies: { "@bydefeat/defeatscript": "^1.5.3", "@bydefeat/defeat.sim": "^1.0.0" },
        devDependencies: { "@bydefeat/defeat.studio": "^1.0.0" },
      },
      null,
      2,
    )}\n`,
  )
  writeFileSync(join(root, "index.js"), BOT)
  writeFileSync(join(root, "commands/ping.ds"), "Pong! 🏓\n")
  writeFileSync(join(root, "commands/coins.ds"), "$username has $getUserVar[coins;$authorID;250] coins.\n")
  writeFileSync(join(root, ".env"), "DISCORD_TOKEN=\n")
}

const seedMessages = (root: string) => {
  for (const id of ["welcome", "welcome-v2", "rules", "ticket-panel", "ticket-form", "shop", "poll"]) {
    const t = MESSAGES.find((m) => m.id === id)
    if (!t) throw new Error(`no message template ${id}`)
    writeFileSync(join(root, `messages/${id}.message.json`), `${JSON.stringify(t.doc, null, 2)}\n`)
  }
}

const RANK = buildFlow("rank", { kind: "prefix", name: "rank", aliases: ["level"] }, [
  { body: { type: "call", data: { fn: "$getUserVar", args: ["xp"] } } },
  {
    body: { type: "if", data: { conditions: ["$get[n1] >= 100"], else: true } },
    out: {
      "branch:0": [
        {
          body: {
            type: "message",
            data: {
              doc: {
                version: 1,
                kind: "message",
                name: "message",
                message: {
                  embeds: [
                    {
                      title: "Level $floor[$divide[$get[n1];100]]",
                      description: "$username has $get[n1] XP",
                      color: 0x5865f2,
                    },
                  ],
                },
              },
            },
          },
        },
      ],
      else: [
        {
          body: {
            type: "message",
            data: {
              doc: {
                version: 1,
                kind: "message",
                name: "message",
                message: { content: "No XP yet, $username. Keep chatting!" },
              },
            },
          },
        },
      ],
    },
  },
] as Parameters<typeof buildFlow>[2])

const build = () => {
  if (process.env.DEFEAT_STUDIO_UI) return
  const r = spawnSync("node", [VITE, "build", "--outDir", ui, "--emptyOutDir", "--logLevel", "error"], {
    cwd: UI_DIR,
    stdio: "inherit",
  })
  if (r.status !== 0) throw new Error("vite build failed")
}

const startServer = (cwd: string) =>
  new Promise<{ child: ChildProcess; url: string }>((done, fail) => {
    const temp = join(cwd, "../tmp")
    mkdirSync(temp, { recursive: true })
    const child = spawn("node", [join(DEFEATSCRIPT, "dist/cli.js"), "studio", "--no-open", "--port", "0"], {
      cwd,
      env: { ...process.env, DEFEAT_STUDIO_UI: ui, TEMP: temp, TMP: temp, TMPDIR: temp },
      stdio: ["ignore", "pipe", "pipe"],
    })
    let out = ""
    const timer = setTimeout(() => fail(new Error(`server did not start:\n${out}`)), 30000)
    const read = (b: Buffer) => {
      out += b.toString()
      const m = /http:\/\/127\.0\.0\.1:(\d+)\/\?t=[0-9a-f]+/.exec(out)
      if (m) {
        clearTimeout(timer)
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

type Area = Locator | { x: number; y: number; width: number; height: number }
let theme: "light" | "dark" = "light"

const shot = async (page: Page, name: string, areas: Area[] = [], pad = 16) => {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(450)
  let clip: { x: number; y: number; width: number; height: number } | undefined
  if (areas.length) {
    const boxes = await Promise.all(areas.map((a) => ("boundingBox" in a ? a.boundingBox() : a)))
    const list = boxes.filter((b): b is NonNullable<typeof b> => !!b)
    if (!list.length) throw new Error(`${name}: nothing to crop to`)
    const view = page.viewportSize() ?? { width: 1440, height: 900 }
    const x = Math.max(0, Math.min(...list.map((b) => b.x)) - pad)
    const y = Math.max(0, Math.min(...list.map((b) => b.y)) - pad)
    const right = Math.min(view.width, Math.max(...list.map((b) => b.x + b.width)) + pad)
    const bottom = Math.min(view.height, Math.max(...list.map((b) => b.y + b.height)) + pad)
    clip = { x: Math.round(x), y: Math.round(y), width: Math.round(right - x), height: Math.round(bottom - y) }
  }
  await page.screenshot({ path: join(OUT, `${name}-${theme}.png`), clip, animations: "disabled" })
  taken.push(`${name}-${theme}`)
}

const step = async (page: Page, name: string, fn: () => Promise<void>) => {
  if (ONLY && !ONLY.includes(name)) return
  console.log(`  ${name}`)
  try {
    await fn()
  } catch (e) {
    failures.push(`${theme} ${name}: ${(e as Error).message.split("\n")[0]}`)
    console.log(`  FAIL ${name}: ${(e as Error).message.split("\n").slice(0, 3).join(" ")}`)
    await page.screenshot({ path: join(OUT, `failed-${name}-${theme}.png`) }).catch(() => {})
  }
  await page.keyboard.press("Escape").catch(() => {})
  await page.mouse.move(1, 1).catch(() => {})
}

const go = async (page: Page, base: string, hash: string) => {
  const same = page.url() === `${base}/${hash}`
  await page.goto(`${base}/${hash}`)
  if (same) await page.reload()
  await page.waitForLoadState("networkidle")
}

const run = async (base: string, url: string, root: string, page: Page, api: Api) => {
  const at = (path: string) => page.locator(`[data-path="${path}"]`).first()
  const head = (path: string) => at(path).locator(":scope > header")
  const preview = page.locator('aside[aria-label="Preview and output"]')
  const messages = page.locator('nav[aria-label="Messages"]')
  const samples = page.getByRole("button", { name: /^Sample values/ }).locator("xpath=../..")
  const open = async (name: string) => {
    await go(page, base, `#/designer/messages/${name}.message.json`)
    await page.locator("[data-path]").first().waitFor()
    await page.waitForTimeout(300)
  }
  const height = async (h: number, fn: () => Promise<void>) => {
    await page.setViewportSize({ width: 1440, height: h })
    try {
      await fn()
    } finally {
      await page.setViewportSize({ width: 1440, height: 900 })
    }
  }
  const below = async (top: Locator, bottom: Locator) => {
    const a = await top.boundingBox()
    const b = await bottom.boundingBox()
    if (!a || !b) throw new Error("no box")
    return { x: a.x, y: a.y, width: a.width, height: b.y - a.y }
  }

  await page.goto(url)
  await step(page, "empty-project", async () => {
    await page.getByRole("heading", { name: "Design a message" }).waitFor()
    await shot(page, "empty-project")
  })

  seedMessages(root)
  for (const t of FLOWS.filter((f) => ["welcome", "ticket", "leveling", "shop", "poll"].includes(f.id)))
    for (const flow of t.flows) if (flow.name !== "rank") await api("PUT", "/api/flow", { flow })
  await api("PUT", "/api/flow", { flow: RANK })

  await step(page, "command-palette", async () => {
    await go(page, base, "#/designer")
    await messages.getByText("welcome", { exact: true }).waitFor()
    await page.keyboard.press("ControlOrMeta+k")
    const dialog = page.locator("[data-command-palette]")
    await dialog.getByRole("option", { name: /rank/ }).first().waitFor()
    await page.keyboard.type("ticket")
    await page.waitForTimeout(200)
    await shot(page, "command-palette", [dialog], 8)
  })

  await step(page, "shortcuts", async () => {
    await page
      .locator("header")
      .first()
      .click({ position: { x: 5, y: 5 } })
    await page.keyboard.press("Shift+?")
    const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" })
    await dialog.waitFor()
    await shot(page, "shortcuts", [dialog], 8)
  })

  await step(page, "overview", async () => {
    await open("welcome")
    await preview.getByText("Welcome to Defeat Lounge!").first().waitFor()
    await shot(page, "overview")
  })

  await step(page, "designer-block-menu", async () => {
    await open("welcome")
    await head("embeds[0]").click({ button: "right", position: { x: 160, y: 14 } })
    const menu = page.getByRole("menu")
    await menu.waitFor()
    await shot(page, "designer-block-menu", [page.locator('h3:text-is("Embeds")'), head("embeds[0]"), menu], 20)
  })

  await step(page, "designer-variables", async () => {
    await open("welcome")
    const field = at("embeds[0].title").locator("input, textarea").first()
    await field.click()
    await field.press("End")
    await field.press("ControlOrMeta+Space")
    const search = page.getByLabel("Search functions")
    await search.waitFor()
    await search.fill("member")
    await page.waitForTimeout(250)
    const list = page.getByRole("listbox").last()
    await shot(page, "designer-variables", [at("embeds[0].title"), at("embeds[0].url"), list], 20)
  })

  await step(page, "designer-color", async () => {
    await open("welcome")
    await at("embeds[0].color").getByRole("button").first().click()
    const picker = page.getByLabel("Hex color").locator("xpath=ancestor::*[@role='dialog'][1]")
    await picker.waitFor()
    await shot(page, "designer-color", [at("embeds[0].color"), at("embeds[0].timestamp"), picker], 20)
  })

  await step(page, "designer-samples", async () => {
    await open("welcome")
    await samples.waitFor()
    await shot(page, "designer-samples", [preview], 0)
  })

  await step(page, "designer-mobile", async () => {
    await open("welcome")
    await preview.getByRole("button", { name: "Mobile width" }).click()
    await page.mouse.move(1, 1)
    await shot(page, "designer-mobile", [await below(preview, samples)], 0)
    await preview.getByRole("button", { name: "Desktop width" }).click()
  })

  await step(page, "designer-code", async () => {
    await height(560, async () => {
      await open("welcome")
      await preview.getByRole("tab", { name: "Code" }).click()
      await preview.getByText("DefeatScript compiles this code").waitFor({ timeout: 20000 })
      await shot(page, "designer-code", [preview], 0)
      await preview.getByRole("tab", { name: "Preview" }).click()
    })
  })

  await step(page, "designer-json", async () => {
    await open("rules")
    await preview.getByRole("tab", { name: "JSON" }).click()
    await shot(page, "designer-json", [preview], 0)
    await preview.getByRole("tab", { name: "Preview" }).click()
  })

  await step(page, "designer-v2", async () => {
    await open("welcome-v2")
    await shot(page, "designer-v2")
  })

  await step(page, "designer-modal", async () => {
    await open("ticket-form")
    await shot(page, "designer-modal")
  })

  const temp = async (name: string, doc: unknown, fn: () => Promise<void>) => {
    writeFileSync(join(root, `messages/${name}.message.json`), `${JSON.stringify(doc, null, 2)}\n`)
    try {
      await open(name)
      await fn()
    } finally {
      await page.keyboard.press("Escape")
      unlinkSync(join(root, `messages/${name}.message.json`))
    }
  }
  const avatar = (n: number, size?: number) => ({
    type: 11,
    media: { url: `https://cdn.discordapp.com/embed/avatars/${n}.png` },
    ...(size ? { size } : {}),
  })
  const sized = (label: string, n: number, size?: number) => ({
    type: 9,
    components: [{ type: 10, content: label }],
    accessory: avatar(n, size),
  })
  const news = {
    version: 1,
    kind: "message",
    name: "news",
    message: {
      flags: 32768,
      components: [
        { type: 10, content: "## Update notes" },
        {
          type: 24,
          items: [
            {
              label: "Patch 1.2",
              description: "Released today",
              expanded: true,
              components: [{ type: 10, content: "- Faster loading\n- New shop items" }],
            },
            { label: "Patch 1.1", description: "Last week", components: [{ type: 10, content: "- Bug fixes" }] },
          ],
        },
        sized("**Large**, shrinks when the message is narrow", 1),
        sized("**Medium**", 2, 3),
        sized("**Small**", 3, 4),
      ],
    },
  }
  const moderation = {
    version: 1,
    kind: "message",
    name: "moderation",
    message: {
      flags: 32768,
      components: [
        { type: 10, content: "**dana** broke rule 3. Choose an action." },
        {
          type: 1,
          components: [
            { type: 2, style: 1, label: "Mute", custom_id: "mute" },
            { type: 2, style: 2, label: "Warn", custom_id: "warn" },
            {
              type: 25,
              groups: [
                {
                  label: "More actions",
                  components: [
                    { type: 26, label: "Kick", custom_id: "kick", description: "Removes them from the server" },
                    { type: 26, style: 2, label: "Ban", custom_id: "ban", emoji: { name: "🔨" } },
                  ],
                },
                { components: [{ type: 26, style: 3, label: "View history", url: "https://example.com" }] },
              ],
            },
          ],
        },
      ],
    },
  }
  const palette = {
    version: 1,
    kind: "modal",
    name: "theme",
    modal: {
      custom_id: "theme_modal",
      title: "Your theme",
      components: [
        {
          type: 18,
          label: "Profile color",
          description: "Shown on your card",
          component: { type: 28, custom_id: "color", default: 0x5865f2 },
        },
        { type: 18, label: "Accent", component: { type: 28, custom_id: "accent", required: false } },
      ],
    },
  }

  await step(page, "designer-collapsible", async () => {
    await temp("news", news, async () => {
      await shot(page, "designer-collapsible")
    })
  })

  await step(page, "designer-overflow", async () => {
    await temp("moderation", moderation, async () => {
      await preview.getByRole("button", { name: "More" }).click()
      const menu = preview.getByRole("menu")
      await menu.waitFor()
      const a = await preview.boundingBox()
      const b = await menu.boundingBox()
      if (!a || !b) throw new Error("no box")
      await shot(page, "designer-overflow", [{ x: a.x, y: a.y, width: a.width, height: b.y + b.height + 24 - a.y }], 0)
    })
  })

  await step(page, "designer-color-picker", async () => {
    await temp("theme", palette, async () => {
      await shot(page, "designer-color-picker")
    })
  })

  await step(page, "designer-templates", async () => {
    await open("welcome")
    await messages.getByRole("button", { name: "Templates" }).click()
    const dialog = page.getByRole("dialog")
    await dialog.waitFor()
    await page.waitForTimeout(400)
    await shot(page, "designer-templates", [dialog], 0)
  })

  await step(page, "designer-limits", async () => {
    const doc = {
      version: 1,
      kind: "message",
      name: "limits",
      message: {
        embeds: [{ title: "Server rules ".repeat(25).slice(0, 300), description: "Be kind.", color: 0x5865f2 }],
        components: [
          {
            type: 1,
            components: [
              { type: 2, style: 3, label: "I agree", custom_id: "a" },
              { type: 2, style: 4, label: "No thanks", custom_id: "a" },
            ],
          },
        ],
      },
    }
    writeFileSync(join(root, "messages/limits.message.json"), `${JSON.stringify(doc, null, 2)}\n`)
    try {
      await open("limits")
      await page.getByRole("button", { name: /^\d+ issues?$/ }).click()
      const dialog = page.getByRole("dialog", { name: "Issues" })
      await dialog.waitFor()
      const nav = await messages.boundingBox()
      const title = await at("embeds[0].title").boundingBox()
      if (!nav || !title) throw new Error("no layout")
      const x = nav.x + nav.width
      await shot(
        page,
        "designer-limits",
        [{ x, y: nav.y, width: 1440 - x, height: title.y + title.height + 8 - nav.y }],
        0,
      )
    } finally {
      await page.keyboard.press("Escape")
      unlinkSync(join(root, "messages/limits.message.json"))
    }
  })

  const node = (id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)
  const codePanel = page.getByRole("region", { name: "Generated code" })
  const settle = () =>
    page.waitForFunction(() => document.querySelector("[data-flow-status]")?.textContent !== "Checking", null, {
      timeout: 20000,
    })
  const fit = async () => {
    await page.getByRole("button", { name: "Fit view" }).last().click()
    await page.waitForTimeout(500)
    await page.getByRole("button", { name: "Zoom out" }).click()
    await page.waitForTimeout(800)
  }
  const flow = async (name: string, code = false) => {
    await go(page, base, `#/flows/${name}`)
    await page.waitForSelector(".react-flow__node")
    await settle()
    if ((await codePanel.isVisible()) !== code) await page.getByRole("button", { name: "Generated code" }).click()
    await fit()
  }

  await step(page, "flows-templates", async () => {
    await go(page, base, "#/flows")
    await page.getByRole("button", { name: "Templates", exact: true }).click()
    const dialog = page.getByRole("dialog", { name: "Flow templates" })
    await dialog.waitFor()
    await page.waitForTimeout(400)
    await shot(page, "flows-templates", [dialog], 0)
  })

  await step(page, "flows-new", async () => {
    await go(page, base, "#/flows")
    const button = page.getByRole("button", { name: "New", exact: true })
    await button.click()
    const menu = page.getByRole("dialog").filter({ hasText: "Start when" })
    await menu.waitFor()
    await page.mouse.move(1, 1)
    await shot(page, "flows-new", [button, menu], 16)
  })

  await step(page, "flows-editor", async () => {
    await flow("rank", true)
    await node("n2").click()
    await page.getByRole("complementary", { name: "Inspector" }).waitFor()
    await fit()
    await page.mouse.move(1, 1)
    await shot(page, "flows-editor")
  })

  await step(page, "flows-node-picker", async () => {
    await flow("rank")
    await page.locator(".react-flow__pane").click({ position: { x: 40, y: 40 } })
    await page.keyboard.press("/")
    const search = page.getByLabel("Search nodes and functions").last()
    await search.waitFor()
    await page.waitForTimeout(300)
    const picker = page.locator("[data-flow-palette] > div").last()
    await shot(page, "flows-node-picker", [picker], 8)
  })

  await step(page, "flows-node-menu", async () => {
    await flow("rank")
    await node("n3").click({ button: "right", position: { x: 40, y: 16 } })
    const menu = page.getByRole("menu")
    await menu.waitFor()
    await shot(page, "flows-node-menu", [node("n2"), node("n3"), node("n4"), menu], 24)
  })

  await step(page, "flows-code", async () => {
    await flow("rank", true)
    await page.mouse.move(1, 1)
    await shot(page, "flows-code", [codePanel], 0)
  })

  await step(page, "flows-problems", async () => {
    const broken: FlowDoc = {
      version: 1,
      name: "greet",
      trigger: { kind: "prefix", name: "greet" },
      nodes: [
        { id: "trigger", type: "trigger", position: { x: 0, y: 0 } },
        { id: "n1", type: "if", position: { x: 0, y: 150 }, data: { conditions: ["$authorIsBot == false"] } },
        { id: "n2", type: "code", position: { x: -200, y: 330 }, data: { code: "Hello $username!" } },
        { id: "n3", type: "code", position: { x: 200, y: 330 }, data: { code: "Welcome to $guildName!" } },
      ],
      edges: [
        { from: "trigger", port: "next", to: "n1" },
        { from: "n1", port: "branch:0", to: "n2" },
        { from: "n1", port: "branch:0", to: "n3" },
      ],
    } as FlowDoc
    writeFileSync(join(root, "flows/greet.flow.json"), `${JSON.stringify(broken, null, 2)}\n`)
    try {
      await flow("greet")
      await page.locator(".react-flow__pane").click({ position: { x: 40, y: 40 } })
      await page.waitForTimeout(300)
      await shot(page, "flows-problems")
    } finally {
      unlinkSync(join(root, "flows/greet.flow.json"))
    }
  })

  const composer = page.getByRole("textbox", { name: "Message", exact: true })
  const lastTurn = () => page.locator("[data-turn]").last()
  const act = async (doIt: () => Promise<unknown>) => {
    const res = page.waitForResponse((r) => /\/api\/sim\/(say|slash|click|pick|submit|event)$/.test(r.url()), {
      timeout: 60000,
    })
    await doIt()
    await res
    await page.waitForTimeout(400)
  }
  const say = (text: string) =>
    act(async () => {
      await composer.fill(text)
      await composer.press("Enter")
    })
  const setCode = async (code: string) => {
    await page.locator(".cm-content").first().click()
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.press("Delete")
    await page.keyboard.insertText(code)
  }
  const playground = async () => {
    await go(page, base, "#/playground")
    await page.waitForSelector('[data-status="Live"]', { timeout: 60000 })
    await page.waitForTimeout(300)
  }

  await step(page, "playground", async () => {
    await playground()
    await setCode("Hello $username! You have $getUserVar[coins;$authorID;100] coins.")
    await say("!rank")
    await say("!test")
    await page.mouse.move(1, 1)
    await shot(page, "playground")
  })

  await step(page, "playground-slash", async () => {
    await playground()
    await say("/shop")
    await lastTurn().locator(".dc-box").first().click()
    const menu = page.locator('[role="listbox"]').last()
    await menu.waitFor()
    await page.waitForTimeout(300)
    await shot(page, "playground-select", [lastTurn(), menu], 16)
    await act(() => menu.getByRole("option", { name: /Sword/ }).click())
    await page.mouse.move(1, 1)
    await shot(page, "playground-slash", [lastTurn()], 16)
  })

  await step(page, "playground-modal", async () => {
    await playground()
    await say("!ticket")
    await lastTurn()
      .getByRole("button", { name: /Open a ticket/ })
      .click()
    const field = page.getByText("What do you need help with?")
    await field.waitFor()
    const dialog = field.locator("xpath=ancestor::div[contains(@class,'max-w-')][1]")
    await dialog.locator("textarea, input").first().fill("My bot does not answer in #general")
    await shot(page, "playground-modal", [dialog], 24)
  })

  await step(page, "playground-acting", async () => {
    await playground()
    const box = page.getByRole("combobox", { name: "Acting user" })
    await box.click()
    const list = page.getByRole("listbox", { name: "Acting user" })
    await list.waitFor()
    await page.waitForTimeout(250)
    await shot(page, "playground-acting", [box, list], 16)
  })

  await step(page, "playground-event", async () => {
    await playground()
    const button = page.getByRole("button", { name: "Fire event" })
    await button.click()
    const search = page.getByLabel("Search events")
    await search.fill("guildMemberAdd")
    await page.getByRole("button", { name: /^guildMemberAdd/ }).click()
    const pop = button.locator("xpath=following-sibling::div[1]")
    await pop.locator("textarea").fill('{"user": "bob"}')
    await shot(page, "playground-event", [button, pop], 16)
  })

  await step(page, "playground-logs", async () => {
    await height(620, async () => {
      await playground()
      await setCode("$log[Checking coins for $username]\n$log[Balance: $getUserVar[coins;$authorID;100]]\nDone!")
      await say("!test")
      await page.getByRole("tab", { name: /Logs/ }).click()
      await page.getByText("Checking coins for").first().waitFor()
      const pane = page.getByRole("tab", { name: /Logs/ }).locator("xpath=ancestor::section[1]")
      await shot(page, "playground-logs", [pane], 0)
      await page.getByRole("tab", { name: /Trace/ }).click()
    })
  })

  await step(page, "bot", async () => {
    await go(page, base, "#/bot")
    await page.getByRole("button", { name: "Start bot" }).click()
    await page.locator('[data-bot-status="running"]').waitFor({ timeout: 20000 })
    await page.getByText("Listening for messages").waitFor({ timeout: 60000 })
    await page.waitForTimeout(2500)
    await page.mouse.move(1, 1)
    await shot(page, "bot")
    await page.getByRole("button", { name: "Stop bot" }).click()
    await page.locator('[data-bot-status="stopped"]').waitFor({ timeout: 20000 })
  })
}

type Api = (method: string, path: string, body?: unknown) => Promise<unknown>

const main = async () => {
  mkdirSync(OUT, { recursive: true })
  build()
  const browser = await chromium.launch()
  try {
    for (const t of THEMES) {
      theme = t
      console.log(`Theme ${t}`)
      const root = join(tmp, t, "my-bot")
      setup(root)
      const { child, url } = await startServer(root)
      try {
        const base = new URL(url).origin
        const res = await fetch(url, { redirect: "manual" })
        const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0] ?? ""
        const api: Api = async (method, path, body) => {
          const r = await fetch(base + path, {
            method,
            headers: { cookie, origin: base, "content-type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body),
          })
          if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`)
          return r.json()
        }
        const context = await browser.newContext({
          viewport: { width: 1440, height: 900 },
          deviceScaleFactor: 2,
          colorScheme: t,
          reducedMotion: "reduce",
        })
        await context.addInitScript((p) => localStorage.setItem("designer.preview.theme", p), t)
        const page = await context.newPage()
        const errors: string[] = []
        page.on("pageerror", (e) => errors.push(e.message))
        await run(base, url, root, page, api)
        if (errors.length) failures.push(`${t}: page errors ${errors.join(" | ")}`)
        await context.close()
      } finally {
        killTree(child)
      }
    }
  } finally {
    await browser.close()
    rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  }
  console.log(`\n${taken.length} shots in ${OUT}`)
  if (failures.length) {
    console.log(`${failures.length} failed:\n${failures.join("\n")}`)
    process.exit(1)
  }
}

main().catch((e) => {
  console.error(e)
  rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  process.exit(1)
})
