import type { TraceEvent } from "@bydefeat/defeatscript"
import { createStore } from "./store"

export interface TraceRun {
  key: string
  run: string
  command: string
  file?: string
  at: number
  events: TraceEvent[]
}

const MAX_RUNS = 300

export const createTraceRuns = () => {
  const store = createStore<TraceRun[]>([])
  let queue: [TraceEvent, string][] = []
  let frame = 0
  const flush = () => {
    frame = 0
    const batch = queue
    queue = []
    if (!batch.length) return
    store.set((old) => {
      const next = [...old]
      const index = new Map(next.map((r, i) => [r.key, i]))
      for (const [e, epoch] of batch) {
        const key = `${epoch}:${e.run}`
        const i = index.get(key)
        const run = i === undefined ? undefined : next[i]
        if (run && i !== undefined) next[i] = { ...run, events: [...run.events, e] }
        else {
          index.set(key, next.length)
          next.push({ key, run: e.run, command: e.command, file: e.file, at: Date.now(), events: [e] })
        }
      }
      return next.length > MAX_RUNS ? next.slice(-MAX_RUNS) : next
    })
  }
  return {
    store,
    push: (event: TraceEvent, epoch = "") => {
      queue.push([event, epoch])
      if (!frame) frame = requestAnimationFrame(flush)
    },
    clear: () => {
      cancelAnimationFrame(frame)
      frame = 0
      queue = []
      store.set([])
    },
  }
}

export type TraceRuns = ReturnType<typeof createTraceRuns>
