# DefeatStudio server and core API

This is the contract between the DefeatStudio server (`src/server`), the pure core (`src/core`) and the React UI. The UI is built into `dist/ui` and served by the same server.

- `@bydefeat/defeat.studio` exports `startStudio({ root, port = 4747, open = true })` and the type `Studio`.
- `@bydefeat/defeat.studio/core` is pure TypeScript with no Node APIs. The UI imports it directly for types, code generation, validation and the function catalog. The UI can also be pointed at `src/core/index.ts` with a Vite alias during development.

## Running

`defeat studio` (DefeatScript 1.5+) calls `startStudio({ root, port, open })`. The server:

- listens on `127.0.0.1` only. If the port is busy it tries the next one, up to 50 ports;
- prints `DefeatStudio: http://defeat-studio.localhost:<port>/?t=<token>`, then the `http://127.0.0.1:<port>/?t=<token>` fallback;
- opens the first link in the browser when `open` is true;
- stops the bot, the simulator and itself on SIGINT or SIGTERM.

`startStudio` resolves to `{ url, port, token, close() }`. Tests use `port: 0` for an ephemeral port.

## Security

| Check | Rule | Failure |
|---|---|---|
| Host | `Host` must be `defeat-studio.localhost:<port>`, `127.0.0.1:<port>` or `localhost:<port>` | `403` text |
| Token | `GET <any path>?t=<token>` sets the cookie `defeat_studio_<port>` (`HttpOnly; SameSite=Strict; Path=/`) and redirects (`302`) to the same URL without `t` | wrong token: `401` |
| Cookie | Every request (UI files, API, WebSocket) needs the cookie | `401` |
| Origin | Every request that is not `GET` or `HEAD`, and the WebSocket upgrade, need `Origin` equal to `http://<one of the allowed hosts>` | `403` |

The UI does not handle the token: the redirect already dropped it from the URL. Use relative URLs (`fetch("/api/...")`) so the cookie and Origin are sent automatically.

For a Vite dev server in front of the Studio server, proxy `/api` and `/ws` (with `ws: true`) to `http://127.0.0.1:<port>`, set `changeOrigin: true`, and set the proxied `origin` header to `http://127.0.0.1:<port>`. Open `http://localhost:5173/?t=<token>` once: the redirect goes through the proxy and sets the cookie on the dev origin.

## Errors

API errors are `{ "error": string }` with these statuses:

| Status | Meaning |
|---|---|
| 400 | Bad input: body is not a JSON object, missing field, path with `..`, absolute path, invalid flow name |
| 401 / 403 | Security checks above. `403` also for paths outside `flows/`, `messages/`, `commands/`, `slash/`, or a symlink or junction that leaves the project or leads nowhere |
| 404 | File not found, unknown API route |
| 409 | DefeatScript is not installed in the project (`/api/check`), or a simulator action with no session: before `/api/sim/start`, after a failed start or after `/api/sim/stop` |
| 413 | Body over 5 MB |
| 500 | Unexpected error, or an error reported by the simulator |

## HTTP API

All bodies are JSON. All paths are relative to the project root and use `/`.

### Project

`GET /api/project`

```json
{
  "root": "C:\\bots\\my-bot",
  "name": "my-bot",
  "defeatscript": "1.5.0",
  "extensions": [{ "name": "@bydefeat/defeat.db", "version": "1.2.0" }],
  "studio": "1.0.0"
}
```

`defeatscript` is the installed version, or `null`. `extensions` lists the `@bydefeat/*` dependencies other than DefeatScript, Studio, sim and preview, with the installed version (or the declared range when not installed).

