import { createRequire } from "node:module"
import { join } from "node:path"
import { format } from "node:util"
import { type Base, createSim, type Session, type Sim } from "./sim"

type Request = { id: number; method: string; params?: any }

const post = (message: unknown) => process.send?.(message)
const plain = (data: unknown) =>
  JSON.parse(JSON.stringify(data, (_, v) => (typeof v === "bigint" ? String(v) : v)) ?? "null")
console.log = (...a: unknown[]) => post({ event: "log", data: format(...a) })

let sim: Sim | undefined
let session: Session | undefined
const live = () => {
  if (!session) throw new Error("call start first")
  return session
}
const load = (root: string, name: string): Record<string, any> => createRequire(join(root, "package.json"))(name)

const METHODS: Record<string, (p: any) => Promise<unknown>> = {
  start: async ({ root, commands, applicationCommands, extensions = [] }) => {
    const DefeatScript = load(root, "@bydefeat/defeatscript")
    const loaded = await Promise.all(
      (extensions as string[]).map(async (name) => ({
        base: name.replace(/^@bydefeat\//, "").replace(".", "-") as Base,
        module: load(root, name),
      })),
    )
    await session?.close()
    session = undefined
    sim ??= await createSim()
    session = await sim.session({
      DefeatScript,
      commands,
      applicationCommands,
      extensions: loaded,
      trace: { sink: (data: unknown) => post({ event: "trace", data: plain(data) }) },
    })
    return { world: sim.world }
  },
  say: (p) => live().say(p.text, p.user),
  click: (p) => live().click(p.target, p.user),
  pick: (p) => live().pick(p.customId, p.values, p.user),
  submit: (p) => live().submit(p.values, p.customId, p.user),
  slash: (p) => live().slash(p.input, p.user),
  event: (p) => live().event(p.name, p.data),
  reset: () => live().reset(),
  stop: async () => {
    await session?.close()
    await sim?.close()
    session = undefined
    sim = undefined
    return {}
  },
}

let queue = Promise.resolve()
process.on("message", (req: Request) => {
  queue = queue.then(async () => {
    const reply = await (async () => {
      const fn = METHODS[req.method]
      if (!fn) throw new Error(`unknown method ${req.method}`)
      return { id: req.id, result: plain(await fn(req.params ?? {})) }
    })().catch((e) => ({ id: req.id, error: e instanceof Error ? e.message : String(e) }))
    process.send?.(reply, () => req.method === "stop" && process.exit(0))
  })
})
process.on("disconnect", () => process.exit(0))
