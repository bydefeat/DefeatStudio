import { createContext, type ReactNode, type RefObject, use } from "react"
import type { Handlers, ModalValues, Reply, World } from "./types"

export const defaultLabels = {
  viewCode: "View code",
  onlyYou: "Only you can see this",
  dismiss: "Dismiss message",
  inDm: "in DM",
  inChannel: "in",
  used: "used",
  cancel: "Cancel",
  submit: "Submit",
  edited: "(edited)",
  thinking: (name: string) => `${name} is thinking`,
  app: "APP",
  forwarded: "Forwarded",
  premium: "This feature requires a premium subscription",
  upgrade: "Upgrade",
  launched: (name: string) => `${name} launched an Activity`,
  pollFooter: (hours: number) => `0 votes • ${hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`} left`,
  selectOne: "Select one answer",
  selectMany: "Select one or more answers",
  showResults: "Show results",
  vote: "Vote",
  today: "2:15 PM",
}

export type Labels = typeof defaultLabels

export const emptyWorld: World = {
  guild: { id: "0", name: "Server" },
  bot: { id: "1", name: "Bot" },
  author: { id: "2", name: "User" },
  users: [],
  roles: [],
  channels: [],
  emojis: [],
}

export type ColorPickerProps = {
  anchor: RefObject<HTMLElement | null>
  value: number | null
  onChange: (value: number | null) => void
  onClose: () => void
  required: boolean
}

export type PreviewOptions = {
  world: World
  labels: Labels
  asset: (url: string) => string
  timeZone?: string
  colorPicker?: (props: ColorPickerProps) => ReactNode
}

const Options = createContext<PreviewOptions>({ world: emptyWorld, labels: defaultLabels, asset: (url) => url })

export function PreviewProvider({ children, ...props }: Partial<PreviewOptions> & { children: ReactNode }) {
  const parent = use(Options)
  return <Options value={{ ...parent, ...props }}>{children}</Options>
}

export const usePreview = () => use(Options)

export const Act = createContext<Handlers & { reply?: Reply }>({})
export const Form = createContext<{
  values: ModalValues
  set: (id: string, value: ModalValues[string]) => void
} | null>(null)

export const userName = (world: World, id: string) => {
  const u = [world.author, world.bot, ...world.users].find((u) => u.id === id)
  return u ? (u.displayName ?? u.name) : "unknown-user"
}
export const role = (world: World, id: string) => world.roles.find((r) => r.id === id)
export const channelName = (world: World, id: string) =>
  world.channels.find((c) => c.id === id)?.name ?? (/^\d+$/.test(id) ? "unknown" : id)
export const stickerName = (world: World, id: string) => world.stickers?.find((s) => s.id === id)?.name ?? "Sticker"
export const fake = (s: string) => /0{6}/.test(s)
export const hex = (n?: number | string | null) =>
  typeof n === "string" ? n : n ? `#${n.toString(16).padStart(6, "0")}` : undefined
export const looseFiles = (r: Reply) => {
  const used = JSON.stringify([r.embeds, r.components])
  return (r.files ?? []).filter((f) => !used.includes(`attachment://${f.name}`))
}
