import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { type Browser, chromium, type Page } from "playwright"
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

const tmp = mkdtempSync(join(tmpdir(), "defeat-studio-app-e2e-"))
const project = join(tmp, "project")
const ui = process.env.DEFEAT_STUDIO_UI ?? join(tmp, "ui")

const message = (name: string, content: string) =>
  `${JSON.stringify({ version: 1, kind: "message", name, message: { content } }, null, 2)}\n`

const setup = () => {
  for (const dir of ["messages", "flows", "commands", "node_modules/@bydefeat"])
    mkdirSync(join(project, dir), { recursive: true })
  symlinkSync(DEFEATSCRIPT, join(project, "node_modules/@bydefeat/defeatscript"), "junction")
  symlinkSync(join(REPO, "packages/studio"), join(project, "node_modules/@bydefeat/defeat.studio"), "junction")
  writeFileSync(
    join(project, "package.json"),
    JSON.stringify({
      name: "app-e2e-bot",
      private: true,
      type: "module",
      dependencies: { "@bydefeat/defeatscript": "*" },
    }),
  )
  writeFileSync(join(project, "commands/ping.ds"), "Pong!\n")
  writeFileSync(join(project, "messages/fast.message.json"), message("fast", "Fast message body"))
  writeFileSync(join(project, "messages/slow.message.json"), message("slow", "Slow message body"))
  writeFileSync(join(project, "messages/my notes.message.json"), message("my notes", "Spaces in the name"))
  for (const n of ["alpha", "beta"])
    writeFileSync(join(project, `flows/${n}.flow.json`), JSON.stringify(blankFlow(n, BLANK_TRIGGERS.prefix), null, 2))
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
const content = (page: Page) => page.locator('[data-path="content"] textarea').first()
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `app-${name}.png`) })
}
const stats = (list: number[]) => {
  const s = [...list].sort((a, b) => a - b)
  const at = (q: number) => +(s[Math.min(s.length - 1, Math.floor(s.length * q))] ?? 0).toFixed(1)
  return { n: s.length, p50: at(0.5), p95: at(0.95), max: +(s.at(-1) ?? 0).toFixed(1) }
}

const palette = async (page: Page) => {
  console.log("Command palette")
  await page.keyboard.press("ControlOrMeta+k")
  const dialog = page.locator("[data-command-palette]")
  await dialog.waitFor({ timeout: 5000 })
  check("Ctrl+K opens the command palette", true)
  await until(async () => (await dialog.getByRole("option", { name: /slow/ }).count()) > 0)
  check("the palette lists message files", (await dialog.getByRole("option", { name: /slow/ }).count()) > 0)
  check("the palette lists flows", (await dialog.getByRole("option", { name: /alpha/ }).count()) > 0)
  await page.keyboard.type("slow")
  await page.keyboard.press("Enter")
  check(
    "picking a message opens it",
    await until(async () => (await hash(page)) === "#/designer/messages/slow.message.json"),
  )
  check("the palette closes after a pick", (await dialog.count()) === 0)
  await content(page).waitFor()
  check("the picked message is shown", (await content(page).inputValue()) === "Slow message body")

  await page.keyboard.press("ControlOrMeta+k")
  await dialog.waitFor()
  await page.keyboard.type("alph")
  await dialog.getByRole("option", { name: /alpha/ }).first().waitFor()
  await page.keyboard.press("Enter")
  check("picking a flow opens it", await until(async () => (await hash(page)) === "#/flows/alpha"))
  await page.locator(".react-flow__node").first().waitFor({ timeout: 15000 })

  await page.keyboard.press("ControlOrMeta+k")
  await dialog.waitFor()
  await page.keyboard.type("new message")
  await page.keyboard.press("Enter")
  const form = page.getByLabel("Name of the new message")
  check("New message from the palette opens the name form in the Designer", await until(() => form.isVisible()))
  check("and switches to the Designer", await until(async () => (await hash(page)).startsWith("#/designer")))
  await page.keyboard.press("Escape")

  const dark = () => page.evaluate(() => document.documentElement.classList.contains("dark"))
  const before = await dark()
  await page.keyboard.press("ControlOrMeta+k")
  await dialog.waitFor()
  await page.keyboard.type("theme")
  await page.keyboard.press("Enter")
  check("the palette toggles the theme", (await dark()) !== before)
  await page.keyboard.press("ControlOrMeta+k")
  await dialog.waitFor()
  await page.keyboard.type("theme")
  await page.keyboard.press("Enter")

  await page.keyboard.press("ControlOrMeta+k")
  await dialog.waitFor()
  await page.keyboard.type("zzzzqqq")
  check(
    "an unmatched query shows an empty state once the search is done",
    await until(() => dialog.getByText(/Nothing matches/).isVisible()),
  )
  await page.keyboard.press("Escape")
  check("Escape closes the palette", await until(async () => (await dialog.count()) === 0))
}

