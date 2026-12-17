import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { WebSocket } from "ws"
import { iso, now } from "./env"
import { oauthFetch } from "./oauth"
import {
  applyState,
  author,
  botUser,
  COMMANDS,
  channelById,
  ctx,
  db,
  GID,
  guildView,
  HERE,
  hash,
  idAt,
  member,
  nextId,
  type Reply,
  S,
  skus,
  standardSticker,
  stickerPack,
  storedMessage,
  userById,
  voiceState,
  W,
} from "./world"

export const files: { dir?: string; url?: string } = {}
export const gateway = { sockets: [] as WebSocket[], seq: 0 }
export const send = (ws: WebSocket, t: string, d: unknown) => ws.send(JSON.stringify({ op: 0, s: ++gateway.seq, t, d }))
export const dispatch = (t: string, d: unknown) => {
  const ws = gateway.sockets.at(-1)
  if (ws) send(ws, t, d)
}
export const emit = (t: string, d: unknown) => {
  applyState(t, d)
  dispatch(t, d)
}

type Blob = { name: string; type: string; bytes: Uint8Array; field: string }
const size = (b: Uint8Array): { width?: number; height?: number } => {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b[0] === 0x89 && b[1] === 0x50) return { width: v.getUint32(16), height: v.getUint32(20) }
  if (b[0] === 0x47 && b[1] === 0x49) return { width: v.getUint16(6, true), height: v.getUint16(8, true) }
  if (b[0] === 0xff && b[1] === 0xd8)
    for (let i = 2; i + 9 < b.length; i += 2 + v.getUint16(i + 2)) {
      const m = b[i + 1] as number
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
        return { width: v.getUint16(i + 7), height: v.getUint16(i + 5) }
    }
  if (b[8] === 0x57 && b[12] === 0x56 && b[15] === 0x58)
    return { width: 1 + (v.getUint32(24, true) & 0xffffff), height: 1 + (v.getUint32(27, true) & 0xffffff) }
  return {}
}
const readBody = async (req: Request) => {
  if (!req.headers.get("content-type")?.startsWith("multipart/")) {
    const text = await req.text()
    return { body: text ? JSON.parse(text) : undefined, blobs: [] as Blob[] }
  }
  const form = await req.formData()
  const body: Record<string, unknown> = JSON.parse((form.get("payload_json") as string | null) ?? "{}")
  const blobs: Blob[] = []
  for (const [key, value] of form.entries()) {
    if (typeof value === "string") {
      if (key !== "payload_json") body[key] = value
      continue
    }
    const file = value as File
    blobs.push({ name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()), field: key })
  }
  return { body, blobs }
}
const persist = (blobs: Blob[]): NonNullable<Reply["files"]> => {
  const cur = ctx.cur
  if (!cur || cur.setup) return []
  return blobs
    .filter((b) => b.field.startsWith("files["))
    .map((b) => {
      const ext = b.name.includes(".") ? b.name.split(".").pop() : "bin"
      const file = `${cur.slug}-${cur.index}-${++cur.files}.${ext}`
      if (!files.dir)
        return {
          name: b.name,
          url: `data:${b.type || "application/octet-stream"};base64,${Buffer.from(b.bytes).toString("base64")}`,
          ...size(b.bytes),
        }
      const dir = join(files.dir, cur.pkg)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, file), b.bytes)
      return { name: b.name, url: `${files.url ?? ""}/${cur.pkg}/${file}`, ...size(b.bytes) }
    })
}

export const where = (channel?: string) => {
  if (!channel || channel === HERE) return undefined
  return ctx.cur?.dms.has(channel) ? "DM" : (channelById(channel)?.name ?? channel)
}
export const clean = (body: Record<string, any>, files: Reply["files"], channel?: string): Reply => {
  const r: Reply = {}
  if (body.content?.trim()) r.content = body.content.trim()
  if (body.embeds?.length) r.embeds = body.embeds
  if (body.components?.length) r.components = body.components
  if (body.sticker_ids?.length) r.sticker_ids = body.sticker_ids
  if (body.flags) r.flags = body.flags
  if (body.poll) r.poll = body.poll
  if (files?.length) r.files = files
  const place = where(channel)
  if (place) r.channel = place
  return r
}
const attachmentsOf = (body: Record<string, any>, blobs: Blob[], channel: string) =>
  blobs
    .filter((b) => b.field.startsWith("files["))
    .map((b, i) => {
      const id = nextId()
      const meta = (body.attachments ?? []).find((a: { id?: unknown }) => String(a.id) === String(i)) ?? {}
      const flags = (b.name.startsWith("SPOILER_") ? 8 : 0) | (meta.is_remix ? 4 : 0)
      return {
        id,
        filename: b.name,
        size: b.bytes.length,
        url: `https://cdn.discordapp.com/attachments/${channel}/${id}/${b.name}`,
        proxy_url: `https://media.discordapp.net/attachments/${channel}/${id}/${b.name}`,
        content_type: b.type || "application/octet-stream",
        ...(meta.description ? { description: meta.description } : {}),
        ...size(b.bytes),
        ...(flags ? { flags } : {}),
      }
    })
const stickerItems = (ids: string[] = []) =>
  ids.flatMap((id) => {
    const s = db.stickers.find((x) => x.id === id) ?? (id === standardSticker.id ? standardSticker : undefined)
    return s ? [{ id: s.id, name: s.name, format_type: s.format_type }] : []
  })
const SNAPSHOT = [
  "type",
  "content",
  "embeds",
  "attachments",
  "timestamp",
  "edited_timestamp",
  "flags",
  "mentions",
  "mention_roles",
  "sticker_items",
  "components",
]

export const post = (
  body: Record<string, any>,
  blobs: Blob[],
  channel = HERE,
  as?: { webhook: any; username?: string; avatar?: string },
  id = nextId(),
) => {
  const cur = ctx.cur
  const reply = clean(body, persist(blobs), channel)
  const ref = body.message_reference as { type?: number; message_id?: string; fail_if_not_exists?: boolean } | undefined
  const target = ref?.message_id ? db.messages.get(ref.message_id) : undefined
  if (ref?.message_id && !target && (ref.type === 1 || ref.fail_if_not_exists !== false))
    return err(
      ref.type === 1 ? 404 : 400,
      ref.type === 1 ? 10008 : 50035,
      ref.type === 1 ? "Unknown Message" : "Invalid Form Body",
    )
  const forward = ref?.type === 1 && target
  if (forward) reply.forwarded = clean({ ...target, poll: undefined }, [], target.channel_id)
  if (as) {
    const w = as.webhook
    reply.webhook = {
      name: as.username ?? w.name,
      avatar: as.avatar ?? (w.avatar ? `https://cdn.discordapp.com/avatars/${w.id}/${w.avatar}.png` : null),
    }
  }
  cur?.replies.push(reply)
  cur?.ids.set(id, reply)
  const { attachments, message_reference, sticker_ids, nonce, enforce_nonce, allowed_mentions, files, ...rest } = body
  const message = {
    id,
    channel_id: channel,
    guild_id: cur?.dms.has(channel) ? undefined : GID,
    author: as
      ? {
          id: as.webhook.id,
          username: reply.webhook?.name,
          avatar: as.webhook.avatar,
          discriminator: "0000",
          bot: true,
        }
      : botUser,
    ...(as ? { webhook_id: as.webhook.id } : {}),
    timestamp: iso(now()),
    edited_timestamp: null,
    type: target && !forward ? 19 : 0,
    flags: 0,
    mentions: [],
    mention_roles: [],
    reactions: [],
    pinned: false,
    tts: false,
    mention_everyone: false,
    ...rest,
    attachments: attachmentsOf(body, blobs, channel),
    sticker_items: stickerItems(sticker_ids),
    content: forward ? "" : (body.content ?? ""),
    embeds: forward ? [] : (body.embeds ?? []),
    components: body.components ?? [],
    ...(target
      ? {
          message_reference: {
            type: ref?.type ?? 0,
            message_id: target.id,
            channel_id: target.channel_id,
            guild_id: target.guild_id,
          },
        }
      : {}),
    ...(target && !forward ? { referenced_message: target } : {}),
    ...(forward ? { message_snapshots: [{ message: Object.fromEntries(SNAPSHOT.map((k) => [k, target[k]])) }] } : {}),
  }
  if (forward) message.flags |= 16384
  emit("MESSAGE_CREATE", message)
  const c = channelById(channel)
  if (c && "last_message_id" in c) c.last_message_id = id
  return message
}
const edit = (id: string, body: Record<string, any>, blobs: Blob[]) => {
  const cur = ctx.cur
  const old = db.messages.get(id)
  if (!old) return undefined
  const reply = cur?.ids.get(id)
  const files = persist(blobs)
  if (reply) {
    const next: Reply = {
      edited: true,
      ...clean(
        { content: reply.content, embeds: reply.embeds, components: reply.components, flags: reply.flags, ...body },
        files.length ? files : reply.files,
        old.channel_id,
      ),
    }
    if (reply.webhook) next.webhook = reply.webhook
    cur?.replies.push(next)
    cur?.ids.set(id, next)
  }
  const { attachments, allowed_mentions, ...rest } = body
  const message = { ...old, ...rest, edited_timestamp: iso(now()) }
  emit("MESSAGE_UPDATE", message)
  return message
}
const original = (body: Record<string, any>, blobs: Blob[]) => {
  const cur = ctx.cur
  const list = cur?.replies ?? []
  const deferred = list.findIndex((r) => r.deferred)
  const files = persist(blobs)
  if (deferred < 0) {
    const prev = cur?.ids.get("@original") ?? list.findLast((r) => r.components)
    const base = { content: prev?.content, embeds: prev?.embeds, components: prev?.components, flags: prev?.flags }
    cur?.replies.push({ edited: true, ...clean({ ...base, ...body }, files.length ? files : prev?.files) })
  } else {
    list[deferred] = clean(body, files)
    cur?.ids.set("@original", list[deferred] as Reply)
  }
  return { id: nextId(), channel_id: HERE, author: botUser, ...body }
}

