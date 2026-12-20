import { randomBytes } from "node:crypto"
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { rm } from "node:fs/promises"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { isDeepStrictEqual } from "node:util"
import { crc32, deflateSync } from "node:zlib"
import { type WebSocket, WebSocketServer } from "ws"
import { advance, realNow, realTimeout, resetEnv, T } from "./env"
import { type FakeMinecraft, minecraftOptions, playerOf, startMinecraft, useFakeDns } from "./minecraft"
import { mojangFetch } from "./mojang"
import { deauthorize, linkUser, oauthFetch, resetOauth } from "./oauth"
import { api, dispatch, emit, files, gateway, send } from "./rest"
import { AUDIO, OGG, voiceMessage } from "./voice"
import {
  author,
  automodVariant,
  botUser,
  COMMANDS,
  ctx,
  db,
  EVENTS,
  type Fail,
  GID,
  guildCreate,
  HERE,
  member,
  messageCreate,
  type Reply,
  type Run,
  resetWorld,
  S,
  snowflake,
  storedMessage,
  userById,
  userByName,
  voiceState,
  W,
} from "./world"

export type Step = {
  input?: string
  code?: string
  type?: string
  event?: string
  data?: Record<string, unknown>
  user?: string
  values?: Record<string, unknown>
  minecraft?: { players?: string[]; online?: boolean }
  link?: boolean | string
  unlink?: boolean | string
  push?: { user?: string; platform_name?: string; platform_username?: string; metadata?: Record<string, unknown> }
}
export type Example = {
  input: string
  code: string
  type?: string
  data?: Record<string, unknown>
  setup?: Step[]
  after?: Step[]
  options?: { client?: Record<string, unknown> } & Record<string, Record<string, unknown> | undefined>
  fail?: Fail[]
  output?: string
  reply?: Reply[]
}
export type Base = "defeat-db" | "defeat-canvas" | "defeat-music" | "defeat-linked" | "defeat-minecraft"
export type Extension = { base: Base; module: Record<string, any>; options?: Record<string, unknown> }
export type Result = {
  package: string
  key: string
  index: number
  input: string
  code: string
  status: "" | "ok" | "mismatch" | "error" | "skipped"
  reason?: string
  expected: string
  actual: Reply[]
  flat: string
  error?: string
  unknown: string[]
}
export type Replies = { replies: Reply[] }
export type SessionOptions = {
  DefeatScript: Record<string, any>
  commands: Record<string, unknown>[]
  applicationCommands?: { data: Record<string, unknown>; code?: string; type?: string; path?: string }[]
  extensions?: Extension[]
  trace?: unknown
  allowUnsafe?: boolean
  sandbox?: boolean
}
export type Session = {
  say(text: string, user?: string): Promise<Replies>
  click(target: string, user?: string): Promise<Replies>
  pick(customId: string, values: string[], user?: string): Promise<Replies>
  submit(values: Record<string, unknown>, customId?: string, user?: string): Promise<Replies>
  slash(input: string, user?: string): Promise<Replies>
  event(name: string, data?: Record<string, unknown>): Promise<Replies>
  reset(): Promise<Replies>
  close(): Promise<void>
}
export type Sim = {
  port: number
  api: string
  world: ReturnType<typeof worldJson>
  runExample(
    example: Example,
    o: { pkg: string; key: string; index: number; DefeatScript: Record<string, any>; extension?: Extension },
  ): Promise<Result>
  session(o: SessionOptions): Promise<Session>
  close(): Promise<void>
}

export const worldJson = () => ({
  guild: W.guild,
  bot: { id: W.bot.id, name: W.bot.displayName },
  author: { id: W.author.id, name: W.author.name, displayName: W.author.displayName },
  users: W.users.map((u) => ({
    id: u.id,
    name: u.name,
    displayName: u.displayName,
    ...(u.guest ? { member: false } : {}),
    ...(u.banned ? { banned: u.banned } : {}),
  })),
  roles: W.roles.map((r) => ({ id: r.id, name: r.name, color: r.color })),
  channels: W.channels.map((c) => ({
    id: c.id,
    name: c.name,
    type: c.type,
    ...(c.parent ? { parent: c.parent } : {}),
  })),
  threads: W.threads.map((t) => ({ id: t.id, name: t.name, parent: t.parent })),
  tags: W.tags.map((t) => ({ id: t.id, name: t.name })),
  emojis: W.emojis,
  invite: W.invite,
  vanity: W.vanity,
  template: W.template,
})

const LINKED_METADATA = [
  { type: 2, key: "level", name: "Level", description: "Level at least" },
  { type: 7, key: "vip", name: "VIP", description: "Has VIP" },
]
const state = { port: 0, mc: undefined as unknown as FakeMinecraft }
const FACTORIES: Record<Base, (m: Record<string, any>, o: Record<string, unknown>, port: number) => any> = {
  "defeat-db": (m, o) => m.defeatDB({ path: ":memory:", ...o }),
  "defeat-canvas": (m, o) => m.defeatCanvas({ ...o }),
  "defeat-music": (m, o, port) => m.defeatMusic({ url: `http://localhost:${port}/`, password: "pw", ...o }),
  "defeat-linked": (m, o) =>
    m.defeatLinked({
      clientId: botUser.id,
      clientSecret: "secret",
      url: "https://bot.example.com/discord",
      metadata: LINKED_METADATA,
      ...o,
    }),
  "defeat-minecraft": (m, o) => m.defeatMinecraft({ ...minecraftOptions(state.mc), timeout: 1500, ...o }),
}
export const extensionFor = (base: Base, mod: Record<string, any>, sim: Sim, options: Record<string, unknown> = {}) =>
  FACTORIES[base](mod, options, sim.port)

