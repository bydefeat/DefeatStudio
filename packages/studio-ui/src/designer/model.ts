import {
  type Component,
  type DesignerDoc,
  type Embed,
  type Emoji,
  findFunction,
  type MediaItem,
  type MessagePayload,
} from "@bydefeat/defeat.studio/core"
import type { FileInfo } from "../lib/api"

export const EPHEMERAL = 64
export const SILENT = 4096
export const V2 = 32768

export const AVATAR = "https://cdn.discordapp.com/embed/avatars/0.png"

export const clean = <T extends object>(o: T): T | undefined => {
  const out = Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined && v !== "" && v !== null && v !== false),
  ) as T
  return Object.keys(out).length ? out : undefined
}

export const put = <T extends object, K extends keyof T>(o: T, key: K, value: T[K] | undefined): T => {
  const next = { ...o }
  if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) delete next[key]
  else next[key] = value
  return next
}

export const num = (s: string) => (s.trim() === "" || Number.isNaN(Number(s)) ? undefined : Number(s))

export const parseEmoji = (s: string): Emoji | undefined => {
  if (!s) return undefined
  const m = /^<(a?):(\w+):(\d+)>$/.exec(s.trim())
  if (m) return { id: m[3], name: m[2], ...(m[1] ? { animated: true } : {}) }
  if (/^\d{15,}$/.test(s.trim())) return { id: s.trim() }
  return { name: s }
}

export const emojiText = (e?: Emoji) =>
  !e ? "" : e.id && e.name ? `<${e.animated ? "a" : ""}:${e.name}:${e.id}>` : (e.id ?? e.name ?? "")

export const hexColor = (n?: number | null) =>
  n === undefined || n === null ? "" : `#${n.toString(16).padStart(6, "0")}`

export const parseColor = (s: string) => {
  const h = s.trim().replace(/^#/, "")
  if (!/^[0-9a-f]{6}$/i.test(h)) return undefined
  return Number.parseInt(h, 16)
}

export const move = <T>(list: T[], from: number, to: number) => {
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item as T)
  return next
}