export const ERRORS: Record<number, [number, string]> = {
  10003: [404, "Unknown Channel"],
  10004: [404, "Unknown Guild"],
  10006: [404, "Unknown Invite"],
  10007: [404, "Unknown Member"],
  10008: [404, "Unknown Message"],
  10011: [404, "Unknown Role"],
  10013: [404, "Unknown User"],
  10014: [404, "Unknown Emoji"],
  10015: [404, "Unknown Webhook"],
  10026: [404, "Unknown Ban"],
  10040: [404, "Unknown Entitlement"],
  10057: [404, "Unknown Guild Template"],
  10063: [404, "Unknown application command"],
  10060: [404, "Unknown Sticker"],
  10066: [404, "Unknown auto moderation rule"],
  10067: [404, "Unknown Stage Instance"],
  10070: [404, "Unknown Guild Scheduled Event"],
  10097: [404, "Unknown Sound"],
  20028: [429, "The write action you are performing on the channel has hit the write rate limit"],
  30005: [400, "Maximum number of guild roles reached (250)"],
  40060: [400, "Interaction has already been acknowledged"],
  40067: [400, "A tag is required to create a forum post in this channel"],
  50001: [403, "Missing Access"],
  50005: [403, "Cannot edit a message authored by another user"],
  50008: [400, "Cannot send messages in a non-text channel"],
  50013: [403, "Missing Permissions"],
  50024: [400, "Cannot execute action on this channel type"],
  50027: [401, "Invalid Webhook Token"],
  50035: [400, "Invalid Form Body"],
  50101: [403, "This server needs more boosts to perform this action"],
  150006: [400, "A stage instance already exists for this channel"],
  160004: [400, "A thread has already been created for this message"],
  500000: [400, "Failed to ban users"],
}
export const err = (status: number, code: number, message = ERRORS[code]?.[1] ?? "Error") =>
  Response.json({ message, code }, { status })
const fail = (code: number) => err(ERRORS[code]?.[0] ?? 400, code)
const NO = () => new Response(null, { status: 204 })

const top = (m: any) => Math.max(0, ...m.roles.map((id: string) => db.roles.find((r) => r.id === id)?.position ?? 0))
const BOT_TOP = () => top(member(botUser.id))
const outranks = (id: string) => {
  const m = member(id)
  return id === db.guild.owner_id || (m && top(m) >= BOT_TOP())
}
const isAdmin = (id: string) =>
  id === db.guild.owner_id ||
  member(id)?.roles.some((r: string) => (BigInt(db.roles.find((x) => x.id === r)?.permissions ?? 0) & 8n) === 8n)
let reason: string | undefined
const audit = (action_type: number, target_id: string | null, changes: unknown[] = []) =>
  emit("GUILD_AUDIT_LOG_ENTRY_CREATE", {
    guild_id: GID,
    id: nextId(),
    action_type,
    user_id: botUser.id,
    target_id,
    changes,
    ...(reason ? { reason } : {}),
  })
const boosts = (tier: number, feature: string) => db.guild.premium_tier >= tier || db.guild.features.includes(feature)
const roleCheck = (b: Record<string, any>) => {
  if ((b.icon || b.unicode_emoji) && !boosts(2, "ROLE_ICONS")) return fail(50101)
  if ((b.colors?.secondary_color ?? null) !== null && !db.guild.features.includes("ENHANCED_ROLE_COLORS"))
    return fail(50101)
  return undefined
}
const ROLE_KEYS = ["name", "permissions", "color", "colors", "hoist", "icon", "unicode_emoji", "mentionable"]
const pick = (b: Record<string, any> = {}, keys: string[]) =>
  Object.fromEntries(Object.entries(b).filter(([k]) => keys.includes(k)))
