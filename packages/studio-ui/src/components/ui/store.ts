import type { ReactNode } from "react"
import type { Anchor } from "./floating"
import type { MenuItem } from "./menu"

export type Tone = "info" | "success" | "error"
export type ToastData = {
  id: number
  message: ReactNode
  description?: ReactNode
  tone: Tone
  duration: number
  action?: { label: string; onClick: () => void }
}
export type ConfirmData = {
  id: number
  kind: "confirm"
  title: ReactNode
  body?: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  resolve: (ok: boolean) => void
}
export type PromptData = {
  id: number
  kind: "prompt"
  title: ReactNode
  body?: ReactNode
  label?: string
  initial?: string
  placeholder?: string
  confirmLabel?: string
  validate?: (value: string) => string | undefined
  resolve: (value: string | null) => void
}
export type MenuData = { id: number; items: MenuItem[]; at: Anchor; label?: string }

type State = { toasts: ToastData[]; dialogs: (ConfirmData | PromptData)[]; menu: MenuData | null }

let state: State = { toasts: [], dialogs: [], menu: null }
const listeners = new Set<() => void>()
let seq = 0

export const overlays = {
  get: () => state,
  subscribe: (fn: () => void) => {
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  },
  set: (next: Partial<State>) => {
    state = { ...state, ...next }
    for (const fn of listeners) fn()
  },
  id: () => ++seq,
}
