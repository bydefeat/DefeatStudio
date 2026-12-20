import { afterAll, beforeAll, expect, test } from "bun:test"
import { fork, spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { createSim, type Session, type Sim } from "../src/index"

const DEFEATSCRIPT = join(process.env.DEFEAT ?? join(import.meta.dir, "../../../.."), "DefeatScript")
const DefeatScript = createRequire(import.meta.url)(join(DEFEATSCRIPT, "dist/index.js"))

const PAGES = "$paginate[5m;$title[Rules 1/2]$description[Respect everyone];$title[Rules 2/2]$description[No spam]]"
let sim: Sim
let session: Session

beforeAll(async () => {
  sim = await createSim()
  session = await sim.session({
    DefeatScript,
    commands: [
      { name: "ping", code: "Pong!" },
      { name: "rules", code: PAGES },
    ],
  })
})
afterAll(async () => {
  await session.close()
  await sim.close()
})

test("say replies", async () => {
  const { replies } = await session.say("!ping")
  expect(replies).toEqual([{ content: "Pong!" }])
})

type Event = { fn?: string; run: string; command: string; file?: string }

test("trace sink and slash commands", async () => {
  const events: Event[] = []
  const traced = await sim.session({
    DefeatScript,
    commands: [],
    applicationCommands: [
      { data: { name: "hello", description: "Say hi" }, code: "Hello $username!", path: "slash/hello.js" },
    ],
    trace: (e: Event) => events.push(e),
  })
  const { replies } = await traced.slash("/hello", "bob")
  await traced.close()
  expect(replies).toEqual([{ content: "Hello bob!" }])
  expect(events.some((e) => e.fn === "$username")).toBe(true)
  expect(events.every((e) => e.command === "hello" && e.file === "slash/hello.js")).toBe(true)
})

test("allowUnsafe false refuses unsafe functions at run time, also through $callFunction", async () => {
  const errors: string[] = []
  const commands = [
    { name: "exec", code: "$callFunction[$replace[exxec;xx;x];echo PWNED]" },
    { name: "read", code: "$callFunction[readFile;package.json]" },
    { name: "hi", code: "Hi $username!" },
  ]
  const locked = await sim.session({
    DefeatScript,
    commands,
    allowUnsafe: false,
    trace: (e: { error?: string }) => e.error && errors.push(e.error),
  })
  expect((await locked.say("!exec")).replies).toEqual([])
  expect((await locked.say("!read")).replies).toEqual([])
  expect((await locked.say("!hi")).replies).toEqual([{ content: "Hi alice!" }])
  await locked.close()
  expect(errors.filter((e) => e.includes("is unsafe and disabled"))).toHaveLength(2)
  const open = await sim.session({ DefeatScript, commands })
  expect((await open.say("!exec")).replies).toEqual([{ content: "PWNED" }])
  await open.close()
})

test("trace run ids differ across sessions while replies stay deterministic", async () => {
  const runs: string[][] = []
  const replies: unknown[] = []
  for (let i = 0; i < 2; i++) {
    const events: Event[] = []
    const traced = await sim.session({
      DefeatScript,
      commands: [{ name: "roll", code: "$randomNumber[1;1000]", path: "commands/roll.ds" }],
      trace: { sink: (e: Event) => events.push(e) },
    })
    replies.push((await traced.say("!roll")).replies)
    replies.push((await traced.say("!roll")).replies)
    await traced.close()
    expect(events.every((e) => e.command === "roll" && e.file === "commands/roll.ds")).toBe(true)
    runs.push([...new Set(events.map((e) => e.run))])
  }
  expect(runs[0]).toHaveLength(2)
  expect(runs[1]).toHaveLength(2)
  expect(runs[0]?.some((r) => runs[1]?.includes(r))).toBe(false)
  expect(replies[0]).toEqual(replies[2] as unknown[])
  expect(replies[1]).toEqual(replies[3] as unknown[])
})

test("long sessions keep recording replies", async () => {
  await session.reset()
  let count = 0
  for (let i = 0; i < 120; i++) count = (await session.say("!ping")).replies.length
  expect(count).toBe(120)
}, 60000)

test("close releases the event loop", () => {
  const script = `
    import { createRequire } from "node:module"
    const { createSim } = await import(process.argv[1])
    const DefeatScript = createRequire(import.meta.url)(process.argv[2])
    const sim = await createSim()
    const s = await sim.session({ DefeatScript, commands: [{ name: "w", code: "$wait[1h]Done" }] })
    await s.say("!ping")
    s.say("!w")
    await sim.close()
  `
  const r = spawnSync(
    "node",
    [
      "--input-type=module",
      "-e",
      script,
      pathToFileURL(join(import.meta.dir, "../dist/index.js")).href,
      join(DEFEATSCRIPT, "dist/index.js"),
    ],
    { timeout: 15000, encoding: "utf8" },
  )
  expect(r.error).toBeUndefined()
  expect(r.stderr).toBe("")
  expect(r.status).toBe(0)
}, 20000)

test("click round trip", async () => {
  await session.reset()
  const first = await session.say("!rules", "alice")
  expect(first.replies[0]?.embeds?.[0]?.title).toBe("Rules 1/2")
  const { replies } = await session.click("▶", "alice")
  expect(replies.at(-1)?.edited).toBe(true)
  expect(replies.at(-1)?.embeds?.[0]?.title).toBe("Rules 2/2")
})

type Answer = { id?: number; result?: { world?: Sim["world"]; replies?: unknown[] }; error?: string }

test("worker protocol", async () => {
  const child = fork(join(import.meta.dir, "../dist/worker.js"), [], { execPath: "node", stdio: "ignore" })
  const logs: string[] = []
  const pending = new Map<number, (m: Answer) => void>()
  child.on("message", (m: Answer & { event?: string; data?: string }) => {
    if (m.event === "log") logs.push(m.data as string)
    else pending.get(m.id as number)?.(m)
  })
  let next = 0
  const call = (method: string, params?: unknown) =>
    new Promise<Answer>((ok) => {
      const id = ++next
      pending.set(id, ok)
      child.send({ id, method, params })
    })
  const started = await call("start", {
    root: DEFEATSCRIPT,
    commands: [{ name: "hi", code: "$log[hello]Hi $username!" }],
  })
  expect(started.error).toBeUndefined()
  expect(started.result?.world?.guild.id).toBe(sim.world.guild.id)
  expect((await call("say", { text: "!hi" })).result?.replies).toEqual([{ content: "Hi alice!" }])
  expect(logs).toContain("hello")
  expect((await call("nope")).error).toBe("unknown method nope")
  const exited = new Promise((ok) => child.on("exit", ok))
  expect((await call("stop")).result).toEqual({})
  expect(await exited).toBe(0)
}, 30000)

test("sandboxes go away with their worker, and a killed worker's are swept on the next start", async () => {
  const worker = async () => {
    const child = fork(join(import.meta.dir, "../dist/worker.js"), [], { execPath: "node", stdio: "ignore" })
    await new Promise((ok) => {
      child.once("message", ok)
      child.send({ id: 1, method: "start", params: { root: DEFEATSCRIPT, commands: [] } })
    })
    const dir = join(tmpdir(), `defeat-sim-${child.pid}`)
    expect(existsSync(dir)).toBe(true)
    return { child, dir, gone: new Promise((ok) => child.once("exit", ok)) }
  }
  const left = await worker()
  left.child.disconnect()
  await left.gone
  expect(existsSync(left.dir)).toBe(false)
  const killed = await worker()
  killed.child.kill("SIGKILL")
  await killed.gone
  expect(existsSync(killed.dir)).toBe(true)
  const r = spawnSync(
    "node",
    [
      "--input-type=module",
      "-e",
      "const { createSim } = await import(process.argv[1]); await (await createSim()).close()",
      pathToFileURL(join(import.meta.dir, "../dist/index.js")).href,
    ],
    { timeout: 15000, encoding: "utf8" },
  )
  expect(r.status).toBe(0)
  expect(existsSync(killed.dir)).toBe(false)
}, 30000)

test("the minecraft management protocol: functions and notifications", async () => {
  const require = createRequire(import.meta.url)
  const module = require("@bydefeat/defeat.minecraft")
  const DS = createRequire(require.resolve("@bydefeat/defeat.minecraft"))("@bydefeat/defeatscript")
  const run = (pkg: string, key: string, input: string, code: string, output?: string) =>
    sim.runExample(
      { input, code, ...(output === undefined ? {} : { output }) },
      { pkg, key, index: 0, DefeatScript: DS, extension: { base: "defeat-minecraft", module } },
    )
  const fn = (key: string, input: string, code: string) => run("defeat-minecraft", key, input, code)
  const event = (key: string, code: string) => run("defeat-minecraft-events", key, `(${key})`, code)
  const text = async (p: Promise<{ actual: { content?: string }[]; error?: string }>) => {
    const r = await p
    expect(r.error).toBeUndefined()
    return r.actual.map((a) => a.content).join("\n")
  }
  expect(await text(fn("$mcServerState", "!version", "$mcServerState[;version.name]"))).toBe("1.21.11")
  expect(await text(fn("$mcList", "!online", "$mcList[survival;players;, ]"))).toBe("Alice, Bob, Carol")
  expect(await text(fn("$mcAllow", "!allow Notch", "$mcAllow[survival;$message] $mcList[;allowlist;,]"))).toBe(
    "true Alice,Bob,Carol,Notch",
  )
  expect(await text(fn("$mcList", "!allowlist", "$mcList[survival;allowlist;,]"))).toBe("Alice,Bob,Carol")
  expect(await text(fn("$mcBan", "!ban", "$mcBan[survival;jeb_;Griefing;7d] $mcList[survival;bans]"))).toBe(
    'true ["jeb_"]',
  )
  expect(await text(fn("$mcKick", "!kick", "$mcKick[survival;Bob;Bye] $mcList[survival;players;,]"))).toBe(
    "true Alice,Carol",
  )
  expect(await text(fn("$mcSetGamerule", "!rule", "$mcSetGamerule[survival;keepInventory;on]"))).toBe("true")
  expect(await text(fn("$mcSetSetting", "!motd", "$mcSetSetting[survival;motd;Hello] $mcSetting[survival;motd]"))).toBe(
    "Hello Hello",
  )
  expect((await fn("$mcManage", "!x", "$mcManage[survival;nope]")).error).toBe(
    "$mcManage: survival: Method not found (at 1:1)",
  )
  expect(await text(event("playerJoin", "$sendMessage[1180000000000000103;$event.player.name joined]"))).toBe(
    "Notch joined",
  )
  expect(await text(event("playerLeave", "$sendMessage[1180000000000000103;$event.player.name left]"))).toBe(
    "Carol left",
  )
  expect(
    await text(event("banAdd", "$sendMessage[1180000000000000103;$event.ban.player.name: $event.ban.reason]")),
  ).toBe("jeb_: Griefing the spawn")
  expect(await text(event("serverHeartbeat", "$sendMessage[1180000000000000103;$event.status.version.name]"))).toBe(
    "1.21.11",
  )
}, 30_000)

test("overflow menu clicks and color picker submits", async () => {
  const s = await sim.session({
    DefeatScript,
    commands: [
      {
        name: "mod",
        code: "$addTextDisplay[Pick]$addActionRow$addButton[open;Open;Primary]$addOverflowMenu$addMenuGroup[More]$addMenuItem[kick;Kick;Danger]",
      },
      { type: "interactionCreate", name: "kick", code: "$isMenuItem $isButton kicked" },
      {
        type: "interactionCreate",
        name: "open",
        code: "$modal[form;Theme]$addLabel[Color;;$addColorPicker[c;true;#5865F2]]$showModal",
      },
      { type: "interactionCreate", name: "form", code: "got $input[c]" },
    ],
  })
  try {
    const sent = await s.say("!mod")
    const row = sent.replies[0]?.components?.[1]
    expect(row?.components?.[1]).toMatchObject({ type: 25, groups: [{ label: "More" }] })
    expect((await s.click("kick")).replies.at(-1)?.content).toBe("true false kicked")
    const opened = await s.click("open")
    expect(opened.replies.at(-1)?.modal?.components?.[0]?.component).toMatchObject({ type: 28, default: 0x5865f2 })
    expect((await s.submit({ c: 0x00ff7f }, "form")).replies.at(-1)?.content).toBe("got #00ff7f")
    await s.click("open")
    expect((await s.submit({}, "form")).replies.at(-1)?.content).toBe("got #5865f2")
  } finally {
    await s.close()
  }
}, 30000)
