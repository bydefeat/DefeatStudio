import type { TraceEvent } from "@bydefeat/defeatscript"
import { useEffect, useRef } from "react"

export type ServerMessage =
  | { type: "file"; path: string; kind: "change" | "delete" }
  | { type: "trace"; event: TraceEvent }
  | { type: "log"; stream: "stdout" | "stderr"; line: string }
  | { type: "bot"; running: boolean; code?: number | null }
  | { type: "sim-trace"; event: TraceEvent }
  | { type: "sim-log"; line: string }

const listeners = new Set<(m: ServerMessage) => void>()
let socket: WebSocket | undefined

const connect = () => {
  socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`)
  socket.onmessage = (e) => {
    const message = JSON.parse(String(e.data)) as ServerMessage
    for (const l of listeners) l(message)
  }
  socket.onclose = () => setTimeout(connect, 1000)
}

export const useServer = (listener: (m: ServerMessage) => void) => {
  const ref = useRef(listener)
  ref.current = listener
  useEffect(() => {
    if (!socket) connect()
    const l = (m: ServerMessage) => ref.current(m)
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  }, [])
}
