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
import { chromium, type Locator, type Page } from "playwright"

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

const tmp = mkdtempSync(join(tmpdir(), "defeat-studio-designer-e2e-"))
const project = join(tmp, "project")
const ui = process.env.DEFEAT_STUDIO_UI ?? join(tmp, "ui")
const file = (name: string) => join(project, "messages", `${name}.message.json`)
const readDoc = (name: string) => JSON.parse(readFileSync(file(name), "utf8"))

const setup = () => {
  mkdirSync(join(project, "messages"), { recursive: true })
  mkdirSync(join(project, "commands"), { recursive: true })
  mkdirSync(join(project, "node_modules/@bydefeat"), { recursive: true })
  symlinkSync(DEFEATSCRIPT, join(project, "node_modules/@bydefeat/defeatscript"), "junction")
  symlinkSync(join(REPO, "packages/studio"), join(project, "node_modules/@bydefeat/defeat.studio"), "junction")
  writeFileSync(
    join(project, "package.json"),
    JSON.stringify({ name: "e2e-bot", private: true, type: "module", dependencies: { "@bydefeat/defeatscript": "*" } }),
  )
  writeFileSync(join(project, "commands/ping.ds"), "Pong!\n")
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
  })

const killTree = (child?: ChildProcess) => {
  if (!child?.pid || child.exitCode !== null) return
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" })
  else child.kill("SIGTERM")
}

const THEME = process.env.E2E_THEME === "dark" ? "dark" : "light"
const shot = async (page: Page, name: string) => {
  if (!SHOTS) return
  await page.waitForTimeout(220)
  await page.screenshot({ path: join(SHOTS, `e2e-${name}${THEME === "dark" ? "-dark" : ""}.png`) })
}

const at = (page: Page, path: string) => page.locator(`[data-path="${path}"]`).first()
const head = (page: Page, path: string) => at(page, path).locator(":scope > header")
const input = (page: Page, path: string): Locator => at(page, path).locator("input, textarea").first()
const preview = (page: Page) => page.locator('aside[aria-label="Preview and output"]')
const issues = (page: Page) => page.locator("button", { hasText: /^(Valid|\d+ issues?)$/ }).first()
const pause = (ms = 650) => new Promise((r) => setTimeout(r, ms))
const until = async (fn: () => boolean | Promise<boolean>, ms = 5000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const ok = await Promise.resolve()
      .then(fn)
      .catch(() => false)
    if (ok) return true
    await pause(100)
  }
  return false
}
const hash = (page: Page) => page.evaluate(() => decodeURIComponent(location.hash))
const save = async (page: Page) => {
  await page.keyboard.press("ControlOrMeta+s")
  await page.getByRole("button", { name: "Saved" }).waitFor({ timeout: 5000 })
}
const tab = (page: Page, name: "Preview" | "Code" | "JSON") => preview(page).getByRole("tab", { name }).click()
const color = async (page: Page, path: string, hex: string) => {
  await at(page, path).getByRole("button").first().click()
  await page.getByLabel("Hex color").fill(hex)
  await page.keyboard.press("Escape")
}
const choose = async (page: Page, trigger: Locator, option: string) => {
  await trigger.click()
  await page.getByRole("option", { name: option, exact: true }).click()
}
const addMenu = async (page: Page, scope: Locator, button: string, item: string) => {
  await scope.getByRole("button", { name: button, exact: true }).first().click()
  await page.getByRole("menuitem", { name: item, exact: true }).click()
}
const section = (page: Page, title: string) => page.locator("section", { has: page.locator(`h3:text-is("${title}")`) })
const compiles = async (page: Page) => {
  await tab(page, "Code")
  const status = preview(page).getByText(/DefeatScript compiles this code|DefeatScript errors?$|Install DefeatScript/)
  await status.waitFor({ timeout: 15000 })
  const text = await status.textContent()
  const errors = await preview(page).locator("p.text-danger").allTextContents()
  await tab(page, "Preview")
  return { ok: text === "DefeatScript compiles this code", text, errors }
}

