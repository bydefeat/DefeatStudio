import { createHash } from "node:crypto"
import { iso, NOW, now } from "./env"

export const S = (n: number) => String(1180000000000000000n + BigInt(n))
export const EPOCH = 1420070400000

export const WORLD = {
  guild: { id: S(0), name: "Defeat's Cool Server", icon: "a8f3c2d1e4b5a6978c0d1e2f3a4b5c6d" },
  bot: { id: S(10), name: "defeat", displayName: "Defeat" },
  author: { id: S(501), name: "alice", displayName: "Alice" },
  users: [
    { id: S(501), name: "alice", displayName: "Alice", roles: [S(202), S(203)], color: [88, 101, 242] },
    { id: S(502), name: "bob", displayName: "Bob", roles: [S(203), S(204)], color: [87, 242, 135], booster: true },
    { id: S(503), name: "charlie", displayName: "Charlie", roles: [S(203)], color: [254, 231, 92] },
    { id: S(504), name: "dana", displayName: "Dana", roles: [S(201)], color: [235, 69, 158] },
    { id: S(505), name: "erin", displayName: "Erin", roles: [] as string[], color: [237, 66, 69], guest: true },
    {
      id: S(506),
      name: "spammer42",
      displayName: null,
      roles: [] as string[],
      color: [128, 132, 142],
      guest: true,
      banned: "spam links",
    },
  ] as {
    id: string
    name: string
    displayName: string | null
    roles: string[]
    color: number[]
    guest?: boolean
    booster?: boolean
    banned?: string
  }[],
  roles: [
    { id: S(201), name: "Admin", color: "#e74c3c", permissions: "8", position: 5, icon: true },
    { id: S(205), name: "Defeat", color: "#5865f2", permissions: "8", position: 4, managed: true },
    { id: S(202), name: "Moderator", color: "#3498db", permissions: "1099780074502", position: 3 },
    { id: S(203), name: "Member", color: "#2ecc71", permissions: "0", position: 2 },
    { id: S(204), name: "Server Booster", color: "#f47fff", permissions: "0", position: 1, booster: true, emoji: "💎" },
  ] as {
    id: string
    name: string
    color: string
    permissions: string
    position: number
    managed?: boolean
    icon?: boolean
    emoji?: string
    booster?: boolean
  }[],
  channels: [
    { id: S(101), name: "general", type: 0, topic: "Say hi!", parent: S(100) },
    { id: S(102), name: "rules", type: 0, topic: "Read before posting", parent: S(100) },
    { id: S(103), name: "announcements", type: 5, topic: "News about the server", parent: S(100) },
    { id: S(104), name: "mod-logs", type: 0, topic: null, parent: S(400) },
    { id: S(105), name: "Lounge", type: 2, topic: null },
    { id: S(100), name: "Community", type: 4, topic: null },
    { id: S(400), name: "Staff", type: 4, topic: null },
    { id: S(108), name: "AFK", type: 2, topic: null },
    { id: S(550), name: "Town Hall", type: 13, topic: null },
    { id: S(600), name: "help", type: 15, topic: "Ask anything about building your bot" },
  ] as { id: string; name: string; type: number; topic: string | null; parent?: string }[],
  threads: [
    { id: S(110), name: "Bug: login fails", parent: S(101), owner: S(501) },
    { id: S(111), name: "Feature ideas", parent: S(101), owner: S(502) },
    { id: S(607), name: "How do I set a prefix?", parent: S(600), owner: S(502) },
  ],
  tags: [
    { id: S(701), name: "Solved", emoji: "✅", moderated: false },
    { id: S(702), name: "Bug", emoji: "🐛", moderated: true },
    { id: S(703), name: "Question", emoji: "❓", moderated: false },
  ],
  emojis: [
    { id: S(301), name: "pepe", animated: false },
    { id: S(302), name: "party", animated: true },
  ],
  message: { id: S(1), channel: S(101), content: "Welcome to the server!" },
  files: {
    "config.json": '{"prefix":"!"}',
    "notes.txt": "buy milk\n",
    "data/scores.json": '{"alice":120}',
    "data/warns.json": "[]",
    "renders/.keep": "",
  } as Record<string, string>,
  owner: S(504),
  voice: S(105),
  afk: S(108),
  stage: S(550),
  forum: S(600),
  invite: "abc123",
  vanity: "defeat",
  template: "hgM48av5Q69A",
  now: NOW,
}
export const W = WORLD
export const GID = W.guild.id
export const HERE = W.channels[0]?.id as string

export const snowflake = (n = 0) => String((BigInt(now() - EPOCH) << 22n) + BigInt(n))
export const idAt = (t: number) => String(BigInt(t - EPOCH) << 22n)
export const hash = (s: string) => createHash("md5").update(s).digest("hex")

export type Reply = {
  edited?: boolean
  deferred?: boolean
  modal?: any
  choices?: unknown
  premiumRequired?: boolean
  activity?: boolean
  webhook?: { name: string; avatar: string | null }
  content?: string
  embeds?: any[]
  components?: any[]
  sticker_ids?: string[]
  forwarded?: Reply
  flags?: number
  files?: { name: string; url: string; width?: number; height?: number }[]
  channel?: string
  reactions?: string[]
  poll?: unknown
}
export type Fail = { method?: string; path: string; status?: number; code?: number; message?: string }
export interface Run {
  pkg: string
  slug: string
  index: number
  replies: Reply[]
  ids: Map<string, Reply>
  dms: Set<string>
  unknown: string[]
  files: number
  inflight: number
  active: number
  cmd: string
  setup: boolean
  fail: Fail[]
  acked: Set<string>
}
export const ctx = { cur: undefined as Run | undefined, made: 0 }
export const nextId = () => snowflake(++ctx.made)

