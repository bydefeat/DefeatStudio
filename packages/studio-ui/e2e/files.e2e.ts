import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium, type Page } from "playwright"
import { BLANK_TRIGGERS, blankFlow } from "../src/flows/templates"

const UI_DIR = resolve(fileURLToPath(new URL(".", import.meta.url)), "..")
const REPO = resolve(UI_DIR, "../..")
const DEFEATSCRIPT = resolve(process.env.DEFEATSCRIPT_DIR ?? join(REPO, "../DefeatScript"))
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

const tmp = mkdtempSync(join(tmpdir(), "defeat-studio-files-e2e-"))
const project = join(tmp, "project")
const ui = process.env.DEFEAT_STUDIO_UI ?? join(tmp, "ui")
const at = (p: string) => join(project, p)
const disk = (p: string) => (existsSync(at(p)) ? readFileSync(at(p), "utf8") : undefined)

const setup = () => {
  for (const dir of ["messages", "flows", "commands/sub", "commands/flows", "slash", "node_modules/@bydefeat"])
    mkdirSync(at(dir), { recursive: true })
  symlinkSync(DEFEATSCRIPT, at("node_modules/@bydefeat/defeatscript"), "junction")
  symlinkSync(join(REPO, "packages/studio"), at("node_modules/@bydefeat/defeat.studio"), "junction")
  writeFileSync(
    at("package.json"),
    JSON.stringify({
      name: "files-e2e-bot",
      private: true,
      type: "module",
      dependencies: { "@bydefeat/defeatscript": "*" },
    }),
  )
  writeFileSync(at("commands/ping.ds"), "Pong!")
  writeFileSync(at("commands/sub/js.mjs"), 'export default {\n  name: "js",\n  code: "the needle",\n}\n')
  writeFileSync(at("slash/hello.ts"), "export default {}\n")
  writeFileSync(at("flows/alpha.flow.json"), JSON.stringify(blankFlow("alpha", BLANK_TRIGGERS.prefix), null, 2))
  writeFileSync(at("commands/flows/alpha.js"), 'export default { name: "alpha", code: "Hi" }\n')
  writeFileSync(
    at("messages/fast.message.json"),
    `${JSON.stringify({ version: 1, kind: "message", name: "fast", message: { content: "Fast message body" } }, null, 2)}\n`,
  )
}

const build = () => {
  if (process.env.DEFEAT_STUDIO_UI) return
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
      { cwd: project, env: { ...process.env, DEFEAT_STUDIO_UI: ui }, stdio: ["ignore", "pipe", "pipe"] },
    )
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

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
const until = async (fn: () => boolean | Promise<boolean>, ms = 5000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const ok = await Promise.resolve()
      .then(fn)
      .catch(() => false)
    if (ok) return true
    await pause(50)
  }
  return false
}
const hash = (page: Page) => page.evaluate(() => decodeURIComponent(location.hash))
const title = (page: Page) => page.locator("[data-file-title]").innerText()
const code = (page: Page) => page.locator(".cm-content").innerText()
const row = (page: Page, p: string) => page.locator(`nav[aria-label="Files"] [data-row="${p}"]`)
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `files-${name}.png`) })
}
const replace = async (page: Page, text: string) => {
  await page.locator(".cm-content").click()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type(text)
}