const pngOf = ([r, g, b]: number[]) => {
  const size = 128
  const row = [0, ...Array.from({ length: size }, () => [r, g, b]).flat()]
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length)
    out.write(type, 4)
    data.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(size)
  head.writeUInt32BE(size, 4)
  head.set([8, 2, 0, 0, 0], 8)
  const idat = deflateSync(Buffer.from(Array.from({ length: size }, () => row).flat() as number[]))
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ])
}
const avatars = new Map([
  ...W.users.map((u) => [u.id, pngOf(u.color)] as const),
  [botUser.id, pngOf([88, 101, 242])],
  [GID, pngOf([79, 84, 92])],
])
const cdn = (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.hostname === "example.com" && AUDIO.test(url.pathname))
    return new Response(OGG, { headers: { "content-type": "audio/ogg" } })
  const id =
    url.hostname === "cdn.discordapp.com"
      ? url.pathname.split("/").find((x) => x.startsWith("11800000000000"))
      : undefined
  const image = id && (avatars.get(id) ?? avatars.get(GID))
  return image ? new Response(image, { headers: { "content-type": "image/png" } }) : undefined
}

const CATALOG = [
  ["dQw4w9WgXcQ", "Never Gonna Give You Up", "Rick Astley", 212000],
  ["djV11Xbc914", "Take On Me", "a-ha", 225000],
  ["yKNxeF4KMsY", "Yellow", "Coldplay", 266000],
  ["d020hcWA_Wg", "Clocks", "Coldplay", 307000],
  ["dvgZkm1xWPE", "Viva la Vida", "Coldplay", 242000],
  ["k4V3Mo61fJM", "Fix You", "Coldplay", 295000],
  ["FTQbiNvZqaY", "Africa", "TOTO", 295000],
  ["fJ9rUzIMcZQ", "Bohemian Rhapsody", "Queen", 354000],
] as const
type Track = (typeof CATALOG)[number]
const track = ([identifier, title, artist, length]: Track) => ({
  encoded: `enc:${identifier}`,
  info: {
    identifier,
    isSeekable: true,
    author: artist,
    length,
    isStream: false,
    position: 0,
    title,
    uri: `https://www.youtube.com/watch?v=${identifier}`,
    artworkUrl: `https://i.ytimg.com/vi/${identifier}/maxresdefault.jpg`,
    isrc: null,
    sourceName: "youtube",
  },
  pluginInfo: {},
  userData: {},
})
const load = (identifier: string) => {
  if (identifier.includes("playlist"))
    return {
      loadType: "playlist",
      data: { info: { name: "Mix", selectedTrack: -1 }, pluginInfo: {}, tracks: CATALOG.map(track) },
    }
  const id = CATALOG.find((t) => identifier.includes(t[0]))
  if (id) return { loadType: "track", data: track(id) }
  const words = identifier
    .replace(/^\w+search:/, "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  const found = CATALOG.filter((t) => words.some((w) => `${t[1]} ${t[2]}`.toLowerCase().includes(w)))
  return found.length ? { loadType: "search", data: found.map(track) } : { loadType: "empty", data: {} }
}
const lavalink = new Set<WebSocket>()
const playing = new Map<string, Track>()
const lavalinkEvent = (guildId: string, type: string, t: Track, extra: Record<string, unknown> = {}) => {
  for (const ws of lavalink) ws.send(JSON.stringify({ op: "event", type, guildId, track: track(t), ...extra }))
}

const refuse = { gateway: false }
const SHARD: Record<string, () => void> = {
  shardDisconnect: () => gateway.sockets.at(-1)?.terminate(),
  shardReconnecting: () => gateway.sockets.at(-1)?.send(JSON.stringify({ op: 7, d: null })),
  shardError: () => {
    refuse.gateway = true
    gateway.sockets.at(-1)?.terminate()
  },
}

const handle = async (req: Request, url: URL) => {
  if (["/gateway", "/v4/websocket", "/voice/"].includes(url.pathname)) return new Response("no", { status: 400 })
  if (url.pathname === "/api/gateway/bot")
    return Response.json({
      url: `ws://localhost:${state.port}/gateway`,
      shards: 1,
      session_start_limit: { max_concurrency: 16 },
    })
  if (url.pathname === "/v4/loadtracks") return Response.json(load(url.searchParams.get("identifier") ?? ""))
  if (url.pathname.startsWith("/v4/")) {
    const guildId = url.pathname.split("/").at(-1) as string
    const body = req.method === "PATCH" ? ((await req.json()) as { track?: { encoded?: string | null } }) : {}
    const before = playing.get(guildId)
    const next = CATALOG.find((x) => `enc:${x[0]}` === body.track?.encoded)
    if (body.track && before) lavalinkEvent(guildId, "TrackEndEvent", before, { reason: next ? "replaced" : "stopped" })
    if (body.track) playing.delete(guildId)
    if (next) {
      playing.set(guildId, next)
      lavalinkEvent(guildId, "TrackStartEvent", next)
    }
    if (req.method === "DELETE") playing.delete(guildId)
    return req.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({})
  }
  if (!url.pathname.startsWith("/api/")) return new Response("not found", { status: 404 })
  const run = ctx.cur
  if (run) run.inflight++
  try {
    const seq = gateway.seq
    const response = await api(req, url.pathname.slice(4) + url.search)
    if (gateway.seq !== seq) await new Promise((ok) => realTimeout(ok, 5))
    return response
  } finally {
    if (run) {
      run.inflight--
      run.active = realNow()
    }
  }
}

const open = (ws: WebSocket, path: string) => {
  ws.on("close", () => lavalink.delete(ws))
  if (path === "/v4/websocket") {
    lavalink.add(ws)
    ws.send(JSON.stringify({ op: "ready", resumed: false, sessionId: "s1" }))
    return
  }
  if (path === "/voice/") {
    ws.on("message", (raw, binary) => voiceMessage(ws, binary ? (raw as Buffer) : String(raw)))
    return
  }
  gateway.sockets.push(ws)
  ws.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 1e9 } }))
  ws.on("message", (raw) => {
    const { op, d } = JSON.parse(String(raw)) as { op: number; d: any }
    if (op === 1) ws.send(JSON.stringify({ op: 11 }))
    if (op === 2) {
      send(ws, "READY", {
        v: 10,
        user: botUser,
        guilds: [{ id: GID, unavailable: true }],
        session_id: "session-1",
        resume_gateway_url: `ws://localhost:${state.port}/gateway`,
        application: { id: botUser.id, flags: 0 },
      })
      send(ws, "GUILD_CREATE", guildCreate())
    }
    if (op === 6) send(ws, "RESUMED", {})
    if (op === 8)
      send(ws, "GUILD_MEMBERS_CHUNK", {
        guild_id: GID,
        members: db.members,
        chunk_index: 0,
        chunk_count: 1,
        nonce: d?.nonce,
      })
    if (op === 4) {
      send(ws, "VOICE_STATE_UPDATE", {
        ...voiceState(botUser.id, d?.channel_id ?? null),
        self_deaf: !!d?.self_deaf,
        self_mute: !!d?.self_mute,
      })
      if (d?.channel_id)
        send(ws, "VOICE_SERVER_UPDATE", { token: "vt", guild_id: GID, endpoint: `ws://localhost:${state.port}/voice` })
    }
  })
}