async function create(page: Page) {
  console.log("Create and edit a message")
  await page.getByRole("heading", { name: "Design a message" }).waitFor()
  check("welcome screen shown for an empty project", true)
  await page.getByRole("button", { name: "New message", exact: true }).click()
  const name = page.getByLabel("Name of the new message")
  await name.fill("hello")
  await name.press("Enter")
  check("inline name form creates the file", await until(() => existsSync(file("hello"))))
  check(
    "route points at the new file",
    await until(async () => (await hash(page)).endsWith("messages/hello.message.json")),
  )
  check("new message starts with sample content", readDoc("hello").message.content === "Hello $username!")
  await preview(page).getByText("Hello wumpus!").waitFor()
  check("preview substitutes the sample value", true)

  await input(page, "content").fill("Hi **there** $username")
  await preview(page).locator("strong", { hasText: "there" }).waitFor()
  check("content edits show in the preview with markdown", true)
  check("dirty state enables Save", await page.getByRole("button", { name: "Save", exact: true }).isEnabled())
  await save(page)
  check("Ctrl+S writes the file", readDoc("hello").message.content === "Hi **there** $username")

  await pause()
  await input(page, "content").fill("First")
  await pause()
  await input(page, "content").fill("Second")
  await pause()
  await page.keyboard.press("ControlOrMeta+z")
  check("Ctrl+Z restores the previous snapshot", (await input(page, "content").inputValue()) === "First")
  await page.keyboard.press("ControlOrMeta+z")
  check("Ctrl+Z again goes further back", (await input(page, "content").inputValue()) === "Hi **there** $username")
  await page.keyboard.press("ControlOrMeta+Shift+z")
  await page.keyboard.press("ControlOrMeta+Shift+z")
  check("Ctrl+Shift+Z redoes twice", (await input(page, "content").inputValue()) === "Second")
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  check("undo button works", (await input(page, "content").inputValue()) === "First")
  await page.getByRole("button", { name: "Redo", exact: true }).click()
  check("redo button works", (await input(page, "content").inputValue()) === "Second")

  await input(page, "content").fill("x".repeat(2001))
  await issues(page).filter({ hasText: "1 issue" }).waitFor()
  check(
    "content over 2000 shows an inline error",
    await at(page, "content").getByText("Content is 2001 characters, the limit is 2000").isVisible(),
  )
  check("character counter turns on near the limit", await at(page, "content").getByText("2001/2000").isVisible())
  await input(page, "content").fill("Hi $username")
  await issues(page).filter({ hasText: "Valid" }).waitFor()
  check("fixing the content clears the issue", true)
  await shot(page, "create")
}

async function embeds(page: Page) {
  console.log("Embeds")
  const sec = section(page, "Embeds")
  await sec.getByRole("button", { name: "Add embed" }).click()
  await preview(page).getByText("Embed title").waitFor()
  check("add embed shows a default embed", true)
  await input(page, "embeds[0].author.name").fill("Author $username")
  await input(page, "embeds[0].author.icon_url").fill("https://cdn.discordapp.com/embed/avatars/3.png")
  await input(page, "embeds[0].author.url").fill("https://example.com/author")
  await input(page, "embeds[0].title").fill("Big title")
  await input(page, "embeds[0].url").fill("https://example.com")
  await input(page, "embeds[0].description").fill("Some *description*")
  await color(page, "embeds[0].color", "#ff0000")
  await at(page, "embeds[0].timestamp").getByRole("button").first().click()
  await page.getByRole("dialog", { name: "Pick a date" }).getByRole("button", { name: "Now" }).click()
  await page.keyboard.press("Escape")
  await input(page, "embeds[0].thumbnail.url").fill("https://cdn.discordapp.com/embed/avatars/1.png")
  await input(page, "embeds[0].image.url").fill("https://cdn.discordapp.com/embed/avatars/2.png")
  await at(page, "embeds[0]").getByRole("button", { name: "Add field" }).click()
  await input(page, "embeds[0].fields[0].name").fill("Level")
  await input(page, "embeds[0].fields[0].value").fill("42")
  await at(page, "embeds[0].fields[0]").getByText("Inline").click()
  await input(page, "embeds[0].footer.text").fill("Footer text")
  await input(page, "embeds[0].footer.icon_url").fill("https://cdn.discordapp.com/embed/avatars/4.png")
  await save(page)
  const e = readDoc("hello").message.embeds[0]
  check("author fields saved", e.author.name === "Author $username" && e.author.url === "https://example.com/author", e)
  check(
    "title, url, description saved",
    e.title === "Big title" && e.url === "https://example.com" && e.description === "Some *description*",
  )
  check("color saved as a number", e.color === 0xff0000, e.color)
  check("timestamp saved as ISO", !Number.isNaN(Date.parse(e.timestamp)), e.timestamp)
  check("thumbnail and image saved", e.thumbnail.url.endsWith("1.png") && e.image.url.endsWith("2.png"))
  check("field saved with inline off", e.fields[0].name === "Level" && e.fields[0].inline === undefined, e.fields)
  check("footer saved", e.footer.text === "Footer text" && e.footer.icon_url.endsWith("4.png"))
  check("preview shows the author with the sample value", await preview(page).getByText("Author wumpus").isVisible())

  await input(page, "embeds[0].title").fill("t".repeat(257))
  await at(page, "embeds[0].title").getByText("Title is 257 characters, the limit is 256").waitFor()
  check("title over 256 shows inline", true)
  await issues(page).click()
  await page.getByRole("dialog", { name: "Issues" }).getByText("Embed 1 › title").click()
  check("issue list names the field", true)
  await input(page, "embeds[0].title").fill("Big title")

  await sec.getByRole("button", { name: "Add embed" }).click()
  await input(page, "embeds[1].title").fill("Second embed")
  await head(page, "embeds[1]").getByRole("button", { name: "Move Embed 2 up" }).click({ force: true })
  check("move up reorders embeds", (await input(page, "embeds[0].title").inputValue()) === "Second embed")
  await head(page, "embeds[0]").locator("button").first().click()
  await head(page, "embeds[1]").locator("button").first().click()
  await head(page, "embeds[1]").dragTo(head(page, "embeds[0]"), {
    targetPosition: { x: 80, y: 4 },
  })
  check(
    "drag and drop reorders embeds",
    await until(async () => (await head(page, "embeds[0]").textContent())?.includes("Big title") ?? false),
  )
  await head(page, "embeds[0]").locator("button").first().click()
  await head(page, "embeds[1]").locator("button").first().click()
  await head(page, "embeds[0]").hover()
  await at(page, "embeds[0]").getByRole("button", { name: "Duplicate Embed 1" }).click()
  check("duplicate copies the embed", (await input(page, "embeds[1].title").inputValue()) === "Big title")
  await head(page, "embeds[1]").hover()
  await at(page, "embeds[1]").getByRole("button", { name: "Remove Embed 2" }).click()
  check("remove deletes the embed", (await input(page, "embeds[1].title").inputValue()) === "Second embed")
  await head(page, "embeds[0]").locator("button").first().click()
  check("blocks collapse", !(await input(page, "embeds[0].title").isVisible()))
  await head(page, "embeds[0]").locator("button").first().click()
  await shot(page, "embeds")
}

