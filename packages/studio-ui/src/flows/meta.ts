import type { CatalogFunction, FlowNode, NodeType, Trigger } from "@bydefeat/defeat.studio/core"
import {
  AppWindow,
  Braces,
  CalendarClock,
  type LucideIcon,
  MessageSquare,
  MousePointerClick,
  Puzzle,
  Repeat,
  Route,
  Slash,
  Split,
  SquareFunction,
  SquareMousePointer,
  Terminal,
  Zap,
} from "lucide-react"

export const COLORS = {
  trigger: "var(--brand)",
  logic: "oklch(0.7 0.15 62)",
  message: "oklch(0.62 0.16 250)",
  code: "oklch(0.58 0.03 265)",
  call: "oklch(0.63 0.12 172)",
}

export const NODE_META: Record<NodeType, { label: string; icon: LucideIcon; color: string; description: string }> = {
  trigger: { label: "Trigger", icon: Zap, color: COLORS.trigger, description: "What starts the flow" },
  if: { label: "If", icon: Split, color: COLORS.logic, description: "Run a branch when a condition is true" },
  switch: { label: "Switch", icon: Route, color: COLORS.logic, description: "Pick a branch by comparing one value" },
  loop: { label: "Loop", icon: Repeat, color: COLORS.logic, description: "Repeat a branch a number of times" },
  message: {
    label: "Send message",
    icon: MessageSquare,
    color: COLORS.message,
    description: "Send or reply with a designed message, or show a modal",
  },
  code: { label: "Code", icon: Braces, color: COLORS.code, description: "Write DefeatScript by hand" },
  call: { label: "Function", icon: SquareFunction, color: COLORS.call, description: "Call any DefeatScript function" },
}

export const TRIGGER_ICONS: Record<Trigger["kind"], LucideIcon> = {
  prefix: Terminal,
  slash: Slash,
  context: SquareMousePointer,
  component: MousePointerClick,
  event: CalendarClock,
  extension: Puzzle,
}

export const nodeIcon = (node: FlowNode, trigger?: Trigger) =>
  node.type === "trigger" && trigger
    ? TRIGGER_ICONS[trigger.kind]
    : node.type === "message" && node.data.doc.kind === "modal"
      ? AppWindow
      : NODE_META[node.type].icon

export const packageLabel = (pkg: string) => pkg.replace(/^@bydefeat\//, "")

export const fnKey = (f: CatalogFunction) => `${f.package}\u0000${f.name}`
