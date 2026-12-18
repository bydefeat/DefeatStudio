# @bydefeat/defeat.sim

A simulated Discord for [DefeatScript](https://github.com/bydefeat/DefeatScript): fake gateway, REST, voice, Lavalink, Minecraft, Mojang, OAuth and CDN, with one fixed world (guild, users, roles, channels, messages). Runs every DefeatScript example of the docs, and drives DefeatStudio's Playground.

```sh
npm install @bydefeat/defeat.sim @bydefeat/defeatscript
```

## Run it in its own process

Importing the package patches globals so every run is deterministic: `Date`, `Math.random`, `crypto.getRandomValues`, `crypto.randomUUID`, `performance.now`, the timers (anything 100 ms or longer waits for the simulator to advance the clock), `os`, `process.version`, `process.memoryUsage` and the DNS lookups of `node:dns/promises`. It also replaces `globalThis.fetch` while a sim is open. Never import it into a real bot or a server: run it in a child process, for example through the worker below. One sim per process.

Load DefeatScript and extensions with `require` (`createRequire`), not `await import()`: DefeatScript exports a function named `then`.

## Examples

```ts
import { createRequire } from "node:module"
import { createSim, worldJson } from "@bydefeat/defeat.sim"

const require = createRequire(import.meta.url)
const DefeatScript = require("@bydefeat/defeatscript")
const sim = await createSim()
const result = await sim.runExample(
  { input: "!ping", code: "Pong!", reply: [{ content: "Pong!" }] },
  { pkg: "defeatscript", key: "$ping", index: 1, DefeatScript },
)
result.status
await sim.close()
```

`runExample` resolves `{ status: "ok" | "mismatch" | "error" | "skipped", actual, flat, expected, error, reason, unknown, ... }`. For an extension pass `extension: { base: "defeat-db", module: require("@bydefeat/defeat.db") }`. `createSim({ files: { dir, url } })` writes uploaded files to `dir/<pkg>/` and links them as `url/<pkg>/<file>`; without it they come back as data URLs. `worldJson()` is the world as the docs show it, `sim.world` the same object.

`extensionFor(base, module, sim, options?)` builds an extension wired to the fakes (in-memory DefeatDB, Lavalink, Minecraft servers `survival` (with RCON and the management protocol), `play.example.com`, `pe.example.com`, Linked Roles).

## Sessions

```ts
const session = await sim.session({
  DefeatScript,
  commands: [{ name: "ping", code: "Pong!" }],
  applicationCommands: [{ data: { name: "hello", description: "Say hi" }, code: "Hello $username!" }],
  extensions: [{ base: "defeat-db", module: require("@bydefeat/defeat.db") }],
  trace: (event) => console.log(event),
})
await session.say("!ping")
await session.click("Next", "bob")
await session.pick("color", ["red"])
await session.submit({ answer: "Yes" })
await session.slash("/hello")
await session.event("guildMemberAdd")
await session.reset()
await session.close()
```

Every action waits until the bot is idle and resolves `{ replies }`: all replies since the session started or was reset. Users are world usernames (`alice` by default). Timers up to 10 simulated seconds run during an action; longer ones (collectors, long waits) stay pending. Sessions have no reply cap: the simulated clock only moves when timers run, so a session lifts DefeatScript's 50 requests per second global REST limit, which would otherwise stall a long session after about 50 replies.

Commands and application commands may carry `path` (the file they come from). Trace events of a command get it as `file`; application commands get it even though DefeatScript loads them from a temporary folder. A sink (`trace` as a function, or `{ sink }`) receives `run` ids prefixed with a random tag per session and per `reset()`, so runs never repeat across sessions while replies stay deterministic.

`sim.close()` closes every open session, the servers, sockets, fake Minecraft servers and pending timers, so the process can exit.

## Worker

```ts
import { fork } from "node:child_process"
import { createRequire } from "node:module"

const child = fork(createRequire(import.meta.url).resolve("@bydefeat/defeat.sim/worker"))
child.send({ id: 1, method: "start", params: { root: process.cwd(), commands: [{ name: "ping", code: "Pong!" }], extensions: ["@bydefeat/defeat.db"] } })
child.on("message", (m) => console.log(m))
```

Requests are `{ id, method, params }`, answers `{ id, result }` or `{ id, error }`. The worker also pushes `{ event: "trace", data }` and `{ event: "log", data }` (console output of the scripts). `start { root, commands, applicationCommands?, extensions? }` closes the previous session, loads `@bydefeat/defeatscript` and the extensions from `root` and answers `{ world }`; if it fails there is no session until the next successful `start`. Then `say { text, user? }`, `click { target, user? }`, `pick { customId, values, user? }`, `submit { values, customId?, user? }`, `slash { input, user? }`, `event { name, data? }` and `reset` answer `{ replies }`; `stop` closes everything and exits.

## License

LGPL-3.0-or-later