export const users = W.users.map((u) => ({
  id: u.id,
  username: u.name,
  global_name: u.displayName,
  discriminator: "0",
  avatar: hash(u.name),
  banner: u.id === W.author.id ? `a_${hash("banner")}` : null,
  accent_color: u.id === W.author.id ? 0x5865f2 : null,
  public_flags: u.id === W.author.id ? 4194304 : 0,
  ...(u.id === W.author.id
    ? {
        avatar_decoration_data: { asset: `a_${hash("decoration")}`, sku_id: S(822) },
        primary_guild: { identity_guild_id: GID, identity_enabled: true, tag: "DCS", badge: hash("badge") },
      }
    : {}),
}))
export const botUser = {
  id: W.bot.id,
  username: W.bot.name,
  global_name: W.bot.displayName,
  discriminator: "0",
  avatar: hash(W.bot.name),
  bot: true,
  public_flags: 65536,
}
export const author = users[0] as (typeof users)[number]
export const userById = (id: string) => (id === botUser.id ? botUser : users.find((u) => u.id === id))
export const userByName = (name: string) => {
  const n = name.replace(/^@/, "").toLowerCase()
  return [...users, botUser].find((x) => x.id === n || x.username === n || x.global_name?.toLowerCase() === n)
}

const channelOf = (c: (typeof W.channels)[number], i: number) => ({
  id: c.id,
  type: c.type,
  guild_id: GID,
  name: c.name,
  position: i,
  parent_id: c.parent ?? null,
  ...(c.type === 4 ? {} : { topic: c.topic }),
  nsfw: false,
  rate_limit_per_user: 0,
  permission_overwrites:
    c.id === S(104)
      ? [
          { id: GID, type: 0, allow: "0", deny: "1024" },
          { id: S(202), type: 0, allow: "1024", deny: "0" },
        ]
      : [],
  flags: 0,
  ...(c.type === 0 || c.type === 5 || c.type === 15 ? { last_message_id: c.id === HERE ? S(110) : null } : {}),
  ...(c.id === HERE ? { last_pin_timestamp: iso(Date.UTC(2024, 0, 15, 12, 5)) } : {}),
  ...(c.type === 2 || c.type === 13 ? { bitrate: 64000, user_limit: 0, rtc_region: null } : {}),
  ...(c.type === 15
    ? {
        flags: 16,
        available_tags: W.tags.map((t) => ({
          id: t.id,
          name: t.name,
          moderated: t.moderated,
          emoji_id: null,
          emoji_name: t.emoji,
        })),
        default_reaction_emoji: { emoji_id: null, emoji_name: "👍" },
        default_sort_order: 0,
        default_forum_layout: 1,
        default_thread_rate_limit_per_user: 10,
        default_auto_archive_duration: 1440,
      }
    : {}),
})
const threadOf = (t: (typeof W.threads)[number], i: number) => ({
  id: t.id,
  type: 11,
  guild_id: GID,
  parent_id: t.parent,
  owner_id: t.owner,
  name: t.name,
  last_message_id: null,
  message_count: [3, 12, 2][i],
  total_message_sent: [3, 12, 2][i],
  member_count: 2,
  rate_limit_per_user: t.parent === W.forum ? 10 : 0,
  flags: 0,
  applied_tags: t.parent === W.forum ? [S(703)] : [],
  thread_metadata: {
    archived: false,
    auto_archive_duration: 1440,
    archive_timestamp: iso(W.now - (i + 1) * 3600000),
    locked: false,
    create_timestamp: iso(W.now - (i + 2) * 86400000),
  },
})
const roleOf = (r: (typeof W.roles)[number]) => {
  const color = Number.parseInt(r.color.slice(1), 16)
  return {
    id: r.id,
    name: r.name,
    color,
    colors: { primary_color: color, secondary_color: null, tertiary_color: null },
    hoist: r.position > 1,
    position: r.position,
    permissions: r.permissions,
    managed: !!r.managed,
    mentionable: true,
    icon: r.icon ? hash(`role-${r.name}`) : null,
    unicode_emoji: r.emoji ?? null,
    flags: 0,
    ...(r.managed ? { tags: { bot_id: botUser.id } } : r.booster ? { tags: { premium_subscriber: null } } : {}),
  }
}
const memberOf = (id: string): any => {
  if (id === botUser.id)
    return {
      user: botUser,
      nick: null,
      roles: [S(205)],
      joined_at: iso(Date.UTC(2024, 0, 15)),
      deaf: false,
      mute: false,
      flags: 0,
    }
  const u = W.users.find((x) => x.id === id) as (typeof W.users)[number]
  return {
    user: userById(id),
    nick: null,
    avatar: null,
    roles: [...u.roles],
    joined_at: iso(Date.UTC(2024, 2, 1 + W.users.indexOf(u))),
    premium_since: u.booster ? iso(Date.UTC(2024, 5, 1)) : null,
    deaf: false,
    mute: false,
    flags: 0,
    pending: false,
    communication_disabled_until: null,
  }
}
const audit = (t: number, action_type: number, user_id: string, target_id: string, reason?: string) => ({
  id: idAt(t),
  action_type,
  user_id,
  target_id,
  changes: [],
  ...(reason ? { reason } : {}),
})
export const team = {
  id: S(891),
  icon: hash("team"),
  name: "Defeat Devs",
  owner_user_id: S(501),
  members: [
    [S(501), "admin", 2],
    [S(502), "developer", 2],
    [S(503), "read_only", 1],
  ].map(([id, role, membership_state]) => {
    const u = userById(id as string)
    return {
      membership_state,
      team_id: S(891),
      permissions: ["*"],
      role,
      user: { id: u?.id, username: u?.username, global_name: u?.global_name, discriminator: "0", avatar: u?.avatar },
    }
  }),
}
const message = (
  id: string,
  channel: string,
  user: string,
  content: string,
  at: number,
  extra: Record<string, unknown> = {},
) => ({
  id,
  channel_id: channel,
  guild_id: GID,
  author: userById(user),
  content,
  timestamp: iso(at),
  edited_timestamp: null,
  tts: false,
  mention_everyone: false,
  mentions: [],
  mention_roles: [],
  attachments: [],
  embeds: [],
  reactions: [],
  components: [],
  pinned: false,
  type: 0,
  flags: 0,
  ...extra,
})