async function rows(page: Page) {
  console.log("Buttons and selects")
  const sec = section(page, "Action rows")
  await addMenu(page, sec, "Add row", "Row of buttons")
  const b = "components[0].components[0]"
  await input(page, `${b}.label`).fill("Click me")
  await input(page, `${b}.emoji`).fill("👋")
  await input(page, `${b}.custom_id`).fill("click_me")
  await preview(page).getByText("Click me").waitFor()
  check("button label in preview", true)
  for (const style of ["Secondary", "Success", "Danger"]) await at(page, b).getByRole("radio", { name: style }).click()
  await at(page, b).getByRole("radio", { name: "Link" }).click()
  await input(page, `${b}.url`).fill("https://example.com")
  await at(page, b).getByText("Disabled").click()
  await save(page)
  let btn = readDoc("hello").message.components[0].components[0]
  check(
    "link button saved with url and no custom_id",
    btn.style === 5 && btn.url === "https://example.com" && !btn.custom_id,
    btn,
  )
  check("emoji and disabled saved", btn.emoji?.name === "👋" && btn.disabled === true, btn)
  await at(page, "components[0]").getByRole("button", { name: "Add to row" }).click()
  await page.getByRole("menuitem", { name: "Button" }).click()
  const p = "components[0].components[1]"
  await at(page, p).getByRole("radio", { name: "Premium" }).click()
  await input(page, `${p}.sku_id`).fill("")
  await at(page, `${p}.sku_id`).getByText("Premium button SKU ID is required").waitFor()
  check("premium button needs a SKU", true)
  await input(page, `${p}.sku_id`).fill("1234567890")
  await at(page, "components[0]").getByRole("button", { name: "Add to row" }).click()
  await page.getByRole("menuitem", { name: "Button" }).click()
  const q = "components[0].components[2]"
  await head(page, q).hover()
  await at(page, q).getByRole("button", { name: "Duplicate Button" }).click()
  await at(page, "components[0].components[3].custom_id")
    .getByText(/is already used by/)
    .waitFor()
  check("duplicate custom IDs are reported", true)
  await head(page, "components[0].components[3]").hover()
  await at(page, "components[0].components[3]").getByRole("button", { name: "Remove Button" }).click()
  await head(page, q).hover()
  await at(page, q).getByRole("button", { name: "Move Button up" }).click()
  await save(page)
  btn = readDoc("hello").message.components[0].components
  check("move up inside a row", btn[1].style === 1 && btn[2].style === 6, btn)

  await addMenu(page, sec, "Add row", "Row with a select menu")
  const s = "components[1].components[0]"
  await input(page, `${s}.placeholder`).fill("Pick a flavor")
  await input(page, `${s}.min_values`).fill("1")
  await input(page, `${s}.max_values`).fill("2")
  await at(page, s).getByRole("button", { name: "Add option" }).click()
  await input(page, `${s}.options[1].label`).fill("Mint")
  await input(page, `${s}.options[1].value`).fill("mint")
  await input(page, `${s}.options[1].description`).fill("Fresh")
  await input(page, `${s}.options[1].emoji`).fill("🌿")
  await at(page, `${s}.options[1]`).getByText("Selected by default").click()
  await preview(page).getByText("Mint").waitFor()
  check("default option shows in the preview", true)
  await input(page, `${s}.max_values`).fill("3")
  await at(page, `${s}.max_values`).getByText("Maximum values is more than the number of options").waitFor()
  check("max values over the option count is reported", true)
  await input(page, `${s}.max_values`).fill("2")
  await save(page)
  const select = readDoc("hello").message.components[1].components[0]
  check(
    "string select saved",
    select.type === 3 && select.options.length === 2 && select.options[1].default === true && select.max_values === 2,
    select,
  )
  await choose(page, at(page, s).getByLabel("Select kind"), "Channel select")
  await at(page, s).getByRole("button", { name: "Text", exact: true }).click()
  await at(page, s).getByRole("button", { name: "Forum" }).click()
  await save(page)
  const channel = readDoc("hello").message.components[1].components[0]
  check(
    "channel select with channel types",
    channel.type === 8 && channel.channel_types.join() === "0,15" && !channel.options,
    channel,
  )
  for (const kind of ["User select", "Role select", "Mentionable select"]) {
    await choose(page, at(page, s).getByLabel("Select kind"), kind)
    await pause(100)
  }
  await save(page)
  check("mentionable select", readDoc("hello").message.components[1].components[0].type === 7)
  check(
    "add to row is disabled next to a select",
    await at(page, "components[1]").getByRole("button", { name: "Add to row" }).isDisabled(),
  )
  await at(page, "content").locator("textarea").click()
  await page.getByText("Ephemeral").click()
  await page.getByText("Silent").click()
  await save(page)
  check("ephemeral and silent flags", readDoc("hello").message.flags === 64 + 4096, readDoc("hello").message.flags)
  const r = await compiles(page)
  check("classic message compiles", r.ok, r)
  await shot(page, "rows")
}

