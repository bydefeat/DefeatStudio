import { findFunction } from "./catalog"
import type {
  CollapsibleItem,
  Component,
  DefaultValue,
  DesignerDoc,
  Embed,
  Emoji,
  MediaItem,
  MessagePayload,
  ModalPayload,
} from "./types"

const isIdentStart = (c: string | undefined) => !!c && /[A-Za-z_]/.test(c)
const isIdent = (c: string | undefined) => !!c && /\w/.test(c)

const callEnd = (text: string, at: number, raw = false): number => {
  if (text[at] !== "$") return at
  let i = at + 1
  if (text[i] === "!") i++
  if (text[i] === "#") i++
  if (!isIdentStart(text[i])) return at
  const nameStart = i
  while (isIdent(text[i])) i++
  const name = `$${text.slice(nameStart, i)}`
  const fn = findFunction(name)
  if (!raw && fn?.name !== name) return at
  if (text[i] === "[") {
    let depth = 0
    let j = i
    for (; j < text.length; j++) {
      if (text[j] === "\\") j++
      else if (text[j] === "[") depth++
      else if (text[j] === "]" && --depth === 0) break
    }
    if (j >= text.length) return raw ? text.length : at
    i = j + 1
  } else if (!raw && fn?.brackets === "required") return at
  while (text[i] === "." && isIdentStart(text[i + 1])) {
    i++
    while (isIdent(text[i])) i++
  }
  return i
}

export function escapeText(text: string): string {
  let out = ""
  for (let i = 0; i < text.length; ) {
    const end = callEnd(text, i)
    if (end > i) {
      out += text.slice(i, end)
      i = end
      continue
    }
    const ch = text[i] as string
    out += "\\[];$".includes(ch) ? `\\${ch}` : ch
    i++
  }
  return out
}

export function escapeCode(code: string): string {
  let out = ""
  for (let i = 0; i < code.length; ) {
    const end = callEnd(code, i, true)
    if (end > i) {
      out += code.slice(i, end)
      i = end
    } else if (code[i] === "\\") {
      out += code.slice(i, i + 2)
      i += 2
    } else {
      const ch = code[i] as string
      out += "[];".includes(ch) ? `\\${ch}` : ch
      i++
    }
  }
  return out
}

type Arg = string | number | boolean | undefined | null

const callN = (name: string, min: number, ...args: Arg[]): string => {
  const parts = args.map((a) => (a === undefined || a === null || a === "" ? "" : escapeText(String(a))))
  while (parts.length > min && parts[parts.length - 1] === "") parts.pop()
  return parts.length ? `${name}[${parts.join(";")}]` : name
}

const call = (name: string, ...args: Arg[]) => callN(name, 0, ...args)

const block = (name: string, before: Arg[], inner: string[], after: Arg[] = []): string[] => {
  const head = before.map((a) => (a === undefined || a === null ? "" : escapeText(String(a))))
  const tail = after.map((a) => (a === undefined || a === null || a === "" ? "" : escapeText(String(a))))
  while (tail.length && tail[tail.length - 1] === "") tail.pop()
  const open = [...head, ""].join(";")
  return [`${name}[${open}`, ...inner.map((l) => `  ${l}`), `${tail.length ? `;${tail.join(";")}` : ""}]`]
}

const hex = (color: number | null | undefined) =>
  color === undefined || color === null ? undefined : `#${color.toString(16).padStart(6, "0")}`

const yes = (v: boolean | undefined) => (v ? "true" : undefined)

const emojiText = (e: Emoji | undefined) => {
  if (!e) return undefined
  if (e.id && e.name) return `<${e.animated ? "a" : ""}:${e.name}:${e.id}>`
  return e.id ?? e.name
}

const STYLES = ["Primary", "Secondary", "Success", "Danger", "Link", "Premium"]
const CHANNEL_TYPES: Record<number, string> = {
  0: "GuildText",
  1: "DM",
  2: "GuildVoice",
  3: "GroupDM",
  4: "GuildCategory",
  5: "GuildAnnouncement",
  10: "AnnouncementThread",
  11: "PublicThread",
  12: "PrivateThread",
  13: "GuildStageVoice",
  14: "GuildDirectory",
  15: "GuildForum",
  16: "GuildMedia",
}
const SELECT_NAMES: Record<number, string> = { 5: "User", 6: "Role", 7: "Mentionable", 8: "Channel" }
const DEFAULT_FNS: Record<DefaultValue["type"], string> = {
  user: "$addDefaultUserOption",
  role: "$addDefaultRoleOption",
  channel: "$addDefaultChannelOption",
}

