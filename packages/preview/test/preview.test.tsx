import { expect, test } from "bun:test"
import type { ReactNode } from "react"
import { renderToString } from "react-dom/server"
import { MessagePreview, ModalPreview, PreviewProvider, type World } from "../src"

const render = (node: ReactNode) => renderToString(node).replaceAll("<!-- -->", "")

const world: World = {
  guild: { id: "1", name: "Guild" },
  bot: { id: "2", name: "Defeat" },
  author: { id: "3", name: "alice", displayName: "Alice" },
  users: [],
  roles: [{ id: "4", name: "Mods", color: 0xff0000 }],
  channels: [{ id: "5", name: "general", type: 0 }],
  emojis: [],
}

test("embed", () => {
  const html = render(
    <PreviewProvider world={world} asset={(url) => `/cdn/${url}`}>
      <MessagePreview
        message={{
          content: "hi <@3> in <#5>",
          embeds: [{ title: "Leaderboard", description: "**1.** <@&4>", color: 0x5865f2, image: { url: "a.png" } }],
        }}
      />
    </PreviewProvider>,
  )
  expect(html).toContain("Defeat")
  expect(html).toContain("@Alice")
  expect(html).toContain("#general")
  expect(html).toContain("@Mods")
  expect(html).toContain("Leaderboard")
  expect(html).toContain('src="/cdn/a.png"')
  expect(html).toContain("border-left-color:#5865f2")
})

test("components v2 container", () => {
  const html = render(
    <MessagePreview
      message={{
        flags: 32768,
        components: [
          {
            type: 17,
            accent_color: 0xff0000,
            components: [
              { type: 10, content: "## Shop" },
              { type: 14 },
              { type: 1, components: [{ type: 2, style: 1, label: "Buy", custom_id: "buy" }] },
            ],
          },
        ],
      }}
      onClick={() => {}}
    />,
  )
  expect(html).toContain("Shop")
  expect(html).toContain("box-shadow:inset 4px 0 0 #ff0000")
  expect(html).toMatch(/<button[^>]*>Buy<\/button>/)
})

test("modal", () => {
  const modal = {
    title: "Feedback",
    components: [
      { type: 18, label: "Your feedback", component: { type: 4, custom_id: "text", style: 2, required: true } },
      {
        type: 18,
        label: "Rating",
        component: { type: 21, custom_id: "rate", options: [{ label: "Good", value: "g", default: true }] },
      },
    ],
  }
  const still = render(<ModalPreview modal={modal} />)
  expect(still).toContain("Feedback")
  expect(still).toContain("Cancel")
  expect(still).not.toContain("<textarea")
  const live = render(<ModalPreview modal={modal} onSubmitModal={() => {}} />)
  expect(live).toContain("<textarea")
  expect(live).toContain("Good")
})

test("media gallery layouts", () => {
  const gallery = (n: number) =>
    render(
      <MessagePreview
        message={{
          components: [{ type: 12, items: Array.from({ length: n }, (_, i) => ({ media: { url: `${i}.png` } })) }],
        }}
      />,
    )
  expect(gallery(3)).toContain("grid-cols-[2fr_1fr]")
  expect(gallery(4).match(/aspect-\[298\/173\]/g)).toHaveLength(4)
  const five = gallery(5)
  expect(five.match(/col-span-3 aspect-square/g)).toHaveLength(2)
  expect(five.match(/col-span-2 aspect-square/g)).toHaveLength(3)
  const ten = gallery(10)
  expect(ten.match(/col-span-6 aspect-\[12\/5\]/g)).toHaveLength(1)
  expect(ten.match(/col-span-2 aspect-square/g)).toHaveLength(9)
})

test("separators", () => {
  const html = render(
    <MessagePreview
      message={{
        components: [
          { type: 14, divider: true, spacing: 2 },
          { type: 14, divider: false, spacing: 1 },
        ],
      }}
    />,
  )
  expect(html).toMatch(/<hr class="[^"]*border-\(--dc-divider\)[^"]*my-2/)
  expect(html).toMatch(/<hr class="[^"]*border-transparent/)
})