const help = async (page: Page) => {
  console.log("Shortcut help")
  await page
    .locator("header")
    .first()
    .click({ position: { x: 5, y: 5 } })
  await page.keyboard.press("Shift+?")
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" })
  check("? opens the shortcut help", await until(() => dialog.isVisible()))
  check("the help lists the palette shortcut", await dialog.getByText("Command palette").isVisible())
  await shot(page, "shortcuts")
  await page.keyboard.press("Escape")
  check("Escape closes the help", await until(async () => !(await dialog.isVisible())))
  await page.goto(`${page.url().split("#")[0]}#/designer/messages/fast.message.json`)
  await content(page).waitFor()
  await content(page).click()
  await page.keyboard.press("End")
  await page.keyboard.type("?")
  await pause(150)
  check("? typed in a text field does not open the help", !(await dialog.isVisible()))
  check("and lands in the field", (await content(page).inputValue()).endsWith("?"))
  await page.keyboard.press("ControlOrMeta+z")
}

const race = async (page: Page) => {
  console.log("Fast file switching")
  await page.goto(`${page.url().split("#")[0]}#/designer`)
  await page.locator('nav[aria-label="Messages"]').waitFor()
  let delayed = 0
  await page.route(/\/api\/file\?path=messages%2Fslow\.message\.json/, async (route) => {
    delayed++
    await pause(1200)
    await route.continue().catch(() => {})
  })
  await page.locator('a[href="#/designer/messages/slow.message.json"]').click()
  await page.locator('a[href="#/designer/messages/fast.message.json"]').click()
  await content(page).waitFor()
  await pause(1600)
  check("the slow response was delayed", delayed > 0)
  check(
    "loading A then B fast never shows A in B's editor",
    (await hash(page)) === "#/designer/messages/fast.message.json" &&
      (await content(page).inputValue()).startsWith("Fast message body"),
    await content(page).inputValue(),
  )
  await page.locator('a[href="#/designer/messages/slow.message.json"]').click()
  check(
    "switching back shows A's own content",
    await until(async () => (await content(page).inputValue()) === "Slow message body", 4000),
  )
  await page.locator('a[href="#/designer/messages/fast.message.json"]').click()
  await content(page).waitFor()
  await page.unroute(/\/api\/file\?path=messages%2Fslow\.message\.json/)
  await page.route(/\/api\/file\?path=messages%2Fslow\.message\.json/, async (route) => {
    await pause(900)
    await route.continue().catch(() => {})
  })
  await page.locator('a[href="#/designer/messages/slow.message.json"]').click()
  await content(page).click()
  await page.keyboard.press("End")
  await page.keyboard.type(" typed")
  await pause(1300)
  check(
    "a late reload from disk never overwrites what was typed",
    (await content(page).inputValue()) === "Slow message body typed",
    await content(page).inputValue(),
  )
  await page.unroute(/\/api\/file\?path=messages%2Fslow\.message\.json/)
  await page.keyboard.press("ControlOrMeta+s")
  await until(() => readFileSync(join(project, "messages/slow.message.json"), "utf8").includes("typed"))

  await page.goto(`${page.url().split("#")[0]}#/designer/messages/my%20notes.message.json`)
  await content(page).waitFor()
  check("a file name with spaces opens from the URL", (await content(page).inputValue()) === "Spaces in the name")
}