const roleBody = (b: Record<string, any>) => {
  const out: Record<string, any> = pick(b, ROLE_KEYS)
  if (typeof out.icon === "string" && out.icon.startsWith("data:")) out.icon = hash(out.icon)
  if (out.colors && out.color === undefined) out.color = out.colors.primary_color
  if (out.color !== undefined && !out.colors)
    out.colors = { primary_color: out.color, secondary_color: null, tertiary_color: null }
  return out
}
const CHANNEL_KEYS = [
  "name",
  "type",
  "position",
  "topic",
  "nsfw",
  "rate_limit_per_user",
  "bitrate",
  "user_limit",
  "permission_overwrites",
  "parent_id",
  "rtc_region",
  "video_quality_mode",
  "default_auto_archive_duration",
  "flags",
  "available_tags",
  "default_reaction_emoji",
  "default_thread_rate_limit_per_user",
  "default_sort_order",
  "default_forum_layout",
  "status",
]
const THREAD_KEYS = ["name", "rate_limit_per_user", "flags", "applied_tags"]
const META_KEYS = ["archived", "auto_archive_duration", "locked", "invitable"]
const updateChannel = (c: any, b: Record<string, any>) => {
  if (c.type >= 10 && c.type <= 12) {
    const meta = { ...c.thread_metadata, ...pick(b, META_KEYS) }
    if (b.archived !== undefined && b.archived !== c.thread_metadata.archived) meta.archive_timestamp = iso(now())
    const next = { ...c, ...pick(b, THREAD_KEYS), thread_metadata: meta }
    emit("THREAD_UPDATE", next)
    return next
  }
  const next = { ...c, ...pick(b, CHANNEL_KEYS) }
  if (b.available_tags)
    next.available_tags = b.available_tags.map((t: any) => ({
      id: t.id ?? nextId(),
      name: t.name,
      moderated: !!t.moderated,
      emoji_id: t.emoji_id ?? null,
      emoji_name: t.emoji_name ?? null,
    }))
  emit("CHANNEL_UPDATE", next)
  audit(11, c.id)
  return next
}
const threadOf = (parent: any, id: string, b: Record<string, any>, type: number) => ({
  id,
  type,
  guild_id: GID,
  parent_id: parent.id,
  owner_id: botUser.id,
  name: b.name,
  last_message_id: null,
  message_count: 0,
  total_message_sent: 0,
  member_count: 1,
  rate_limit_per_user: b.rate_limit_per_user ?? parent.default_thread_rate_limit_per_user ?? 0,
  flags: 0,
  applied_tags: b.applied_tags ?? [],
  thread_metadata: {
    archived: false,
    auto_archive_duration: b.auto_archive_duration ?? parent.default_auto_archive_duration ?? 1440,
    archive_timestamp: iso(now()),
    locked: false,
    create_timestamp: iso(now()),
    ...(type === 12 ? { invitable: b.invitable ?? true } : {}),
  },
})
const openThread = (thread: any) => {
  db.threadMembers.set(thread.id, [{ id: thread.id, user_id: botUser.id, join_timestamp: iso(now()), flags: 0 }])
  emit("THREAD_CREATE", { ...thread, newly_created: true })
  return thread
}
const threadMembers = (id: string, add: string[], remove: string[]) => {
  const list = db.threadMembers.get(id) ?? []
  const added = add
    .filter((u) => !list.some((m) => m.user_id === u))
    .map((user_id) => ({ id, user_id, join_timestamp: iso(now()), flags: 0 }))
  const next = [...list.filter((m) => !remove.includes(m.user_id)), ...added]
  db.threadMembers.set(id, next)
  const t = db.threads.find((x) => x.id === id)
  if (t) t.member_count = next.length
  emit("THREAD_MEMBERS_UPDATE", {
    id,
    guild_id: GID,
    member_count: next.length,
    ...(added.length ? { added_members: added.map((m) => ({ ...m, member: member(m.user_id) })) } : {}),
    ...(remove.length ? { removed_member_ids: remove } : {}),
  })
  return NO()
}
const updateMember = (id: string, b: Record<string, any>) => {
  const m = member(id)
  if (!m) return fail(10007)
  if (
    id !== botUser.id &&
    outranks(id) &&
    (b.nick !== undefined || b.roles || b.communication_disabled_until !== undefined)
  )
    return fail(50013)
  if (b.communication_disabled_until && isAdmin(id)) return fail(50013)
  if (b.roles?.some((r: string) => !db.roles.some((x) => x.id === r))) return fail(50035)
  const next = { ...m, ...pick(b, ["nick", "roles", "communication_disabled_until", "mute", "deaf", "flags"]) }
  emit("GUILD_MEMBER_UPDATE", { ...next, guild_id: GID })
  if (b.roles) audit(25, id)
  else audit(24, id)
  if (b.channel_id !== undefined) emit("VOICE_STATE_UPDATE", voiceState(id, b.channel_id))
  return member(id)
}
const memberRole = (user: string, role: string, add: boolean) => {
  const m = member(user)
  const r = db.roles.find((x) => x.id === role)
  if (!m) return fail(10007)
  if (!r) return fail(10011)
  if (r.managed || r.position >= BOT_TOP()) return fail(50013)
  const roles = add ? [...new Set([...m.roles, role])] : m.roles.filter((x: string) => x !== role)
  emit("GUILD_MEMBER_UPDATE", { ...m, roles, guild_id: GID })
  audit(25, user)
  return NO()
}
const ban = (id: string, add: boolean) => {
  const user = userById(id)
  if (!user) return fail(10013)
  if (!add) {
    if (!db.bans.some((x) => x.user.id === id)) return fail(10026)
    emit("GUILD_BAN_REMOVE", { guild_id: GID, user })
    audit(23, id)
    return NO()
  }
  if (id === botUser.id || outranks(id)) return fail(50013)
  if (member(id)) emit("GUILD_MEMBER_REMOVE", { guild_id: GID, user })
  if (!db.bans.some((x) => x.user.id === id)) {
    emit("GUILD_BAN_ADD", { guild_id: GID, user })
    db.bans[db.bans.length - 1].reason = reason ?? null
  }
  audit(22, id)
  return NO()
}
const AUTOMOD_LIMIT: Record<number, number> = { 1: 6, 3: 1, 4: 1, 5: 1, 6: 1 }
const automodCheck = (b: Record<string, any>, old?: any) => {
  const r = { ...old, ...b }
  const meta = r.trigger_metadata ?? {}
  const bad =
    !r.name ||
    !(r.trigger_type in AUTOMOD_LIMIT) ||
    r.event_type !== (r.trigger_type === 6 ? 2 : 1) ||
    !Array.isArray(r.actions) ||
    !r.actions.length ||
    r.actions.some(
      (a: any) =>
        ![1, 2, 3, 4].includes(a.type) ||
        (a.type === 2 && !a.metadata?.channel_id) ||
        (a.type === 3 && (!a.metadata?.duration_seconds || ![1, 5, 6].includes(r.trigger_type))),
    ) ||
    (r.trigger_type === 1 && !meta.keyword_filter?.length && !meta.regex_patterns?.length) ||
    (r.trigger_type === 4 && !meta.presets?.length) ||
    (r.trigger_type === 5 && !meta.mention_total_limit)
  if (bad) return fail(50035)
  if (!old && db.rules.filter((x) => x.trigger_type === r.trigger_type).length >= (AUTOMOD_LIMIT[r.trigger_type] ?? 1))
    return fail(50035)
  return undefined
}
const messagesOf = (channel: string, q: URLSearchParams) => {
  const all = [...db.messages.values()].filter((x) => x.channel_id === channel).reverse()
  const limit = Math.min(100, Number(q.get("limit") ?? 50))
  const [before, after, around] = ["before", "after", "around"].map((k) =>
    q.get(k) ? BigInt(q.get(k) as string) : undefined,
  )
  if (around !== undefined) {
    const older = all.filter((x) => BigInt(x.id) <= around).slice(0, Math.ceil(limit / 2))
    const newer = all.filter((x) => BigInt(x.id) > around).slice(-Math.floor(limit / 2))
    return [...newer, ...older]
  }
  if (after !== undefined) return all.filter((x) => BigInt(x.id) > after).slice(-limit)
  return all.filter((x) => before === undefined || BigInt(x.id) < before).slice(0, limit)
}
const templateCode = (seed: string) => {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
  return Array.from(hash(seed).slice(0, 24).match(/../g) ?? [], (h) => abc[Number.parseInt(h, 16) % abc.length])
    .join("")
    .slice(0, 12)
}
const templateView = (t: any) => ({
  ...t,
  serialized_source_guild: {
    name: db.guild.name,
    description: db.guild.description,
    verification_level: db.guild.verification_level,
    default_message_notifications: db.guild.default_message_notifications,
    explicit_content_filter: db.guild.explicit_content_filter,
    preferred_locale: db.guild.preferred_locale,
    afk_timeout: db.guild.afk_timeout,
    roles: db.roles.map((r, i) => ({
      id: i,
      name: r.name,
      color: r.color,
      hoist: r.hoist,
      mentionable: r.mentionable,
      permissions: r.permissions,
    })),
    channels: db.channels.map((c, i) => ({
      id: i,
      name: c.name,
      type: c.type,
      topic: c.topic ?? null,
      position: c.position,
    })),
    afk_channel_id: null,
    system_channel_id: null,
    system_channel_flags: 0,
    icon_hash: null,
  },
})
const inviteView = (i: any, q?: URLSearchParams) => {
  const c = channelById(i.channel_id)
  const { uses, max_uses, max_age, temporary, created_at, ...rest } = i
  return {
    ...rest,
    guild: {
      id: GID,
      name: db.guild.name,
      icon: db.guild.icon,
      splash: null,
      banner: null,
      description: db.guild.description,
      features: db.guild.features,
      verification_level: db.guild.verification_level,
      vanity_url_code: db.guild.vanity_url_code,
      premium_subscription_count: db.guild.premium_subscription_count,
      nsfw_level: 0,
    },
    channel: c ? { id: c.id, type: c.type, name: c.name } : null,
    ...(q?.get("with_counts") === "true"
      ? { approximate_member_count: db.members.length, approximate_presence_count: 1 }
      : {}),
  }
}
const inviteMeta = (i: any) => ({
  ...inviteView(i),
  uses: i.uses,
  max_uses: i.max_uses,
  max_age: i.max_age,
  temporary: i.temporary,
  created_at: i.created_at,
})
const webhookView = (w: any) => ({ ...w, ...(w.type === 1 ? {} : { token: undefined }) })
const emojiView = (e: any) => ({ ...e, user: userById(db.uploader.get(e.id) ?? "") })
const executeWebhook = (m: string[], b: any, blobs: Blob[], q: URLSearchParams) => {
  const w = db.webhooks.find((x) => x.id === m[1])
  if (!w) return fail(10015)
  if (w.token !== m[2]) return err(401, 50027, "Invalid Webhook Token")
  const message = post(b, blobs, q.get("thread_id") ?? w.channel_id, {
    webhook: w,
    username: b.username,
    avatar: b.avatar_url,
  })
  if (message instanceof Response) return message
  return q.get("wait") === "true" ? message : NO()
}
const callback = (m: string[], b: any, blobs: Blob[]) => {
  const cur = ctx.cur
  const data = b?.data ?? {}
  if (cur?.acked.has(m[1] as string)) return fail(40060)
  cur?.acked.add(m[1] as string)
  if (b?.type === 4) {
    const message = post(data, blobs)
    return message instanceof Response
      ? message
      : { interaction: { id: m[1], type: 2 }, resource: { type: 4, message } }
  }
  if (b?.type === 5) cur?.replies.push({ deferred: true, ...(data.flags ? { flags: data.flags } : {}) })
  if (b?.type === 7) cur?.replies.push({ edited: true, ...clean(data, persist(blobs)) })
  if (b?.type === 8) cur?.replies.push({ choices: data.choices })
  if (b?.type === 9) cur?.replies.push({ modal: data })
  if (b?.type === 10) cur?.replies.push({ premiumRequired: true })
  if (b?.type === 12) cur?.replies.push({ activity: true })
  return b?.type === 8 ? NO() : {}
}
const react = (m: string[]) => {
  const cur = ctx.cur
  const msg = db.messages.get(m[2] as string)
  if (!msg || msg.channel_id !== m[1]) return fail(10008)
  const name = emoji(m[3] as string)
  const target =
    cur?.ids.get(m[2] as string) ??
    (cur && m[2] === cur.cmd
      ? (cur.replies.find((r) => r.reactions && Object.keys(r).length === 1) ??
        cur.replies[cur.replies.push({ reactions: [] }) - 1])
      : undefined)
  if (target) {
    target.reactions ??= []
    target.reactions.push(name)
  }
  const custom = name.match(/^<a?:(\w+):(\d+)>$/)
  const key = custom ? custom[2] : name
  const found = msg.reactions?.find((r: any) => (r.emoji.id ?? r.emoji.name) === key)
  if (found && !found.me) Object.assign(found, { me: true, count: found.count + 1 })
  if (!found) msg.reactions ??= []
  if (!found)
    msg.reactions.push({
      emoji: custom ? { id: custom[2], name: custom[1] } : { id: null, name },
      count: 1,
      count_details: { normal: 1, burst: 0 },
      me: true,
      me_burst: false,
      burst_colors: [],
    })
  return NO()
}
const emoji = (raw: string) => {
  const e = decodeURIComponent(raw)
  const m = e.match(/^(a:)?([\w~]+):(\d+)$/)
  return m ? `<${m[1] ?? ""}:${m[2]}:${m[3]}>` : e
}
const guildChannelCreate = (b: any) => {
  if (!b?.name) return fail(50035)
  const id = nextId()
  const type = b.type ?? 0
  const c = {
    id,
    type,
    guild_id: GID,
    name: b.name,
    position: b.position ?? db.channels.length,
    parent_id: b.parent_id ?? null,
    ...(type === 4 ? {} : { topic: b.topic ?? null }),
    nsfw: !!b.nsfw,
    rate_limit_per_user: b.rate_limit_per_user ?? 0,
    permission_overwrites: (b.permission_overwrites ?? []).map((o: any) => ({
      id: o.id,
      type: o.type ?? 0,
      allow: String(o.allow ?? 0),
      deny: String(o.deny ?? 0),
    })),
    flags: 0,
    ...(type === 0 || type === 5 || type === 15 ? { last_message_id: null } : {}),
    ...(type === 2 || type === 13
      ? { bitrate: b.bitrate ?? 64000, user_limit: b.user_limit ?? 0, rtc_region: b.rtc_region ?? null }
      : {}),
    ...(type === 15 || type === 16
      ? {
          available_tags: (b.available_tags ?? []).map((t: any) => ({
            id: nextId(),
            name: t.name,
            moderated: !!t.moderated,
            emoji_id: t.emoji_id ?? null,
            emoji_name: t.emoji_name ?? null,
          })),
          default_reaction_emoji: b.default_reaction_emoji ?? null,
          default_sort_order: b.default_sort_order ?? null,
          default_forum_layout: b.default_forum_layout ?? 0,
          default_thread_rate_limit_per_user: b.default_thread_rate_limit_per_user ?? 0,
        }
      : {}),
  }
  emit("CHANNEL_CREATE", c)
  audit(10, id)
  return c
}
const forumPost = (parent: any, b: any, blobs: Blob[]) => {
  if (parent.flags & 16 && !b.applied_tags?.length) return fail(40067)
  const id = nextId()
  const thread = openThread({ ...threadOf(parent, id, b, 11), message_count: 1, total_message_sent: 1 })
  const message = post(b.message ?? {}, blobs, id, undefined, id)
  if (message instanceof Response) return message
  parent.last_message_id = id
  return { ...thread, message }
}