async function variables(page: Page) {
  console.log("Variables")
  const title = input(page, "embeds[0].title")
  await title.fill("Server: ")
  await title.press("End")
  await at(page, "embeds[0].title").getByRole("button", { name: "Insert variable into Title" }).click()
  const picker = page.getByLabel("Search functions")
  check("picker focuses its search", await picker.evaluate((el) => el === document.activeElement))
  check(
    "picker lists common functions",
    await page
      .getByRole("option", { name: /\$guildName/ })
      .first()
      .isVisible(),
  )
  await picker.fill("server's members")
  await page
    .getByRole("option", { name: /\$guildMemberCount/ })
    .first()
    .waitFor()
  check("picker searches descriptions", true)
  await picker.fill("guildName")
  await picker.press("Enter")
  check("Enter inserts at the caret", (await title.inputValue()) === "Server: $guildName")
  await title.press("ControlOrMeta+Space")
  await page.getByLabel("Search functions").fill("getUserVar")
  await page.getByLabel("Search functions").press("Enter")
  await pause(150)
  await page.keyboard.type("coins")
  check(
    "bracket functions put the caret inside",
    (await title.inputValue()) === "Server: $guildName$getUserVar[coins]",
    await title.inputValue(),
  )
  await title.fill("Server: $guildName")
  await page.getByRole("textbox", { name: "$guildName", exact: true }).fill("Test Guild")
  await preview(page).getByText("Server: Test Guild").waitFor()
  check("sample values substitute in the preview", true)
  await page.getByRole("textbox", { name: "$guildName", exact: true }).fill("")
  await preview(page).getByText("Server: $guildName").waitFor()
  check("empty sample shows the raw function", true)
  await page.getByRole("button", { name: "Fill with samples" }).click()
  await preview(page).getByText("Server: Defeat Lounge").waitFor()
  check("fill with samples", true)
  await save(page)
  const saved = readDoc("hello")
  check(
    "sample values never bring back older text",
    saved.message.embeds[0].title === "Server: $guildName" && saved.vars.$guildName === "Defeat Lounge",
    saved.message.embeds[0].title,
  )
  const sampleBox = page.getByRole("textbox", { name: "$guildName", exact: true })
  await page.evaluate(
    ([a, b]) => {
      const type = (el: HTMLInputElement, value: string) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value)
        el.dispatchEvent(new Event("input", { bubbles: true }))
      }
      type(a as HTMLInputElement, "Server: $guildName now")
      type(b as HTMLInputElement, "Same task")
    },
    [await title.elementHandle(), await sampleBox.elementHandle()],
  )
  await preview(page).getByText("Server: Same task now").waitFor()
  await save(page)
  const raced = readDoc("hello")
  check(
    "a sample value typed in the same moment as an edit keeps the edit",
    raced.message.embeds[0].title === "Server: $guildName now" && raced.vars.$guildName === "Same task",
    raced.message.embeds[0].title,
  )
  await title.fill("Server: $guildName")
  await sampleBox.fill("Defeat Lounge")
  await preview(page).getByText("Server: Defeat Lounge").waitFor()
}

