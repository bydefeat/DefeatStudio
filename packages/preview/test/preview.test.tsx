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
  expect(html).toContain("border-left-color:#ff0000")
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
