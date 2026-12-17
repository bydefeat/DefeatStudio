import type { TraceEvent } from "@bydefeat/defeatscript"
import { useEffect, useRef } from "react"
import { createStore } from "./store"

export type ServerMessage =
  | { type: "file"; path: string; kind: "change" | "delete" }
  | { type: "trace"; event: TraceEvent }
  | { type: "log"; stream: "stdout" | "stderr"; line: string }
  | { type: "bot"; running: boolean; startedAt?: number; code?: number | null; stopped?: boolean }
  | { type: "sim-trace"; event: TraceEvent }
  | { type: "sim-log"; line: string }
  | { type: "reconnect" }

export const connection = createStore<{ state: "connecting" | "open" | "closed"; opened: boolean }>({
  state: "connecting",
  opened: false,
})

const listeners = new Set<(m: ServerMessage) => void>()
let socket: WebSocket | undefined
let attempt = 0
let timer = 0

const emit = (message: ServerMessage) => {
  for (const l of [...listeners]) {
    try {
      l(message)
    } catch (e) {
      console.error(e)
    }
  }
}

const connect = () => {
  clearTimeout(timer)
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`)
  socket = ws
  ws.onopen = () => {
    attempt = 0
    const again = connection.get().opened
    connection.set({ state: "open", opened: true })
    if (again) emit({ type: "reconnect" })
  }
  ws.onmessage = (e) => {
    let message: ServerMessage
    try {
      message = JSON.parse(String(e.data)) as ServerMessage
    } catch {
      return
    }
    emit(message)
  }
  ws.onclose = () => {
    if (socket !== ws) return
    connection.set((c) => ({ ...c, state: "closed" }))
    timer = window.setTimeout(connect, Math.min(500 * 2 ** attempt++, 4000))
  }
}

export const reconnectNow = () => {
  if (connection.get().state === "open") return
  attempt = 0
  socket?.close()
  connect()
}

export const listen = (listener: (m: ServerMessage) => void) => {
  if (!socket) connect()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const useServer = (listener: (m: ServerMessage) => void) => {
  const ref = useRef(listener)
  ref.current = listener
  useEffect(() => listen((m) => ref.current(m)), [])
}
