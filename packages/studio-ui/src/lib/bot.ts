import { api, type LogLine } from "./api"
import { createStore, useStore } from "./store"
import { createTraceRuns } from "./trace"
import { listen } from "./ws"

export type BotLine = LogLine & { id: number; at?: number }
export type BotState = {
  running: boolean
  since?: number
  code?: number | null
  stopped?: number
  pending: "start" | "stop" | null
  error: string
}

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g")
const MAX_LINES = 5000

export const botState = createStore<BotState>({ running: false, pending: null, error: "" })
export const botLines = createStore<BotLine[]>([])
export const botTrace = createTraceRuns()

let ids = 0
let started = false

const sync = () =>
  api.bot
    .status()
    .then((s) => {
      botState.set((old) => ({
        ...old,
        running: s.running,
        since: s.running ? (s.startedAt ?? old.since ?? Date.now()) : undefined,
      }))
      botLines.set(s.logs.map((l) => ({ ...l, line: l.line.replace(ANSI, ""), id: ++ids })))
    })
    .catch((e: Error) => botState.set((old) => ({ ...old, error: e.message })))

export const startBotStore = () => {
  if (started) return
  started = true
  void sync()
  listen((m) => {
    if (m.type === "reconnect") void sync()
    else if (m.type === "log")
      botLines.set((l) => [
        ...(l.length >= MAX_LINES ? l.slice(-MAX_LINES + 1) : l),
        { stream: m.stream, line: m.line.replace(ANSI, ""), id: ++ids, at: Date.now() },
      ])
    else if (m.type === "bot")
      botState.set((old) =>
        m.running
          ? { ...old, running: true, since: m.startedAt ?? (old.running ? old.since : Date.now()), code: undefined }
          : {
              ...old,
              running: false,
              code: m.stopped ? null : m.code,
              stopped: old.running ? Date.now() : old.stopped,
            },
      )
    else if (m.type === "trace") botTrace.push(m.event)
  })
}

export const toggleBot = async () => {
  const { running, pending } = botState.get()
  if (pending) return
  const stop = running
  botState.set((s) => ({ ...s, error: "", pending: stop ? "stop" : "start" }))
  try {
    if (stop) await api.bot.stop()
    else {
      botLines.set([])
      await api.bot.start()
    }
  } catch (e) {
    botState.set((s) => ({ ...s, error: e instanceof Error ? e.message : String(e) }))
  } finally {
    botState.set((s) => ({ ...s, pending: null }))
  }
}

export const clearBotLines = () => botLines.set([])

export const useBotState = () => useStore(botState)
export const useBotLines = () => useStore(botLines)
