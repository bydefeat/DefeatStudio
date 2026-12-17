import { createSocket, type Socket as Udp } from "node:dgram"
import promises from "node:dns/promises"
import { readFileSync } from "node:fs"
import { syncBuiltinESMExports } from "node:module"
import { createServer, type Server, type Socket } from "node:net"
import { hex, PLAYERS, png } from "./mojang"

export type Player = { name: string; id: string }

const dashed = (id: string) => id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5")

export const WORLD = {
  version: "Paper 1.21.4",
  protocol: 769,
  max: 20,
  description: {
    text: "",
    extra: [
      { text: "Survival ", color: "gold" },
      { text: "1.21", color: "green", bold: true },
    ],
  } as unknown,
  hostname: "§6Survival §a§l1.21",
  favicon: true,
  players: PLAYERS.filter((p) => ["Alice", "Bob", "Carol"].includes(p.name)).map((p) => ({
    name: p.name,
    id: dashed(p.id),
  })) as Player[],
  gameVersion: "1.21.4",
  software: "Paper on 1.21.4-232",
  plugins: ["LuckPerms 5.4.145", "EssentialsX 2.20.1", "WorldEdit 7.3.9"],
  map: "world",
  latency: 42,
  bedrock: {
    motd: "§bBedrock §fSurvival",
    protocol: 766,
    version: "1.21.50",
    online: 7,
    max: 30,
    serverId: "11528016453412366284",
    map: "Survival world",
    gamemode: "Survival",
    latency: 38,
  },
}

export type World = typeof WORLD

const FAVICON = `data:image/png;base64,${png(64, 64, (x, y) => {
  const n = (x * 7 + y * 13 + ((x * y) % 5)) % 4
  return y < 12 + (x % 3) ? [86 + n * 8, 160 + n * 10, 60, 255] : [121 + n * 9, 85 + n * 6, 58, 255]
}).toString("base64")}`

const varint = (n: number) => {
  const out: number[] = []
  let v = n >>> 0
  do {
    out.push((v & 0x7f) | (v > 0x7f ? 0x80 : 0))
    v >>>= 7
  } while (v)
  return Buffer.from(out)
}

const readVarInt = (buf: Buffer, at: number): [number, number] | undefined => {
  let value = 0
  for (let i = 0; i < 5 && at + i < buf.length; i++) {
    const b = buf[at + i] as number
    value |= (b & 0x7f) << (7 * i)
    if (!(b & 0x80)) return [value, at + i + 1]
  }
  return undefined
}

const frame = (id: number, body: Buffer) => {
  const inner = Buffer.concat([varint(id), body])
  return Buffer.concat([varint(inner.length), inner])
}

const listen = (server: Server, port = 0) =>
  new Promise<number>((resolve, reject) => {
    server.once("error", reject)
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject)
      resolve((server.address() as { port: number }).port)
    })
  })

const bindUdp = (onMessage: (msg: Buffer, reply: (b: Buffer) => void) => void, port: number) =>
  new Promise<Udp>((resolve) => {
    const socket = createSocket("udp4")
    socket.on("message", (msg, from) => onMessage(msg, (b) => socket.send(b, from.port, from.address)))
    socket.once("error", () => socket.close(() => bindUdp(onMessage, 0).then(resolve)))
    socket.bind(port, "127.0.0.1", () => resolve(socket))
  })

const MAGIC = Buffer.from("00ffff00fefefefefdfdfdfd12345678", "hex")