type Handler = (m: string[], b: any, q: URLSearchParams, blobs: Blob[]) => unknown
const G = "\\/guilds\\/(\\d+)"
const C = "\\/channels\\/(\\d+)"
const route = (methods: string, re: string, fn: Handler, unknown?: number): [string[], RegExp, Handler, number?] => [
  methods.split("|"),
  new RegExp(`^${re}$`),
  fn,
  unknown,
]
const byId =
  <T extends { id: string }>(list: () => T[], i = 1) =>
  (m: string[]) =>
    list().find((x) => x.id === m[i])
const ROUTES = [
  route("GET", "\\/users\\/@me", () => botUser),
  route("GET", "\\/users\\/@me\\/guilds", () => [
    {
      id: GID,
      name: db.guild.name,
      icon: db.guild.icon,
      banner: null,
      owner: false,
      permissions: "8",
      features: db.guild.features,
    },
  ]),
  route("POST", "\\/users\\/@me\\/channels", (_, b) => {
    const id = S(700 + W.users.findIndex((u) => u.id === b?.recipient_id) + 1)
    ctx.cur?.dms.add(id)
    return { id, type: 1, recipients: [userById(b?.recipient_id) ?? author] }
  }),
  route("GET", "\\/(?:oauth2\\/)?applications\\/(?:@me|\\d+)", () => db.app),
  route("PATCH", "\\/applications\\/(?:@me|\\d+)", (_, b) => Object.assign(db.app, b)),
  route("GET", "\\/users\\/(\\d+)", (m) => userById(m[1] as string), 10013),
  route(
    "GET",
    G,
    (m, _, q) =>
      m[1] === GID
        ? {
            ...guildView(),
            ...(q.get("with_counts") === "true"
              ? { approximate_member_count: db.members.length, approximate_presence_count: 1 }
              : {}),
          }
        : undefined,
    10004,
  ),
  route("PATCH", G, (m, b) => {
    if (m[1] !== GID) return fail(10004)
    if (b?.banner && !boosts(2, "BANNER")) return fail(50101)
    const keys = [
      "name",
      "description",
      "afk_channel_id",
      "afk_timeout",
      "system_channel_id",
      "system_channel_flags",
      "rules_channel_id",
      "public_updates_channel_id",
      "safety_alerts_channel_id",
      "verification_level",
      "default_message_notifications",
      "explicit_content_filter",
      "preferred_locale",
      "premium_progress_bar_enabled",
      "features",
      "icon",
      "banner",
      "splash",
    ]
    const next: Record<string, any> = pick(b, keys)
    for (const k of ["icon", "banner", "splash"])
      if (typeof next[k] === "string" && next[k].startsWith("data:")) next[k] = hash(next[k])
    emit("GUILD_UPDATE", { ...guildView(), ...next })
    audit(1, GID)
    return guildView()
  }),
  route("GET", `${G}\\/preview`, () => ({
    ...guildView(),
    roles: undefined,
    approximate_member_count: db.members.length,
    approximate_presence_count: 1,
  })),
  route("GET", `${G}\\/vanity-url`, () => ({ code: db.guild.vanity_url_code, uses: db.vanityUses })),
  route("GET|POST", `${G}\\/prune`, (_, b, q) => {
    const days = Number(b?.days ?? q.get("days") ?? 7)
    const pruned = db.members.filter(
      (m) => !m.user.bot && !m.roles.length && Date.parse(m.joined_at) < now() - days * 86400000,
    ).length
    return { pruned: b?.compute_prune_count === false ? null : pruned }
  }),
  route("GET", `${G}\\/members`, (_, __, q) => {
    const after = BigInt(q.get("after") ?? 0)
    return db.members.filter((m) => BigInt(m.user.id) > after).slice(0, Number(q.get("limit") ?? 1))
  }),
  route("GET", `${G}\\/members\\/search`, (_, __, q) =>
    db.members.filter((x) =>
      `${x.user.username} ${x.user.global_name}`.toLowerCase().includes(q.get("query")?.toLowerCase() ?? ""),
    ),
  ),
  route("GET", `${G}\\/members\\/(\\d+|@me)`, (m) => member(m[2] === "@me" ? botUser.id : (m[2] as string)), 10007),
  route("PATCH", `${G}\\/members\\/(\\d+|@me)`, (m, b) =>
    updateMember(m[2] === "@me" ? botUser.id : (m[2] as string), b ?? {}),
  ),
  route("DELETE", `${G}\\/members\\/(\\d+)`, (m) => {
    const id = m[2] as string
    if (!member(id)) return fail(10007)
    if (outranks(id)) return fail(50013)
    emit("GUILD_MEMBER_REMOVE", { guild_id: GID, user: userById(id) })
    audit(20, id)
    return NO()
  }),
  route("PUT|DELETE", `${G}\\/members\\/(\\d+)\\/roles\\/(\\d+)`, () => undefined),
  route("GET", `${G}\\/roles`, () => db.roles),
  route("POST", `${G}\\/roles`, (_, b) => {
    const bad = roleCheck(b ?? {})
    if (bad) return bad
    if (db.roles.length >= 250) return fail(30005)
    const role = {
      id: nextId(),
      name: "new role",
      color: 0,
      colors: { primary_color: 0, secondary_color: null, tertiary_color: null },
      hoist: false,
      position: 1,
      permissions: db.roles[0].permissions,
      managed: false,
      mentionable: false,
      icon: null,
      unicode_emoji: null,
      flags: 0,
      ...roleBody(b ?? {}),
    }
    emit("GUILD_ROLE_CREATE", { guild_id: GID, role })
    audit(30, role.id)
    return role
  }),
  route("PATCH", `${G}\\/roles`, (_, b) => {
    for (const { id, position } of b ?? []) {
      const r = db.roles.find((x) => x.id === id)
      if (!r) return fail(10011)
      if (r.position >= BOT_TOP() || position >= BOT_TOP()) return fail(50013)
      emit("GUILD_ROLE_UPDATE", { guild_id: GID, role: { ...r, position } })
    }
    return db.roles
  }),
  route(
    "GET",
    `${G}\\/roles\\/(\\d+)`,
    byId(() => db.roles, 2),
    10011,
  ),
  route("PATCH|DELETE", `${G}\\/roles\\/(\\d+)`, () => undefined),
  route("GET", `${G}\\/channels`, () => db.channels),
  route("POST", `${G}\\/channels`, (_, b) => guildChannelCreate(b)),
  route("PATCH", `${G}\\/channels`, (_, b) => {
    for (const { id, position, parent_id } of b ?? []) {
      const c = db.channels.find((x) => x.id === id)
      if (!c) return fail(10003)
      emit("CHANNEL_UPDATE", {
        ...c,
        ...(position !== undefined ? { position } : {}),
        ...(parent_id !== undefined ? { parent_id } : {}),
      })
    }
    return NO()
  }),
  route("GET", `${G}\\/emojis`, () => db.emojis.map(emojiView)),
  route(
    "GET",
    `${G}\\/emojis\\/(\\d+)`,
    (m) => {
      const e = db.emojis.find((x) => x.id === m[2])
      return e && emojiView(e)
    },
    10014,
  ),
  route("POST", `${G}\\/emojis`, (_, b) => {
    if (!b?.name || !b?.image) return fail(50035)
    const e = {
      id: nextId(),
      name: b.name,
      roles: b.roles ?? [],
      require_colons: true,
      managed: false,
      animated: !!b.image?.startsWith("data:image/gif"),
      available: true,
    }
    db.uploader.set(e.id, botUser.id)
    emit("GUILD_EMOJIS_UPDATE", { guild_id: GID, emojis: [...db.emojis, e] })
    return emojiView(e)
  }),
  route("PATCH|DELETE", `${G}\\/emojis\\/(\\d+)`, () => undefined),
  route("GET", `${G}\\/stickers`, () => db.stickers.map(emojiView)),
  route(
    "GET",
    `${G}\\/stickers\\/(\\d+)`,
    (m) => {
      const s = db.stickers.find((x) => x.id === m[2])
      return s && emojiView(s)
    },
    10060,
  ),
  route("POST", `${G}\\/stickers`, (_, b, __, blobs) => {
    const file = blobs[0]
    if (!b?.name || !b?.tags || !file) return fail(50035)
    const format = /json/.test(file.type) ? 3 : /gif/.test(file.type) ? 4 : /apng/.test(file.type) ? 2 : 1
    const s = {
      id: nextId(),
      name: b.name,
      description: b.description ?? "",
      tags: b.tags,
      type: 2,
      format_type: format,
      available: true,
      guild_id: GID,
    }
    db.uploader.set(s.id, botUser.id)
    emit("GUILD_STICKERS_UPDATE", { guild_id: GID, stickers: [...db.stickers, s] })
    return emojiView(s)
  }),
  route("PATCH|DELETE", `${G}\\/stickers\\/(\\d+)`, () => undefined),
  route(
    "GET",
    "\\/stickers\\/(\\d+)",
    (m) => db.stickers.find((x) => x.id === m[1]) ?? (m[1] === standardSticker.id ? standardSticker : undefined),
    10060,
  ),
  route("GET", "\\/sticker-packs", () => ({ sticker_packs: [stickerPack] })),
  route("GET", "\\/sticker-packs\\/(\\d+)", (m) => (m[1] === stickerPack.id ? stickerPack : undefined), 10060),
  route("GET", `${G}\\/soundboard-sounds`, () => ({ items: db.sounds })),
  route("GET", `${G}\\/soundboard-sounds\\/(\\d+)`, (m) => db.sounds.find((x) => x.sound_id === m[2]), 10097),
  route("POST", `${G}\\/soundboard-sounds`, (_, b) => {
    if (!b?.name || !b?.sound) return fail(50035)
    const s = {
      sound_id: nextId(),
      name: b.name,
      volume: b.volume ?? 1,
      emoji_id: b.emoji_id ?? null,
      emoji_name: b.emoji_name ?? null,
      guild_id: GID,
      available: true,
      user: botUser,
    }
    db.sounds.push(s)
    dispatch("GUILD_SOUNDBOARD_SOUND_CREATE", s)
    return s
  }),
  route("PATCH|DELETE", `${G}\\/soundboard-sounds\\/(\\d+)`, () => undefined),
  route("POST", `${C}\\/send-soundboard-sound`, () => NO()),
  route("GET", `${G}\\/scheduled-events`, () => db.events),
  route(
    "GET",
    `${G}\\/scheduled-events\\/(\\d+)`,
    byId(() => db.events, 2),
    10070,
  ),
  route(
    "GET",
    `${G}\\/scheduled-events\\/(\\d+)\\/users`,
    (m) =>
      db.events.some((e) => e.id === m[2])
        ? [{ guild_scheduled_event_id: m[2], user: author, member: member(author.id) }]
        : undefined,
    10070,
  ),
  route("POST", `${G}\\/scheduled-events`, (_, b) => {
    if (!b?.name || !b?.scheduled_start_time) return fail(50035)
    const e = {
      id: nextId(),
      guild_id: GID,
      channel_id: b.channel_id ?? null,
      creator_id: botUser.id,
      creator: botUser,
      name: b.name,
      description: b.description ?? null,
      scheduled_start_time: b.scheduled_start_time,
      scheduled_end_time: b.scheduled_end_time ?? null,
      privacy_level: b.privacy_level ?? 2,
      status: 1,
      entity_type: b.entity_type,
      entity_id: null,
      entity_metadata: b.entity_metadata ?? null,
      user_count: 0,
      image: null,
    }
    db.events.push(e)
    dispatch("GUILD_SCHEDULED_EVENT_CREATE", e)
    return e
  }),
  route("PATCH|DELETE", `${G}\\/scheduled-events\\/(\\d+)`, () => undefined),
  route("GET", `${G}\\/auto-moderation\\/rules`, () => db.rules),
  route(
    "GET",
    `${G}\\/auto-moderation\\/rules\\/(\\d+)`,
    byId(() => db.rules, 2),
    10066,
  ),
  route("POST", `${G}\\/auto-moderation\\/rules`, (_, b) => {
    const bad = automodCheck(b ?? {})
    if (bad) return bad
    const r = {
      id: nextId(),
      guild_id: GID,
      creator_id: botUser.id,
      enabled: false,
      exempt_roles: [],
      exempt_channels: [],
      trigger_metadata: {},
      ...b,
    }
    db.rules.push(r)
    dispatch("AUTO_MODERATION_RULE_CREATE", r)
    return r
  }),
  route("PATCH|DELETE", `${G}\\/auto-moderation\\/rules\\/(\\d+)`, () => undefined),
  route("GET", `${G}\\/bans`, () => db.bans),
  route("GET", `${G}\\/bans\\/(\\d+)`, (m) => db.bans.find((x) => x.user.id === m[2]), 10026),
  route("PUT|DELETE", `${G}\\/bans\\/(\\d+)`, () => undefined),
  route("POST", `${G}\\/bulk-ban`, (_, b) => {
    const banned: string[] = []
    const failed: string[] = []
    for (const id of b?.user_ids ?? []) (ban(id, true).status === 204 ? banned : failed).push(id)
    return banned.length ? { banned_users: banned, failed_users: failed } : fail(500000)
  }),
  route("GET", `${G}\\/audit-logs`, (_, __, q) => {
    const filters: [string, (e: any) => boolean][] = [
      ["user_id", (e) => e.user_id === q.get("user_id")],
      ["action_type", (e) => e.action_type === Number(q.get("action_type"))],
      ["before", (e) => BigInt(e.id) < BigInt(q.get("before") as string)],
      ["after", (e) => BigInt(e.id) > BigInt(q.get("after") as string)],
    ]
    const entries = db.audit
      .filter((e) => filters.every(([k, f]) => !q.get(k) || f(e)))
      .slice(0, Number(q.get("limit") ?? 50))
    const ids = [...new Set(entries.flatMap((e) => [e.user_id, e.target_id]))]
    return {
      audit_log_entries: entries,
      users: ids.flatMap((id) => (userById(id) ? [userById(id)] : [])),
      integrations: [],
      webhooks: [],
      guild_scheduled_events: [],
      threads: [],
      application_commands: [],
      auto_moderation_rules: [],
    }
  }),
  route("GET", `${G}\\/threads\\/active`, () => ({
    threads: db.threads.filter((t) => !t.thread_metadata.archived),
    members: db.threads.flatMap((t) => (db.threadMembers.get(t.id) ?? []).filter((x) => x.user_id === botUser.id)),
  })),
  route("GET", `${G}\\/invites`, () => db.invites.map(inviteMeta)),
  route("GET", `${G}\\/integrations`, () => []),
  route("GET", `${G}\\/templates`, () => db.templates.map(templateView)),
  route("POST", `${G}\\/templates`, (_, b) => {
    if (!b?.name) return fail(50035)
    const t = {
      ...db.templates[0],
      code: templateCode(nextId()),
      name: b.name,
      description: b.description ?? null,
      usage_count: 0,
      creator_id: botUser.id,
      creator: botUser,
      created_at: iso(now()),
      updated_at: iso(now()),
      is_dirty: null,
    }
    db.templates.push(t)
    return templateView(t)
  }),
  route("PUT|PATCH|DELETE", `${G}\\/templates\\/([\\w-]+)`, () => undefined),
  route(
    "GET",
    "\\/guilds\\/templates\\/([\\w-]+)",
    (m) => {
      const t = db.templates.find((x) => x.code === m[1])
      return t && templateView(t)
    },
    10057,
  ),
  route("GET", `${G}\\/webhooks`, () => db.webhooks.map(webhookView)),
  route(
    "GET",
    `${C}\\/webhooks`,
    (m) =>
      channelById(m[1] as string) ? db.webhooks.filter((w) => w.channel_id === m[1]).map(webhookView) : undefined,
    10003,
  ),
  route("POST", `${C}\\/webhooks`, (m, b) => {
    if (!channelById(m[1] as string)) return fail(10003)
    if (!b?.name) return fail(50035)
    const w = {
      id: nextId(),
      type: 1,
      guild_id: GID,
      channel_id: m[1],
      name: b.name,
      avatar: b.avatar ? hash(b.avatar) : null,
      token: hash(`token${ctx.made}`).slice(0, 24),
      application_id: botUser.id,
      user: botUser,
    }
    db.webhooks.push(w)
    dispatch("WEBHOOKS_UPDATE", { guild_id: GID, channel_id: m[1] })
    return w
  }),
  route("POST", `${C}\\/followers`, (m, b) => {
    const source = channelById(m[1] as string)
    const target = channelById(b?.webhook_channel_id)
    if (!source || !target) return fail(10003)
    if (source.type !== 5) return fail(50024)
    const w = {
      id: nextId(),
      type: 2,
      guild_id: GID,
      channel_id: target.id,
      name: `${db.guild.name} #${source.name}`,
      avatar: db.guild.icon,
      application_id: null,
      user: botUser,
      source_guild: { id: GID, name: db.guild.name, icon: db.guild.icon },
      source_channel: { id: source.id, name: source.name },
    }
    db.webhooks.push(w)
    dispatch("WEBHOOKS_UPDATE", { guild_id: GID, channel_id: target.id })
    return { channel_id: source.id, webhook_id: w.id }
  }),
  route("GET", "\\/webhooks\\/(\\d+)(?:\\/([\\w-]+))?", (m) => {
    const w = db.webhooks.find((x) => x.id === m[1])
    if (!w) return fail(10015)
    if (m[2] && w.token !== m[2]) return err(401, 50027, "Invalid Webhook Token")
    return m[2] ? { ...w, user: undefined } : webhookView(w)
  }),
  route("PATCH|DELETE", "\\/webhooks\\/(\\d+)(?:\\/([\\w-]+))?", () => undefined),
  route("GET", "\\/webhooks\\/(\\d+)\\/([\\w-]+)\\/messages\\/(\\d+)", (m) => db.messages.get(m[3] as string), 10008),
  route("POST", "\\/webhooks\\/(\\d+)\\/([\\w-]+)", (m, b, q, blobs) =>
    m[1] === botUser.id ? post(b, blobs) : executeWebhook(m, b, blobs, q),
  ),
  route("PATCH", "\\/webhooks\\/(\\d+)\\/([\\w-]+)\\/messages\\/@original", (_, b, __, blobs) => original(b, blobs)),
  route(
    "PATCH",
    "\\/webhooks\\/(\\d+)\\/([\\w-]+)\\/messages\\/(\\d+)",
    (m, b, _, blobs) => edit(m[3] as string, b, blobs),
    10008,
  ),
  route("DELETE", "\\/webhooks\\/(\\d+)\\/([\\w-]+)\\/messages\\/(\\d+)", (m) => {
    if (!db.messages.has(m[3] as string)) return fail(10008)
    emit("MESSAGE_DELETE", { id: m[3], channel_id: db.messages.get(m[3] as string).channel_id, guild_id: GID })
    return NO()
  }),
  route("POST", "\\/interactions\\/(\\d+)\\/([^/]+)\\/callback", (m, b, _, blobs) => callback(m, b, blobs)),
  route(
    "GET",
    "\\/invites\\/([\\w-]+)",
    (m, _, q) => {
      const i = db.invites.find((x) => x.code === m[1])
      return i && inviteView(i, q)
    },
    10006,
  ),
  route("DELETE", "\\/invites\\/([\\w-]+)", (m) => {
    const i = db.invites.find((x) => x.code === m[1])
    if (!i) return fail(10006)
    emit("INVITE_DELETE", { code: i.code, channel_id: i.channel_id, guild_id: GID })
    return inviteView(i)
  }),
  route("POST", "\\/stage-instances", (_, b) => {
    const c = channelById(b?.channel_id)
    if (!c) return fail(10003)
    if (c.type !== 13) return fail(50024)
    if (!b?.topic) return fail(50035)
    if (db.stages.some((s) => s.channel_id === c.id)) return fail(150006)
    const s = {
      id: nextId(),
      guild_id: GID,
      channel_id: c.id,
      topic: b.topic,
      privacy_level: b.privacy_level ?? 2,
      discoverable_disabled: false,
      guild_scheduled_event_id: b.guild_scheduled_event_id ?? null,
    }
    emit("STAGE_INSTANCE_CREATE", s)
    return s
  }),
  route("GET", "\\/stage-instances\\/(\\d+)", (m) => db.stages.find((s) => s.channel_id === m[1]), 10067),
  route("PATCH", "\\/stage-instances\\/(\\d+)", (m, b) => {
    const s = db.stages.find((x) => x.channel_id === m[1])
    if (!s) return fail(10067)
    const next = { ...s, ...pick(b, ["topic", "privacy_level"]) }
    emit("STAGE_INSTANCE_UPDATE", next)
    return next
  }),
  route("DELETE", "\\/stage-instances\\/(\\d+)", (m) => {
    const s = db.stages.find((x) => x.channel_id === m[1])
    if (!s) return fail(10067)
    emit("STAGE_INSTANCE_DELETE", s)
    return NO()
  }),
  route("PATCH", `${G}\\/voice-states\\/(@me|\\d+)`, (m, b) => {
    const user = m[2] === "@me" ? botUser.id : (m[2] as string)
    const state = {
      ...voiceState(user, b?.channel_id ?? W.stage),
      suppress: !!b?.suppress,
      request_to_speak_timestamp: b?.request_to_speak_timestamp ?? null,
    }
    dispatch("VOICE_STATE_UPDATE", state)
    return NO()
  }),
  route(
    "GET",
    C,
    (m) =>
      channelById(m[1] as string) ??
      (ctx.cur?.dms.has(m[1] as string) ? { id: m[1], type: 1, recipients: [author] } : undefined),
    10003,
  ),
  route("PATCH", C, (m, b) => {
    const c = channelById(m[1] as string)
    return c ? updateChannel(c, b ?? {}) : fail(10003)
  }),
  route("DELETE", C, (m) => {
    if (ctx.cur?.dms.delete(m[1] as string)) return { id: m[1], type: 1, recipients: [author] }
    const c = channelById(m[1] as string)
    if (!c) return fail(10003)
    if (c.type >= 10 && c.type <= 12)
      emit("THREAD_DELETE", { id: c.id, guild_id: GID, parent_id: c.parent_id, type: c.type })
    else {
      for (const child of db.channels.filter((x) => x.parent_id === c.id))
        emit("CHANNEL_UPDATE", { ...child, parent_id: null })
      emit("CHANNEL_DELETE", c)
      audit(12, c.id)
    }
    return c
  }),
  route("PUT|DELETE", `${C}\\/permissions\\/(\\d+)`, () => undefined),
  route("POST", `${C}\\/typing`, () => NO()),
  route(
    "GET",
    `${C}\\/invites`,
    (m) => (channelById(m[1] as string) ? db.invites.filter((i) => i.channel_id === m[1]).map(inviteMeta) : undefined),
    10003,
  ),
  route("POST", `${C}\\/invites`, (m, b) => {
    if (!channelById(m[1] as string)) return fail(10003)
    const code = db.invites.some((i) => i.code === "dcs2026") ? templateCode(nextId()).slice(0, 8) : "dcs2026"
    const i = {
      code,
      channel_id: m[1],
      guild_id: GID,
      inviter: botUser,
      max_uses: b?.max_uses ?? 0,
      max_age: b?.max_age ?? 86400,
      temporary: !!b?.temporary,
      uses: 0,
      created_at: iso(now()),
      expires_at: (b?.max_age ?? 86400) ? iso(now() + (b?.max_age ?? 86400) * 1000) : null,
      type: 0,
    }
    emit("INVITE_CREATE", i)
    return inviteMeta(i)
  }),
  route(
    "GET",
    `${C}\\/messages`,
    (m, _, q) =>
      channelById(m[1] as string) || ctx.cur?.dms.has(m[1] as string) ? messagesOf(m[1] as string, q) : undefined,
    10003,
  ),
  route("POST", `${C}\\/messages`, (m, b, _, blobs) => {
    const c = channelById(m[1] as string)
    if (!c && !ctx.cur?.dms.has(m[1] as string)) return fail(10003)
    if (c && (c.type === 4 || c.type === 15 || c.type === 16)) return fail(50008)
    if (c?.thread_metadata?.locked) return fail(50013)
    return post(b ?? {}, blobs, m[1])
  }),
  route(
    "GET",
    `${C}\\/messages\\/(\\d+)`,
    (m) => {
      const x = db.messages.get(m[2] as string)
      return x?.channel_id === m[1] ? x : undefined
    },
    10008,
  ),
  route("PATCH", `${C}\\/messages\\/(\\d+)`, (m, b, _, blobs) => {
    const x = db.messages.get(m[2] as string)
    if (!x || x.channel_id !== m[1]) return fail(10008)
    if (x.author?.id !== botUser.id && Object.keys(b ?? {}).some((k) => k !== "flags")) return fail(50005)
    return edit(m[2] as string, b ?? {}, blobs)
  }),
  route("DELETE", `${C}\\/messages\\/(\\d+)`, (m) => {
    const x = db.messages.get(m[2] as string)
    if (!x || x.channel_id !== m[1]) return fail(10008)
    emit("MESSAGE_DELETE", { id: x.id, channel_id: x.channel_id, guild_id: GID })
    return NO()
  }),
  route("POST", `${C}\\/messages\\/bulk-delete`, (m, b) => {
    const ids = (b?.messages ?? []).filter((id: string) => db.messages.get(id)?.channel_id === m[1])
    if (ids.length) emit("MESSAGE_DELETE_BULK", { ids, channel_id: m[1], guild_id: GID })
    return NO()
  }),
  route("POST", `${C}\\/messages\\/(\\d+)\\/crosspost`, (m) => {
    const x = db.messages.get(m[2] as string)
    if (!x || x.channel_id !== m[1]) return fail(10008)
    if (channelById(m[1] as string)?.type !== 5) return fail(50024)
    const next = { ...x, flags: x.flags | 1 }
    emit("MESSAGE_UPDATE", next)
    return next
  }),
  route("PUT", `${C}\\/messages\\/(\\d+)\\/reactions\\/([^/]+)\\/@me`, (m) => react(m)),
  route("GET", `${C}\\/messages\\/\\d+\\/reactions\\/[^/]+`, () => [author, userById(S(502))]),
  route("GET", `${C}\\/polls\\/\\d+\\/answers\\/\\d+`, () => ({ users: [author, userById(S(502))] })),
  route("GET", `${C}\\/messages\\/pins`, (m) => ({
    items: (db.pins.get(m[1] as string) ?? []).map((p) => ({ pinned_at: p.at, message: db.messages.get(p.id) })),
    has_more: false,
  })),
  route("GET", `${C}\\/pins`, (m) => (db.pins.get(m[1] as string) ?? []).map((p) => db.messages.get(p.id))),
  route("PUT|DELETE", `${C}\\/(?:messages\\/)?pins\\/(\\d+)`, () => undefined),
  route("POST", `${C}\\/messages\\/(\\d+)\\/threads`, (m, b) => {
    const parent = channelById(m[1] as string)
    const x = db.messages.get(m[2] as string)
    if (!parent) return fail(10003)
    if (!x || x.channel_id !== m[1]) return fail(10008)
    if (db.threads.some((t) => t.id === x.id)) return fail(160004)
    if (!b?.name) return fail(50035)
    const thread = openThread(threadOf(parent, x.id, b, parent.type === 5 ? 10 : 11))
    emit("MESSAGE_UPDATE", { ...x, flags: x.flags | 32, thread })
    return thread
  }),
  route("POST", `${C}\\/threads`, (m, b, _, blobs) => {
    const parent = channelById(m[1] as string)
    if (!parent) return fail(10003)
    if (!b?.name) return fail(50035)
    if (parent.type === 15 || parent.type === 16) return forumPost(parent, b, blobs)
    if (![0, 5].includes(parent.type)) return fail(50024)
    return openThread(threadOf(parent, nextId(), b, b.type ?? 12))
  }),
  route(
    "GET",
    `${C}\\/thread-members`,
    (m, _, q) => {
      const list = db.threadMembers.get(m[1] as string)
      return list?.map((x) => (q.get("with_member") === "true" ? { ...x, member: member(x.user_id) } : x))
    },
    10003,
  ),
  route(
    "GET",
    `${C}\\/thread-members\\/(\\d+|@me)`,
    (m) => db.threadMembers.get(m[1] as string)?.find((x) => x.user_id === (m[2] === "@me" ? botUser.id : m[2])),
    10007,
  ),
  route("PUT|DELETE", `${C}\\/thread-members\\/(\\d+|@me)`, () => undefined),
  route("GET", `${C}\\/threads\\/archived\\/(public|private)`, (m) => ({
    threads: db.threads.filter(
      (t) => t.parent_id === m[1] && t.thread_metadata.archived && (m[2] === "private") === (t.type === 12),
    ),
    members: [],
    has_more: false,
  })),
  route("POST", `${C}\\/polls\\/(\\d+)\\/expire`, (m) => db.messages.get(m[2] as string) ?? undefined, 10008),
  route("GET", "\\/applications\\/\\d+\\/emojis", () => ({ items: db.appEmojis })),
  route(
    "GET",
    "\\/applications\\/\\d+\\/emojis\\/(\\d+)",
    byId(() => db.appEmojis),
    10014,
  ),
  route("POST", "\\/applications\\/\\d+\\/emojis", (_, b) => {
    if (!b?.name || !b?.image) return fail(50035)
    const e = {
      id: nextId(),
      name: b.name,
      animated: !!b.image?.startsWith("data:image/gif"),
      roles: [],
      require_colons: true,
      managed: false,
      available: true,
      user: author,
    }
    db.appEmojis.push(e)
    return e
  }),
  route("PATCH|DELETE", "\\/applications\\/\\d+\\/emojis\\/(\\d+)", () => undefined),
  route("GET", "\\/applications\\/\\d+\\/(?:guilds\\/\\d+\\/)?commands", () => COMMANDS),
  route(
    "GET",
    "\\/applications\\/\\d+\\/(?:guilds\\/\\d+\\/)?commands\\/(\\d+)",
    (m) => COMMANDS.find((c) => c.id === m[1]),
    10063,
  ),
  route("GET", "\\/applications\\/\\d+\\/entitlements", (_, __, q) =>
    db.entitlements.filter(
      (e) =>
        (!q.get("user_id") || e.user_id === q.get("user_id")) &&
        (!q.get("guild_id") || e.guild_id === q.get("guild_id")) &&
        (!q.get("sku_ids") || (q.get("sku_ids") as string).split(",").includes(e.sku_id)) &&
        (q.get("exclude_deleted") === "false" || !e.deleted),
    ),
  ),
  route(
    "GET",
    "\\/applications\\/\\d+\\/entitlements\\/(\\d+)",
    byId(() => db.entitlements),
    10040,
  ),
  route("POST", "\\/applications\\/\\d+\\/entitlements\\/(\\d+)\\/consume", (m) => {
    const e = db.entitlements.find((x) => x.id === m[1])
    if (!e) return fail(10040)
    if (e.type !== 1 && e.type !== 4) return fail(50035)
    if (e.consumed) return err(400, 40074, "This entitlement has already been consumed")
    e.consumed = true
    dispatch("ENTITLEMENT_UPDATE", e)
    return NO()
  }),
  route("GET", "\\/applications\\/\\d+\\/skus", () => skus),
]
const mutate = (method: string, p: string, b: any): unknown => {
  let m: RegExpMatchArray | null
  const hit = (re: string) => (m = p.match(new RegExp(`^${re}$`)))
  const del = method === "DELETE"
  if (hit(`${G}\\/members\\/(\\d+)\\/roles\\/(\\d+)`)) return memberRole(m![2] as string, m![3] as string, !del)
  if (hit(`${G}\\/bans\\/(\\d+)`)) return ban(m![2] as string, !del)
  if (hit(`${G}\\/roles\\/(\\d+)`)) {
    const r = db.roles.find((x) => x.id === m![2])
    if (!r) return fail(10011)
    if (r.id === GID && del) return fail(50035)
    if (r.managed && del) return fail(50013)
    if (r.position >= BOT_TOP()) return fail(50013)
    if (del) {
      emit("GUILD_ROLE_DELETE", { guild_id: GID, role_id: r.id })
      audit(32, r.id)
      return NO()
    }
    const bad = roleCheck(b ?? {})
    if (bad) return bad
    const role = { ...r, ...roleBody(b ?? {}) }
    emit("GUILD_ROLE_UPDATE", { guild_id: GID, role })
    audit(31, r.id)
    return role
  }
  const expressions = [
    ["emojis", "GUILD_EMOJIS_UPDATE", 10014, ["name", "roles"]],
    ["stickers", "GUILD_STICKERS_UPDATE", 10060, ["name", "description", "tags"]],
  ] as const
  for (const [kind, t, code, keys] of expressions)
    if (hit(`${G}\\/${kind}\\/(\\d+)`)) {
      const list = db[kind] as any[]
      const e = list.find((x) => x.id === m![2])
      if (!e) return fail(code)
      const next = del ? list.filter((x) => x !== e) : list.map((x) => (x === e ? { ...e, ...pick(b, [...keys]) } : x))
      emit(t, { guild_id: GID, [kind]: next })
      return del ? NO() : emojiView(next.find((x) => x.id === e.id))
    }
  const plain = [
    [
      `${G}\\/soundboard-sounds\\/(\\d+)`,
      () => db.sounds,
      "sound_id",
      10097,
      "GUILD_SOUNDBOARD_SOUND",
      ["name", "volume", "emoji_id", "emoji_name"],
    ],
    [
      `${G}\\/scheduled-events\\/(\\d+)`,
      () => db.events,
      "id",
      10070,
      "GUILD_SCHEDULED_EVENT",
      [
        "name",
        "description",
        "scheduled_start_time",
        "scheduled_end_time",
        "status",
        "channel_id",
        "entity_metadata",
        "privacy_level",
        "entity_type",
      ],
    ],
    [
      `${G}\\/auto-moderation\\/rules\\/(\\d+)`,
      () => db.rules,
      "id",
      10066,
      "AUTO_MODERATION_RULE",
      ["name", "event_type", "trigger_metadata", "actions", "enabled", "exempt_roles", "exempt_channels"],
    ],
    ["\\/applications\\/\\d+\\/emojis\\/(\\d+)", () => db.appEmojis, "id", 10014, "", ["name"]],
  ] as const
  for (const [re, list, key, code, t, keys] of plain)
    if (hit(re)) {
      const id = m![re.startsWith(G) ? 2 : 1]
      const x = list().find((y: any) => y[key] === id)
      if (!x) return fail(code)
      if (!del && t === "AUTO_MODERATION_RULE") {
        const bad = automodCheck(pick(b, [...keys]), x)
        if (bad) return bad
      }
      if (del) {
        list().splice(list().indexOf(x), 1)
        if (t) dispatch(`${t}_DELETE`, t === "GUILD_SOUNDBOARD_SOUND" ? { sound_id: id, guild_id: GID } : x)
        return NO()
      }
      Object.assign(x, pick(b, [...keys]))
      if (t) dispatch(`${t}_UPDATE`, x)
      return x
    }
  if (hit(`${G}\\/templates\\/([\\w-]+)`)) {
    const t = db.templates.find((x) => x.code === m![2])
    if (!t) return fail(10057)
    if (del) db.templates.splice(db.templates.indexOf(t), 1)
    else if (method === "PUT") Object.assign(t, { updated_at: iso(now()), is_dirty: null })
    else Object.assign(t, pick(b, ["name", "description"]))
    return templateView(t)
  }
  if (hit("\\/webhooks\\/(\\d+)(?:\\/([\\w-]+))?")) {
    const w = db.webhooks.find((x) => x.id === m![1])
    if (!w) return fail(10015)
    if (m![2] && w.token !== m![2]) return err(401, 50027, "Invalid Webhook Token")
    if (del) db.webhooks.splice(db.webhooks.indexOf(w), 1)
    else
      Object.assign(
        w,
        pick(b, ["name", "channel_id"]),
        b?.avatar !== undefined ? { avatar: b.avatar && hash(b.avatar) } : {},
      )
    dispatch("WEBHOOKS_UPDATE", { guild_id: GID, channel_id: w.channel_id })
    return del ? NO() : webhookView(w)
  }
  if (hit(`${C}\\/permissions\\/(\\d+)`)) {
    const c = channelById(m![1] as string)
    if (!c?.permission_overwrites) return fail(10003)
    const others = c.permission_overwrites.filter((o: any) => o.id !== m![2])
    const type = b?.type ?? (db.roles.some((r) => r.id === m![2]) ? 0 : 1)
    const permission_overwrites = del
      ? others
      : [...others, { id: m![2], type, allow: String(b?.allow ?? 0), deny: String(b?.deny ?? 0) }]
    emit("CHANNEL_UPDATE", { ...c, permission_overwrites })
    audit(del ? 15 : c.permission_overwrites.length === others.length ? 13 : 14, c.id)
    return NO()
  }
  if (hit(`${C}\\/(?:messages\\/)?pins\\/(\\d+)`)) {
    const x = db.messages.get(m![2] as string)
    if (!x || x.channel_id !== m![1]) return fail(10008)
    const list = (db.pins.get(m![1] as string) ?? []).filter((p) => p.id !== x.id)
    if (!del) list.unshift({ id: x.id, at: iso(now()) })
    db.pins.set(m![1] as string, list)
    const c = channelById(m![1] as string)
    if (c) c.last_pin_timestamp = list[0]?.at ?? null
    emit("MESSAGE_UPDATE", { ...x, pinned: !del })
    dispatch("CHANNEL_PINS_UPDATE", { guild_id: GID, channel_id: m![1], last_pin_timestamp: list[0]?.at ?? null })
    return NO()
  }
  if (hit(`${C}\\/thread-members\\/(\\d+|@me)`)) {
    if (!db.threadMembers.has(m![1] as string)) return fail(10003)
    const user = m![2] === "@me" ? botUser.id : (m![2] as string)
    if (!del && !member(user)) return fail(10007)
    return del ? threadMembers(m![1] as string, [], [user]) : threadMembers(m![1] as string, [user], [])
  }
  return undefined
}

