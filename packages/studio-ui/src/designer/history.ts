export interface DocHistory<T> {
  past: T[]
  future: T[]
  last: number
}

export const LIMIT = 200
export const MERGE_MS = 500

export const createHistory = <T>(): DocHistory<T> => ({ past: [], future: [], last: Number.NEGATIVE_INFINITY })

export const record = <T>(h: DocHistory<T>, previous: T, now: number) => {
  if (now - h.last > MERGE_MS) h.past = [...h.past.slice(1 - LIMIT), previous]
  h.last = now
  h.future = []
}

export const step = <T>(h: DocHistory<T>, direction: "undo" | "redo", current: T): T | undefined => {
  const from = direction === "undo" ? "past" : "future"
  const to = direction === "undo" ? "future" : "past"
  const target = h[from].at(-1)
  if (target === undefined) return undefined
  h[from] = h[from].slice(0, -1)
  h[to] = [...h[to].slice(1 - LIMIT), current]
  h.last = Number.NEGATIVE_INFINITY
  return target
}
