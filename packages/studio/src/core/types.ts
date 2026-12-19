export interface Emoji {
  id?: string
  name?: string
  animated?: boolean
}

export interface EmbedField {
  name: string
  value: string
  inline?: boolean
}

export interface Embed {
  title?: string
  description?: string
  url?: string
  color?: number
  timestamp?: string
  footer?: { text: string; icon_url?: string }
  image?: { url: string }
  thumbnail?: { url: string }
  author?: { name: string; url?: string; icon_url?: string }
  fields?: EmbedField[]
}

export interface SelectOption {
  label: string
  value: string
  description?: string
  emoji?: Emoji
  default?: boolean
}

export interface DefaultValue {
  id: string
  type: "user" | "role" | "channel"
}

export interface UnfurledMedia {
  url: string
}

export interface MediaItem {
  media: UnfurledMedia
  description?: string
  spoiler?: boolean
}

export interface CollapsibleItem {
  label: string
  description?: string
  expanded?: boolean
  components: Component[]
}

export interface MenuGroup {
  label?: string
  components: Component[]
}

export interface Component {
  type: number
  id?: number
  custom_id?: string
  style?: number
  label?: string
  emoji?: Emoji
  url?: string
  sku_id?: string
  disabled?: boolean
  placeholder?: string
  min_values?: number
  max_values?: number
  required?: boolean
  options?: SelectOption[]
  default_values?: DefaultValue[]
  channel_types?: number[]
  value?: string
  min_length?: number
  max_length?: number
  default?: boolean | number
  description?: string
  content?: string
  components?: Component[]
  component?: Component
  accessory?: Component
  media?: UnfurledMedia
  spoiler?: boolean
  items?: MediaItem[] | CollapsibleItem[]
  groups?: MenuGroup[]
  size?: number
  file?: UnfurledMedia
  divider?: boolean
  spacing?: number
  accent_color?: number | null
}

export interface MessagePayload {
  content?: string
  embeds?: Embed[]
  components?: Component[]
  flags?: number
}

export interface ModalPayload {
  custom_id: string
  title: string
  components: Component[]
}

interface DocBase {
  version: 1
  name: string
  vars?: Record<string, string>
}

export interface MessageDoc extends DocBase {
  kind: "message"
  message: MessagePayload
}

export interface ModalDoc extends DocBase {
  kind: "modal"
  modal: ModalPayload
}

export type DesignerDoc = MessageDoc | ModalDoc

export interface Issue {
  path: string
  message: string
}

export interface SlashOption {
  type: number
  name: string
  description: string
  required?: boolean
  choices?: { name: string; value: string | number }[]
  [key: string]: unknown
}

export type Trigger =
  | { kind: "prefix"; name: string; aliases?: string[] }
  | {
      kind: "slash"
      name: string
      description: string
      options?: SlashOption[]
      scope?: "global" | "guild" | "all"
    }
  | { kind: "context"; target: "user" | "message"; name: string; scope?: "global" | "guild" | "all" }
  | { kind: "component"; customId: string }
  | { kind: "event"; event: string }
  | { kind: "extension"; event: string }

export interface Position {
  x: number
  y: number
}

interface NodeBase {
  id: string
  position: Position
}

export type FlowNode =
  | (NodeBase & { type: "trigger"; data?: Record<string, never> })
  | (NodeBase & { type: "if"; data: { conditions: string[]; else?: boolean } })
  | (NodeBase & { type: "switch"; data: { value: string; cases: string[]; default?: boolean } })
  | (NodeBase & { type: "loop"; data: { times: string; variable?: string; ascending?: boolean } })
  | (NodeBase & {
      type: "message"
      data: { doc: DesignerDoc; send?: "channel" | "interaction"; channel?: string }
    })
  | (NodeBase & { type: "code"; data: { code: string } })
  | (NodeBase & { type: "call"; data: { fn: string; args: string[] } })

export type NodeType = FlowNode["type"]

export interface FlowEdge {
  from: string
  port: string
  to: string
}

export interface FlowDoc {
  version: 1
  name: string
  trigger: Trigger
  nodes: FlowNode[]
  edges: FlowEdge[]
}

export interface FlowError {
  nodeId?: string
  message: string
  span?: { start: number; end: number }
}

export type CodeMap = [start: number, end: number, nodeId: string][]

export interface FlowFile {
  path: string
  content: string
}

export interface FlowResult {
  code: string
  map: CodeMap
  errors: FlowError[]
  file?: FlowFile
}