test("timestamps follow the viewer's time zone unless one is given", () => {
  const at = "2026-12-18T01:30:00.000Z"
  const seconds = Date.parse(at) / 1000
  const message = { content: `<t:${seconds}:t>`, embeds: [{ title: "T", timestamp: at }] }
  const zoned = (timeZone?: string) =>
    render(
      <PreviewProvider timeZone={timeZone}>
        <MessagePreview message={message} />
      </PreviewProvider>,
    )
  const utc = zoned("UTC")
  expect(utc).toContain("12/18/2026 1:30 AM")
  expect(utc.match(/1:30 AM/g)).toHaveLength(2)
  const tokyo = zoned("Asia/Tokyo")
  expect(tokyo).toContain("12/18/2026 10:30 AM")
  expect(tokyo.match(/10:30 AM/g)).toHaveLength(2)
  const local = new Date(at)
  const time = local.toLocaleString("en-US", { timeStyle: "short" })
  expect(zoned()).toContain(`${local.toLocaleDateString("en-US")} ${time}`)
})

test("modal fields are labelled", () => {
  const html = render(
    <ModalPreview
      modal={{
        title: "Feedback",
        components: [
          {
            type: 18,
            label: "Your feedback",
            description: "Be kind",
            component: { type: 4, custom_id: "text", style: 2, required: true },
          },
          { type: 1, components: [{ type: 4, custom_id: "old", label: "Old style", style: 1 }] },
        ],
      }}
      onSubmitModal={() => {}}
    />,
  )
  const field = html.match(/<label id="[^"]+" for="([^"]+)"[^>]*>Your feedback/)?.[1]
  expect(field).toBeString()
  expect(html).toMatch(new RegExp(`<textarea id="${field}" name="text"[^>]*aria-describedby="${field}-description"`))
  expect(html).toContain(`<div id="${field}-description"`)
  const old = html.match(/<label for="([^"]+)"[^>]*>Old style/)?.[1]
  expect(html).toMatch(new RegExp(`<input id="${old}"[^>]*name="old"`))
})

test("simulated avatars fall back to Discord's default avatars", () => {
  const html = render(
    <MessagePreview
      message={{
        embeds: [
          {
            author: { name: "a", icon_url: "https://cdn.discordapp.com/avatars/118000000000000101/abc.png" },
            thumbnail: { url: "https://cdn.discordapp.com/avatars/398925353025183745/abc.png" },
          },
        ],
      }}
    />,
  )
  expect(html).not.toContain("avatars/118000000000000101")
  expect(html).toMatch(/embed\/avatars\/[0-5]\.png/)
  expect(html).toContain("avatars/398925353025183745/abc.png")
})

test("collapsibles, overflow menus, thumbnail sizes and color pickers", () => {
  const html = render(
    <MessagePreview
      message={{
        flags: 32768,
        components: [
          {
            type: 24,
            items: [
              {
                label: "Patch 1.2",
                description: "Today",
                expanded: true,
                components: [{ type: 10, content: "Open part" }],
              },
              { label: "Patch 1.1", components: [{ type: 10, content: "Closed part" }] },
            ],
          },
          {
            type: 9,
            components: [{ type: 10, content: "s" }],
            accessory: { type: 11, media: { url: "https://i.png" }, size: 4 },
          },
          {
            type: 1,
            components: [{ type: 25, groups: [{ components: [{ type: 26, label: "Kick", custom_id: "kick" }] }] }],
          },
        ],
      }}
    />,
  )
  expect(html).toContain("Patch 1.2")
  expect(html).toContain("Today")
  expect(html).toContain("Open part")
  expect(html).not.toContain("Closed part")
  expect(html).toMatch(/aria-expanded="false"[^>]*>.*Patch 1.1/)
  expect(html).toMatch(/class="size-12 rounded-lg/)
  expect(html).toContain('aria-label="More"')
  expect(html).not.toContain("Kick")
  const modal = render(
    <ModalPreview
      modal={{
        title: "Theme",
        components: [{ type: 18, label: "Color", component: { type: 28, custom_id: "c", default: 0x5865f2 } }],
      }}
      onSubmitModal={() => {}}
    />,
  )
  expect(modal).toContain("#5865F2")
})