const unsaved = async (page: Page) => {
  console.log("Unsaved changes across tabs")
  await page.locator('a[href="#/designer/messages/fast.message.json"]').click()
  await content(page).waitFor()
  await content(page).click()
  await page.keyboard.press("End")
  await page.keyboard.type(" edited")
  await page.locator('[data-tab="flows"]').click()
  await page.locator(".react-flow__node").first().waitFor({ timeout: 15000 })
  check("the Designer tab shows an unsaved dot", (await page.locator('[data-unsaved="designer"]').count()) === 1)
  const prevented = await page.evaluate(() => {
    const e = new Event("beforeunload", { cancelable: true })
    dispatchEvent(e)
    return e.defaultPrevented
  })
  check("leaving the page with unsaved changes asks first", prevented)
  await page.locator('[data-tab="designer"]').click()
  await content(page).waitFor()
  await pause(100)
  check("switching back keeps the unsaved edit", (await content(page).inputValue()) === "Fast message body edited")
  check("and the same file", await until(async () => (await hash(page)) === "#/designer/messages/fast.message.json"))
  await page.keyboard.press("ControlOrMeta+z")
  await until(async () => (await content(page).inputValue()) === "Fast message body")
  check("undo still works after the tab switch", (await content(page).inputValue()) === "Fast message body")
  check(
    "undoing back to the saved text clears the unsaved dot",
    await until(async () => (await page.locator('[data-unsaved="designer"]').count()) === 0),
  )

  await page.locator('[data-tab="flows"]').click()
  await page.goto(`${page.url().split("#")[0]}#/flows/alpha`)
  await page.locator(".react-flow__node").first().waitFor({ timeout: 15000 })
  const count = () => page.locator(".react-flow__node").count()
  const nodes = await count()
  await page.locator(".react-flow__pane").click({ position: { x: 40, y: 40 } })
  await page.keyboard.press("/")
  await page.locator("[data-flow-picker] input").waitFor()
  await page.keyboard.press("Enter")
  await until(async () => (await count()) === nodes + 1)
  check("a node was added to flow alpha", (await count()) === nodes + 1)
  await page
    .getByRole("link", { name: /beta/ })
    .or(page.getByRole("button", { name: /^beta/ }))
    .first()
    .click()
  await until(async () => (await hash(page)) === "#/flows/beta")
  await page.locator(".react-flow__node").first().waitFor()
  check("the Flows tab shows an unsaved dot", (await page.locator('[data-unsaved="flows"]').count()) === 1)
  await page
    .getByRole("button", { name: /^alpha/ })
    .first()
    .click()
  await until(async () => (await hash(page)) === "#/flows/alpha")
  await until(async () => (await count()) === nodes + 1)
  check("switching flows keeps the unsaved node", (await count()) === nodes + 1)
  check("and the editor still says Unsaved", await page.getByText("Unsaved", { exact: true }).isVisible())
  await page.keyboard.press("ControlOrMeta+s")
  check(
    "saving writes the kept node",
    await until(
      () => JSON.parse(readFileSync(join(project, "flows/alpha.flow.json"), "utf8")).nodes.length === nodes + 1,
    ),
  )
  check("and clears the dot", await until(async () => (await page.locator('[data-unsaved="flows"]').count()) === 0))
}

const routes = async (page: Page) => {
  console.log("Routes")
  await page.goto(`${page.url().split("#")[0]}#/flows/flows/beta.flow.json`)
  check(
    "#/flows/flows/x.flow.json deep links to the flow",
    await until(async () => (await page.locator("h1", { hasText: "beta" }).count()) > 0, 15000),
  )
  await page.goto(`${page.url().split("#")[0]}#/designer/messages/fast.message.json`)
  await content(page).waitFor()
  await page.locator('a[href="#/designer/messages/slow.message.json"]').click()
  await until(async () => (await content(page).inputValue()).startsWith("Slow"))
  await page.goBack()
  check(
    "Back returns to the previous file",
    await until(async () => (await content(page).inputValue()).startsWith("Fast")),
  )
  await page.goForward()
  check("Forward goes to the next file", await until(async () => (await content(page).inputValue()).startsWith("Slow")))
  await page.locator('[data-tab="playground"]').click()
  await page.locator('[data-tab="designer"]').click()
  check(
    "a tab remembers its open file",
    await until(async () => (await hash(page)) === "#/designer/messages/slow.message.json"),
  )
}

