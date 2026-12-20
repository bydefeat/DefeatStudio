import { afterAll, beforeAll, expect, test } from "bun:test"
import { GlobalRegistrator } from "@happy-dom/global-registrator"

beforeAll(() => GlobalRegistrator.register())
afterAll(() => GlobalRegistrator.unregister())

test("buttons, selects and modals call back", async () => {
  const { act } = await import("react")
  const { createRoot } = await import("react-dom/client")
  const { Messages } = await import("../src")
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const calls: unknown[][] = []
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  const click = (el: Element | undefined | null) =>
    act(() => {
      el?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    })
  const byText = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(text))
  await act(() =>
    root.render(
      <Messages
        replies={[
          {
            components: [
              { type: 1, components: [{ type: 2, style: 1, label: "Go", custom_id: "go" }] },
              {
                type: 1,
                components: [{ type: 3, custom_id: "pick", options: [{ label: "Red", value: "r" }] }],
              },
            ],
          },
          {
            modal: {
              title: "Form",
              custom_id: "f",
              components: [
                { type: 18, label: "Name", component: { type: 4, custom_id: "name", value: "Bo" } },
                { type: 18, label: "Agree", component: { type: 23, custom_id: "ok" } },
              ],
            },
          },
        ]}
        onClick={(c) => calls.push(["click", c.custom_id])}
        onSelect={(c, values) => calls.push(["select", c.custom_id, values])}
        onSubmitModal={(m, values) => calls.push(["submit", m.custom_id, values])}
      />,
    ),
  )
  await click(byText("Go"))
  await click(byText("Make a selection"))
  await click(byText("Red"))
  await click(byText("Agree"))
  await click(byText("Submit"))
  expect(calls).toEqual([
    ["click", "go"],
    ["select", "pick", ["r"]],
    ["submit", "f", { name: "Bo", ok: true }],
  ])
  expect(host.textContent).not.toContain("Form")
  await act(() => root.unmount())
})

test("selects and modals reset when their payload changes", async () => {
  const { act } = await import("react")
  const { createRoot } = await import("react-dom/client")
  const { Messages } = await import("../src")
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  const click = (el: Element | undefined | null) =>
    act(() => {
      el?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    })
  const byText = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(text))
  const select = (placeholder: string) => ({
    components: [
      {
        type: 1,
        components: [{ type: 3, custom_id: "pick", placeholder, options: [{ label: "Red", value: "r" }] }],
      },
    ],
  })
  const modal = (value: string) => ({
    modal: {
      title: "Form",
      custom_id: "f",
      components: [{ type: 18, label: "Name", component: { type: 4, custom_id: "name", value } }],
    },
  })
  const show = (placeholder: string, value: string) =>
    act(() =>
      root.render(
        <Messages replies={[select(placeholder), modal(value)]} onSelect={() => {}} onSubmitModal={() => {}} />,
      ),
    )
  await show("Choose", "Bo")
  await click(byText("Choose"))
  await click(byText("Red"))
  expect(byText("Red")?.textContent).toBe("Red")
  await click(byText("Cancel"))
  expect(host.querySelector("input")).toBeNull()
  await show("Choose", "Bo")
  expect(byText("Choose")).toBeUndefined()
  expect(host.querySelector("input")).toBeNull()
  await show("Choose again", "Al")
  expect(byText("Choose again")).toBeDefined()
  expect(host.querySelector("input")?.value).toBe("Al")
  await act(() => root.unmount())
})

test("spoilers stay hidden on hover and open on click", async () => {
  const { act } = await import("react")
  const { createRoot } = await import("react-dom/client")
  const { MessagePreview } = await import("../src")
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  await act(() =>
    root.render(
      <MessagePreview
        message={{
          content: "before ||secret|| after",
          components: [{ type: 17, spoiler: true, components: [{ type: 10, content: "boxed" }] }],
        }}
      />,
    ),
  )
  const spoilers = () => host.querySelectorAll("[data-spoiler]")
  expect(spoilers().length).toBe(2)
  const text = spoilers()[0] as HTMLElement
  expect(text.querySelector("[aria-hidden]")?.className).toContain("opacity-0")
  expect(text.className).not.toContain("hover:bg-")
  await act(() => {
    text.dispatchEvent(new MouseEvent("click", { bubbles: true }))
  })
  expect(spoilers().length).toBe(1)
  await act(() => {
    spoilers()[0]?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
  })
  expect(spoilers().length).toBe(0)
  expect(host.textContent).toContain("secret")
  await act(() => root.unmount())
  host.remove()
})

test("custom emoji have no native tooltip", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server")
  const { MessagePreview } = await import("../src")
  const html = renderToStaticMarkup(<MessagePreview message={{ content: "hi <:wave:112233445566778899>" }} />)
  expect(html).toContain('alt=":wave:"')
  expect(html).not.toContain("title=")
})

test("collapsible items toggle and overflow menu items call back", async () => {
  const { act } = await import("react")
  const { createRoot } = await import("react-dom/client")
  const { Messages } = await import("../src")
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const calls: unknown[] = []
  const host = document.createElement("div")
  document.body.append(host)
  const root = createRoot(host)
  const click = (el: Element | undefined | null) =>
    act(() => {
      el?.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    })
  const byText = (text: string) => [...host.querySelectorAll("button, a")].find((b) => b.textContent?.includes(text))
  await act(() =>
    root.render(
      <Messages
        replies={[
          {
            flags: 32768,
            components: [
              { type: 24, items: [{ label: "Notes", components: [{ type: 10, content: "Hidden text" }] }] },
              {
                type: 1,
                components: [
                  {
                    type: 25,
                    groups: [
                      { label: "More", components: [{ type: 26, label: "Kick", custom_id: "kick" }] },
                      {
                        components: [
                          { type: 26, label: "Off", custom_id: "off", disabled: true },
                          { type: 26, style: 3, label: "Docs", url: "https://x.y" },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ]}
        onClick={(c) => calls.push(c.custom_id)}
      />,
    ),
  )
  expect(host.textContent).not.toContain("Hidden text")
  await click(byText("Notes"))
  expect(host.textContent).toContain("Hidden text")
  await click(byText("Notes"))
  expect(host.textContent).not.toContain("Hidden text")
  await click(host.querySelector('[aria-label="More"]'))
  expect(host.querySelector('[role="menu"]')?.textContent).toContain("More")
  expect(byText("Docs")?.getAttribute("href")).toBe("https://x.y")
  await click(byText("Off"))
  expect(calls).toEqual([])
  await click(byText("Kick"))
  expect(calls).toEqual(["kick"])
  expect(host.querySelector('[role="menu"]')).toBeNull()
  await act(() => root.unmount())
})