async function v2(page: Page) {
  console.log("Components V2")
  await page.getByRole("radio", { name: "Components V2" }).click()
  const ask = page.getByRole("dialog", { name: "Switch to Components V2?" })
  await ask.waitFor()
  check("switching to V2 names what is left out", /no place for the/.test((await ask.textContent()) ?? ""))
  await ask.getByRole("button", { name: "Switch" }).click()
  await at(page, "components[0]").waitFor()
  const doc = async () => {
    await save(page)
    return readDoc("hello").message
  }
  let m = await doc()
  check("switching to V2 sets the flag", (m.flags & 32768) !== 0, m.flags)
  check(
    "content becomes a text display",
    m.components[0].type === 10 && m.components[0].content === "Hi $username",
    m.components[0],
  )
  check(
    "embed becomes a container",
    m.components.some((c: { type: number }) => c.type === 17),
  )
  check("no content or embeds remain", m.content === undefined && m.embeds === undefined)
  const sec = section(page, "Components")
  await addMenu(page, sec, "Add", "Container")
  const n = m.components.length
  const c = `components[${n}]`
  await color(page, `${c}.accent_color`, "#00ff00")
  await at(page, c).getByRole("switch", { name: "Spoiler" }).first().click()
  for (const t of ["Section", "Media gallery", "File", "Separator", "Action row"])
    await addMenu(page, at(page, c), "Add to container", t)
  await input(page, `${c}.components[0].content`).fill("Container **text**")
  const sx = `${c}.components[1]`
  await at(page, sx).getByRole("button", { name: "Add text" }).click()
  await at(page, sx).getByRole("button", { name: "Add text" }).click()
  check("section allows 3 texts", await at(page, sx).getByRole("button", { name: "Add text" }).isDisabled())
  await at(page, sx).getByRole("radio", { name: "Button" }).click()
  await input(page, `${sx}.accessory.label`).fill("Accessory")
  await at(page, `${c}.components[2]`).getByRole("button", { name: "Add item" }).click()
  await input(page, `${c}.components[2].items[1].description`).fill("Second image")
  await input(page, `${c}.components[3].file.url`).fill("report.pdf")
  await at(page, `${c}.components[3].file.url`).getByText("A file component needs an attachment:// URL").waitFor()
  check("file needs attachment://", true)
  await input(page, `${c}.components[3].file.url`).fill("attachment://report.pdf")
  await at(page, `${c}.components[4]`).getByRole("radio", { name: "Large" }).click()
  await at(page, `${c}.components[4]`).getByText("Divider line").click()
  m = await doc()
  const box = m.components[n]
  check("container accent and spoiler", box.accent_color === 0x00ff00 && box.spoiler === true, box)
  check(
    "container children types",
    box.components.map((k: { type: number }) => k.type).join() === "10,9,12,13,14,1",
    box.components.map((k: { type: number }) => k.type),
  )
  check(
    "section has 3 texts and a button accessory",
    box.components[1].components.length === 3 && box.components[1].accessory.type === 2,
  )
  check(
    "gallery has 2 items",
    box.components[2].items.length === 2 && box.components[2].items[1].description === "Second image",
  )
  check("separator large without divider", box.components[4].spacing === 2 && box.components[4].divider === false)
  for (const t of ["Text", "Section", "Media gallery", "File", "Separator", "Action row"])
    await addMenu(page, sec, "Add", t)
  check("components counter", await sec.getByText(/^\d+\/40/).isVisible())
  const r = await compiles(page)
  check("V2 message compiles", r.ok, r)
  await shot(page, "v2")
  await page.getByRole("radio", { name: "Classic" }).click()
  m = await doc()
  check("back to classic clears the V2 flag", ((m.flags ?? 0) & 32768) === 0, m.flags)
  check("containers become embeds", Array.isArray(m.embeds) && m.embeds.length >= 1, m.embeds)
  check(
    "classic again has only action rows",
    (m.components ?? []).every((k: { type: number }) => k.type === 1),
  )
}

async function modal(page: Page) {
  console.log("Modal")
  await page.getByRole("button", { name: "New message or modal" }).click()
  await page.getByRole("menuitem", { name: "New modal" }).click()
  const name = page.getByLabel("Name of the new modal")
  await name.fill("form")
  await name.press("Enter")
  await until(() => existsSync(file("form")))
  await input(page, "title").fill("Apply now")
  await preview(page).getByText("Apply now").waitFor()
  check("modal preview shows the title", true)
  await input(page, "custom_id").fill("apply")
  const sec = section(page, "Components")
  await at(page, "components[0]").getByRole("radio", { name: "Paragraph" }).click()
  await input(page, "components[0].label").fill("Why?")
  await input(page, "components[0].description").fill("Tell us")
  await input(page, "components[0].component.placeholder").fill("Because")
  await input(page, "components[0].component.value").fill("Prefilled")
  await input(page, "components[0].component.min_length").fill("5")
  await input(page, "components[0].component.max_length").fill("4")
  await at(page, "components[0].component.min_length").getByText("Minimum length is more than maximum length").waitFor()
  check("text input length rule", true)
  await input(page, "components[0].component.max_length").fill("500")
  for (const t of ["Radio group", "Checkbox group", "Checkbox", "File upload"]) await addMenu(page, sec, "Add", t)
  check("modal allows 5 components", await sec.getByRole("button", { name: "Add", exact: true }).isDisabled())
  await head(page, "components[4]").hover()
  await at(page, "components[4]").getByRole("button", { name: "Remove File upload" }).click()
  await addMenu(page, sec, "Add", "Text")
  await input(page, "components[4].content").fill("Thanks for applying")
  await at(page, "components[1].component").getByRole("button", { name: "Add option" }).click()
  await at(page, "components[3].component").getByText("Checked by default").click()
  await at(page, "components[0]").getByLabel("Input kind").focus()
  await page.keyboard.press("ArrowDown")
  await page.getByRole("listbox").waitFor()
  await shot(page, "select")
  await page.keyboard.press("r")
  await page.keyboard.press("Enter")
  check(
    "select works with the keyboard",
    (await at(page, "components[0]").getByLabel("Input kind").textContent()) === "Role select" &&
      (await page.getByRole("listbox").count()) === 0,
  )
  await choose(page, at(page, "components[0]").getByLabel("Input kind"), "Text input")
  await at(page, "components[0]").getByRole("radio", { name: "Paragraph" }).click()
  await save(page)
  const m = readDoc("form").modal
  check("modal title and custom id", m.title === "Apply now" && m.custom_id === "apply", m)
  check(
    "modal component kinds",
    m.components.map((c: { type: number; component?: { type: number } }) => c.component?.type ?? c.type).join() ===
      "4,21,22,23,10",
    m.components,
  )
  check("radio group has 2 options", m.components[1].component.options.length === 2)
  check("checkbox default", m.components[3].component.default === true)
  check("text input paragraph", m.components[0].component.style === 2)
  const r = await compiles(page)
  check("modal compiles", r.ok, r)
  await shot(page, "modal")
}