`GET /api/catalog` returns the [catalog](#catalog). The same data is exported by the core as `catalog`.

### Files

Only `flows/`, `messages/`, `commands/` and `slash/` are reachable.

| Request | Response |
|---|---|
| `GET /api/files` or `GET /api/files?dir=flows` | `{ files: { path, size, mtime }[] }`, recursive, sorted by path. Skips `node_modules`, `.git` and symlinks that leave the project, and lists a folder reached twice through links (a junction loop) once |
| `GET /api/file?path=messages/rules.message.json` | `{ path, content }` (UTF-8 text) |
| `PUT /api/file` with `{ path, content }` | `{ path }`. Creates missing folders |
| `DELETE /api/file?path=...` | `{ deleted: boolean }` (`false` if it did not exist; folders give `400`) |

Designer documents are saved and loaded with these endpoints. The UI owns their JSON (format below).

### Checking code

`POST /api/check` with `{ code, allowUnsafe?: boolean, sandbox?: boolean }` uses the project's own `@bydefeat/defeatscript` and the functions of its installed extensions.

```json
{ "errors": [{ "message": "Unknown function $nope", "start": 3, "end": 11, "line": 2, "col": 1, "code": "unknown-function" }] }
```

`start` and `end` are offsets into `code`; `line` and `col` start at 1. `code` is DefeatScript's error code when it has one (`unknown-function`, `arity`, `arg-type`, `unknown-enum`, `unsafe`, `admin`, `syntax`, `unclosed-bracket`, `nesting`).

### Flows

| Request | Response |
|---|---|
| `POST /api/flow/compile` with `{ flow }` | `FlowResult & { checked: boolean }`. Nothing is written |
| `PUT /api/flow` with `{ flow }` | `FlowResult & { checked, saved: string[], removed: string[] }` |
| `DELETE /api/flow?name=rank` | `{ removed: string[] }`: the flow file and both possible generated files |

`FlowResult` is `{ code, map, errors, file? }` from the core's `compileFlow`. The server adds the DefeatScript errors of `code`, each mapped to the innermost node that contains it: `{ nodeId?, message, span: { start, end } }`. `checked` is `false` when DefeatScript is not installed (then only graph errors are reported).

Saves and deletes of flows run one at a time. `PUT /api/flow` always writes `flows/<name>.flow.json`. When there are no errors at all it also writes the generated file (`commands/flows/<name>.js` or `slash/flows/<name>.js`) and removes the other one if the trigger kind changed. With errors, the previously generated file is left as it was, so a running bot keeps the last working version. `saved` and `removed` list the paths touched.

### Simulator

The Discord simulator (`@bydefeat/defeat.sim`) runs in a child process. It patches `Date`, timers and `Math.random` globally, so it never runs in the server process.

`POST /api/sim/start` with `{ code?, name?, type? }` (re)starts a session with:

- every `commands/**/*.ds` file (name from the file name);
- every `commands/**` and `slash/**` `.js`/`.mjs`/`.ts` file that is not under a `flows/` folder (imported in the simulator's process, so their top-level code runs there, never in the server);
- every `flows/*.flow.json`, compiled fresh (so unsaved generated files do not matter);
- an ad-hoc command when `code` is given: `{ name: name ?? "test", type?, code }`. With a `type` and no `name` it has no name (an `interactionCreate` command without a name runs for every component);
- the project's `@bydefeat/defeat.db`, `canvas`, `music`, `linked`, `minecraft` extensions.

Response: `{ world, commands: number, warnings: string[] }`. `world` is the simulator's fixed world (guild, bot, author, users, roles, channels, ...). `warnings` lists files that could not be loaded.

Every start closes the previous session first. When the start fails (for example the ad-hoc code does not compile: `500` with the compiler message, prefixed with the command's file), no session is left and actions answer `409` until a start succeeds.

Each command carries `path`, its source file relative to the project (`commands/ping.ds`, `slash/hello.js`, `flows/rank.flow.json` for a flow), and `"<playground>"` for the ad-hoc command. `sim-trace` events carry that path as `file` and the command name (the slash command name, or the event type for unnamed event commands) as `command`. Their `run` ids are unique across sessions, resets and simulator restarts, so a UI can group events by `run`.

Actions, all `POST`, all answering `{ replies: Reply[] }` with every reply since the session started or was reset:

| Route | Body |
|---|---|
| `/api/sim/say` | `{ text, user? }`, a message such as `"!test hello"` |
| `/api/sim/click` | `{ target, user? }`, a button label, custom ID or emoji |
| `/api/sim/pick` | `{ customId, values: string[], user? }` |
| `/api/sim/submit` | `{ values: Record<string, string>, customId?, user? }`, answers the last modal |
| `/api/sim/slash` | `{ input, user? }`, such as `"/rank user:@bob"` |
| `/api/sim/event` | `{ name, data? }`, a DefeatScript or extension event |
| `/api/sim/reset` | `{}`, fresh session with the same commands |
| `/api/sim/stop` | `{}` → `{}`, stops the child process |

A reply is the simulator's normalized message, for example `{ "content": "Hi", "embeds": [...], "components": [...], "flags": 64 }`, `{ "modal": { custom_id, title, components } }`, or with `channel`, `edited`, `files`, `choices`... when they apply. Show it with `@bydefeat/defeat.preview`. `user` is a simulated user name such as `"bob"`; the default is the world's author.

### Real bot

| Request | Response |
|---|---|
| `GET /api/bot` | `{ running, startedAt?, logs: { stream: "stdout" \| "stderr", line }[] }`. `startedAt` (ms since the epoch) is set while the bot runs; `logs` are the last 1000 lines of the current run |
| `POST /api/bot/start` | `{ running: true }`. Runs `npm start` in the project root (through the shell, so `npm.cmd` works on Windows) with `DEFEAT_TRACE=*` |
| `POST /api/bot/stop` | `{ running: false }`. Kills the whole process tree (`taskkill /T` on Windows, the process group elsewhere) |

Studio never reads `.env` or the bot token.

## WebSocket `/ws`

Server-to-client JSON messages only. On connect the server sends the bot state.

| Message | When |
|---|---|
| `{ type: "file", path, kind: "change" \| "delete" }` | A file in `flows/`, `messages/`, `commands/` or `slash/` changed (one recursive `fs.watch` per folder, `node_modules` ignored; a folder created later is picked up). Debounced 30 ms per path. Includes changes made by Studio itself |
| `{ type: "trace", event: TraceEvent }` | A new line in `.defeat/trace.jsonl` (written by the real bot). Only lines added after the server started; rotation and truncation restart from the top of the new file |
| `{ type: "log", stream, line }` | A line of bot output |
| `{ type: "bot", running, startedAt?, code?, stopped? }` | The bot started (`startedAt`, ms since the epoch, also sent on connect while it runs) or stopped. `code` is the exit code when the bot exited on its own; after `POST /api/bot/stop` it is `null` with `stopped: true` |
| `{ type: "sim-trace", event: TraceEvent }` | A trace event from the simulator |
| `{ type: "sim-log", line }` | Console output of the simulator process |

`TraceEvent` (DefeatScript 1.5): `{ run, command, file?, id, parent, fn, span: { start, end }, depth, args: string[], result?, error?, signal?, ms }`. `parent` is `0` for top-level calls; `fn: "truncated"` marks the event cap.

## File formats

Both formats carry `version: 1`. Types are exported by the core.

### `messages/<name>.message.json`

```ts
type DesignerDoc =
  | { version: 1; kind: "message"; name: string; vars?: Record<string, string>; message: MessagePayload }
  | { version: 1; kind: "modal"; name: string; vars?: Record<string, string>; modal: ModalPayload }

interface MessagePayload { content?: string; embeds?: Embed[]; components?: Component[]; flags?: number }
interface ModalPayload { custom_id: string; title: string; components: Component[] }
```

The payload is plain Discord JSON (`Embed` and `Component` follow the Discord API field names: `type`, `style`, `custom_id`, `accent_color`, `items`, `accessory`, `component`...). `vars` holds sample values for the preview (`{ "$username": "alice" }`).

Text fields may contain DefeatScript calls (`$username`, `$getUserVar[coins]`). Everything else is literal: the code generator escapes it. Function names are case-sensitive, as in DefeatScript: `$Username` stays literal text.

Supported content:

- classic: `content`, up to 10 embeds (title, url, author name/icon/url, description, color, thumbnail, image, fields with inline, footer text/icon, timestamp), action rows;
- buttons: styles 1-4 with `custom_id`, 5 (link) with `url`, 6 (premium) with `sku_id`; `label`, `emoji`, `disabled`;
- selects: 3 string (`options`), 5 user, 6 role, 7 mentionable, 8 channel (`channel_types`), with `placeholder`, `min_values`, `max_values`, `disabled`, `default_values`;
- Components V2 (`flags` includes `32768`, or any top-level component that is not an action row): 17 container (`accent_color`, `spoiler`), 9 section (text displays plus `accessory` thumbnail or button), 10 text display, 11 thumbnail, 12 media gallery, 13 file, 14 separator (`spacing` 1 or 2, `divider`), 1 action row;
- flags: `64` ephemeral (`$ephemeral`), `4096` silent (`$silent`), `32768` V2;
- modal: 18 label (`label`, `description`, `component`) holding 4 text input, 3/5/6/7/8 select, 19 file upload, 21 radio group, 22 checkbox group, 23 checkbox; 10 text display.

### `flows/<name>.flow.json`

```ts
interface FlowDoc {
  version: 1
  name: string            // 1-64 of [A-Za-z0-9_-], also the generated file name
  trigger: Trigger        // what runs the flow
  nodes: FlowNode[]       // exactly one node of type "trigger"
  edges: FlowEdge[]       // { from: nodeId, port, to: nodeId }
}

type Trigger =
  | { kind: "prefix"; name: string; aliases?: string[] }
  | { kind: "slash"; name: string; description: string; options?: SlashOption[]; scope?: "global" | "guild" | "all" }
  | { kind: "context"; target: "user" | "message"; name: string; scope?: "global" | "guild" | "all" }
  | { kind: "component"; customId: string }          // button, select or modal custom_id
  | { kind: "event"; event: string }                 // a DefeatScript event, see catalog.events
  | { kind: "extension"; event: string }             // an extension's custom event

type FlowNode = { id: string; position: { x: number; y: number } } & (
  | { type: "trigger" }
  | { type: "if"; data: { conditions: string[]; else?: boolean } }
  | { type: "switch"; data: { value: string; cases: string[]; default?: boolean } }
  | { type: "loop"; data: { times: string; variable?: string; ascending?: boolean } }
  | { type: "message"; data: { doc: DesignerDoc; send?: "channel" | "interaction"; channel?: string } }
  | { type: "code"; data: { code: string } }
  | { type: "call"; data: { fn: string; args: string[] } }
)
```

Output ports (`ports(node)` in the core):

| Node | Ports |
|---|---|
| trigger, message, code, call | `next` |
| if | `branch:0` ... `branch:<n-1>` (one per condition), `else` (when `data.else`), `next` |
| switch | `case:0` ... `case:<n-1>`, `default` (when `data.default`), `next` |
| loop | `body`, `next` |

`next` of a block runs after the whole block.

Node data:

- `if.conditions`, `code.code` and code-kind arguments of `call` (`lazy`, `lazyExpr`, `expr`, `source`) are raw DefeatScript. A Code node inside a block, and `lazy` or `source` arguments, get their `[ ] ;` outside of calls escaped, so the code means what it means at the top level (`a; b` in an If branch prints `a; b`).
- `switch.value`, `switch.cases`, `loop.times`, `loop.variable`, `message.channel` and the other `call` arguments are text: DefeatScript calls inside pass through, `[ ] ; $ \` elsewhere are escaped.
- `call.fn` is a function name from the catalog, `call.args` its arguments by position (rest arguments repeat the last spec). Trailing empty arguments are dropped. When any other node mentions `$get[<this node id>]`, or the function returns a value (and takes no code argument), the call is generated as `$let[<id>;$fn[...]]`, so a call never prints its result into the reply. Node IDs are `[A-Za-z0-9_-]+`, so the UI can offer `$get[n3]` in a variable picker.
- `message.send` defaults to `interaction` for slash, context and component triggers (`$interactionReply[...]`) and to `channel` otherwise (`$sendMessage[<channel or $channelID>;...]`). A modal document generates `$modal...$showModal` and needs an interaction trigger.

Generated files (plain JS the bot loads, it never needs Studio):

- prefix: `commands/flows/<name>.js` = `export default { name, aliases?, type: "messageCreate", code }`
- component: `commands/flows/<name>.js` = `export default { name: customId, type: "interactionCreate", code }`
- event / extension: `commands/flows/<name>.js` = `export default { type: event, code }`
- slash: `slash/flows/<name>.js` = `export default { data: { name, description, options? }, type?: scope, independent: true, code }`
- context menu: `slash/flows/<name>.js` = `export default { data: { name, type: 2 | 3 }, type?: scope, independent: true, code }`

`independent: true` keeps the command at the top level although it sits in the `flows` folder (DefeatScript would otherwise read the folder as a subcommand group).

## Core API (`@bydefeat/defeat.studio/core`)

```ts
escapeText(text: string): string
messageCode(doc: DesignerDoc): string                // the "Copy code" output
messageSetup(m: MessagePayload): string[]            // builder statements without the content line
messageContent(m: MessagePayload): string            // escaped content ("" for V2)
modalCode(m: ModalPayload): string
modalLines(m: ModalPayload): string[]
isV2(m: MessagePayload): boolean
validateMessage(doc: DesignerDoc): Issue[]           // { path, message }[]
LIMITS                                                // the numbers used by validateMessage
ports(node: FlowNode): string[]
checkFlow(flow: FlowDoc): FlowError[]                // graph and settings errors only
compileFlow(flow: FlowDoc): FlowResult               // { code, map, errors, file? }
nodeAt(map: CodeMap, offset: number): string | undefined
flowFiles(name: string): string[]                    // both possible generated paths
catalog: Catalog
findFunction(name: string): CatalogFunction | undefined   // case-insensitive, with or without `$`
```

### Validation paths

`Issue.path` points into the payload (`message` or `modal` of the document), in JS accessor form: `content`, `embeds[0].fields[2].name`, `components[1].components[0].custom_id`, `components[0].accessory`, `components[2].component.min_length`. `""` is the whole message. Checked: content 2000; 10 embeds; title 256, description 4096, 25 fields, field name 256 / value 1024 (both required), footer 2048, author 256, 6000 characters across embeds; empty embeds; 5 action rows, 1-5 components per row, a select alone in its row; button label 80, label or emoji required, link URL, premium SKU; custom ID required, at most 100, unique across the message or modal; placeholder 150; 1-25 options, option label/value/description 100, unique option values, `min_values` 0-25, `max_values` 1-25 and not over the option count; V2: no content or embeds, 40 components (nested and accessories count), 4000 characters of text displays, sections with 1-3 texts and an accessory, container children, 1-10 gallery items, `attachment://` files, separator spacing; modal: title 45, 1-5 components, labels 45 / description 100, text input style, placeholder 100, value and lengths 4000.

### Flow errors

`FlowError` is `{ nodeId?, message, span? }`. `nodeId` is missing for flow-wide errors (no trigger, bad flow name). Graph rules:

- exactly one trigger node; trigger settings are valid (names, description, known event);
- node IDs unique and `[A-Za-z0-9_-]+`;
- every wire starts at an existing port of an existing node and ends at an existing node that is not the trigger;
- at most one wire per output port (chain nodes to run them in order);
- at most one wire into a node (paths cannot merge, branches cannot leave their block);
- no cycles (use a Loop node);
- every node is reachable from the trigger;
- per node: an If needs conditions, a Switch a value and cases (`default` is reserved), a Loop a count, a call a known function, a message must pass `validateMessage`, a modal needs an interaction trigger.

### Code map

`map` is `[start, end, nodeId][]` over `code`. Ranges nest: an If covers its branches. `nodeAt` returns the innermost node at an offset, so a DefeatScript error span maps to the node that caused it.

Layout of the generated code: one statement per line, blocks indented by two spaces. If nodes always use `$ifx[$if[...] $elseIf[...] $else[...]]`, Switch nodes `$switch[value;$case[x;...] $case[default;...]]`, Loop nodes `$loop[times;...;variable;true]`.

## Catalog

```ts
interface Catalog { functions: CatalogFunction[]; events: CatalogEvent[] }

interface CatalogFunction {
  name: string            // "$addButton"
  package: string         // "@bydefeat/defeatscript", "@bydefeat/defeat.db", ...
  module: string          // "component"; extensions use their package folder name ("defeat-db")
  moduleTitle: string
  description: string     // one-sentence summary
  usage: string           // "$addButton[customID;label;style;emoji?;disabled?]"
  tier: string            // "safe" | "admin" | "unsafe"
  brackets: "none" | "optional" | "required"
  args: { name; description; kind; optional; rest; values? }[]
  returns?: string
  output?: string
}

interface CatalogEvent { name: string; package: string; description: string; intents: string[] }
```

`kind` is one of `string`, `number`, `bool`, `enum` (with `values`), `any`, `lazy`, `lazyExpr`, `expr`, `source`. Use it to pick a form input: number field, checkbox, select for enums, code editor for `lazy`/`lazyExpr`/`expr`/`source`, text otherwise.

The catalog is a snapshot of the docs metadata (1440 functions, 96 events), regenerated with `bun scripts/catalog.ts [path to apps/docs/src/generated/ref]`.

## Static UI

`GET` of any other path serves `dist/ui`. Paths without a file extension fall back to `dist/ui/index.html` (SPA routing); missing files with an extension give `404`. Without `dist/ui/index.html` a placeholder page says the UI is not built. `build:ui` in package.json is the hook for the UI build (output `dist/ui`); `build` does not touch `dist/ui`.