const scrub = (replies: Reply[]): Reply[] => {
  const ports: Record<number, number> = {
    [state.mc.javaPort]: 25565,
    [state.mc.queryPort]: 25565,
    [state.mc.bedrockPort]: 19132,
    [state.mc.rconPort]: 25575,
    [state.mc.managementPort]: 25585,
  }
  return JSON.parse(
    JSON.stringify(replies).replace(
      new RegExp(`(127\\.0\\.0\\.1:)?\\b(${Object.keys(ports).join("|")})\\b`, "g"),
      (_, ip, port) => `${ip ? "203.0.113.7:" : ""}${ports[port]}`,
    ),
  )
}

export const flat = (replies: Reply[]) => {
  const texts = (c: any): string[] =>
    c?.type === 10 ? [c.content] : [...(c?.components ?? []), ...(c?.accessory ? [c.accessory] : [])].flatMap(texts)
  const fields = (list: any[] = []) =>
    list.reduce<string[]>((lines, f, i) => {
      const s = `${f.name}: ${f.value}`
      if (f.inline && list[i - 1]?.inline) lines[lines.length - 1] += `   ${s}`
      else lines.push(s)
      return lines
    }, [])
  return replies
    .filter((r) => r.channel !== "DM" && !r.modal && !r.deferred)
    .flatMap((r) => [
      r.content,
      ...(r.embeds ?? []).flatMap((e) => [e.author?.name, e.title, e.description, ...fields(e.fields), e.footer?.text]),
      ...(r.components ?? []).flatMap(texts),
    ])
    .filter((x) => x !== undefined && x !== null && x !== "")
    .join("\n")
}

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
const walk = (list: any[] = []): any[] =>
  list.flatMap((c) => [
    c,
    ...walk(c.components),
    ...walk(c.accessory ? [c.accessory] : []),
    ...[...(c.groups ?? []), ...(c.type === 24 ? (c.items ?? []) : [])].flatMap((x: any) => walk(x.components)),
    ...(c.component ? [c.component] : []),
  ])
