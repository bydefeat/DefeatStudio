import { createSocket } from "node:dgram"
import type { WebSocket } from "ws"

const udp = createSocket("udp4")
udp.on("message", (msg, from) => {
  if (msg.length !== 74 || msg.readUInt16BE(0) !== 1) return
  const out = Buffer.alloc(74)
  out.writeUInt16BE(2, 0)
  out.writeUInt16BE(70, 2)
  out.writeUInt32BE(msg.readUInt32BE(4), 4)
  out.write("203.0.113.7", 8)
  out.writeUInt16BE(50004, 72)
  udp.send(out, from.port, from.address)
})
await new Promise<void>((ok) => udp.bind(0, "127.0.0.1", ok))
udp.unref()

export const voiceMessage = (ws: WebSocket, raw: string | Buffer) => {
  if (typeof raw !== "string") return
  const { op } = JSON.parse(raw) as { op: number }
  const send = (o: number, d: unknown) => ws.send(JSON.stringify({ op: o, d }))
  if (op === 0) {
    send(8, { heartbeat_interval: 1e9 })
    send(2, { ssrc: 1, ip: "127.0.0.1", port: udp.address().port, modes: ["aead_aes256_gcm_rtpsize"] })
  }
  if (op === 1)
    send(4, {
      mode: "aead_aes256_gcm_rtpsize",
      secret_key: Array.from({ length: 32 }, (_, i) => i),
      dave_protocol_version: 0,
    })
  if (op === 3) send(6, {})
}

const page = (flags: number, granule: bigint, seq: number, packets: Uint8Array[]) => {
  const lacing = packets.flatMap((p) => [...Array(Math.floor(p.length / 255)).fill(255), p.length % 255])
  const head = Buffer.alloc(27)
  head.write("OggS", 0)
  head[5] = flags
  head.writeBigUInt64LE(granule, 6)
  head.writeUInt32LE(1, 14)
  head.writeUInt32LE(seq, 18)
  head[26] = lacing.length
  return Buffer.concat([head, Buffer.from(lacing), ...packets])
}
const opusHead = Buffer.concat([Buffer.from("OpusHead"), Buffer.from([1, 2, 0x38, 1, 0x80, 0xbb, 0, 0, 0, 0, 0])])
const opusTags = Buffer.concat([
  Buffer.from("OpusTags"),
  Buffer.from([6, 0, 0, 0]),
  Buffer.from("defeat"),
  Buffer.alloc(4),
])
const silence = Array.from({ length: 250 }, () => Buffer.from([0xf8, 0xff, 0xfe]))
export const OGG = Buffer.concat([
  page(2, 0n, 0, [opusHead]),
  page(0, 0n, 1, [opusTags]),
  page(4, 250n * 960n, 2, silence),
])
export const AUDIO = /\.(ogg|opus|mp3|wav|flac|m4a|webm|aac)(\?|$)/i