export const nextId = (doc: unknown, base: string) => {
  const used = new Set([...JSON.stringify(doc).matchAll(/"custom_id":"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]))
  let n = 1
  while (used.has(`${base}_${n}`)) n++
  return `${base}_${n}`
}

export const text = (content: string): Component => ({ type: 10, content })

const SELECT_PLACEHOLDER: Record<number, string> = {
  3: "Choose an option",
  5: "Choose a user",
  6: "Choose a role",
  7: "Choose a user or role",
  8: "Choose a channel",
}

export const create = (type: number, id: (base: string) => string): Component => {
  switch (type) {
    case 1:
      return { type: 1, components: [create(2, id)] }
    case 2:
      return { type: 2, style: 1, label: "Button", custom_id: id("button") }
    case 3:
      return {
        type: 3,
        custom_id: id("select"),
        placeholder: SELECT_PLACEHOLDER[3],
        options: [{ label: "Option 1", value: "option_1" }],
      }
    case 5:
    case 6:
    case 7:
    case 8:
      return { type, custom_id: id("select"), placeholder: SELECT_PLACEHOLDER[type] }
    case 4:
      return { type: 4, custom_id: id("input"), style: 1 }
    case 9:
      return { type: 9, components: [text("Section text")], accessory: { type: 11, media: { url: AVATAR } } }
    case 10:
      return text("Text")
    case 11:
      return { type: 11, media: { url: AVATAR } }
    case 12:
      return { type: 12, items: [{ media: { url: AVATAR } }] }
    case 13:
      return { type: 13, file: { url: "attachment://file.txt" } }
    case 14:
      return { type: 14, divider: true, spacing: 1 }
    case 17:
      return { type: 17, accent_color: 0x5865f2, components: [text("Text")] }
    case 19:
      return { type: 19, custom_id: id("upload") }
    case 21:
    case 22:
      return {
        type,
        custom_id: id(type === 21 ? "radio" : "checkboxes"),
        options: [{ label: "Option 1", value: "option_1" }],
      }
    case 23:
      return { type: 23, custom_id: id("checkbox") }
    case 24:
      return { type: 24, items: [{ label: "Item 1", components: [text("Text")] }] }
    case 25:
      return { type: 25, groups: [{ components: [create(26, id)] }] }
    case 26:
      return { type: 26, style: 1, label: "Action", custom_id: id("action") }
    case 28:
      return { type: 28, custom_id: id("color") }
    default:
      return { type }
  }
}

export const label = (inner: Component, name = "Label"): Component => ({ type: 18, label: name, component: inner })

const texts = (c: Component): string[] =>
  c.type === 10
    ? [c.content ?? ""]
    : c.type === 9 || c.type === 17
      ? (c.components ?? []).flatMap(texts)
      : c.type === 24
        ? ((c.items ?? []) as { components?: Component[] }[]).flatMap((i) => (i.components ?? []).flatMap(texts))
        : []

export function toV2(m: MessagePayload): MessagePayload {
  const out: Component[] = []
  if (m.content?.trim()) out.push(text(m.content))
  for (const e of m.embeds ?? []) {
    const kids: Component[] = []
    const head = [e.author?.name && `-# ${e.author.name}`, e.title && `## ${e.title}`, e.description]
      .filter(Boolean)
      .join("\n")
    if (head)
      kids.push(
        e.thumbnail?.url
          ? { type: 9, components: [text(head)], accessory: { type: 11, media: { url: e.thumbnail.url } } }
          : text(head),
      )
    for (const f of e.fields ?? []) kids.push(text(`**${f.name}**\n${f.value}`))
    if (e.image?.url) kids.push({ type: 12, items: [{ media: { url: e.image.url } }] })
    if (e.footer?.text) kids.push(text(`-# ${e.footer.text}`))
    out.push(clean({ type: 17, accent_color: e.color, components: kids.length ? kids : [text("Text")] }) as Component)
  }
  out.push(...(m.components ?? []))
  return { flags: (m.flags ?? 0) | V2, components: out.length ? out : [text("Write something")] }
}

const LOST_IN_V2: [string, (e: Embed) => unknown][] = [
  ["author icon", (e) => e.author?.icon_url],
  ["author link", (e) => e.author?.url],
  ["title link", (e) => e.url],
  ["timestamp", (e) => e.timestamp],
  ["footer icon", (e) => e.footer?.icon_url],
]

export const lostInV2 = (m: MessagePayload) => LOST_IN_V2.filter(([, has]) => m.embeds?.some(has)).map(([name]) => name)

export function toClassic(m: MessagePayload): MessagePayload {
  const content: string[] = []
  const embeds: Embed[] = []
  const rows: Component[] = []
  for (const c of m.components ?? []) {
    if (c.type === 1) rows.push(c)
    else if (c.type === 17) {
      const kids = c.components ?? []
      rows.push(...kids.filter((k) => k.type === 1))
      const thumb = kids.find((k) => k.type === 9 && k.accessory?.type === 11)?.accessory?.media?.url
      const image = (kids.find((k) => k.type === 12)?.items as MediaItem[] | undefined)?.[0]?.media.url
      const description = kids.flatMap(texts).join("\n").slice(0, 4096)
      embeds.push(
        clean({
          description: description || undefined,
          color: c.accent_color ?? undefined,
          thumbnail: thumb ? { url: thumb } : undefined,
          image: image ? { url: image } : undefined,
        }) ?? { description: "Description" },
      )
    } else content.push(...texts(c))
  }
  const flags = (m.flags ?? 0) & ~V2
  return (
    clean({
      content: content.join("\n").slice(0, 2000),
      embeds: embeds.length ? embeds.slice(0, 10) : undefined,
      components: rows.length ? rows.slice(0, 5) : undefined,
      flags: flags || undefined,
    }) ?? { content: "Write something" }
  )
}

export type Call = { start: number; end: number; text: string }

export function calls(source: string): Call[] {
  const out: Call[] = []
  const re = /\$[A-Za-z_]\w*/g
  for (let m = re.exec(source); m; m = re.exec(source)) {
    if (!findFunction(m[0])) continue
    let end = m.index + m[0].length
    if (source[end] === "[") {
      let depth = 0
      for (let j = end; j < source.length; j++) {
        if (source[j] === "\\") j++
        else if (source[j] === "[") depth++
        else if (source[j] === "]" && --depth === 0) {
          end = j + 1
          break
        }
      }
    }
    out.push({ start: m.index, end, text: source.slice(m.index, end) })
    re.lastIndex = end
  }
  return out
}

const strings = (value: unknown, out: string[] = []): string[] => {
  if (typeof value === "string") out.push(value)
  else if (Array.isArray(value)) for (const v of value) strings(v, out)
  else if (value && typeof value === "object") for (const v of Object.values(value)) strings(v, out)
  return out
}

export const usedVars = (doc: DesignerDoc) => {
  const payload = doc.kind === "modal" ? doc.modal : doc.message
  return [...new Set(strings(payload).flatMap((s) => calls(s).map((c) => c.text)))]
}

export const substitute = (source: string, vars: Record<string, string>) => {
  let out = ""
  let at = 0
  for (const c of calls(source)) {
    const value = vars[c.text]
    if (value === undefined || value === "") continue
    out += source.slice(at, c.start) + value
    at = c.end
  }
  return out + source.slice(at)
}

export const mapStrings = <T>(value: T, f: (s: string) => string): T => {
  if (typeof value === "string") return f(value) as T
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, f)) as T
  if (value && typeof value === "object")
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, f)])) as T
  return value
}