const button = (b: Component) => {
  const style = b.style ?? 1
  const id = style === 5 ? b.url : style === 6 ? b.sku_id : b.custom_id
  return call("$addButton", id, style === 6 ? "" : b.label, STYLES[style - 1], emojiText(b.emoji), yes(b.disabled))
}

const select = (c: Component): string[] => {
  if (c.type === 3)
    return [
      call("$addStringSelectMenu", c.custom_id, c.placeholder, yes(c.disabled), c.min_values, c.max_values, c.required),
      ...(c.options ?? []).map((o) =>
        call("$addOption", o.label, o.description, o.value, emojiText(o.emoji), yes(o.default)),
      ),
    ]
  const lines = [
    call(
      `$add${SELECT_NAMES[c.type]}SelectMenu`,
      c.custom_id,
      c.placeholder,
      c.min_values,
      c.max_values,
      yes(c.disabled),
      c.required,
    ),
  ]
  const values = c.default_values ?? []
  for (let i = 0; i < values.length; ) {
    const type = (values[i] as DefaultValue).type
    const ids: string[] = []
    while (i < values.length && (values[i] as DefaultValue).type === type) ids.push((values[i++] as DefaultValue).id)
    lines.push(call(DEFAULT_FNS[type], ...ids))
  }
  if (c.channel_types?.length) lines.push(call("$addChannelType", ...c.channel_types.map((t) => CHANNEL_TYPES[t])))
  return lines
}

const MENU_STYLES = ["Default", "Danger", "Link"]

const menu = (c: Component): string[] => [
  "$addOverflowMenu",
  ...(c.groups ?? []).flatMap((g, i) => [
    ...(i || g.label || !g.components?.length ? [call("$addMenuGroup", g.label)] : []),
    ...(g.components ?? []).map((m) =>
      call(
        "$addMenuItem",
        m.style === 3 ? m.url : m.custom_id,
        m.label,
        m.style && m.style !== 1 ? MENU_STYLES[m.style - 1] : undefined,
        m.description,
        emojiText(m.emoji),
        yes(m.disabled),
      ),
    ),
  ]),
]

const interactive = (c: Component): string[] => (c.type === 2 ? [button(c)] : c.type === 25 ? menu(c) : select(c))

const row = (r: Component): string[] => ["$addActionRow", ...(r.components ?? []).flatMap(interactive)]

const media = (name: string, m: { media?: { url: string }; description?: string; spoiler?: boolean }) =>
  call(name, m.media?.url, m.description, yes(m.spoiler))

const THUMBNAIL_SIZES = ["LargeResponsive", "Large", "MediumResponsive", "Medium", "Small"]

const accessory = (c: Component): string[] =>
  c.type === 11
    ? [call("$addThumbnail", c.media?.url, c.description, yes(c.spoiler), THUMBNAIL_SIZES[c.size ?? -1])]
    : interactive(c)

const v2 = (c: Component): string[] => {
  switch (c.type) {
    case 1:
      return row(c)
    case 9: {
      const inner = (c.components ?? []).flatMap(v2)
      const acc = c.accessory
      if (acc) inner.push(...accessory(acc))
      return block("$addSection", [], inner)
    }
    case 10:
      return [call("$addTextDisplay", c.content)]
    case 12:
      return block(
        "$addMediaGallery",
        [],
        ((c.items ?? []) as MediaItem[]).map((m) => media("$addMediaItem", m)),
      )
    case 13:
      return [call("$addFile", c.file?.url, yes(c.spoiler))]
    case 14:
      if (c.spacing === undefined && c.divider !== false) return ["$addSeparator"]
      return [call("$addSeparator", c.spacing === 2 ? "Large" : "Small", c.divider === false ? "false" : undefined)]
    case 17:
      return block("$addContainer", [], (c.components ?? []).flatMap(v2), [hex(c.accent_color), yes(c.spoiler)])
    case 24:
      return block(
        "$addCollapsible",
        [],
        ((c.items ?? []) as CollapsibleItem[]).flatMap((it) =>
          block("$addCollapsibleItem", [it.label, it.description, yes(it.expanded)], (it.components ?? []).flatMap(v2)),
        ),
      )
    default:
      return interactive(c)
  }
}