export const storedMessage = () => ({
  id: W.message.id,
  channel_id: W.message.channel,
  guild_id: GID,
  author: botUser,
  content: W.message.content,
  timestamp: iso(Date.UTC(2024, 0, 15, 12)),
  edited_timestamp: iso(Date.UTC(2024, 0, 16, 9)),
  tts: false,
  mention_everyone: false,
  mentions: [],
  mention_roles: [],
  attachments: [
    {
      id: S(611),
      filename: "rules.png",
      size: 48213,
      url: `https://cdn.discordapp.com/attachments/${W.message.channel}/${S(611)}/rules.png`,
      proxy_url: "",
      width: 800,
      height: 400,
      content_type: "image/png",
    },
  ],
  embeds: [
    {
      type: "rich",
      title: "Rules",
      color: 0x5865f2,
      fields: [
        { name: "1", value: "No spam" },
        { name: "2", value: "Be kind" },
      ],
    },
  ],
  reactions: [
    {
      emoji: { id: null, name: "👍" },
      count: 3,
      count_details: { normal: 2, burst: 1 },
      me: false,
      me_burst: false,
      burst_colors: [],
    },
    {
      emoji: { id: W.emojis[0]?.id, name: W.emojis[0]?.name, animated: false },
      count: 1,
      count_details: { normal: 1, burst: 0 },
      me: true,
      me_burst: false,
      burst_colors: [],
    },
  ],
  sticker_items: [{ id: S(401), name: "wave", format_type: 1 }],
  poll: {
    question: { text: "Pizza or burgers?" },
    answers: [
      { answer_id: 1, poll_media: { text: "Pizza", emoji: { id: null, name: "🍕" } } },
      { answer_id: 2, poll_media: { text: "Burger", emoji: { id: null, name: "🍔" } } },
    ],
    expiry: iso(W.now + 86400000),
    allow_multiselect: false,
    layout_type: 1,
    results: {
      is_finalized: false,
      answer_counts: [
        { id: 1, count: 6, me_voted: false },
        { id: 2, count: 2, me_voted: true },
      ],
    },
  },
  components: [
    {
      type: 1,
      components: [
        { type: 2, style: 3, label: "Accept", custom_id: "rules_accept" },
        { type: 2, style: 4, label: "Decline", custom_id: "rules_decline" },
      ],
    },
  ],
  pinned: true,
  type: 0,
  flags: 0,
})

export const sound = {
  sound_id: S(841),
  name: "airhorn",
  volume: 0.8,
  emoji_id: null,
  emoji_name: "📯",
  guild_id: GID,
  available: true,
  user: author,
}
export const stage = {
  id: S(851),
  guild_id: GID,
  channel_id: W.stage,
  topic: "Weekly Q&A",
  privacy_level: 2,
  discoverable_disabled: false,
  guild_scheduled_event_id: null,
}
export const event = {
  id: S(801),
  guild_id: GID,
  channel_id: W.voice,
  creator_id: author.id,
  name: "Movie night",
  description: "Watching a film together",
  scheduled_start_time: iso(W.now + 3 * 86400000),
  scheduled_end_time: null,
  privacy_level: 2,
  status: 1,
  entity_type: 2,
  entity_id: null,
  entity_metadata: null,
  user_count: 12,
}
export const rule = {
  id: S(811),
  guild_id: GID,
  name: "No invites",
  creator_id: author.id,
  event_type: 1,
  trigger_type: 1,
  trigger_metadata: { keyword_filter: ["discord.gg/*"], regex_patterns: [], allow_list: [] },
  actions: [{ type: 1, metadata: {} }],
  enabled: true,
  exempt_roles: [S(202)],
  exempt_channels: [],
}
export const entitlement = {
  id: S(821),
  sku_id: S(822),
  application_id: botUser.id,
  user_id: author.id,
  guild_id: GID,
  type: 8,
  deleted: false,
  consumed: false,
  starts_at: iso(W.now),
  ends_at: iso(W.now + 30 * 86400000),
}
export const subscription = {
  id: S(831),
  user_id: author.id,
  sku_ids: [S(822)],
  entitlement_ids: [S(821)],
  renewal_sku_ids: null,
  current_period_start: iso(W.now),
  current_period_end: iso(W.now + 30 * 86400000),
  status: 0,
  canceled_at: null,
}
export const invite = {
  code: W.invite,
  channel_id: HERE,
  guild_id: GID,
  inviter: author,
  max_uses: 5,
  max_age: 3600,
  temporary: false,
  uses: 0,
  created_at: iso(W.now),
  expires_at: iso(W.now + 3600000),
  type: 0,
}
export const webhook = {
  id: S(881),
  type: 1,
  guild_id: GID,
  channel_id: W.channels[2]?.id as string,
  name: "News Bot",
  avatar: null as string | null,
  token: "abcDEF123",
  application_id: null,
  user: author,
}
export const standardSticker = {
  id: S(410),
  pack_id: S(411),
  name: "Wumpus Hello",
  description: "Wumpus waves hello",
  tags: "wave",
  type: 1,
  format_type: 3,
  sort_value: 0,
}
export const stickerPack = {
  id: S(411),
  stickers: [standardSticker],
  name: "Wumpus Beyond",
  sku_id: S(412),
  cover_sticker_id: S(410),
  description: "Say hello to Wumpus!",
  banner_asset_id: S(413),
}
export const skus = [
  { id: S(822), type: 5, application_id: botUser.id, name: "Defeat Premium", slug: "defeat-premium", flags: 128 },
  { id: S(823), type: 3, application_id: botUser.id, name: "Gem", slug: "gem", flags: 4 },
]