const native = async (page: Page) => {
  console.log("No native UI")
  for (const t of ["designer", "flows", "playground", "bot", "files"]) {
    await page.locator(`[data-tab="${t}"]`).click()
    await pause(400)
    const found = await page.evaluate(() => ({
      title: [...document.querySelectorAll("[title]")].map((e) => e.outerHTML.slice(0, 120)),
      svgTitle: [...document.body.querySelectorAll("title")].map((e) =>
        (e.parentElement?.outerHTML ?? "").slice(0, 160),
      ),
      select: document.querySelectorAll("select").length,
      native: document.querySelectorAll(
        'input[type="checkbox"], input[type="radio"], input[type="color"], input[type="date"], input[type="range"], input[type="file"]',
      ).length,
      monospace: document.querySelectorAll(".font-mono").length,
      monoFont: [...document.querySelectorAll<HTMLElement>("body *")]
        .filter(
          (e) =>
            !e.closest(".cm-editor") &&
            !(e.closest("pre, code") && e.closest('[class*="--dc-bg"]')) &&
            /mono|consolas|courier|menlo/i.test(getComputedStyle(e).fontFamily),
        )
        .map((e) => e.outerHTML.slice(0, 120)),
    }))
    check(
      `${t}: no title tooltips, selects, native inputs or monospace fonts`,
      !found.title.length &&
        !found.svgTitle.length &&
        !found.select &&
        !found.native &&
        !found.monospace &&
        !found.monoFont.length,
      found,
    )
  }
  const cancelled = await page.evaluate(() => {
    const target = document.querySelector("header") as HTMLElement
    return !target.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 20, clientY: 20 }),
    )
  })
  check("right click never opens the browser menu", cancelled)
  await page.locator('[data-tab="playground"]').click()
  await page.evaluate(() => {
    const w = window as unknown as { reads: number }
    w.reads = 0
    navigator.clipboard.readText = () => {
      w.reads++
      return Promise.reject(new Error("blocked"))
    }
  })
  const box = page.getByRole("textbox", { name: "Message" })
  await box.fill("copied in studio")
  await box.selectText()
  await box.click({ button: "right" })
  await page.getByRole("menuitem", { name: "Copy" }).click()
  await box.fill("")
  await box.click({ button: "right" })
  await page.getByRole("menuitem", { name: "Paste" }).click()
  check(
    "the edit menu pastes what was copied in Studio without asking for clipboard access",
    (await box.inputValue()) === "copied in studio" &&
      (await page.evaluate(() => (window as unknown as { reads: number }).reads)) === 0,
    await box.inputValue(),
  )
  await box.fill("")
}

const layout = async (page: Page) => {
  console.log("Layout")
  await page.goto(`${page.url().split("#")[0]}#/designer/messages/fast.message.json`)
  const pane = page.locator('aside[aria-label="Preview and output"]')
  await pane.getByRole("tab", { name: "Code" }).click()
  check(
    "the Code tab shows one Copy code button",
    (await page.getByRole("button", { name: "Copy code" }).count()) === 1,
    await page.getByRole("button", { name: "Copy code" }).count(),
  )
  await pane.getByRole("tab", { name: "Preview" }).click()
  await page.keyboard.press("ControlOrMeta+k")
  const solid = await page.evaluate(() => {
    const panel = document.querySelector("[data-command-palette]") as HTMLElement
    const fades = panel
      .getAnimations()
      .some((a) => (a.effect as KeyframeEffect).getKeyframes().some((k) => "opacity" in k))
    const probe = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D
    probe.fillStyle = getComputedStyle(panel).backgroundColor
    probe.fillRect(0, 0, 1, 1)
    return { fades, alpha: probe.getImageData(0, 0, 1, 1).data[3], opacity: getComputedStyle(panel).opacity }
  })
  check(
    "the command palette panel is opaque from the first frame",
    !solid.fades && solid.alpha === 255 && solid.opacity === "1",
    solid,
  )
  await page.keyboard.press("Escape")
  for (const [width, height] of [
    [1024, 700],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height })
    for (const t of ["designer", "flows", "playground", "bot", "files"]) {
      await page.locator(`[data-tab="${t}"]`).click()
      await pause(500)
      const fit = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
        innerWidth,
        innerHeight,
      }))
      check(
        `${t} at ${width}x${height} never overflows the page`,
        fit.width <= fit.innerWidth && fit.height <= fit.innerHeight,
        fit,
      )
      if (t === "designer") {
        const text = pane.getByText("Fast message body")
        const box = await text.boundingBox()
        check(
          `the designer preview shows the message at ${width}x${height}`,
          (await text.isVisible()) && !!box && box.y + box.height <= height && box.x + box.width <= width,
          box,
        )
        const stage = await pane.locator(".dc-light, .dc-dark").first().boundingBox()
        check(
          `the designer preview has room at ${width}x${height}`,
          (stage?.width ?? 0) >= 340 && (stage?.height ?? 0) >= 300,
          stage,
        )
        await shot(page, `designer-${width}x${height}`)
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 })
}

