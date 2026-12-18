import { createStore, useStore } from "./store"

export type Intent =
  | { id: number; type: "new-message" | "new-modal" | "message-templates" }
  | { id: number; type: "new-flow" | "flow-templates" }
  | { id: number; type: "run-flow"; flow: string; input?: string }
  | { id: number; type: "reveal"; path: string; line: number; col: number; length: number }

const store = createStore<Intent | null>(null)
let seq = 0

export const request = (type: Intent["type"]) => store.set({ id: ++seq, type } as Intent)

export const runFlow = (flow: string, input?: string) => store.set({ id: ++seq, type: "run-flow", flow, input })

export const reveal = (path: string, line: number, col: number, length: number) =>
  store.set({ id: ++seq, type: "reveal", path, line, col, length })

export const consume = (id: number) => store.set((i) => (i?.id === id ? null : i))

export const useIntent = () => useStore(store)