const fresh = () => {
  const roles = [
    {
      id: GID,
      name: "@everyone",
      color: 0,
      colors: { primary_color: 0, secondary_color: null, tertiary_color: null },
      hoist: false,
      position: 0,
      permissions: "1071698660929",
      managed: false,
      mentionable: false,
      icon: null,
      unicode_emoji: null,
      flags: 0,
    },
    ...W.roles.map(roleOf),
  ] as any[]
  const members = [...W.users.filter((u) => !u.guest).map((u) => memberOf(u.id)), memberOf(botUser.id)]
  const threads = W.threads.map(threadOf) as any[]
  const messages = new Map<string, any>([
    [W.message.id, storedMessage()],
    [
      S(110),
      message(S(110), HERE, S(501), "Login fails with error 500 since this morning", Date.UTC(2024, 0, 16, 8), {
        flags: 32,
        thread: threads[0],
      }),
    ],
    [
      S(607),
      message(
        S(607),
        S(607),
        S(502),
        "I want my bot to answer to ? instead of !. Where do I change that?",
        W.now - 3 * 86400000,
      ),
    ],
  ])
  return {
    guild: {
      id: GID,
      name: W.guild.name,
      icon: W.guild.icon,
      splash: null,
      banner: null,
      description: "A place to build bots.",
      owner_id: W.owner,
      afk_channel_id: W.afk,
      afk_timeout: 300,
      system_channel_id: HERE,
      rules_channel_id: S(102),
      public_updates_channel_id: S(104),
      safety_alerts_channel_id: null,
      verification_level: 1,
      default_message_notifications: 1,
      explicit_content_filter: 2,
      mfa_level: 0,
      nsfw_level: 0,
      premium_tier: 1,
      premium_subscription_count: 2,
      premium_progress_bar_enabled: true,
      preferred_locale: "en-US",
      vanity_url_code: W.vanity,
      features: ["COMMUNITY", "NEWS", "VANITY_URL"],
      max_members: 500000,
      max_video_channel_users: 25,
      max_stage_video_channel_users: 50,
      system_channel_flags: 0,
    } as Record<string, any>,
    vanityUses: 42,
    roles,
    members,
    channels: W.channels.map(channelOf) as any[],
    threads,
    threadMembers: new Map<string, any[]>(
      threads.map((t) => [
        t.id,
        [...new Set([t.owner_id, t.id === S(110) ? S(502) : S(501)])].map((user_id) => ({
          id: t.id,
          user_id,
          join_timestamp: t.thread_metadata.create_timestamp,
          flags: 0,
        })),
      ]),
    ),
    messages,
    pins: new Map<string, { id: string; at: string }[]>([
      [HERE, [{ id: W.message.id, at: iso(Date.UTC(2024, 0, 15, 12, 5)) }]],
    ]),
    emojis: W.emojis.map((e) => ({
      id: e.id,
      name: e.name,
      animated: e.animated,
      roles: [],
      require_colons: true,
      managed: false,
      available: true,
    })) as any[],
    stickers: [
      {
        id: S(401),
        name: "wave",
        description: "Hello!",
        tags: "👋",
        type: 2,
        format_type: 1,
        available: true,
        guild_id: GID,
      },
    ] as any[],
    uploader: new Map<string, string>([
      [S(301), S(501)],
      [S(302), S(502)],
      [S(401), S(501)],
    ]),
    appEmojis: [
      {
        id: S(311),
        name: "defeat_logo",
        animated: false,
        roles: [],
        require_colons: true,
        managed: false,
        available: true,
        user: author,
      },
    ] as any[],
    sounds: [{ ...sound }] as any[],
    events: [{ ...event }] as any[],
    rules: [structuredClone(rule)] as any[],
    stages: [{ ...stage }] as any[],
    bans: W.users.filter((u) => u.banned).map((u) => ({ user: userById(u.id), reason: u.banned })) as any[],
    invites: [
      { ...invite, uses: 3, max_uses: 0, max_age: 0, created_at: iso(W.now - 7 * 86400000), expires_at: null },
    ] as any[],
    templates: [
      {
        code: W.template,
        name: "Starter layout",
        description: "Channels and roles for a new community",
        usage_count: 7,
        creator_id: author.id,
        creator: author,
        created_at: iso(Date.UTC(2024, 4, 1)),
        updated_at: iso(Date.UTC(2024, 4, 2)),
        source_guild_id: GID,
        is_dirty: null,
      },
    ] as any[],
    webhooks: [{ ...webhook }] as any[],
    entitlements: [
      { ...entitlement },
      {
        id: S(824),
        sku_id: S(823),
        application_id: botUser.id,
        user_id: author.id,
        guild_id: null,
        type: 1,
        deleted: false,
        consumed: false,
        starts_at: null,
        ends_at: null,
      },
    ] as any[],
    audit: [
      audit(W.now - 2 * 86400000, 22, W.owner, S(506), "spam links"),
      audit(W.now - 3 * 86400000, 20, S(501), S(506), "posting scam links"),
      audit(W.now - 9 * 86400000, 20, S(501), S(505), "alt account"),
    ] as any[],
    app: {
      id: botUser.id,
      name: W.bot.displayName,
      icon: botUser.avatar,
      description: "A friendly moderation bot.",
      bot: botUser,
      owner: {
        id: team.id,
        username: `team${team.id}`,
        global_name: null,
        discriminator: "0000",
        avatar: null,
        flags: 1024,
      },
      team,
      flags: 0,
      tags: ["moderation", "utility"],
      custom_install_url: "https://defeat.dev/invite",
      approximate_guild_count: 1,
      approximate_user_install_count: 120,
      approximate_user_authorization_count: 135,
      event_webhooks_url: "https://defeat.dev/hooks",
      event_webhooks_status: 2,
      event_webhooks_types: ["APPLICATION_AUTHORIZED", "ENTITLEMENT_CREATE"],
      verify_key: "0".repeat(64),
      bot_public: true,
      bot_require_code_grant: false,
    } as Record<string, any>,
  }
}
export let db = fresh()
export const resetWorld = () => {
  db = fresh()
  ctx.made = 0
}

