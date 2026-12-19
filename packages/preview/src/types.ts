export type Media = { url: string; width?: number; height?: number }
export type Emoji = { id?: string | null; name?: string | null; animated?: boolean }
export type DiscordEmbed = {
  title?: string
  description?: string
  url?: string
  color?: number
  timestamp?: string
  author?: { name: string; url?: string; icon_url?: string }
  footer?: { text: string; icon_url?: string }
  fields?: { name: string; value: string; inline?: boolean }[]
  image?: Media
  thumbnail?: Media
}
export type CollapsibleItem = {
  label: string
  description?: string
  expanded?: boolean
  components?: DiscordComponent[]
}
export type DiscordComponent = {
  type: number
  custom_id?: string
  components?: DiscordComponent[]
  component?: DiscordComponent
  accessory?: DiscordComponent
  style?: number
  label?: string
  description?: string
  emoji?: Emoji
  url?: string
  disabled?: boolean
  placeholder?: string
  value?: string
  required?: boolean
  default?: boolean | number
  min_values?: number
  max_values?: number
  default_values?: { id: string; type: string }[]
  options?: { label: string; value?: string; description?: string; default?: boolean; emoji?: Emoji }[]
  content?: string
  media?: Media
  file?: Media
  items?: { media: Media; description?: string; spoiler?: boolean }[] | CollapsibleItem[]
  groups?: { label?: string; components?: DiscordComponent[] }[]
  size?: number
  spoiler?: boolean
  divider?: boolean
  spacing?: number
  accent_color?: number | null
}
export type Attachment = Media & { name: string }
export type Modal = { title: string; custom_id?: string; components: DiscordComponent[] }
export type Poll = {
  question: { text?: string }
  answers: { poll_media: { text?: string; emoji?: Emoji } }[]
  duration?: number
  allow_multiselect?: boolean
}
export type Reply = {
  content?: string
  embeds?: DiscordEmbed[]
  components?: DiscordComponent[]
  flags?: number
  files?: Attachment[]
  channel?: string
  reactions?: string[]
  edited?: boolean
  deferred?: boolean
  modal?: Modal
  webhook?: { name: string; avatar: string | null }
  sticker_ids?: string[]
  forwarded?: Reply
  premiumRequired?: boolean
  activity?: boolean
  poll?: Poll
  choices?: { name: string; value: string | number }[]
}
export type MessagePayload = Reply & { attachments?: Attachment[] }
export type ChatExample = { input: string; code?: string; output?: string; reply?: Reply[] }
export type ModalValues = Record<string, string | string[] | boolean | number | null>
export type Handlers = {
  onClick?: (component: DiscordComponent, reply: Reply) => void
  onSelect?: (component: DiscordComponent, values: string[], reply: Reply) => void
  onSubmitModal?: (modal: Modal, values: ModalValues) => void
}
export type User = { id: string; name: string; displayName?: string | null }
export type World = {
  guild: { id: string; name: string; icon?: string }
  bot: User
  author: User
  users: User[]
  roles: { id: string; name: string; color: number | string }[]
  channels: { id: string; name: string; type: number }[]
  emojis: { id: string; name: string; animated: boolean }[]
  stickers?: { id: string; name: string }[]
}
