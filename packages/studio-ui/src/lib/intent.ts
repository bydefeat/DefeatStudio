import { createStore, useStore } from "./store"

export type Intent =
  | { id: number; type: "new-message" | "new-modal" | "message-templates" }
  | { id: number; type: "new-flow" | "flow-templates" }
  | { id: number; type: "run-flow"; flow: string; input?: string }

const store = createStore<Intent | null>(null)
let seq = 0

export const request = (type: Intent["type"]) => store.set({ id: ++seq, type } as Intent)

export const runFlow = (flow: string, input?: string) => store.set({ id: ++seq, type: "run-flow", flow, input })

export const consume = (id: number) => store.set((i) => (i?.id === id ? null : i))

export const useIntent = () => useStore(store)