export const member = (id: string): any => db.members.find((m) => m.user.id === id)
export const guildView = () => ({ ...db.guild, roles: db.roles, emojis: db.emojis, stickers: db.stickers })
export const presence = {
  user: { id: author.id },
  guild_id: GID,
  status: "online",
  activities: [],
  client_status: { desktop: "online" },
}
export const voiceState = (user: string, channel: string | null = W.voice) => ({
  guild_id: GID,
  channel_id: channel,
  user_id: user,
  member: member(user),
  session_id: `vs-${user}`,
  deaf: false,
  mute: false,
  self_deaf: false,
  self_mute: false,
  self_video: false,
  suppress: false,
  request_to_speak_timestamp: null,
})
export const guildCreate = () => ({
  ...guildView(),
  joined_at: iso(Date.UTC(2024, 0, 15)),
  large: false,
  unavailable: false,
  member_count: db.members.length,
  members: db.members,
  channels: db.channels.map(({ guild_id, ...c }) => c),
  threads: db.threads.filter((t) => !t.thread_metadata.archived),
  presences: [presence],
  voice_states: [voiceState(author.id)].map(({ guild_id, member, ...v }) => v),
  stage_instances: db.stages,
  guild_scheduled_events: db.events,
  soundboard_sounds: db.sounds,
})
export const channelById = (id: string) => db.channels.find((c) => c.id === id) ?? db.threads.find((t) => t.id === id)

export const mention = (text: string) => {
  const mentions: unknown[] = []
  const mentionRoles: string[] = []
  const content = text
    .replace(/@([\w.]+)/g, (all, name: string) => {
      const n = name.toLowerCase()
      const u = [...users, botUser].find((x) => x.username === n || x.global_name?.toLowerCase() === n)
      if (u) {
        mentions.push({ ...u, member: member(u.id) })
        return `<@${u.id}>`
      }
      const r = W.roles.find((x) => x.name.toLowerCase() === n)
      if (r) mentionRoles.push(r.id)
      return r ? `<@&${r.id}>` : all
    })
    .replace(/#([\w-]+)/g, (all, name: string) => {
      const c = W.channels.find((x) => x.name.toLowerCase() === name.toLowerCase())
      return c ? `<#${c.id}>` : all
    })
  return { content, mentions, mention_roles: mentionRoles, mention_everyone: /@(everyone|here)/.test(text) }
}
export const messageCreate = (text: string, id = snowflake(), files = 0, who = author.id) => ({
  id,
  channel_id: HERE,
  guild_id: GID,
  author: userById(who),
  member: { ...member(who), user: undefined },
  timestamp: iso(now()),
  edited_timestamp: null,
  tts: false,
  pinned: false,
  type: 0,
  flags: 0,
  attachments: Array.from({ length: files }, (_, i) => ({
    id: S(620 + i),
    filename: `image${i + 1}.png`,
    size: 20480,
    url: `https://cdn.discordapp.com/attachments/${HERE}/${S(620 + i)}/image${i + 1}.png`,
    proxy_url: "",
    width: 128,
    height: 128,
    content_type: "image/png",
  })),
  embeds: [],
  components: [],
  reactions: [],
  ...mention(text),
})