const editing = async (page: Page) => {
  console.log("Open, check and save")
  await page.locator('[data-tab="files"]').click()
  check(
    "the Files tab opens the first command file",
    await until(async () => (await hash(page)) === "#/files/commands/ping.ds", 15000),
    await hash(page),
  )
  await until(async () => (await code(page)) === "Pong!")
  check("the file content is shown", (await code(page)) === "Pong!", await code(page))
  check(
    "the tree lists commands, slash and nested files",
    (await row(page, "commands/sub/js.mjs").count()) === 1 && (await row(page, "slash/hello.ts").count()) === 1,
  )
  check(
    "a clean DefeatScript file has no problems",
    await until(async () => (await page.locator('[data-check="ok"]').count()) === 1),
  )
  await shot(page, "open")
  await page.locator(".cm-content").click()
  await page.keyboard.press("ControlOrMeta+End")
  await page.keyboard.type("\n$nope[x]")
  check(
    "a typo shows up as a problem while typing",
    await until(async () => (await page.locator('[data-check="errors"]').count()) === 1),
  )
  check("the problems list names the error", (await page.locator("[data-problem]").count()) === 1)
  check(
    "edits mark the file and the tab unsaved",
    (await page.locator("[data-unsaved-file]").count()) === 1 &&
      (await page.locator('[data-unsaved="files"]').count()) === 1,
  )
  await page.locator("[data-problem]").click()
  check(
    "clicking a problem highlights it in the editor",
    await until(
      async () =>
        (await page
          .locator(".cm-trace-span")
          .innerText()
          .catch(() => "")) === "$nope[x]",
    ),
  )
  await shot(page, "problems")
  await replace(page, "Hello there")
  check(
    "fixing it clears the problems",
    await until(async () => (await page.locator('[data-check="ok"]').count()) === 1),
  )
  await page.keyboard.press("ControlOrMeta+s")
  check("Ctrl+S saves to disk", await until(() => disk("commands/ping.ds") === "Hello there"), disk("commands/ping.ds"))
  check(
    "saving clears the unsaved marks",
    await until(async () => (await page.locator('[data-unsaved="files"]').count()) === 0),
  )
  await pause(300)
  writeFileSync(at("commands/ping.ds"), "From disk")
  check("an outside change reloads a clean file", await until(async () => (await code(page)) === "From disk"))
  await replace(page, "Mine")
  await pause(100)
  writeFileSync(at("commands/ping.ds"), "Theirs")
  const alert = page.getByRole("alert").filter({ hasText: "changed on disk" })
  check("an outside change to an edited file asks first", await until(async () => (await alert.count()) === 1))
  check("and keeps the edits meanwhile", (await code(page)) === "Mine")
  await alert.getByRole("button", { name: "Load from disk" }).click()
  check("Load from disk takes the file on disk", await until(async () => (await code(page)) === "Theirs"))
  check("and leaves nothing unsaved", (await page.locator('[data-unsaved="files"]').count()) === 0)
}

const manage = async (page: Page) => {
  console.log("Create, rename, duplicate and delete")
  await page.locator('nav[aria-label="Files"]').getByRole("button", { name: "New" }).click()
  const dialog = page.getByRole("dialog", { name: "New command file" })
  await dialog.waitFor()
  const input = dialog.getByRole("textbox", { name: "File path" })
  await input.fill("messages/nope.ds")
  check("a path outside commands and slash is refused", await dialog.getByText("commands/ or slash/").isVisible())
  await input.fill("commands/ping.ds")
  check("a taken path is refused", await dialog.getByText("already exists").isVisible())
  await input.fill("commands/made.ds")
  await dialog.getByRole("button", { name: "Create" }).click()
  check("Create writes the file", await until(() => disk("commands/made.ds") === ""))
  check("and opens it", await until(async () => (await hash(page)) === "#/files/commands/made.ds"))
  await page.locator(".cm-content").click()
  await page.keyboard.type("Made here")
  await page.keyboard.press("ControlOrMeta+s")
  await until(() => disk("commands/made.ds") === "Made here")

  await row(page, "commands/made.ds").click({ button: "right" })
  await page.getByRole("menuitem", { name: "Rename" }).click()
  const rename = page.getByRole("dialog", { name: "Rename made.ds" })
  await rename.getByRole("textbox", { name: "File path" }).fill("commands/sub/renamed.ds")
  await rename.getByRole("button", { name: "Rename" }).click()
  check(
    "Rename moves the file on disk",
    await until(() => disk("commands/sub/renamed.ds") === "Made here" && disk("commands/made.ds") === undefined),
  )
  check("and follows it", await until(async () => (await hash(page)) === "#/files/commands/sub/renamed.ds"))
  check(
    "with no outside-change prompt",
    (await page.getByRole("alert").filter({ hasText: "changed on disk" }).count()) === 0,
  )

  await row(page, "commands/sub/renamed.ds").click({ button: "right" })
  await page.getByRole("menuitem", { name: "Duplicate" }).click()
  check("Duplicate copies the file", await until(() => disk("commands/sub/renamed-copy.ds") === "Made here"))
  check("and opens the copy", await until(async () => (await title(page)) === "commands/sub/renamed-copy.ds"))

  await row(page, "commands/sub/renamed-copy.ds").click({ button: "right" })
  await page.getByRole("menuitem", { name: "Delete" }).click()
  const confirm = page.getByRole("dialog", { name: "Delete renamed-copy.ds?" })
  await confirm.getByRole("button", { name: "Delete" }).click()
  check("Delete removes the file", await until(() => disk("commands/sub/renamed-copy.ds") === undefined))
  check("and its row", await until(async () => (await row(page, "commands/sub/renamed-copy.ds").count()) === 0))
  await shot(page, "tree")
}

