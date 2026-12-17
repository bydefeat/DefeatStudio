import { createHash } from "node:crypto"
import { crc32, deflateSync } from "node:zlib"

type Rgba = [number, number, number, number]

export const png = (width: number, height: number, pixel: (x: number, y: number) => Rgba) => {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) raw.set(pixel(x, y), y * (width * 4 + 1) + 1 + x * 4)
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length)
    out.write(type, 4)
    data.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width)
  head.writeUInt32BE(height, 4)
  head.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

export const hex = (text: string, alg = "sha256") => createHash(alg).update(text).digest("hex")

const player = (name: string, id: string, extra: { skin?: string; cape?: boolean; slim?: boolean } = {}) => ({
  name,
  id,
  skin: extra.skin ?? hex(`${name}:skin`),
  cape: extra.cape ? hex(`${name}:cape`) : undefined,
  slim: !!extra.slim,
})

export const PLAYERS = [
  player("Notch", "069a79f444e94726a5befca90e38aaf5", {
    skin: "292009a4925b58f02c77dadc3ecef07ea4c7472f64e0fdc32ce5522489362680",
  }),
  player("jeb_", "853c80ef3c3749fdaa49938b674adae6", { cape: true }),
  player("Alice", "4566e69fc90748ee8d71d7ba5aa00d20", { slim: true }),
  player("Bob", "e7c3d7b22b5f4f6c9d1a0e5d8f7c6b42"),
  player("Carol", "1b2c3d4e5f6047188293a4b5c6d7e8f9", { slim: true }),
]

const FACE = ["HHHHHHHH", "HHHHHHHH", "HSSSSSSH", "SSSSSSSS", "SWESSEWS", "SSSNNSSS", "SSMMMMSS", "SSSSSSSS"]
const BODY = [
  ...FACE.map((r) => `    ${r}    `),
  ...Array.from({ length: 12 }, (_, i) => (i < 4 ? "CCCCTTTTTTTTCCCC" : "SSSSTTTTTTTTSSSS")),
  ...Array.from({ length: 12 }, () => "    PPPPPPPP    "),
]

const palette = (id: string): Record<string, Rgba> => {
  const h = Buffer.from(hex(id), "hex")
  const c = (i: number): Rgba => [h[i] as number, h[i + 1] as number, h[i + 2] as number, 255]
  return {
    H: c(0),
    S: [222, 170, 140, 255],
    W: [255, 255, 255, 255],
    E: c(3),
    N: [190, 130, 100, 255],
    M: [150, 80, 70, 255],
    T: c(6),
    C: c(6),
    P: c(9),
    " ": [0, 0, 0, 0],
  }
}

const paint = (rows: string[], id: string, width: number, height: number) => {
  const p = palette(id)
  const w = rows[0]?.length ?? 1
  return png(
    width,
    height,
    (x, y) => p[rows[Math.floor((y * rows.length) / height)]?.[Math.floor((x * w) / width)] ?? " "] ?? [0, 0, 0, 0],
  )
}

const skin = (id: string) => {
  const p = palette(id)
  return png(64, 64, (x, y) => {
    if (x >= 8 && x < 16 && y >= 8 && y < 16) return p[FACE[y - 8]?.[x - 8] ?? " "] as Rgba
    if (x >= 8 && x < 16 && y < 8) return p.H as Rgba
    if (x >= 20 && x < 28 && y >= 20 && y < 32) return p.T as Rgba
    if (y >= 20 && y < 32 && x < 16) return p.P as Rgba
    return [0, 0, 0, 0]
  })
}

const json = (body: unknown, status = 200) => Response.json(body, { status })
const image = (bytes: Buffer) => new Response(new Uint8Array(bytes), { headers: { "content-type": "image/png" } })
const find = (key: string) =>
  PLAYERS.find((p) => p.id === key.replace(/-/g, "").toLowerCase() || p.name.toLowerCase() === key.toLowerCase())

const textures = (p: (typeof PLAYERS)[number]) =>
  btoa(
    JSON.stringify({
      timestamp: 1765929600000,
      profileId: p.id,
      profileName: p.name,
      textures: {
        SKIN: {
          url: `http://textures.minecraft.net/texture/${p.skin}`,
          ...(p.slim && { metadata: { model: "slim" } }),
        },
        ...(p.cape && { CAPE: { url: `http://textures.minecraft.net/texture/${p.cape}` } }),
      },
    }),
  )

export const mojangFetch = (input: string | URL | Request, _init?: RequestInit): Response | undefined => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const parts = url.pathname.split("/").filter(Boolean)
  const last = decodeURIComponent(parts.at(-1) ?? "")
  if (url.hostname === "api.mojang.com" && parts[0] === "users") {
    const p = find(last)
    return p
      ? json({ id: p.id, name: p.name })
      : json({ path: url.pathname, errorMessage: `Couldn't find any profile with name ${last}` }, 404)
  }
  if (url.hostname === "sessionserver.mojang.com") {
    const p = find(last)
    return p
      ? json({ id: p.id, name: p.name, properties: [{ name: "textures", value: textures(p) }], profileActions: [] })
      : new Response(null, { status: 204 })
  }
  if (url.hostname === "textures.minecraft.net") {
    const p = PLAYERS.find((x) => x.skin === last || x.cape === last)
    return p
      ? image(p.cape === last ? png(64, 32, () => [180, 30, 30, 255]) : skin(p.id))
      : new Response("Not found", { status: 404 })
  }
  if (url.hostname === "mc-heads.net" && (parts[0] === "avatar" || parts[0] === "body")) {
    const id = find(parts[1] ?? "")?.id ?? parts[1] ?? "steve"
    const size = Math.min(512, Math.max(8, Number(parts[2]) || (parts[0] === "body" ? 128 : 64)))
    return image(parts[0] === "body" ? paint(BODY, id, size / 2, size) : paint(FACE, id, size, size))
  }
  return undefined
}