const perf = async (browser: Browser, url: string) => {
  console.log("Performance")
  const loads: number[] = []
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    await page.addInitScript(() => {
      const w = window as unknown as { ready?: number }
      const look = () => {
        if (document.querySelector('nav[aria-label="Messages"] a, nav[aria-label="Messages"] p')) {
          w.ready = performance.now()
          return
        }
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    })
    await page.goto(url)
    await page.waitForFunction(() => (window as unknown as { ready?: number }).ready, null, { timeout: 30000 })
    loads.push(await page.evaluate(() => (window as unknown as { ready: number }).ready))
    await context.close()
  }
  console.log(`       cold load to interactive: ${JSON.stringify(stats(loads))} ms`)
  check("cold load is interactive within 1.5 s", stats(loads).p50 < 1500, loads)

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  await page.goto(url)
  await page.locator('nav[aria-label="Messages"]').waitFor()
  await page.goto(`${page.url().split("#")[0]}#/designer/messages/fast.message.json`)
  await content(page)
    .waitFor({ timeout: 8000 })
    .catch(async () => {
      await page.screenshot({ path: join(process.env.E2E_SHOTS ?? tmpdir(), "perf-debug.png") })
      console.log(
        page.url(),
        await page
          .locator("main")
          .innerText()
          .catch(() => ""),
      )
      throw new Error("designer did not open")
    })
  await pause(2500)
  const switchTo = (t: string) =>
    page.evaluate(async (tab) => {
      const t0 = performance.now()
      ;(document.querySelector(`[data-tab="${tab}"]`) as HTMLElement).click()
      const ready: Record<string, string> = {
        designer: '[data-path="content"] textarea',
        flows: ".react-flow__node",
        playground: ".cm-content",
        bot: "[data-logs]",
      }
      for (;;) {
        await new Promise((r) => requestAnimationFrame(r))
        const el = document.querySelector(ready[tab] as string) as HTMLElement | null
        if (el && el.offsetParent !== null) break
        if (performance.now() - t0 > 10000) break
      }
      return performance.now() - t0
    }, t)
  const first: Record<string, number> = {}
  for (const t of ["flows", "playground", "bot", "designer"]) first[t] = Math.round(await switchTo(t))
  const warm: number[] = []
  for (let i = 0; i < 5; i++) for (const t of ["flows", "playground", "bot", "designer"]) warm.push(await switchTo(t))
  console.log(`       first tab visit: ${JSON.stringify(first)} ms, warm tab switch: ${JSON.stringify(stats(warm))} ms`)
  check("warm tab switches paint within 100 ms (p95)", stats(warm).p95 < 100, stats(warm))

  const typing = async (focus: () => Promise<void>) => {
    await focus()
    await page.evaluate(() => {
      const w = window as unknown as { ev: number[]; lt: number[]; obs: PerformanceObserver[] }
      w.ev = []
      w.lt = []
      const a = new PerformanceObserver((l) => {
        for (const e of l.getEntries()) w.ev.push(e.duration)
      })
      a.observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit)
      const b = new PerformanceObserver((l) => {
        for (const e of l.getEntries()) w.lt.push(e.duration)
      })
      b.observe({ type: "longtask" })
      w.obs = [a, b]
    })
    const frames: number[] = []
    for (const ch of "Hello $username, this is a typing latency test. ".repeat(3)) {
      const t = await page.evaluate(
        (c) =>
          new Promise<number>((done) => {
            const t0 = performance.now()
            const target = document.activeElement as HTMLElement
            target.dispatchEvent(new KeyboardEvent("keydown", { key: c, bubbles: true }))
            requestAnimationFrame(() => requestAnimationFrame(() => done(performance.now() - t0)))
          }),
        ch,
      )
      await page.keyboard.type(ch)
      frames.push(t)
    }
    await pause(300)
    return page.evaluate(() => {
      const w = window as unknown as { ev: number[]; lt: number[]; obs: PerformanceObserver[] }
      for (const o of w.obs) o.disconnect()
      return { events: w.ev, long: w.lt }
    })
  }
  const measureTyping = async (name: string, focus: () => Promise<void>) => {
    const r = await typing(focus)
    console.log(
      `       ${name}: slow input events ${JSON.stringify(stats(r.events))} ms, long tasks ${JSON.stringify(r.long.map(Math.round))}`,
    )
    check(`${name}: no long task over 50 ms while typing`, r.long.filter((d) => d > 50).length === 0, r.long)
  }
  await page.locator('[data-tab="designer"]').click()
  await measureTyping("typing in the Designer", async () => {
    await content(page).click()
    await page.keyboard.press("End")
  })
  await page.locator('[data-tab="playground"]').click()
  await measureTyping("typing in the Playground editor", async () => {
    await page.locator(".cm-content").first().click()
    await page.keyboard.press("ControlOrMeta+End")
  })
  await context.close()
}