const kinds = async (page: Page) => {
  console.log("Generated and JavaScript files")
  await page.goto(`${page.url().split("#")[0]}#/files/commands/flows/alpha.js`)
  await until(async () => (await title(page).catch(() => "")) === "commands/flows/alpha.js")
  check(
    "generated flow files open read-only",
    (await page.locator(".cm-content").getAttribute("contenteditable")) === "false",
  )
  check("with a way to the flow", await page.getByRole("button", { name: "Open the flow" }).isVisible())
  check("and no Save button", (await page.getByRole("button", { name: /^Save/ }).count()) === 0)
  await page.getByRole("button", { name: "Open the flow" }).click()
  check("Open the flow goes to Flows", await until(async () => (await hash(page)) === "#/flows/alpha"))
  await page.goto(`${page.url().split("#")[0]}#/files/slash/hello.ts`)
  await until(async () => (await title(page).catch(() => "")) === "slash/hello.ts")
  check("TypeScript files are not checked as DefeatScript", (await page.locator("[data-check]").count()) === 0)
}

const search = async (page: Page) => {
  console.log("Project search")
  await page.keyboard.press("ControlOrMeta+k")
  const palette = page.locator("[data-command-palette]")
  await palette.waitFor()
  await page.keyboard.type("needle")
  const hit = palette.locator('[data-hit-path="commands/sub/js.mjs:3"]')
  check(
    "Ctrl+K finds text inside command files",
    await until(async () => (await hit.count()) === 1),
    await palette.innerText(),
  )
  await hit.click()
  check("picking a match opens the file", await until(async () => (await hash(page)) === "#/files/commands/sub/js.mjs"))
  check(
    "at the matching text",
    await until(
      async () =>
        (await page
          .locator(".cm-trace-span")
          .innerText()
          .catch(() => "")) === "needle",
    ),
  )
  await page.keyboard.press("ControlOrMeta+k")
  await palette.waitFor()
  await page.keyboard.type("fast message")
  const message = palette.locator('[data-hit-path="messages/fast.message.json:6"]')
  check("search finds message text", await until(async () => (await message.count()) === 1), await palette.innerText())
  await message.click()
  check(
    "a message match opens the Designer",
    await until(async () => (await hash(page)) === "#/designer/messages/fast.message.json"),
  )
  await page.keyboard.press("ControlOrMeta+k")
  await palette.waitFor()
  await page.keyboard.type("ping")
  check(
    "the palette lists command files by name",
    await until(async () => (await palette.getByRole("option", { name: /ping\.ds/ }).count()) > 0),
  )
  await page.keyboard.press("Escape")
}

const native = async (page: Page) => {
  console.log("No native UI")
  await page.goto(`${page.url().split("#")[0]}#/files/commands/ping.ds`)
  await page.locator("[data-file-title]").waitFor()
  const found = await page.evaluate(() => ({
    title: [...document.querySelectorAll("[title]")].map((e) => e.outerHTML.slice(0, 120)),
    select: document.querySelectorAll("select").length,
    monospace: document.querySelectorAll(".font-mono").length,
    monoFont: [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((e) => /mono|consolas|courier|menlo/i.test(getComputedStyle(e).fontFamily))
      .map((e) => e.outerHTML.slice(0, 120)),
  }))
  check(
    "files: no title tooltips, selects or monospace fonts",
    !found.title.length && !found.select && !found.monospace && !found.monoFont.length,
    found,
  )
  const cancelled = await page.evaluate(() => {
    const target = document.querySelector('nav[aria-label="Files"]') as HTMLElement
    return !target.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 30, clientY: 400 }),
    )
  })
  check("right click on the tree opens our menu, not the browser's", cancelled)
  check("the empty area offers a new file", await page.getByRole("menuitem", { name: "New file here" }).isVisible())
  await page.keyboard.press("Escape")
}

const main = async () => {
  setup()
  build()
  const { child, url } = await startServer()
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    await page.goto(url)
    await page.locator("[data-tab]").first().waitFor({ timeout: 30000 })
    const only = process.env.E2E_ONLY?.split(",")
    for (const step of [editing, manage, kinds, search, native]) {
      if (only && !only.includes(step.name)) continue
      try {
        await step(page)
      } catch (e) {
        check(`${step.name} finished`, false, (e as Error).message.split("\n").slice(0, 4).join(" "))
        await shot(page, `failed-${step.name}`)
      }
    }
    check("no page errors", errors.length === 0, errors)
  } finally {
    await browser.close()
    killTree(child)
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
  }
  console.log(`\n${passed} passed, ${failures.length} failed`)
  if (failures.length) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5 })
  process.exit(1)
})