export const SAMPLES: Record<string, string> = {
  $username: "wumpus",
  $userDisplayName: "Wumpus",
  $userGlobalName: "Wumpus",
  $userTag: "wumpus",
  $authorID: "123456789012345678",
  $userAvatar: AVATAR,
  $memberAvatar: AVATAR,
  $guildName: "Defeat Lounge",
  $guildMemberCount: "1,284",
  $guildIcon: "https://cdn.discordapp.com/embed/avatars/2.png",
  $guildID: "987654321098765432",
  $channelName: "general",
  $channelID: "112233445566778899",
  $botID: "223344556677889900",
  $ping: "42",
  $mentioned: "123456789012345678",
}

export const sample = (name: string) => SAMPLES[name] ?? SAMPLES[name.replace(/\[\]$/, "")]

export const docName = (path: string) => path.replace(/^messages\//, "").replace(/\.message\.json$/, "")
export const docPath = (name: string) => `messages/${name}.message.json`
export const validName = (name: string) => /^[\w-][\w .-]{0,62}$/.test(name) && !name.endsWith(".")

export const emptyDoc = (kind: "message" | "modal", name: string): DesignerDoc =>
  kind === "modal"
    ? {
        version: 1,
        kind: "modal",
        name,
        modal: {
          custom_id: `${name.replace(/[^\w-]/g, "_")}_modal`,
          title: "Form",
          components: [label({ type: 4, custom_id: "answer", style: 1 }, "Your answer")],
        },
      }
    : { version: 1, kind: "message", name, message: { content: "Hello $username!" }, vars: { $username: "wumpus" } }

export const parseDoc = (content: string, path: string): DesignerDoc => {
  const doc = JSON.parse(content) as DesignerDoc
  if (doc?.version !== 1 || (doc.kind !== "message" && doc.kind !== "modal"))
    throw new Error("Not a Designer document (expected version 1 and kind message or modal)")
  if (doc.kind === "message" && (!doc.message || typeof doc.message !== "object")) throw new Error("message is missing")
  if (doc.kind === "modal" && !Array.isArray(doc.modal?.components)) throw new Error("modal.components is missing")
  return { ...doc, name: doc.name || docName(path) }
}

export const stringify = (doc: DesignerDoc) => `${JSON.stringify(doc, null, 2)}\n`

export type Entry = { path: string; kind?: "message" | "modal"; broken?: boolean }

export const readEntry = (f: FileInfo): Entry =>
  f.kind ? { path: f.path, kind: f.kind } : { path: f.path, broken: true }

export const byName = (a: { path: string }, b: { path: string }) =>
  docName(a.path).localeCompare(docName(b.path), undefined, { numeric: true, sensitivity: "base" })