const thread = () => db.threads[0]
const edited = () => ({ ...messageCreate("hello wrold", S(601)), content: "hello world", edited_timestamp: iso(W.now) })
const reaction = (emoji = { id: null as string | null, name: "✅" }) => ({
  user_id: author.id,
  channel_id: HERE,
  message_id: W.message.id,
  guild_id: GID,
  member: member(author.id),
  emoji,
  burst: false,
  type: 0,
  message_author_id: botUser.id,
})
const roleById = (id: string) => db.roles.find((r) => r.id === id)
const steps = (...s: [string, unknown][]) => s
export const EVENTS: Record<string, () => [string, unknown][]> = {
  shardResume: () => steps(["RESUMED", {}]),
  guildCreate: () =>
    steps([
      "GUILD_CREATE",
      {
        ...guildCreate(),
        id: "1190000000000000000",
        name: "Bot Testing",
        member_count: 10,
        members: [member(botUser.id)],
        channels: [],
        threads: [],
        voice_states: [],
        presences: [],
        stage_instances: [],
        guild_scheduled_events: [],
      },
    ]),
  guildUpdate: () => steps(["GUILD_UPDATE", { ...guildView(), name: "Defeat HQ" }]),
  guildDelete: () => steps(["GUILD_DELETE", { id: GID }]),
  guildAvailable: () => steps(["GUILD_DELETE", { id: GID, unavailable: true }], ["GUILD_CREATE", guildCreate()]),
  guildUnavailable: () => steps(["GUILD_DELETE", { id: GID, unavailable: true }]),
  guildAuditLogEntryCreate: () =>
    steps([
      "GUILD_AUDIT_LOG_ENTRY_CREATE",
      {
        guild_id: GID,
        id: S(861),
        action_type: 20,
        user_id: W.owner,
        target_id: S(503),
        reason: "spam",
        changes: [],
        options: null,
      },
    ]),
  guildBanAdd: () => steps(["GUILD_BAN_ADD", { guild_id: GID, user: users[2] }]),
  guildBanRemove: () => steps(["GUILD_BAN_REMOVE", { guild_id: GID, user: users[2] }]),
  guildEmojisUpdate: () =>
    steps([
      "GUILD_EMOJIS_UPDATE",
      { guild_id: GID, emojis: [...db.emojis, { ...db.emojis[0], id: S(303), name: "kek" }] },
    ]),
  emojiCreate: () =>
    steps([
      "GUILD_EMOJIS_UPDATE",
      { guild_id: GID, emojis: [...db.emojis, { ...db.emojis[0], id: S(303), name: "kek" }] },
    ]),
  emojiUpdate: () =>
    steps(["GUILD_EMOJIS_UPDATE", { guild_id: GID, emojis: [{ ...db.emojis[0], name: "pepe_happy" }, db.emojis[1]] }]),
  emojiDelete: () => steps(["GUILD_EMOJIS_UPDATE", { guild_id: GID, emojis: [db.emojis[1]] }]),
  guildStickersUpdate: () =>
    steps(["GUILD_STICKERS_UPDATE", { guild_id: GID, stickers: [{ ...db.stickers[0], name: "wave_hi" }] }]),
  stickerCreate: () =>
    steps([
      "GUILD_STICKERS_UPDATE",
      { guild_id: GID, stickers: [...db.stickers, { ...db.stickers[0], id: S(402), name: "dance" }] },
    ]),
  stickerUpdate: () =>
    steps(["GUILD_STICKERS_UPDATE", { guild_id: GID, stickers: [{ ...db.stickers[0], name: "wave_hi" }] }]),
  stickerDelete: () => steps(["GUILD_STICKERS_UPDATE", { guild_id: GID, stickers: [] }]),
  guildSoundboardSoundCreate: () => steps(["GUILD_SOUNDBOARD_SOUND_CREATE", sound]),
  guildSoundboardSoundUpdate: () =>
    steps(["GUILD_SOUNDBOARD_SOUND_UPDATE", { ...sound, name: "airhorn2", volume: 0.5 }]),
  guildSoundboardSoundDelete: () =>
    steps(["GUILD_SOUNDBOARD_SOUND_DELETE", { sound_id: sound.sound_id, guild_id: GID }]),
  guildIntegrationsUpdate: () => steps(["GUILD_INTEGRATIONS_UPDATE", { guild_id: GID }]),
  guildMemberAdd: () =>
    steps([
      "GUILD_MEMBER_ADD",
      {
        guild_id: GID,
        user: users[4],
        nick: null,
        avatar: null,
        roles: [],
        joined_at: iso(W.now),
        premium_since: null,
        deaf: false,
        mute: false,
        flags: 0,
        pending: false,
      },
    ]),
  guildMemberRemove: () => steps(["GUILD_MEMBER_REMOVE", { guild_id: GID, user: users[2] }]),
  guildMemberUpdate: () =>
    steps(["GUILD_MEMBER_UPDATE", { ...member(S(503)), guild_id: GID, nick: "Chuck", roles: [S(203), S(204)] }]),
  guildMemberAvailable: () =>
    steps([
      "GUILD_MEMBER_UPDATE",
      { guild_id: GID, user: users[4], nick: null, roles: [S(203)], joined_at: iso(W.now), flags: 0 },
    ]),
  roleCreate: () =>
    steps([
      "GUILD_ROLE_CREATE",
      {
        guild_id: GID,
        role: {
          ...roleById(S(203)),
          id: S(206),
          name: "VIP",
          color: 0xffd700,
          colors: { primary_color: 0xffd700, secondary_color: null, tertiary_color: null },
          position: 1,
        },
      },
    ]),
  roleUpdate: () =>
    steps([
      "GUILD_ROLE_UPDATE",
      {
        guild_id: GID,
        role: {
          ...roleById(S(203)),
          name: "Members",
          color: 0x1abc9c,
          colors: { primary_color: 0x1abc9c, secondary_color: null, tertiary_color: null },
        },
      },
    ]),
  roleDelete: () => steps(["GUILD_ROLE_DELETE", { guild_id: GID, role_id: S(204) }]),
  guildScheduledEventCreate: () => steps(["GUILD_SCHEDULED_EVENT_CREATE", event]),
  guildScheduledEventUpdate: () => steps(["GUILD_SCHEDULED_EVENT_UPDATE", { ...event, status: 2 }]),
  guildScheduledEventDelete: () => steps(["GUILD_SCHEDULED_EVENT_DELETE", { ...event, status: 4 }]),
  guildScheduledEventUserAdd: () =>
    steps([
      "GUILD_SCHEDULED_EVENT_USER_ADD",
      { guild_scheduled_event_id: event.id, user_id: author.id, guild_id: GID },
    ]),
  guildScheduledEventUserRemove: () =>
    steps([
      "GUILD_SCHEDULED_EVENT_USER_REMOVE",
      { guild_scheduled_event_id: event.id, user_id: author.id, guild_id: GID },
    ]),
  channelCreate: () => steps(["CHANNEL_CREATE", { ...channelById(S(103)), id: S(106), name: "events" }]),
  channelUpdate: () => steps(["CHANNEL_UPDATE", { ...channelById(HERE), name: "chat", rate_limit_per_user: 10 }]),
  channelDelete: () => steps(["CHANNEL_DELETE", channelById(S(104))]),
  channelPinsUpdate: () =>
    steps(["CHANNEL_PINS_UPDATE", { guild_id: GID, channel_id: HERE, last_pin_timestamp: iso(W.now) }]),
  threadCreate: () => steps(["THREAD_CREATE", { ...thread(), newly_created: true }]),
  threadUpdate: () =>
    steps(
      ["THREAD_CREATE", thread()],
      ["THREAD_UPDATE", { ...thread(), thread_metadata: { ...thread().thread_metadata, archived: true } }],
    ),
  threadDelete: () =>
    steps(
      ["THREAD_CREATE", thread()],
      ["THREAD_DELETE", { id: thread().id, guild_id: GID, parent_id: HERE, type: 11 }],
    ),
  threadListSync: () =>
    steps([
      "THREAD_LIST_SYNC",
      { guild_id: GID, channel_ids: [HERE], threads: db.threads.filter((t) => t.parent_id === HERE), members: [] },
    ]),
  threadMemberUpdate: () =>
    steps([
      "THREAD_MEMBER_UPDATE",
      { id: thread().id, user_id: botUser.id, guild_id: GID, join_timestamp: iso(W.now), flags: 0 },
    ]),
  threadMembersUpdate: () =>
    steps([
      "THREAD_MEMBERS_UPDATE",
      {
        id: thread().id,
        guild_id: GID,
        member_count: 3,
        added_members: [
          { id: thread().id, user_id: S(503), join_timestamp: iso(W.now), flags: 0, member: member(S(503)) },
        ],
      },
    ]),
  integrationCreate: () =>
    steps([
      "INTEGRATION_CREATE",
      {
        id: S(871),
        guild_id: GID,
        name: "YouTube",
        type: "youtube",
        enabled: true,
        account: { id: "UC123", name: "Defeat" },
      },
    ]),
  integrationUpdate: () =>
    steps([
      "INTEGRATION_UPDATE",
      {
        id: S(871),
        guild_id: GID,
        name: "YouTube",
        type: "youtube",
        enabled: false,
        account: { id: "UC123", name: "Defeat" },
      },
    ]),
  integrationDelete: () => steps(["INTEGRATION_DELETE", { id: S(871), guild_id: GID, application_id: null }]),
  inviteCreate: () => steps(["INVITE_CREATE", { ...invite, code: "dcs2026" }]),
  inviteDelete: () => steps(["INVITE_DELETE", { code: invite.code, channel_id: HERE, guild_id: GID }]),
  messageUpdate: () => steps(["MESSAGE_CREATE", messageCreate("hello wrold", S(601))], ["MESSAGE_UPDATE", edited()]),
  messageDelete: () =>
    steps(
      ["MESSAGE_CREATE", { ...edited(), edited_timestamp: null }],
      ["MESSAGE_DELETE", { id: S(601), channel_id: HERE, guild_id: GID }],
    ),
  messageDeleteBulk: () =>
    steps(["MESSAGE_DELETE_BULK", { ids: [S(602), S(603), S(604)], channel_id: HERE, guild_id: GID }]),
  messageReactionAdd: () => steps(["MESSAGE_REACTION_ADD", reaction()]),
  messageReactionRemove: () => steps(["MESSAGE_REACTION_REMOVE", { ...reaction(), member: undefined }]),
  messageReactionRemoveAll: () =>
    steps(["MESSAGE_REACTION_REMOVE_ALL", { channel_id: HERE, message_id: W.message.id, guild_id: GID }]),
  messageReactionRemoveEmoji: () =>
    steps([
      "MESSAGE_REACTION_REMOVE_EMOJI",
      { channel_id: HERE, message_id: W.message.id, guild_id: GID, emoji: { id: null, name: "✅" } },
    ]),
  messagePollVoteAdd: () =>
    steps([
      "MESSAGE_POLL_VOTE_ADD",
      { user_id: author.id, channel_id: HERE, message_id: W.message.id, guild_id: GID, answer_id: 2 },
    ]),
  messagePollVoteRemove: () =>
    steps([
      "MESSAGE_POLL_VOTE_REMOVE",
      { user_id: author.id, channel_id: HERE, message_id: W.message.id, guild_id: GID, answer_id: 2 },
    ]),
  presenceUpdate: () =>
    steps(["PRESENCE_UPDATE", { ...presence, status: "dnd", client_status: { desktop: "dnd", mobile: "dnd" } }]),
  typingStart: () =>
    steps([
      "TYPING_START",
      {
        channel_id: HERE,
        guild_id: GID,
        user_id: author.id,
        timestamp: Math.floor(W.now / 1000),
        member: member(author.id),
      },
    ]),
  userUpdate: () => steps(["USER_UPDATE", { ...botUser, username: "defeat-bot" }]),
  voiceStateUpdate: () => steps(["VOICE_STATE_UPDATE", { ...voiceState(S(502)), self_mute: true }]),
  voiceServerUpdate: () =>
    steps(["VOICE_SERVER_UPDATE", { token: "vt", guild_id: GID, endpoint: "c-sin05.discord.media:443" }]),
  voiceChannelEffectSend: () =>
    steps([
      "VOICE_CHANNEL_EFFECT_SEND",
      {
        channel_id: W.voice,
        guild_id: GID,
        user_id: author.id,
        emoji: { id: null, name: "🎉" },
        animation_type: 0,
        animation_id: 1,
      },
    ]),
  webhooksUpdate: () => steps(["WEBHOOKS_UPDATE", { guild_id: GID, channel_id: HERE }]),
  stageInstanceCreate: () => steps(["STAGE_INSTANCE_CREATE", stage]),
  stageInstanceUpdate: () => steps(["STAGE_INSTANCE_UPDATE", { ...stage, topic: "Weekly Q&A: voice bots" }]),
  stageInstanceDelete: () => steps(["STAGE_INSTANCE_DELETE", stage]),
  autoModerationRuleCreate: () => steps(["AUTO_MODERATION_RULE_CREATE", rule]),
  autoModerationRuleUpdate: () => steps(["AUTO_MODERATION_RULE_UPDATE", { ...rule, enabled: false }]),
  autoModerationRuleDelete: () => steps(["AUTO_MODERATION_RULE_DELETE", rule]),
  autoModerationActionExecution: () =>
    steps([
      "AUTO_MODERATION_ACTION_EXECUTION",
      {
        guild_id: GID,
        action: { type: 1, metadata: { custom_message: "Invites are not allowed here." } },
        rule_id: rule.id,
        rule_trigger_type: 1,
        user_id: S(503),
        channel_id: HERE,
        message_id: S(605),
        alert_system_message_id: null,
        content: "join discord.gg/xyz",
        matched_keyword: "discord.gg/*",
        matched_content: "discord.gg/xyz",
      },
    ]),
  entitlementCreate: () => steps(["ENTITLEMENT_CREATE", entitlement]),
  entitlementUpdate: () => steps(["ENTITLEMENT_UPDATE", entitlement]),
  entitlementDelete: () => steps(["ENTITLEMENT_DELETE", { ...entitlement, deleted: true }]),
  subscriptionCreate: () => steps(["SUBSCRIPTION_CREATE", subscription]),
  subscriptionUpdate: () => steps(["SUBSCRIPTION_UPDATE", subscription]),
  subscriptionDelete: () => steps(["SUBSCRIPTION_DELETE", { ...subscription, status: 2, canceled_at: iso(W.now) }]),
}
export const automodVariant = (input: string) => {
  if (/alert/i.test(input))
    return { action: { type: 2, metadata: { channel_id: S(104) } }, alert_system_message_id: idAt(W.now) }
  const m = input.match(/times? out[^\d]*(\d+)\s*(minute|hour|second)/i)
  if (m) {
    const seconds = Number(m[1]) * ({ minute: 60, hour: 3600, second: 1 }[(m[2] as string).toLowerCase()] ?? 60)
    return { action: { type: 3, metadata: { duration_seconds: seconds } } }
  }
  return {}
}