export async function startMinecraft(overrides: Partial<World> = {}) {
  const world: World = { ...WORLD, ...overrides, bedrock: { ...WORLD.bedrock, ...overrides.bedrock } }
  const rconPassword = "defeat-rcon"
  const whitelist = new Set(world.players.map((p) => p.name))
  let online = true
  const later = (ms: number, fn: () => void) => setTimeout(fn, ms)

  const status = () => ({
    version: { name: world.version, protocol: world.protocol },
    players: { max: world.max, online: world.players.length, sample: world.players.slice(0, 12) },
    description: world.description,
    ...(world.favicon && { favicon: FAVICON }),
    enforcesSecureChat: true,
  })

  const javaServer = createServer((socket: Socket) => {
    let buf = Buffer.alloc(0)
    let handshake = true
    socket.on("error", () => {})
    socket.on("data", (d: Buffer) => {
      buf = Buffer.concat([buf, d])
      for (;;) {
        const head = readVarInt(buf, 0)
        if (!head || buf.length < head[1] + head[0]) return
        const body = buf.subarray(head[1], head[1] + head[0])
        buf = buf.subarray(head[1] + head[0])
        const [id, at] = readVarInt(body, 0) ?? [-1, 0]
        if (id === 0 && handshake) handshake = false
        else if (id === 0) {
          const json = Buffer.from(JSON.stringify(status()))
          socket.write(frame(0, Buffer.concat([varint(json.length), json])))
        } else if (id === 1) later(world.latency, () => socket.end(frame(1, body.subarray(at))))
      }
    })
  })

  const run = (line: string): string => {
    const [cmd = "", ...a] = line.trim().replace(/^\//, "").split(/\s+/)
    const names = world.players.map((p) => p.name)
    switch (cmd.toLowerCase()) {
      case "list":
        return `There are ${names.length} of a max of ${world.max} players online: ${names.join(", ")}`
      case "say":
      case "tellraw":
        return ""
      case "time": {
        const t = { day: 1000, noon: 6000, night: 13000, midnight: 18000 }[a[1] ?? ""] ?? Number(a[1])
        return a[0] === "set" && Number.isFinite(t) ? `Set the time to ${t}` : "The time is 6000"
      }
      case "weather":
        return `Set the weather to ${a[0] === "thunder" ? "rain & thunder" : (a[0] ?? "clear")}`
      case "whitelist":
        if (a[0] === "list") return `There are ${whitelist.size} whitelisted player(s): ${[...whitelist].join(", ")}`
        if (a[0] === "add") {
          if (whitelist.has(a[1] ?? "")) return "Player is already whitelisted"
          whitelist.add(a[1] ?? "")
          return `Added ${a[1]} to the whitelist`
        }
        if (a[0] === "remove")
          return whitelist.delete(a[1] ?? "") ? `Removed ${a[1]} from the whitelist` : "Player is not whitelisted"
        return `Whitelist is now turned ${a[0] === "off" ? "off" : "on"}`
      case "op":
        return `Made ${a[0]} a server operator`
      case "deop":
        return `Made ${a[0]} no longer a server operator`
      case "kick":
        return names.includes(a[0] ?? "")
          ? `Kicked ${a[0]}: ${a.slice(1).join(" ") || "Kicked by an operator"}`
          : "No player was found"
      case "seed":
        return "Seed: [-4172144997902289642]"
      case "difficulty":
        return a[0]
          ? `The difficulty has been set to ${a[0][0]?.toUpperCase()}${a[0].slice(1)}`
          : "The difficulty is Normal"
      case "gamemode":
        return a[1]
          ? `Set ${a[1]}'s game mode to ${a[0]?.[0]?.toUpperCase()}${a[0]?.slice(1)} Mode`
          : "No player was found"
      case "save-all":
        return "Saving the game (this may take a moment!)Saved the game"
      default:
        return `Unknown or incomplete command, see below for error${line.trim()}<--[HERE]`
    }
  }

  const rconServer = createServer((socket: Socket) => {
    let buf = Buffer.alloc(0)
    let authed = false
    const send = (id: number, type: number, body: string) => {
      const payload = Buffer.from(body, "utf8")
      const b = Buffer.alloc(14 + payload.length)
      b.writeInt32LE(10 + payload.length, 0)
      b.writeInt32LE(id, 4)
      b.writeInt32LE(type, 8)
      payload.copy(b, 12)
      socket.write(b)
    }
    socket.on("error", () => {})
    socket.on("data", (d: Buffer) => {
      buf = Buffer.concat([buf, d])
      while (buf.length >= 4 && buf.length >= 4 + buf.readInt32LE(0)) {
        const len = buf.readInt32LE(0)
        const id = buf.readInt32LE(4)
        const type = buf.readInt32LE(8)
        const body = buf.toString("utf8", 12, 2 + len)
        buf = buf.subarray(4 + len)
        if (type === 3) {
          authed = body === rconPassword
          send(authed ? id : -1, 2, "")
        } else if (!authed) socket.destroy()
        else if (type === 2) {
          const out = run(body)
          for (let i = 0; i === 0 || i < out.length; i += 4096) send(id, 0, out.slice(i, i + 4096))
        } else send(id, 0, `Unknown request ${type.toString(16)}`)
      }
    })
  })

  const bedrock = await bindUdp((msg, reply) => {
    if (!online || msg[0] !== 0x01 || msg.length < 33 || !msg.subarray(9, 25).equals(MAGIC)) return
    const b = world.bedrock
    const text = Buffer.from(
      `MCPE;${b.motd};${b.protocol};${b.version};${b.online};${b.max};${b.serverId};${b.map};${b.gamemode};1;19132;19133;`,
    )
    const head = Buffer.alloc(35)
    head[0] = 0x1c
    msg.copy(head, 1, 1, 9)
    head.writeBigUInt64BE(BigInt(b.serverId), 9)
    MAGIC.copy(head, 17)
    head.writeUInt16BE(text.length, 33)
    later(b.latency, () => reply(Buffer.concat([head, text])))
  }, 19132)

  const challenge = 9513307
  const query = await bindUdp((msg, reply) => {
    if (!online || msg.length < 7 || msg[0] !== 0xfe || msg[1] !== 0xfd) return
    const session = msg.subarray(3, 7)
    if (msg[2] === 9) return reply(Buffer.concat([Buffer.from([9]), session, Buffer.from(`${challenge}\0`)]))
    if (msg[2] !== 0 || msg.length < 11 || msg.readInt32BE(7) !== challenge) return
    const kv: [string, string][] = [
      ["hostname", world.hostname],
      ["gametype", "SMP"],
      ["game_id", "MINECRAFT"],
      ["version", world.gameVersion],
      ["plugins", `${world.software}${world.plugins.length ? `: ${world.plugins.join("; ")}` : ""}`],
      ["map", world.map],
      ["numplayers", String(world.players.length)],
      ["maxplayers", String(world.max)],
      ["hostport", "25565"],
      ["hostip", "127.0.0.1"],
    ]
    const out = Buffer.concat([
      Buffer.from([0]),
      session,
      Buffer.from("splitnum\0\x80\0", "latin1"),
      Buffer.from(
        `${kv.map(([k, v]) => `${k}\0${v}\0`).join("")}\0\x01player_\0\0${world.players.map((p) => `${p.name}\0`).join("")}\0`,
      ),
    ])
    later(world.latency, () => reply(out))
  }, 0)

  const javaPort = await listen(javaServer)
  const rconPort = await listen(rconServer)
  const close = (s: Server) => new Promise<void>((r) => (s.listening ? s.close(() => r()) : r()))

  return {
    host: "127.0.0.1",
    javaPort,
    bedrockPort: bedrock.address().port,
    queryPort: query.address().port,
    rconPort,
    rconPassword,
    world,
    async setOnline(on: boolean) {
      if (on === online) return
      online = on
      if (on) await Promise.all([listen(javaServer, javaPort), listen(rconServer, rconPort)])
      else await Promise.all([close(javaServer), close(rconServer)])
    },
    setPlayers(list: (string | Player)[]) {
      world.players = list.map((p) =>
        typeof p === "string" ? { name: p, id: dashed(PLAYERS.find((x) => x.name === p)?.id ?? hex(p, "md5")) } : p,
      )
    },
    async stop() {
      await Promise.all([close(javaServer), close(rconServer)])
      bedrock.close()
      query.close()
    },
  }
}

export type FakeMinecraft = Awaited<ReturnType<typeof startMinecraft>>

export const minecraftOptions = (fake: FakeMinecraft) => ({
  servers: {
    survival: {
      host: "play.example.com",
      queryPort: fake.queryPort,
      rcon: { host: fake.host, port: fake.rconPort, password: fake.rconPassword },
    },
    "play.example.com": { host: "play.example.com", queryPort: fake.queryPort },
    "pe.example.com": {
      host: "pe.example.com",
      edition: "bedrock" as const,
      ...(fake.bedrockPort !== 19132 && { port: fake.bedrockPort }),
    },
  },
})

const dns = { hosts: new Map<string, string>(), srv: new Map<string, { name: string; port: number }>() }
const real = { lookup: promises.lookup, resolveSrv: promises.resolveSrv }
Object.assign(promises, {
  lookup: (host: string, o?: { all?: boolean }) => {
    const address = dns.hosts.get(host.toLowerCase())
    if (!address) return real.lookup(host, o as never)
    return Promise.resolve(o?.all ? [{ address, family: 4 }] : { address, family: 4 })
  },
  resolveSrv: (name: string) => {
    const r = dns.srv.get(name.toLowerCase())
    return r ? Promise.resolve([{ ...r, priority: 0, weight: 5 }]) : real.resolveSrv(name)
  },
})
syncBuiltinESMExports()
type Build = {
  module(name: string, fn: () => { loader: string; exports: unknown }): void
  onLoad(o: { filter: RegExp }, fn: (a: { path: string }) => { contents: string; loader: string }): void
}
;(globalThis as { Bun?: { plugin(p: { name: string; setup(b: Build): void }): void } }).Bun?.plugin({
  name: "defeat-sim-dns",
  setup(build) {
    build.module("defeat-sim-dns", () => ({ loader: "object", exports: { ...promises } }))
    build.onLoad({ filter: /(DefeatMinecraft|defeat\.minecraft)[\\/](src|dist)[\\/][^\\/]+\.[jt]s$/ }, (a) => ({
      contents: readFileSync(a.path, "utf8").replace(/from "node:dns\/promises"/g, 'from "defeat-sim-dns"'),
      loader: a.path.endsWith(".ts") ? "ts" : "js",
    }))
  },
})

export const useFakeDns = (fake: FakeMinecraft) => {
  for (const h of ["play.example.com", "pe.example.com"]) dns.hosts.set(h, fake.host)
  dns.srv.set("_minecraft._tcp.play.example.com", { name: "play.example.com", port: fake.javaPort })
}