async function templates(page: Page) {
  console.log("Templates")
  const { TEMPLATES } = await import("../src/designer/templates")
  for (const t of TEMPLATES) {
    await page.locator("nav[aria-label=Messages]").getByRole("button", { name: "Templates" }).click()
    await page
      .getByRole("dialog")
      .getByRole("button", { name: new RegExp(t.description.slice(0, 30).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) })
      .click()
    await until(async () => (await hash(page)).includes(`messages/${t.id}`))
    const path = (await hash(page)).replace(/^#\/designer\//, "")
    await issues(page).waitFor()
    const valid = (await issues(page).textContent()) === "Valid"
    const r = await compiles(page)
    check(`template ${t.id} is valid and compiles`, valid && r.ok, { valid, ...r, path })
  }
  await shot(page, "template")
}

async function disk(page: Page) {
  console.log("Files on disk")
  await page.goto(`http://127.0.0.1:${PORT}/#/designer/messages/hello.message.json`)
  await input(page, "embeds[0].title").fill("Saved title")
  await save(page)
  await page.reload()
  await input(page, "embeds[0].title").waitFor()
  check("reload shows the saved document", (await input(page, "embeds[0].title").inputValue()) === "Saved title")
  const doc = readDoc("hello")
  doc.message.embeds[0].title = "Changed outside"
  writeFileSync(file("hello"), JSON.stringify(doc, null, 2))
  check(
    "external change reloads a clean document",
    await until(async () => (await input(page, "embeds[0].title").inputValue()) === "Changed outside"),
  )
  await input(page, "embeds[0].title").fill("Local edit")
  doc.message.embeds[0].title = "Outside again"
  writeFileSync(file("hello"), JSON.stringify(doc, null, 2))
  await page.getByRole("alert").getByText("changed on disk").waitFor()
  check("external change on a dirty document asks", true)
  await page.getByRole("button", { name: "Load from disk" }).click()
  check("load from disk", (await input(page, "embeds[0].title").inputValue()) === "Outside again")

  const entry = page.locator("nav[aria-label=Messages] li", { hasText: "hello" }).first()
  await entry.hover()
  await entry.getByRole("button", { name: "Rename hello" }).click()
  const rename = page.getByLabel("Rename hello")
  await rename.fill("hello-renamed")
  await rename.press("Enter")
  check("rename moves the file", await until(() => existsSync(file("hello-renamed")) && !existsSync(file("hello"))))
  check(
    "rename updates the route",
    await until(async () => (await hash(page)).endsWith("messages/hello-renamed.message.json")),
  )
  check("rename updates the document name", readDoc("hello-renamed").name === "hello-renamed")
  const kept = readFileSync(file("hello-renamed"), "utf8")
  await page.getByRole("button", { name: "New message or modal" }).click()
  await page.getByRole("menuitem", { name: "New message" }).click()
  const fresh = page.getByLabel("Name of the new message")
  await fresh.fill("Hello-Renamed")
  check(
    "a name that differs only in case is taken",
    (await page.locator("nav[aria-label=Messages] form").innerText()).includes("A message with this name exists"),
  )
  await fresh.press("Enter")
  await pause(400)
  await fresh.press("Escape")
  check(
    "creating a case-only clash keeps the existing file",
    readFileSync(file("hello-renamed"), "utf8") === kept,
    readdirSync(join(project, "messages")),
  )
  const cased = page.locator("nav[aria-label=Messages] li", { hasText: "hello-renamed" }).first()
  await cased.hover()
  await cased.getByRole("button", { name: "Rename hello-renamed" }).click()
  await page.getByLabel("Rename hello-renamed").fill("Hello-Renamed")
  await page.getByLabel("Rename hello-renamed").press("Enter")
  check(
    "a case-only rename keeps the file",
    await until(() => readdirSync(join(project, "messages")).includes("Hello-Renamed.message.json")),
    readdirSync(join(project, "messages")),
  )
  check(
    "a case-only rename updates the route",
    await until(async () => (await hash(page)).endsWith("messages/Hello-Renamed.message.json")),
  )
  writeFileSync(
    file("outside"),
    JSON.stringify({ version: 1, kind: "message", name: "outside", message: { content: "Made by hand" } }),
  )
  await page.locator("nav[aria-label=Messages]").getByText("outside").waitFor()
  check("new files on disk appear in the list", true)
  const gone = page.locator("nav[aria-label=Messages] li", { hasText: "outside" }).first()
  await gone.hover()
  await gone.getByRole("button", { name: "Delete outside" }).click()
  await page.getByRole("dialog", { name: "Delete outside?" }).waitFor()
  await shot(page, "confirm")
  await page
    .getByRole("dialog", { name: "Delete outside?" })
    .getByRole("button", { name: "Delete", exact: true })
    .click()
  check("delete removes the file", await until(() => !existsSync(file("outside"))))
  writeFileSync(file("broken"), "{ nope")
  await page.goto(`http://127.0.0.1:${PORT}/#/designer/messages/broken.message.json`)
  await page.getByText(/Could not open broken/).waitFor()
  check("a broken file shows an error", true)
}

async function looks(page: Page) {
  console.log("Preview options")
  await page.goto(`http://127.0.0.1:${PORT}/#/designer/messages/welcome.message.json`)
  await preview(page).getByText("Welcome to Defeat Lounge!").first().waitFor()
  const bg = () => preview(page).locator(".dc-light, .dc-dark").first().getAttribute("class")
  const before = await bg()
  await preview(page)
    .getByRole("button", { name: /Preview in (light|dark) theme/ })
    .click()
  check("preview theme toggles", (await bg()) !== before)
  await preview(page).getByRole("button", { name: "Mobile width" }).click()
  const width = await preview(page)
    .locator(".dc-light, .dc-dark")
    .first()
    .evaluate((el) => el.getBoundingClientRect().width)
  check("mobile width", width <= 400, width)
  await shot(page, "mobile")
  await preview(page).getByRole("button", { name: "Desktop width" }).click()
  await tab(page, "JSON")
  const json = await preview(page).locator("pre").textContent()
  check("JSON view shows the payload", !!json?.includes('"embeds"'))
  await preview(page).getByRole("button", { name: "Copy JSON" }).click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  check("Copy JSON", JSON.parse(copied).embeds?.length === 1)
  await tab(page, "Preview")
  await page.getByRole("button", { name: "Copy code" }).click()
  const code = await page.evaluate(() => navigator.clipboard.readText())
  check("Copy code", code.includes("$title[Welcome to $guildName!]"), code)
}

async function kit(page: Page) {
  console.log("Components")
  await page.goto(`http://127.0.0.1:${PORT}/#/designer/messages/welcome.message.json`)
  await preview(page).getByText("Welcome to Defeat Lounge!").first().waitFor()
  const native = await page
    .locator(
      'select, option, datalist, dialog, input[type="color"], input[type="date"], input[type="datetime-local"], input[type="time"], input[type="number"], input[type="range"], input[type="file"], input[type="checkbox"], input[type="radio"]',
    )
    .count()
  check("no native form controls", native === 0, native)
  const titles = await page.evaluate(() =>
    [...document.querySelectorAll("[title]")]
      .filter((e) => !e.closest('aside[aria-label="Preview and output"]'))
      .map((e) => e.outerHTML.slice(0, 80)),
  )
  check("no native tooltips", titles.length === 0, titles)
  const blocked = await page.evaluate(() => {
    const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true })
    document.getElementById("root")?.dispatchEvent(ev)
    return ev.defaultPrevented
  })
  check("browser context menu is blocked", blocked)
  await preview(page).getByRole("button", { name: "Mobile width" }).hover()
  check("tooltip on hover", await until(async () => (await page.getByRole("tooltip").textContent()) === "Mobile width"))
  await shot(page, "tooltip")
  await page.mouse.move(1, 1)
  await head(page, "embeds[0]").click({ button: "right" })
  check(
    "right click opens the block menu",
    await page.getByRole("menu").getByRole("menuitem", { name: "Duplicate" }).isVisible(),
  )
  await shot(page, "context-menu")
  await page.keyboard.press("Escape")
  check("Escape closes the menu", await until(async () => (await page.getByRole("menu").count()) === 0))
  await head(page, "embeds[0]").click({ button: "right" })
  await page.getByRole("menu").waitFor()
  await page.keyboard.press("d")
  await page.keyboard.press("Enter")
  check(
    "menu typeahead and Enter duplicate the embed",
    await until(async () => (await at(page, "embeds[1]").count()) === 1),
  )
  await page.keyboard.press("ControlOrMeta+z")
  check("undo after a menu action", await until(async () => (await at(page, "embeds[1]").count()) === 0))
  await input(page, "embeds[0].title").click({ button: "right" })
  check("text fields get an edit menu", await page.getByRole("menuitem", { name: "Paste" }).isVisible())
  await page.getByRole("menuitem", { name: "Insert variable…" }).click()
  await page.getByLabel("Search functions").waitFor()
  check("edit menu opens the variable picker", true)
  await page.keyboard.press("Escape")
  const entry = page.locator("nav[aria-label=Messages] li", { has: page.getByText("welcome", { exact: true }) })
  await entry.click({ button: "right" })
  await page.getByRole("menuitem", { name: "Rename" }).click()
  await page.getByRole("textbox", { name: "Rename welcome", exact: true }).waitFor()
  check("sidebar menu renames", true)
  await page.keyboard.press("Escape")
  await at(page, "embeds[0].color").getByRole("button").first().click()
  await page.getByRole("button", { name: "#57F287" }).click()
  check(
    "color preset applies",
    (await at(page, "embeds[0].color").getByRole("button").first().textContent())?.includes("#57F287"),
  )
  await shot(page, "color-picker")
  await page.keyboard.press("Escape")
  await at(page, "embeds[0].timestamp").getByRole("button").first().click()
  await page.getByRole("dialog", { name: "Pick a date" }).getByRole("button", { name: "Now" }).click()
  await shot(page, "date-picker")
  await page.keyboard.press("Escape")
  check(
    "date picker sets a timestamp",
    !(await at(page, "embeds[0].timestamp").getByRole("button").first().textContent())?.includes("No date"),
  )
  await preview(page).getByText("Welcome to Defeat Lounge!").first().click({ button: "right" })
  await page.getByRole("menuitem", { name: "Copy JSON" }).click()
  await page.getByText("JSON copied").waitFor()
  await shot(page, "toast")
  check(
    "preview menu copies with a toast",
    JSON.parse(await page.evaluate(() => navigator.clipboard.readText())).embeds?.length === 1,
  )
  await page.keyboard.press("ControlOrMeta+z")
}

