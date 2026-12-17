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