const delegated = async (method: string, p: string, body: unknown) =>
  oauthFetch(`https://discord.com/api/v10${p}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  }) ?? NO()
const pattern = (path: string) =>
  new RegExp(`^${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\.\\\.\\\.|\\\*/g, "[^/]+")}$`)
export const api = async (req: Request, path: string): Promise<Response> => {
  const cur = ctx.cur
  const { method } = req
  const { body, blobs } = await readBody(req)
  const url = new URL(`http://x${path}`)
  const p = url.pathname
  const q = url.searchParams
  reason = req.headers.get("x-audit-log-reason")
    ? decodeURIComponent(req.headers.get("x-audit-log-reason") as string)
    : undefined
  const forced = cur?.fail.find((f) => (!f.method || f.method.toUpperCase() === method) && pattern(f.path).test(p))
  if (forced) {
    const code = forced.code ?? 50013
    return err(forced.status ?? ERRORS[code]?.[0] ?? 400, code, forced.message)
  }
  if (/^\/applications\/\d+\/role-connections\/metadata$/.test(p)) return delegated(method, p, body)
  const match = ROUTES.find(([methods, re]) => methods.includes(method) && re.test(p))
  if (match) {
    const [, re, fn, unknown] = match
    const out =
      fn(p.match(re) as unknown as string[], body, q, blobs) ?? (method === "GET" ? undefined : mutate(method, p, body))
    if (out instanceof Response) return out
    if (out === undefined) return fail(unknown ?? 0)
    return out === null ? NO() : Response.json(out)
  }
  const looked = ROUTES.find(([methods, re]) => methods.includes("GET") && re.test(p))
  if (method === "GET") {
    cur?.unknown.push(`${method} ${p}`)
    return Response.json({ message: "Unknown route", code: 0 }, { status: 404 })
  }
  if (method === "DELETE" || method === "PUT") return NO()
  if (method === "PATCH" && looked) {
    const found = looked[2](p.match(looked[1]) as unknown as string[], undefined, q, [])
    if (found === undefined) return fail(looked[3] ?? 0)
    if (found && typeof found === "object" && !(found instanceof Response)) return Response.json({ ...found, ...body })
  }
  cur?.unknown.push(`${method} ${p}`)
  return Response.json({ id: nextId(), guild_id: GID, ...(body && typeof body === "object" ? body : {}) })
}
export { idAt, storedMessage }