type Win = Window & { __long: number[]; __lat: number[]; __events: number[] }

const observe = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as Win
    w.__long = []
    w.__lat = []
    w.__events = []
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__long.push(e.duration)
    }).observe({ type: "longtask" })
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__events.push(e.duration)
    }).observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit)
    document.addEventListener(
      "input",
      (e) => {
        const t = e.timeStamp
        requestAnimationFrame(() => setTimeout(() => w.__lat.push(performance.now() - t)))
      },
      true,
    )
  })

const collect = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as Win
    const out = { long: [...w.__long], lat: [...w.__lat], events: [...w.__events] }
    w.__long = []
    w.__lat = []
    w.__events = []
    return out
  })

const stats = (list: number[]) => {
  const s = [...list].sort((a, b) => a - b)
  const q = (p: number) => Math.round((s[Math.min(s.length - 1, Math.floor(s.length * p))] ?? 0) * 10) / 10
  return { n: s.length, p50: q(0.5), p95: q(0.95), max: q(1) }
}

async function speed(page: Page) {
  console.log("Performance")
  const fields = Array.from({ length: 25 }, (_, i) => ({
    name: `Field ${i + 1}`,
    value: `Value ${i + 1}`,
    inline: true,
  }))
  const description = "Lorem ipsum dolor sit amet, consectetur adipiscing elit. ".repeat(60)
  writeFileSync(
    file("perf"),
    JSON.stringify({
      version: 1,
      kind: "message",
      name: "perf",
      message: { embeds: [{ title: "Perf", description, fields }] },
    }),
  )
  await page.goto(`http://127.0.0.1:${PORT}/#/designer/messages/perf.message.json`)
  const area = input(page, "embeds[0].description")
  await area.waitFor()
  await observe(page)
  await area.click()
  await area.press("ControlOrMeta+End")
  await collect(page)
  const typed = "The quick brown fox jumps over the lazy dog. ".repeat(5).slice(0, 200)
  await page.keyboard.type(typed, { delay: 25 })
  await pause(800)
  const typing = await collect(page)
  const value = await area.inputValue()
  check("typing 200 characters keeps every character", value === description + typed, value.length - description.length)
  const longTyping = typing.long.filter((d) => d > 50)
  console.log(
    `       typing: input-to-frame ${JSON.stringify(stats(typing.lat))} ms, slow events ${JSON.stringify(stats(typing.events))}, long tasks ${JSON.stringify(typing.long.map(Math.round))}`,
  )
  check("no long task over 50 ms while typing", longTyping.length === 0, typing.long)

  for (let i = 0; i < 25; i++) await head(page, `embeds[0].fields[${i}]`).locator("button").first().click()
  await page.setViewportSize({ width: 1440, height: 1400 })
  await head(page, "embeds[0].fields[0]").evaluate((el) => el.scrollIntoView({ block: "start" }))
  const order = () =>
    page
      .locator('[data-path="embeds[0].fields"] > ul > li > header button[aria-expanded]')
      .evaluateAll((list) => list.map((b) => b.textContent?.replace(/^Field/, "") ?? ""))
  let wrong = 0
  await collect(page)
  let expected = fields.map((f) => f.name)
  const started = Date.now()
  for (let i = 0; i < 25; i++) {
    const from = (i * 7 + 3) % 25
    const to = (i * 3) % 25
    if (from === to) continue
    const source = head(page, `embeds[0].fields[${from}]`)
    const target = head(page, `embeds[0].fields[${to}]`)
    await source.dragTo(target, { targetPosition: { x: 120, y: from < to ? 28 : 3 } })
    expected = move(expected, from, to)
    if ((await order()).join() !== expected.join()) wrong++
  }
  const elapsed = Date.now() - started
  await pause(300)
  const dragging = await collect(page)
  await save(page)
  const names = readDoc("perf").message.embeds[0].fields.map((f: { name: string }) => f.name)
  check("25 drag reorders land in the right order", names.join() === expected.join() && wrong === 0, {
    wrong,
    names,
    expected,
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  console.log(
    `       dragging: ${elapsed} ms for the drags, slow events ${JSON.stringify(stats(dragging.events))}, long tasks ${JSON.stringify(dragging.long.map(Math.round))}`,
  )
  check("no long task over 50 ms while reordering", dragging.long.filter((d) => d > 50).length === 0, dragging.long)
}

const move = <T>(list: T[], from: number, to: number) => {
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item as T)
  return next
}

const main = async () => {
  setup()
  build()
  const { child, url } = await startServer()
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: THEME })
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://127.0.0.1:${PORT}` })
    const page = await context.newPage()
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    await page.goto(url)
    const only = process.env.E2E_ONLY?.split(",")
    for (const step of [create, embeds, rows, variables, v2, modal, templates, disk, looks, kit, speed]) {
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