export const upsert = (list: any[], item: any, key = "id") => {
  const i = list.findIndex((x) => x[key] === item[key])
  if (i < 0) list.push(item)
  else list[i] = item
}
const STATE: Record<string, (d: any) => void> = {
  GUILD_UPDATE: (d) =>
    Object.assign(
      db.guild,
      Object.fromEntries(Object.entries(d).filter(([k]) => !["roles", "emojis", "stickers"].includes(k))),
    ),
  GUILD_ROLE_CREATE: (d) => db.roles.push(d.role),
  GUILD_ROLE_UPDATE: (d) => upsert(db.roles, d.role),
  GUILD_ROLE_DELETE: (d) => {
    db.roles = db.roles.filter((r) => r.id !== d.role_id)
    for (const m of db.members) m.roles = m.roles.filter((r: string) => r !== d.role_id)
  },
  GUILD_MEMBER_ADD: (d) => {
    if (member(d.user.id)) return
    const { guild_id, ...m } = d
    db.members.push(m)
    if (!d.user.bot && db.invites[0]) db.invites[0].uses++
  },
  GUILD_MEMBER_UPDATE: (d) => {
    const m = member(d.user.id)
    const { guild_id, ...rest } = d
    if (m) Object.assign(m, rest)
  },
  GUILD_MEMBER_REMOVE: (d) => {
    db.members = db.members.filter((m) => m.user.id !== d.user.id)
  },
  GUILD_BAN_ADD: (d) => db.bans.push({ user: d.user, reason: d.reason ?? null }),
  GUILD_BAN_REMOVE: (d) => {
    db.bans = db.bans.filter((b) => b.user.id !== d.user.id)
  },
  GUILD_EMOJIS_UPDATE: (d) => {
    db.emojis = d.emojis
  },
  GUILD_STICKERS_UPDATE: (d) => {
    db.stickers = d.stickers
  },
  CHANNEL_CREATE: (d) => db.channels.push(d),
  CHANNEL_UPDATE: (d) => upsert(db.channels, d),
  CHANNEL_DELETE: (d) => {
    db.channels = db.channels.filter((c) => c.id !== d.id)
  },
  THREAD_CREATE: (d) => {
    if (!db.threads.some((t) => t.id === d.id)) db.threads.push(d)
  },
  THREAD_UPDATE: (d) => upsert(db.threads, d),
  THREAD_DELETE: (d) => {
    db.threads = db.threads.filter((t) => t.id !== d.id)
  },
  INVITE_CREATE: (d) => db.invites.push({ ...d, inviter: d.inviter ?? botUser }),
  INVITE_DELETE: (d) => {
    db.invites = db.invites.filter((i) => i.code !== d.code)
  },
  STAGE_INSTANCE_CREATE: (d) => db.stages.push(d),
  STAGE_INSTANCE_UPDATE: (d) => upsert(db.stages, d),
  STAGE_INSTANCE_DELETE: (d) => {
    db.stages = db.stages.filter((s) => s.id !== d.id)
  },
  MESSAGE_CREATE: (d) => db.messages.set(d.id, d),
  MESSAGE_UPDATE: (d) => db.messages.has(d.id) && db.messages.set(d.id, { ...db.messages.get(d.id), ...d }),
  MESSAGE_DELETE: (d) => db.messages.delete(d.id),
  MESSAGE_DELETE_BULK: (d) => {
    for (const id of d.ids) db.messages.delete(id)
  },
  GUILD_AUDIT_LOG_ENTRY_CREATE: (d) => {
    const { guild_id, ...entry } = d
    if (!db.audit.some((e) => e.id === entry.id)) db.audit.unshift(entry)
  },
}
export const applyState = (t: string, d: unknown) => {
  if (d && typeof d === "object" && (d as { guild_id?: string; id?: string }).guild_id !== "1190000000000000000")
    STATE[t]?.(structuredClone(d))
}

export const COMMANDS = [
  {
    id: S(901),
    application_id: W.bot.id,
    type: 1,
    name: "ping",
    description: "Checks latency",
    options: [],
    version: S(901),
  },
  {
    id: S(902),
    application_id: W.bot.id,
    type: 1,
    name: "help",
    description: "Shows the help menu",
    options: [{ type: 4, name: "page", description: "Page number" }],
    version: S(902),
  },
  {
    id: S(905),
    application_id: W.bot.id,
    type: 4,
    name: "launch",
    description: "Launch the activity",
    handler: 1,
    version: S(905),
  },
]