const sentBy = (match: (c: any) => boolean) => {
  for (const m of [...db.messages.values()].reverse()) {
    if (m.author?.id !== botUser.id) continue
    const c = walk(m.components).find(match)
    if (c) return { message: m, component: c }
  }
  return undefined
}
const MENUS: Record<number, string> = { 3: "", 5: "user", 6: "role", 7: "mentionable", 8: "channel" }
type Who = { id?: string; who?: string; values?: Record<string, unknown>; customId?: string }
const interactionOf = (input: string, code: string, o: Who = {}) => {
  const who = o.who ?? author.id
  const resolved: Record<string, Record<string, unknown>> = {}
  const add = (kind: string, id: string, value: unknown) => {
    resolved[kind] = { ...resolved[kind], [id]: value }
    return id
  }
  const user = (id: string) => {
    add("users", id, userById(id))
    if (member(id)) add("members", id, { ...member(id), user: undefined, permissions: "8" })
    return id
  }
  const valueFor = (raw: string): [number, unknown] => {
    const name = raw.replace(/^[@#]/, "").toLowerCase()
    const u = [...db.members.map((m) => m.user), ...W.users.map((x) => userById(x.id))].find(
      (x) => x?.username === name || x?.global_name?.toLowerCase() === name,
    )
    const r = db.roles.find((x) => x.name.toLowerCase() === name)
    const c = db.channels.find((x) => x.name.toLowerCase() === name)
    if (raw.startsWith("@") && r && !u) return [8, add("roles", r.id, r)]
    if (raw.startsWith("@")) return [6, user(u?.id ?? S(502))]
    if (raw.startsWith("#") && c) return [7, add("channels", c.id, c)]
    if (/^(true|false)$/i.test(raw)) return [5, raw.toLowerCase() === "true"]
    if (/^[\w-]+\.\w{2,4}$/.test(raw))
      return [
        11,
        add("attachments", S(640), {
          id: S(640),
          filename: raw,
          size: 20480,
          url: `https://cdn.discordapp.com/attachments/${HERE}/${S(640)}/${raw}`,
          proxy_url: "",
          content_type: "image/png",
        }),
      ]
    return /^-?\d{1,15}$/.test(raw) ? [4, Number(raw)] : [3, raw]
  }
  const base = {
    id: o.id ?? snowflake(9),
    application_id: W.bot.id,
    token: "interaction-token",
    guild_id: GID,
    channel_id: HERE,
    channel: db.channels.find((c) => c.id === HERE),
    member: { ...member(who), permissions: who === author.id ? "1099780074502" : "0" },
    locale: "en-US",
    guild_locale: "en-US",
    app_permissions: "8",
    context: 0,
    authorizing_integration_owners: { "0": GID },
    entitlements: /without/.test(input)
      ? []
      : db.entitlements.filter((e) => e.user_id === who && !e.deleted && !e.consumed),
    version: 1,
  }
  if (input.startsWith("/")) {
    const [head = "", ...pairs] = input.slice(1).split(/\s+(?=[\w-]+:)/)
    const [name = "", ...subs] = head.split(/\s+/)
    let options: Record<string, unknown>[] = pairs.map((pair) => {
      const [key = "", ...rest] = pair.split(":")
      const [type, value] = valueFor(rest.join(":").trim())
      return { name: key, type, value }
    })
    const auto = /\$autocomplete|\$isAutocomplete|\$focusedOption/.test(code)
    if (auto && options.length) (options[options.length - 1] as Record<string, unknown>).focused = true
    if (subs.length === 2) options = [{ name: subs[0], type: 2, options: [{ name: subs[1], type: 1, options }] }]
    if (subs.length === 1) options = [{ name: subs[0], type: 1, options }]
    const known = COMMANDS.find((c) => c.name === name)
    return {
      ...base,
      type: auto ? 4 : 2,
      data: { id: known?.id ?? S(903), name, type: known?.type ?? 1, guild_id: GID, options, resolved },
    }
  }
  const synthetic = {
    ...storedMessage(),
    id: S(630),
    content: "",
    embeds: [],
    reactions: [],
    attachments: [],
    poll: undefined,
    sticker_items: [],
  }
  const component = (
    component_type: number,
    custom_id: string,
    values?: string[],
    found?: { message: any; component: any },
  ) => ({
    ...base,
    type: 3,
    message: found?.message ?? synthetic,
    data: {
      component_type,
      custom_id: found?.component.custom_id ?? custom_id,
      ...(values ? { values, resolved } : {}),
    },
  })
  const clicked = input.match(/clicks (?:the )?(.+?)(?: button)?\)/)
  if (clicked) {
    const label = clicked[1] as string
    const found = sentBy(
      (c) =>
        (c.type === 2 || c.type === 26) &&
        ((slug(c.label ?? "") === slug(label) && (slug(label) !== "" || c.label === label)) ||
          c.custom_id === label ||
          c.emoji?.name === label),
    )
    return component(found?.component.type ?? 2, slug(label), undefined, found)
  }
  const picks = input.match(/picks (.+?)(?: in (?:a|the) (\w+)? ?menu)?\)/)
  if (picks) {
    const [, what = "", kind = ""] = picks
    const byId = o.customId ? sentBy((c) => c.custom_id === o.customId && c.type in MENUS) : undefined
    const type = byId?.component.type ?? { channel: 8, role: 6, mentionable: 7, user: 5 }[kind] ?? 3
    const found = byId ?? sentBy((c) => c.type === type)
    const picked = o.values?.values as string[] | undefined
    if (type === 8)
      return component(
        8,
        "channel_menu",
        o.customId && picked
          ? picked.map((id) =>
              add(
                "channels",
                id,
                db.channels.find((c) => c.id === id),
              ),
            )
          : (picked ?? [valueFor(what)[1] as string]),
        found,
      )
    if (type === 6)
      return component(
        6,
        "role_menu",
        (picked ?? [S(202), S(203)]).map((id) =>
          add(
            "roles",
            id,
            db.roles.find((r) => r.id === id),
          ),
        ),
        found,
      )
    if (type === 7) return component(7, "mentionable_menu", (picked ?? [S(502)]).map(user), found)
    if (type === 5)
      return component(
        5,
        "user_menu",
        o.customId && picked
          ? picked.map(user)
          : (picked ?? [valueFor(what.startsWith("@") ? what : "@bob")[1] as string]),
        found,
      )
    const labels = what
      .replace(/^an? /, "")
      .split(/,\s*|\s+and\s+/)
      .map(slug)
    const options = (found?.component.options ?? []) as { label: string; value: string }[]
    return component(
      3,
      "menu",
      picked ?? labels.map((l) => options.find((x) => slug(x.label) === l || x.value === l)?.value ?? l),
      found,
    )
  }
  if (/submits/.test(input)) {
    const modal = ctx.cur?.replies.findLast((r) => r.modal)?.modal
    const value = (id: string) => (o.values?.[id] as string | undefined) ?? `Example ${id}`
    const color = (c: { custom_id: string; default?: number }) => {
      const v = o.values?.[c.custom_id]
      if (v === null || typeof v === "number") return v
      if (typeof v === "string" && /^#?[0-9a-f]{6}$/i.test(v)) return Number.parseInt(v.replace("#", ""), 16)
      return c.default ?? 0x5865f2
    }
    const fields = modal
      ? walk(modal.components)
          .filter((c) => c.custom_id && c.type !== 1)
          .map((c) =>
            c.type === 4
              ? { type: 1, components: [{ type: 4, custom_id: c.custom_id, value: value(c.custom_id) }] }
              : c.type === 28
                ? { type: 18, component: { type: 28, custom_id: c.custom_id, value: color(c) } }
                : {
                    type: 18,
                    component: {
                      type: c.type,
                      custom_id: c.custom_id,
                      values: [o.values?.[c.custom_id] ?? c.options?.[0]?.value].flat().filter((x) => x !== undefined),
                    },
                  },
          )
      : ([...new Set([...code.matchAll(/\$input\[([\w-]+)/g)].map((x) => x[1] as string))] as string[]).map((id) => ({
          type: 1,
          components: [{ type: 4, custom_id: id, value: value(id) }],
        }))
    const components = fields.length
      ? fields
      : [{ type: 1, components: [{ type: 4, custom_id: "answer", value: value("answer") }] }]
    return {
      ...base,
      type: 5,
      message: synthetic,
      data: { custom_id: o.customId ?? modal?.custom_id ?? "form", components },
    }
  }
  const m = input.match(/Apps > (.+?) on (.+)\)/)
  if (m) {
    const onMessage = /message/.test(m[2] as string)
    const target = onMessage ? add("messages", W.message.id, storedMessage()) : user(S(502))
    return {
      ...base,
      type: 2,
      data: { id: S(904), name: m[1], type: onMessage ? 3 : 2, guild_id: GID, target_id: target, resolved },
    }
  }
  return undefined
}
const INTERACTION = /^\/|^\((?!then|you |another)[^)]*(click|picks|submits|Apps >)/i
const AUTO = new Set(["clientReady", "shardReady", "debug"])
const EXTENSION_EVENTS: Record<string, string[]> = {
  "defeat-music": ["trackStart", "trackEnd", "trackError", "queueEnd", "playerDisconnect"],
  "defeat-minecraft": [
    "serverOnline",
    "serverOffline",
    "playerCountChange",
    "serverStarted",
    "serverStopping",
    "serverSaving",
    "serverSaved",
    "serverActivity",
    "serverHeartbeat",
    "playerJoin",
    "playerLeave",
    "operatorAdd",
    "operatorRemove",
    "allowlistAdd",
    "allowlistRemove",
    "banAdd",
    "banRemove",
    "ipBanAdd",
    "ipBanRemove",
    "gameruleChange",
    "worldUpgradeStart",
    "worldUpgradeProgress",
    "worldUpgradeFinish",
    "worldUpgradeFail",
  ],
  "defeat-linked": ["userLinked", "userUnlinked"],
  "defeat-db": ["variableCreate", "variableUpdate", "variableDelete"],
}
const eventOf = (pkg: string, key: string, ex: Example) => {
  if (ex.type) return ex.type
  if (pkg.endsWith("-events")) return key
  const names = [
    ...Object.keys(EVENTS),
    ...AUTO,
    "guildCreate",
    "messageCreate",
    "interactionCreate",
    "error",
    ...Object.values(EXTENSION_EVENTS).flat(),
  ]
  const hint = `${ex.input.match(/^\((\w+) command/)?.[1] ?? ""} ${ex.code.match(/^\$c\[([^\]]*)\]/)?.[1] ?? ""}`
  return names.find((n) => new RegExp(`\\b${n}\\b`).test(hint))
}

const until = async (check: () => boolean, ms: number) => {
  const end = realNow() + ms
  while (!check() && realNow() < end) await new Promise((r) => realTimeout(r, 2))
  return check()
}
const comment = (code: string) => {
  if (!code.startsWith("$c[")) return ""
  let depth = 0
  for (let i = 2; i < code.length; i++) {
    if (code[i] === "[") depth++
    if (code[i] === "]" && !--depth) return code.slice(3, i)
  }
  return ""
}
const word = (text: string) => text.slice(1).split(/\s+/)[0]?.toLowerCase()
const clean = (input: string) =>
  input
    .replace(/^\([^)]*\)\s*(?=!)/, "")
    .replace(/\s*\((then|you|another)\b[^)]*\)\s*$/, "")
    .replace(/\s*\((\d+) (files?|images?) attached\)$/, "")