const embed = (e: Embed, i: number): string[] => {
  const at = i === 0 ? undefined : i
  const lines: string[] = []
  if (e.title) lines.push(call("$title", e.title, e.url, at))
  else if (e.url) lines.push(call("$embedURL", e.url, at))
  if (e.author?.name) lines.push(call("$author", e.author.name, e.author.icon_url, e.author.url, at))
  if (e.description) lines.push(call("$description", e.description, at))
  if (e.color !== undefined && e.color !== null) lines.push(call("$color", hex(e.color), at))
  if (e.thumbnail?.url) lines.push(call("$thumbnail", e.thumbnail.url, at))
  if (e.image?.url) lines.push(call("$image", e.image.url, at))
  for (const f of e.fields ?? []) lines.push(callN("$addField", 2, f.name, f.value, yes(f.inline), at))
  if (e.footer?.text) lines.push(call("$footer", e.footer.text, e.footer.icon_url, at))
  if (e.timestamp) {
    const ms = Date.parse(e.timestamp)
    if (!Number.isNaN(ms)) lines.push(call("$timestamp", ms, at))
  }
  return lines
}

const V2_FLAG = 1 << 15

export const isV2 = (m: MessagePayload) =>
  ((m.flags ?? 0) & V2_FLAG) !== 0 ||
  (m.components ?? []).some((c) => c.type !== 1 || c.components?.some((k) => k.type === 25))

export function messageSetup(m: MessagePayload): string[] {
  const lines: string[] = []
  const flags = m.flags ?? 0
  if (flags & 64) lines.push("$ephemeral")
  if (flags & 4096) lines.push("$silent")
  const components = m.components ?? []
  if (isV2(m)) lines.push(...components.flatMap(v2))
  else {
    ;(m.embeds ?? []).forEach((e, i) => {
      lines.push(...embed(e, i))
    })
    lines.push(...components.flatMap(row))
  }
  return lines
}

export const messageContent = (m: MessagePayload) => (isV2(m) ? "" : escapeText(m.content ?? ""))

const modalComponent = (c: Component): string[] => {
  if (c.type === 10) return [call("$addTextDisplay", c.content)]
  if (c.type === 1) return (c.components ?? []).flatMap(modalComponent)
  if (c.type === 4)
    return [
      callN(
        "$addTextInput",
        2,
        c.custom_id,
        c.label,
        c.style === 1 ? "Short" : "Paragraph",
        yes(c.required),
        c.placeholder,
        c.value,
        c.min_length || undefined,
        c.max_length,
      ),
    ]
  if (c.type !== 18 || !c.component) return []
  const inner = c.component
  if (inner.type === 4 && !c.description) return modalComponent({ ...inner, label: c.label })
  const lines =
    inner.type === 4
      ? modalComponent({ ...inner, label: c.label })
      : inner.type === 19
        ? [call("$addFileUpload", inner.custom_id, inner.min_values, inner.max_values, yes(inner.required))]
        : inner.type === 21
          ? [
              call("$addRadioGroup", inner.custom_id, yes(inner.required)),
              ...(inner.options ?? []).map((o) =>
                call("$addRadioOption", o.label, o.value, o.description, yes(o.default)),
              ),
            ]
          : inner.type === 22
            ? [
                call("$addCheckboxGroup", inner.custom_id, inner.min_values, inner.max_values, yes(inner.required)),
                ...(inner.options ?? []).map((o) =>
                  call("$addCheckboxOption", o.label, o.value, o.description, yes(o.default)),
                ),
              ]
            : inner.type === 23
              ? [call("$addCheckbox", inner.custom_id, inner.default === undefined ? undefined : String(inner.default))]
              : inner.type === 28
                ? [
                    call(
                      "$addColorPicker",
                      inner.custom_id,
                      inner.required === false ? undefined : "true",
                      hex(inner.default as number | undefined),
                    ),
                  ]
                : interactive(inner)
  return block("$addLabel", [c.label, c.description], lines)
}

export const modalLines = (m: ModalPayload): string[] => [
  call("$modal", m.custom_id, m.title),
  ...m.components.flatMap(modalComponent),
  "$showModal",
]

export const modalCode = (m: ModalPayload) => modalLines(m).join("\n")

export function messageCode(doc: DesignerDoc): string {
  if (doc.kind === "modal") return modalCode(doc.modal)
  const content = messageContent(doc.message)
  return [...messageSetup(doc.message), ...(content ? [content] : [])].join("\n")
}