const looks = async (page: Page) => {
  if (!SHOTS) return
  console.log("Screenshots")
  const views: [string, string][] = [
    ["designer", "#/designer/messages/fast.message.json"],
    ["designer-empty", "#/designer"],
    ["flows", "#/flows/alpha"],
    ["playground", "#/playground"],
    ["bot", "#/bot"],
  ]
  for (const theme of ["light", "dark"]) {
    await page.evaluate((t) => {
      localStorage.setItem("theme", t)
    }, theme)
    await page.reload()
    await page.locator("[data-tab]").first().waitFor()
    for (const [name, route] of views) {
      await page.goto(`${page.url().split("#")[0]}${route}`)
      await pause(900)
      await shot(page, `${name}-${theme}`)
    }
    await page.keyboard.press("ControlOrMeta+k")
    await page.locator("[data-command-palette]").waitFor()
    await pause(300)
    await shot(page, `palette-${theme}`)
    await page.keyboard.press("Escape")
    await page
      .locator("header")
      .first()
      .click({ position: { x: 5, y: 5 } })
    await page.keyboard.press("Shift+?")
    await pause(300)
    await shot(page, `shortcuts-${theme}`)
    await page.keyboard.press("Escape")
  }
  await page.evaluate(() => localStorage.setItem("theme", "light"))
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
    const logged: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    page.on("console", (m) => {
      if (m.type() === "error") logged.push(m.text())
    })
    page.on("response", (r) => {
      if (r.status() >= 400) logged.push(`${r.status()} ${r.url()}`)
    })
    await page.goto(url)
    await page.locator('nav[aria-label="Messages"] a').first().waitFor({ timeout: 30000 })
    await page.waitForLoadState("networkidle")
    check("first load logs no console errors or failed requests", logged.length === 0, logged)
    const icon = await page.evaluate(async () => {
      const href = document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href
      if (!href) return null
      const r = await fetch(href)
      return { status: r.status, type: r.headers.get("content-type"), svg: (await r.text()).startsWith("<svg") }
    })
    check(
      "the favicon is an svg served with its content type",
      icon?.status === 200 && icon.type === "image/svg+xml" && icon.svg,
      icon,
    )
    const only = process.env.E2E_ONLY?.split(",")
    for (const step of [palette, help, race, unsaved, routes, native, layout, looks]) {
      if (only && !only.includes(step.name)) continue
      try {
        await step(page)
      } catch (e) {
        check(`${step.name} finished`, false, (e as Error).message.split("\n").slice(0, 4).join(" "))
        await shot(page, `failed-${step.name}`)
      }
    }
    check("no page errors", errors.length === 0, errors)
    if (!only || only.includes("perf")) await perf(browser, url)
    await page.goto(`${page.url().split("#")[0]}#/designer`)
    await page.locator('nav[aria-label="Messages"] a').first().waitFor()
    killTree(child)
    check(
      "losing the server shows the reconnect banner",
      await until(async () => (await page.locator('[data-connection="closed"]').count()) === 1, 10000),
    )
    await shot(page, "disconnected")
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
