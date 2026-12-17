import { afterAll, beforeAll, expect, test } from "bun:test"
import { fork } from "node:child_process"
import { createRequire } from "node:module"
import { join } from "node:path"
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

test("trace sink and slash commands", async () => {
  const events: { fn?: string }[] = []
  const traced = await sim.session({
    DefeatScript,
    commands: [],
    applicationCommands: [{ data: { name: "hello", description: "Say hi" }, code: "Hello $username!" }],
    trace: (e: { fn?: string }) => events.push(e),
  })
  const { replies } = await traced.slash("/hello", "bob")
  await traced.close()
  expect(replies).toEqual([{ content: "Hello bob!" }])
  expect(events.some((e) => e.fn === "$username")).toBe(true)
})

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
