import os from "node:os"

process.env.TZ = "UTC"

export const NOW = 1797391046547
export const T = { clock: 0, seed: 1 }
const RealDate = Date
export const now = () => NOW + T.clock
export const iso = (t: number) => new RealDate(t).toISOString()
globalThis.Date = class extends RealDate {
  constructor(...a: unknown[]) {
    super(...((a.length ? a : [now()]) as []))
  }
  static now() {
    return now()
  }
} as DateConstructor
Math.random = () => {
  T.seed = (T.seed + 0x6d2b79f5) | 0
  let t = Math.imul(T.seed ^ (T.seed >>> 15), 1 | T.seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
export const realNow = performance.now.bind(performance)
performance.now = () => T.clock
export const realTimeout = globalThis.setTimeout
const realInterval = globalThis.setInterval
const realClear = globalThis.clearTimeout
const timers = new Map<
  unknown,
  { fn: (...a: unknown[]) => void; args: unknown[]; due: number; delay: number; repeat: boolean }
>()
const schedule = (fn: unknown, ms: unknown, repeat: boolean, args: unknown[]) => {
  const delay = Math.max(0, Number(ms) || 0)
  if (typeof fn !== "function") return realTimeout(() => {}, delay)
  if (delay < 100) {
    let due = T.clock + delay
    const tick = () => {
      T.clock = Math.max(T.clock, due)
      due += delay
      fn(...args)
    }
    return (repeat ? realInterval : realTimeout)(tick, delay)
  }
  const handle = realTimeout(() => {}, 2 ** 31 - 1)
  timers.set(handle, { fn: fn as (...a: unknown[]) => void, args, due: T.clock + delay, delay, repeat })
  return handle
}
const clear = (handle: unknown) => {
  timers.delete(handle)
  realClear(handle as ReturnType<typeof setTimeout>)
}
export const advance = (limit = T.clock + 86400000) => {
  const next = [...timers].filter(([, t]) => t.due <= limit).sort((a, b) => a[1].due - b[1].due)[0]
  if (!next) return false
  const [handle, t] = next
  T.clock = Math.max(T.clock, t.due)
  if (t.repeat) t.due += t.delay
  else clear(handle)
  t.fn(...t.args)
  return true
}
export const resetEnv = () => {
  for (const handle of timers.keys()) clear(handle)
  T.clock = 0
  T.seed = 1
}
globalThis.setTimeout = ((fn: unknown, ms?: number, ...a: unknown[]) => schedule(fn, ms, false, a)) as typeof setTimeout
globalThis.setInterval = ((fn: unknown, ms?: number, ...a: unknown[]) =>
  schedule(fn, ms, true, a)) as typeof setInterval
globalThis.clearTimeout = clear as typeof clearTimeout
globalThis.clearInterval = clear as typeof clearInterval
crypto.getRandomValues = (<T extends ArrayBufferView | null>(array: T) => {
  if (array)
    new Uint8Array(array.buffer, array.byteOffset, array.byteLength).forEach((_, i, b) => {
      b[i] = Math.floor(Math.random() * 256)
    })
  return array
}) as typeof crypto.getRandomValues
crypto.randomUUID = () => {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = ((b[6] as number) & 0x0f) | 0x40
  b[8] = ((b[8] as number) & 0x3f) | 0x80
  const h = Buffer.from(b).toString("hex")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` as ReturnType<
    typeof crypto.randomUUID
  >
}

const cpu = {
  model: "AMD EPYC 7763 64-Core Processor",
  speed: 2450,
  times: { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 },
}
const card = (address: string, family: "IPv4" | "IPv6", internal: boolean, mac: string) => ({
  address,
  netmask: family === "IPv4" ? (internal ? "255.0.0.0" : "255.255.255.0") : "ffff:ffff:ffff:ffff::",
  family,
  mac,
  internal,
  cidr: `${address}/${family === "IPv4" ? (internal ? 8 : 24) : 64}`,
  ...(family === "IPv6" ? { scopeid: 0 } : {}),
})
Object.assign(os, {
  cpus: () => Array.from({ length: 4 }, () => ({ ...cpu, times: { ...cpu.times } })),
  totalmem: () => 8 * 1024 ** 3,
  freemem: () => 5 * 1024 ** 3,
  uptime: () => 864000,
  loadavg: () => [0.42, 0.37, 0.31],
  platform: () => "linux",
  type: () => "Linux",
  arch: () => "x64",
  release: () => "6.8.0-49-generic",
  hostname: () => "defeat-bot",
  networkInterfaces: () => ({
    lo: [card("127.0.0.1", "IPv4", true, "00:00:00:00:00:00")],
    eth0: [
      card("10.0.0.12", "IPv4", false, "02:42:ac:11:00:02"),
      card("fe80::42:acff:fe11:2", "IPv6", false, "02:42:ac:11:00:02"),
    ],
  }),
})
Object.defineProperty(process, "version", { value: "v22.12.0" })
Object.defineProperty(process, "versions", {
  value: { ...process.versions, node: "22.12.0", bun: "1.3.4", v8: "12.4.254.21-node.21" },
})
process.memoryUsage = Object.assign(
  () => ({ rss: 98566144, heapTotal: 41943040, heapUsed: 26214400, external: 2097152, arrayBuffers: 1048576 }),
  {
    rss: () => 98566144,
  },
) as typeof process.memoryUsage
const abortAfter = AbortSignal.timeout.bind(AbortSignal)
AbortSignal.timeout = (ms: number) => abortAfter(Math.ceil(ms))
const wsSend = WebSocket.prototype.send
WebSocket.prototype.send = function (this: WebSocket, data: Parameters<WebSocket["send"]>[0]) {
  if (this.readyState === WebSocket.CONNECTING)
    throw new DOMException("The object is in an invalid state.", "InvalidStateError")
  return wsSend.call(this, data)
}