const fileCount = (input: string) => Number(input.match(/\((\d+) (files?|images?) attached\)$/)?.[1] ?? 0)
const SANDBOX = join(tmpdir(), `defeat-sim-${process.pid}`)
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM"
  }
}
const sweepSandboxes = () => {
  for (const name of readdirSync(tmpdir())) {
    const pid = Number(/^defeat-sim-(\d+)(?:-|$)/.exec(name)?.[1])
    if (pid && pid !== process.pid && !alive(pid)) rmSync(join(tmpdir(), name), { recursive: true, force: true })
  }
}
const dropSandbox = () => {
  if (process.cwd().startsWith(SANDBOX)) process.chdir(tmpdir())
  rmSync(SANDBOX, { recursive: true, force: true })
}

const fresh = async () => {
  resetEnv()
  resetWorld()
  resetOauth()
  state.mc.reset()
  state.mc.setPlayers(["Alice", "Bob", "Carol"])
  await state.mc.setOnline(true)
  playing.clear()
}
const sandbox = () => {
  process.chdir(tmpdir())
  rmSync(SANDBOX, { recursive: true, force: true })
  mkdirSync(SANDBOX, { recursive: true })
  process.chdir(SANDBOX)
  for (const [name, text] of Object.entries(W.files)) {
    const file = join(SANDBOX, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
    utimesSync(file, (W.now - 3600000) / 1000, (W.now - 86400000) / 1000)
  }
}
const newRun = (pkg: string, key: string, index: number, fail: Fail[]): Run => ({
  pkg,
  slug: key.replace(/^\$/, "").toLowerCase(),
  index,
  replies: [],
  ids: new Map(),
  dms: new Set(),
  unknown: [],
  files: 0,
  inflight: 0,
  active: realNow(),
  cmd: snowflake(),
  setup: false,
  fail,
  acked: new Set(),
})

type Boot = {
  DS: Record<string, any>
  run: Run
  commands: unknown[]
  code: string
  extensions: Map<string, any>
  errors: unknown[]
  client?: Record<string, unknown>
  applicationCommands?: string
  trace?: unknown
}
const boot = (o: Boot) => {
  const { run } = o
  const ext = o.extensions
  let pending = 0
  let started = false
  let stepNo = 0
  const client = new o.DS.DefeatClient({
    token: `${btoa(botUser.id)}.Z2RvY3M.${"x".repeat(38)}`,
    prefixes: ["!"],
    commands: o.commands,
    api: `http://localhost:${state.port}/api`,
    extensions: [...ext.values()],
    allowUnsafe: true,
    reconnectDelay: 10,
    loginTimeout: 1e9,
    onError: (e: unknown) => String(e).includes("keeps tokens in memory") || o.errors.push(e),
    ...(o.applicationCommands ? { applicationCommands: o.applicationCommands } : {}),
    ...(o.trace ? { trace: typeof o.trace === "function" ? { sink: o.trace } : o.trace } : {}),
    ...o.client,
  })
  const execute = client.execute.bind(client)
  client.execute = async (...a: unknown[]) => {
    pending++
    started = true
    run.active = realNow()
    try {
      return await execute(...a)
    } finally {
      pending--
      run.active = realNow()
    }
  }
  if (ext.has("defeat-minecraft")) {
    const emitRaw = client.emit.bind(client)
    client.emit = (type: string, d: { event?: { server?: string } }) =>
      EXTENSION_EVENTS["defeat-minecraft"]?.includes(type) && d?.event?.server !== "survival"
        ? undefined
        : emitRaw(type, d)
  }
  const start = async () => {
    await client.login()
    await until(() => client.cache.raw.guilds.has(GID), 1000)
    await until(() => !(client.ping < 0), 1000)
    const music = ext.get("defeat-music")
    if (music) await until(() => music.lavalink.connected, 1000)
    run.active = realNow()
    await settle(0, false)
  }
  const done = () => {
    const r = client.scriptTimers
    return (
      pending === 0 &&
      run.inflight === 0 &&
      r.all.size === 0 &&
      r.pending === 0 &&
      r.collectors.size === 0 &&
      r.sockets.size === 0 &&
      r.connecting === 0
    )
  }
  const settle = async (wait: number, jump = true, horizon?: number) => {
    const r = client.scriptTimers
    await until(() => started, wait)
    const end = realNow() + 3000
    let jumps = 0
    while (realNow() < end) {
      await new Promise((ok) => realTimeout(ok, 2))
      if (run.inflight > 0 || realNow() - run.active < 20) continue
      if (done()) break
      if (jump && (r.all.size || r.pending || r.collectors.size) && jumps < 50 && advance(horizon)) {
        jumps++
        run.active = realNow()
      } else if ((!jump || horizon !== undefined) && realNow() - run.active >= 60) break
    }
  }
  const say = (text: string, id: string, n = 0, who = author.id) =>
    emit("MESSAGE_CREATE", messageCreate(text, id, n, who))
  let polled = false
  const poll = async () => {
    await ext.get("defeat-minecraft").minecraft.poll()
    polled = true
  }
  const minecraft = async (change: NonNullable<Step["minecraft"]>) => {
    if (!polled) await poll()
    if (change.players) state.mc.setPlayers(change.players)
    if (change.online !== undefined) await state.mc.setOnline(change.online)
    await poll()
  }
  const note = (method: string, param?: unknown) => async () => {
    await until(() => state.mc.connections() > 0, 1000)
    state.mc.notify(method, param)
  }
  const roster = (names: string[]) => async () => {
    await until(() => state.mc.connections() > 0, 1000)
    state.mc.setPlayers(names)
  }
  const linked = () => ext.get("defeat-linked").linked
  const link = (id: string) =>
    linkUser(linked().url, (userById(id) ?? userByName(id)) as any, ext.get("defeat-linked").handle)
  const MUSIC: Record<string, (guild: string, t: Track) => void> = {
    trackStart: (g, t) => lavalinkEvent(g, "TrackEndEvent", t, { reason: "finished" }),
    trackEnd: (g, t) => lavalinkEvent(g, "TrackEndEvent", t, { reason: "finished" }),
    queueEnd: (g, t) => lavalinkEvent(g, "TrackEndEvent", t, { reason: "finished" }),
    trackError: (g, t) =>
      lavalinkEvent(g, "TrackExceptionEvent", t, {
        exception: { message: "This video is unavailable", severity: "common", cause: "Video unavailable" },
      }),
  }
  const DEFAULTS: Record<string, () => Promise<void> | void> = {
    serverOnline: () => minecraft({ online: false }).then(() => minecraft({ players: ["Alice"], online: true })),
    serverOffline: () => minecraft({ online: false }),
    playerCountChange: () => minecraft({ players: ["Alice", "Bob", "Carol", "Notch", "jeb_"] }),
    serverStarted: note("server/started"),
    serverStopping: note("server/stopping"),
    serverSaving: note("server/saving"),
    serverSaved: note("server/saved"),
    serverActivity: note("server/activity"),
    serverHeartbeat: note("server/status", {
      started: true,
      players: state.mc.world.players,
      version: { name: state.mc.world.gameVersion, protocol: state.mc.world.protocol },
    }),
    playerJoin: roster(["Alice", "Bob", "Carol", "Notch"]),
    playerLeave: roster(["Alice", "Bob"]),
    operatorAdd: note("operators/added", { player: playerOf("Alice"), permissionLevel: 4, bypassesPlayerLimit: false }),
    operatorRemove: note("operators/removed", {
      player: playerOf("Bob"),
      permissionLevel: 4,
      bypassesPlayerLimit: false,
    }),
    allowlistAdd: note("allowlist/added", playerOf("Notch")),
    allowlistRemove: note("allowlist/removed", playerOf("Carol")),
    banAdd: note("bans/added", { player: playerOf("jeb_"), reason: "Griefing the spawn", source: "Alice" }),
    banRemove: note("bans/removed", playerOf("jeb_")),
    ipBanAdd: note("ip_bans/added", { ip: "198.51.100.23", reason: "Spam bots", source: "Server" }),
    ipBanRemove: note("ip_bans/removed", "198.51.100.23"),
    gameruleChange: note("gamerules/updated", { key: "minecraft:keep_inventory", value: true, type: "boolean" }),
    worldUpgradeStart: note("world/upgrade_started"),
    worldUpgradeProgress: note("world/upgrade_progress", 0.42),
    worldUpgradeFinish: note("world/upgrade_finished"),
    worldUpgradeFail: note("world/upgrade_failed", "Not enough disk space"),
    userLinked: () => link(author.id).then(() => undefined),
    userUnlinked: async () => {
      if (
        !(await linked()
          .access(author.id)
          .catch(() => undefined))
      )
        await link(author.id)
      deauthorize(author.id)
      await linked()
        .call(author.id, "$setLinkedValue", "GET", "/users/@me")
        .catch(() => undefined)
    },
    playerDisconnect: () => emit("VOICE_STATE_UPDATE", voiceState(botUser.id, null)),
  }
  const fire = async (name: string, data?: Record<string, unknown>) => {
    if (/^[A-Z_]+$/.test(name)) return emit(name, data ?? {})
    const list = EVENTS[name]?.()
    if (list) {
      for (const [i, [t, d]] of list.entries())
        emit(t, i === list.length - 1 && data ? { ...(d as object), ...data } : d)
      return
    }
    if (MUSIC[name] && !data) {
      for (const [g, t] of playing) MUSIC[name]?.(g, t)
      return
    }
    if (DEFAULTS[name] && !data) return DEFAULTS[name]?.()
    if (SHARD[name]) return SHARD[name]?.()
    client.emit(name, { event: data ?? {} })
  }
  const nextId = () => snowflake(1000 + ++stepNo)
  const whoOf = (user?: string) => (user ? (userByName(user)?.id ?? user) : author.id)
  const interact = (input: string, code: string, o: Who) =>
    dispatch("INTERACTION_CREATE", interactionOf(input, code, { id: nextId(), ...o }))
  const doStep = async (step: Step, code: string) => {
    if (step.type) return
    started = false
    const who = whoOf(step.user)
    if (step.minecraft) await minecraft(step.minecraft)
    else if (step.link !== undefined) await link(typeof step.link === "string" ? step.link : author.id)
    else if (step.unlink !== undefined) deauthorize(typeof step.unlink === "string" ? step.unlink : author.id)
    else if (step.push) {
      const { user = author.id, metadata = {}, ...rest } = step.push
      await linked().push(user, "$push", { ...rest, metadata: linked().metadata(metadata, "$push") })
    } else if (step.event) await fire(step.event, step.data)
    else if (step.input && INTERACTION.test(step.input))
      interact(step.input, step.code ?? code, { who, values: step.values })
    else if (step.input) say(clean(step.input), nextId(), fileCount(step.input), who)
  }
  const begin = () => {
    started = false
  }
  return { client, start, settle, say, fire, doStep, interact, whoOf, begin }
}

const runExample: Sim["runExample"] = async (ex, { pkg, key, index, DefeatScript: DS, extension }) => {
  const base = pkg.replace(/-events$/, "")
  const runs = comment(ex.code).match(/^An? (\w+) command\. (![\w-]+) runs (.+)$/s)
  const event =
    pkg.endsWith("-events") || ex.input.startsWith("(") || ex.type || runs ? eventOf(pkg, key, ex) : undefined
  const input = clean(ex.input)
  const files = fileCount(ex.input)
  const result: Result = {
    package: pkg,
    key,
    index,
    input: ex.input,
    code: ex.code,
    status: "",
    reason: undefined,
    expected: ex.output ?? flat(ex.reply ?? []),
    actual: [],
    flat: "",
    error: undefined,
    unknown: [],
  }
  const skip = (reason: string) => Object.assign(result, { status: "skipped", reason })
  const interaction =
    INTERACTION.test(ex.input) || event === "interactionCreate"
      ? interactionOf(event === "interactionCreate" ? "(clicks the Agree button)" : ex.input, ex.code)
      : undefined
  const extensionEvent = !!event && Object.values(EXTENSION_EVENTS).flat().includes(event)
  const raw = !!event && /^[A-Z_]+$/.test(event)
  if (!input.startsWith("!") && !event && !interaction) return skip("no event or command to run")
  if (process.platform === "win32" && ex.code.includes("$symlink["))
    return skip("creating symlinks needs Linux, or Developer Mode on Windows")
  if (event === "error" && !input.startsWith("!") && !ex.after?.length)
    return skip("error needs a failing command in input or after")
  if (/\((then|you|another)\b/.test(ex.input) && !ex.after)
    return skip("follow-up interactions not simulated: add after steps")
  await fresh()
  const mcEvents =
    base === "defeat-minecraft" && (pkg !== base || [...(ex.setup ?? []), ...(ex.after ?? [])].some((s) => s.minecraft))
  const extensions = new Map<string, any>()
  if (extension)
    extensions.set(
      extension.base,
      FACTORIES[extension.base](
        extension.module,
        {
          ...(mcEvents ? { statusTTL: 0 } : {}),
          ...extension.options,
          ...ex.options?.[base],
        },
        state.port,
      ),
    )
  sandbox()
  const run = newRun(pkg, key, index, ex.fail ?? [])
  ctx.cur = run
  const errors: unknown[] = []
  const command = interaction
    ? { type: "interactionCreate", code: ex.code }
    : event && event !== "messageCreate"
      ? { type: event, code: ex.code }
      : input.startsWith("!")
        ? { name: word(input), code: ex.code }
        : { code: ex.code }
  const steps = [...(ex.setup ?? []), ...(ex.after ?? [])]
  const commands: { name?: string; type?: string; code: string }[] = [
    command,
    ...steps
      .filter((s) => s.type)
      .map((s) => ({
        type: s.type,
        code: s.code ?? ex.code,
        ...(s.input?.startsWith("!") ? { name: word(s.input) } : {}),
      })),
    ...(runs ? [{ name: word(runs[2] as string), code: `${runs[3]}$stop` }] : []),
    ...steps
      .filter((s) => !s.type && s.input?.startsWith("!"))
      .map((s) => ({ name: word(s.input as string), code: s.code ?? ex.code })),
  ].filter(
    (c, i, all) => !("name" in c) || all.findIndex((d) => "name" in d && d.name === c.name && d.type === c.type) === i,
  )
  let b: ReturnType<typeof boot> | undefined
  const logs: string[] = []
  const consoleLog = console.log
  console.log = (...a: unknown[]) => {
    logs.push(a.join(" "))
    consoleLog(...a)
  }
  try {
    b = boot({ DS, run, commands, code: ex.code, extensions, errors, client: ex.options?.client })
    await b.start()
    if (ex.setup) {
      run.setup = true
      for (const step of ex.setup) {
        await b.doStep(step, ex.code)
        await b.settle(step.type ? 0 : 300)
      }
      run.setup = false
      run.replies.length = 0
      b.begin()
    }
    const after = ex.after?.length ? ex.after : undefined
    if (interaction)
      dispatch(
        "INTERACTION_CREATE",
        interactionOf(event === "interactionCreate" ? "(clicks the Agree button)" : ex.input, ex.code),
      )
    else if (raw || (event && (EVENTS[event] || SHARD[event])) || (extensionEvent && !input.startsWith("!")))
      await b.fire(
        event as string,
        event === "autoModerationActionExecution" ? { ...automodVariant(ex.input), ...ex.data } : ex.data,
      )
    else if (input.startsWith("!") || !event || event === "messageCreate") b.say(input, run.cmd, files)
    await b.settle(AUTO.has(event ?? "") ? 50 : 300, !after)
    for (const step of after ?? []) {
      await b.doStep(step, ex.code)
      await b.settle(300, false)
    }
    if (after) await b.settle(0)
  } catch (e) {
    errors.push(e)
  } finally {
    b?.client.destroy()
    ctx.cur = undefined
    console.log = consoleLog
  }
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
  if (base === "defeat-minecraft") run.replies = scrub(run.replies)
  result.actual = run.replies
  result.flat = flat(run.replies)
  result.unknown = run.unknown
  if (errors.length) result.error = errors.map(message).join("\n")
  const logged = ex.output?.match(/^\(logs "(.*)"\)$/)?.[1]
  if (logged) result.flat = logs.join("\n")
  result.status = (
    logged
      ? logs.includes(logged) && !run.replies.length
      : isDeepStrictEqual(JSON.parse(JSON.stringify(run.replies)), ex.reply)
  )
    ? "ok"
    : errors.length && !run.replies.length
      ? "error"
      : "mismatch"
  return result
}

const HORIZON = 10000
const sessions = new Set<Session>()
type Traced = { run: string; command: string; file?: string }
const traceOf = (trace: unknown, slash: Map<unknown, string>, tag: () => string) => {
  const settings = typeof trace === "function" ? { sink: trace } : (trace as { sink?: (e: Traced) => void } | undefined)
  const sink = settings?.sink
  if (!sink) return trace
  return {
    ...settings,
    sink: (e: Traced) => sink({ ...e, run: `${tag()}-${e.run}`, file: e.file ?? slash.get(e.command) }),
  }
}
const session = async (o: SessionOptions): Promise<Session> => {
  const code = [...o.commands, ...(o.applicationCommands ?? [])].map((c) => c.code ?? "").join("\n")
  const slashDir = o.applicationCommands?.length
    ? mkdtempSync(join(tmpdir(), `defeat-sim-${process.pid}-slash-`))
    : undefined
  for (const [i, c] of (o.applicationCommands ?? []).entries())
    writeFileSync(join(slashDir as string, `${i}.mjs`), `export default ${JSON.stringify(c)}\n`)
  const slashFiles = new Map(
    (o.applicationCommands ?? []).flatMap((c) => (c.path ? [[c.data.name, c.path] as const] : [])),
  )
  let tag = ""
  const trace = traceOf(o.trace, slashFiles, () => tag)
  let b: ReturnType<typeof boot>
  let run: Run
  const open = async () => {
    tag = randomBytes(4).toString("hex")
    await fresh()
    const extensions = new Map<string, any>(
      (o.extensions ?? []).map((e) => [
        e.base,
        FACTORIES[e.base](
          e.module,
          { ...(e.base === "defeat-minecraft" ? { statusTTL: 0 } : {}), ...e.options },
          state.port,
        ),
      ]),
    )
    sandbox()
    run = newRun("session", "session", 0, [])
    ctx.cur = run
    b = boot({
      DS: o.DefeatScript,
      run,
      commands: o.commands,
      code,
      extensions,
      errors: [],
      applicationCommands: slashDir,
      trace,
      client: { allowUnsafe: o.allowUnsafe ?? true, sandbox: o.sandbox === true },
    })
    b.client.rest.globalLimit = Number.POSITIVE_INFINITY
    await b.start()
  }
  const replies = () => ({ replies: scrub(run.replies) })
  const act = async (fn: () => unknown) => {
    const horizon = T.clock + HORIZON
    b.begin()
    await fn()
    await b.settle(300, true, horizon)
    return replies()
  }
  const slashCode = (input: string) =>
    o.applicationCommands?.find((c) => c.data.name === input.slice(1).split(/\s+/)[0])?.code ?? code
  await open().catch((e) => {
    b?.client.destroy()
    ctx.cur = undefined
    if (slashDir) rmSync(slashDir, { recursive: true, force: true })
    throw e
  })
  const live: Session = {
    say: (text, user) => act(() => b.doStep({ input: text, user }, code)),
    click: (target, user) => act(() => b.interact(`(clicks ${target})`, code, { who: b.whoOf(user) })),
    pick: (customId, values, user) =>
      act(() => b.interact(`(picks ${customId})`, code, { who: b.whoOf(user), values: { values }, customId })),
    submit: (values, customId, user) =>
      act(() => b.interact("(submits the form)", code, { who: b.whoOf(user), values, customId })),
    slash: (input, user) =>
      act(() => b.interact(input.startsWith("/") ? input : `/${input}`, slashCode(input), { who: b.whoOf(user) })),
    event: (name, data) => act(() => b.fire(name, data)),
    reset: async () => {
      b.client.destroy()
      await open()
      return replies()
    },
    close: async () => {
      if (!sessions.delete(live)) return
      b.client.destroy()
      if (ctx.cur === run) ctx.cur = undefined
      if (slashDir) rmSync(slashDir, { recursive: true, force: true })
    },
  }
  sessions.add(live)
  return live
}

export const createSim = async (o: { files?: { dir: string; url: string } } = {}): Promise<Sim> => {
  Object.assign(files, o.files ?? { dir: undefined, url: undefined })
  sweepSandboxes()
  process.once("exit", dropSandbox)
  state.mc = await startMinecraft({ favicon: false })
  useFakeDns(state.mc)
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) =>
    mojangFetch(input, init) ?? oauthFetch(input, init) ?? cdn(input) ?? realFetch(input, init)) as typeof fetch
  const wss = new WebSocketServer({ noServer: true })
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://localhost:${state.port}`)
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const method = req.method ?? "GET"
    const request = new Request(url, {
      method,
      headers: req.headers as Record<string, string>,
      body: method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks),
    })
    const response = await handle(request, url).catch((e) => new Response(String(e), { status: 500 }))
    res.writeHead(response.status, { ...Object.fromEntries(response.headers), connection: "close" })
    res.end(Buffer.from(await response.arrayBuffer()))
  })
  server.on("upgrade", (req, socket, head) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname
    if (path === "/gateway" && refuse.gateway) {
      refuse.gateway = false
      socket.end("HTTP/1.1 503 Service Unavailable\r\nContent-Length: 4\r\n\r\ndown")
      return
    }
    if (!["/gateway", "/v4/websocket", "/voice/"].includes(path)) {
      socket.end("HTTP/1.1 400 Bad Request\r\nContent-Length: 2\r\n\r\nno")
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => open(ws, path))
  })
  await new Promise<void>((ok) => server.listen(0, ok))
  state.port = (server.address() as { port: number }).port
  const sim: Sim = {
    port: state.port,
    api: `http://localhost:${state.port}/api`,
    world: worldJson(),
    runExample,
    session,
    close: async () => {
      for (const s of [...sessions]) await s.close()
      for (const ws of wss.clients) ws.terminate()
      wss.close()
      server.closeAllConnections()
      await new Promise((ok) => server.close(ok))
      await state.mc.stop()
      resetEnv()
      globalThis.fetch = realFetch
      process.off("exit", dropSandbox)
      process.chdir(tmpdir())
      await rm(SANDBOX, { recursive: true, force: true }).catch(() => undefined)
    },
  }
  return sim
}
