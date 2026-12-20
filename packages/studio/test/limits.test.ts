import { describe, expect, test } from "bun:test"
import { validateMessage } from "../src/core/limits"
import type { Component, DesignerDoc, MessagePayload, ModalPayload } from "../src/core/types"

const msg = (message: MessagePayload): DesignerDoc => ({ version: 1, kind: "message", name: "t", message })
const modal = (m: ModalPayload): DesignerDoc => ({ version: 1, kind: "modal", name: "t", modal: m })
const paths = (doc: DesignerDoc) => validateMessage(doc).map((i) => i.path)
const btn = (id: string): Component => ({ type: 2, style: 1, custom_id: id, label: id })

describe("validateMessage", () => {
  test("a valid message has no issues", () => {
    expect(
      validateMessage(
        msg({
          content: "hi",
          embeds: [{ title: "T", fields: [{ name: "a", value: "b" }] }],
          components: [{ type: 1, components: [btn("a"), btn("b")] }],
        }),
      ),
    ).toEqual([])
  })

  test("content, embed and field lengths", () => {
    expect(paths(msg({ content: "x".repeat(2001) }))).toEqual(["content"])
    const issues = paths(
      msg({
        embeds: [
          {
            title: "x".repeat(257),
            description: "x".repeat(4097),
            footer: { text: "x".repeat(2049) },
            author: { name: "x".repeat(257) },
            fields: [{ name: "x".repeat(257), value: "x".repeat(1025) }],
          },
        ],
      }),
    )
    expect(issues).toContain("embeds[0].title")
    expect(issues).toContain("embeds[0].description")
    expect(issues).toContain("embeds[0].footer.text")
    expect(issues).toContain("embeds[0].author.name")
    expect(issues).toContain("embeds[0].fields[0].name")
    expect(issues).toContain("embeds[0].fields[0].value")
    expect(issues).toContain("embeds")
  })

  test("6000 characters across embeds, 10 embeds, 25 fields", () => {
    const big = { description: "x".repeat(4000) }
    expect(paths(msg({ embeds: [big, big] }))).toEqual(["embeds"])
    expect(paths(msg({ embeds: Array.from({ length: 11 }, () => ({ title: "t" })) }))).toEqual(["embeds"])
    const fields = Array.from({ length: 26 }, () => ({ name: "a", value: "b" }))
    expect(paths(msg({ embeds: [{ fields }] }))).toEqual(["embeds[0].fields"])
  })

  test("action rows: 5 rows, 5 buttons, selects alone, empty rows", () => {
    const rows = Array.from({ length: 6 }, (_, i) => ({ type: 1, components: [btn(`b${i}`)] }))
    expect(paths(msg({ components: rows }))).toEqual(["components"])
    const six = Array.from({ length: 6 }, (_, i) => btn(`c${i}`))
    expect(paths(msg({ components: [{ type: 1, components: six }] }))).toEqual(["components[0]"])
    const mixed = [btn("x"), { type: 5, custom_id: "u" }]
    expect(paths(msg({ components: [{ type: 1, components: mixed }] }))).toEqual(["components[0]"])
    expect(paths(msg({ content: "x", components: [{ type: 1, components: [] }] }))).toEqual(["components[0]"])
  })

  test("buttons: labels, link URL, premium SKU, custom ID length", () => {
    const row = (c: Component) => msg({ components: [{ type: 1, components: [c] }] })
    expect(paths(row({ type: 2, style: 1, custom_id: "a", label: "x".repeat(81) }))).toEqual([
      "components[0].components[0].label",
    ])
    expect(paths(row({ type: 2, style: 5, label: "L" }))).toEqual(["components[0].components[0].url"])
    expect(paths(row({ type: 2, style: 6 }))).toEqual(["components[0].components[0].sku_id"])
    expect(paths(row({ type: 2, style: 1, custom_id: "x".repeat(101), label: "a" }))).toEqual([
      "components[0].components[0].custom_id",
    ])
    expect(paths(row({ type: 2, style: 1, custom_id: "a" }))).toEqual(["components[0].components[0]"])
  })

  test("duplicate custom IDs", () => {
    const issues = validateMessage(
      msg({
        components: [
          { type: 1, components: [btn("same")] },
          { type: 1, components: [btn("same")] },
        ],
      }),
    )
    expect(issues).toEqual([
      {
        path: "components[1].components[0].custom_id",
        message: 'Custom ID "same" is already used by components[0].components[0]',
      },
    ])
  })

  test("select menus: options, values, placeholder", () => {
    const sel = (c: Partial<Component>) =>
      msg({ components: [{ type: 1, components: [{ type: 3, custom_id: "s", ...c }] }] })
    expect(paths(sel({}))).toEqual(["components[0].components[0].options"])
    const options = Array.from({ length: 26 }, (_, i) => ({ label: `l${i}`, value: `v${i}` }))
    expect(paths(sel({ options }))).toEqual(["components[0].components[0].options"])
    const two = [
      { label: "a", value: "v" },
      { label: "b", value: "v" },
    ]
    expect(paths(sel({ options: two }))).toEqual(["components[0].components[0].options[1].value"])
    expect(paths(sel({ options: [{ label: "a", value: "a" }], min_values: 2, max_values: 1 }))).toEqual([
      "components[0].components[0].min_values",
    ])
    expect(paths(sel({ options: [{ label: "a", value: "a" }], placeholder: "x".repeat(151) }))).toEqual([
      "components[0].components[0].placeholder",
    ])
  })

  test("Components V2: 40 components, text total, sections, no content", () => {
    const texts = Array.from({ length: 41 }, () => ({ type: 10, content: "a" }))
    expect(paths(msg({ flags: 32768, components: texts }))).toEqual(["components"])
    const long = Array.from({ length: 2 }, () => ({ type: 10, content: "x".repeat(2001) }))
    expect(paths(msg({ flags: 32768, components: long }))).toEqual(["components"])
    expect(paths(msg({ content: "x", flags: 32768, components: [{ type: 10, content: "a" }] }))).toEqual(["content"])
    expect(paths(msg({ components: [{ type: 9, components: [{ type: 10, content: "a" }] }] }))).toEqual([
      "components[0].accessory",
    ])
    expect(
      paths(msg({ components: [{ type: 17, components: [{ type: 17, components: [{ type: 10, content: "a" }] }] }] })),
    ).toEqual(["components[0].components[0]"])
    expect(paths(msg({ components: [{ type: 12, items: [] }] }))).toEqual(["components[0].items"])
    expect(paths(msg({ components: [{ type: 13, file: { url: "https://e.com/a" } }] }))).toEqual([
      "components[0].file.url",
    ])
  })

  test("modals: title, labels, text inputs, component count", () => {
    expect(
      validateMessage(
        modal({
          custom_id: "m",
          title: "Title",
          components: [{ type: 18, label: "Name", component: { type: 4, custom_id: "n", style: 1 } }],
        }),
      ),
    ).toEqual([])
    const issues = paths(
      modal({
        custom_id: "m",
        title: "x".repeat(46),
        components: [
          {
            type: 18,
            label: "x".repeat(46),
            description: "x".repeat(101),
            component: { type: 4, custom_id: "m", style: 3, min_length: 10, max_length: 5 },
          },
          { type: 18, label: "No component" },
          { type: 1, components: [] },
        ],
      }),
    )
    expect(issues).toEqual([
      "title",
      "components[0].label",
      "components[0].description",
      "components[0].component.custom_id",
      "components[0].component.style",
      "components[0].component.min_length",
      "components[1].component",
      "components[2]",
    ])
    const six = Array.from({ length: 6 }, (_, i) => ({ type: 10, content: `${i}` }))
    expect(paths(modal({ custom_id: "m", title: "t", components: six }))).toEqual(["components"])
  })
  test("collapsibles, overflow menus, color pickers and thumbnail sizes", () => {
    const item = (n: number) => ({ type: 26, label: `a${n}`, custom_id: `a${n}` })
    expect(
      paths(
        msg({
          flags: 32768,
          components: [
            { type: 24, items: [{ label: "", components: [] }] },
            {
              type: 24,
              items: Array.from({ length: 11 }, (_, i) => ({
                label: `i${i}`,
                components: [{ type: 10, content: "x" }],
              })),
            },
            {
              type: 1,
              components: [{ type: 25, groups: [{ components: Array.from({ length: 9 }, (_, i) => item(i)) }] }],
            },
            {
              type: 1,
              components: [
                {
                  type: 25,
                  groups: [{ components: [{ type: 26, style: 3, label: "L", custom_id: "x", url: "https://a" }] }],
                },
              ],
            },
            {
              type: 9,
              components: [{ type: 10, content: "s" }],
              accessory: { type: 11, media: { url: "https://i" }, size: 7 },
            },
          ],
        }),
      ),
    ).toEqual(
      expect.arrayContaining([
        "components[0].items[0].label",
        "components[0].items[0]",
        "components[1].items",
        "components[2].components[0].groups",
        "components[3].components[0].groups[0].components[0].custom_id",
        "components[4].accessory.size",
      ]),
    )
    expect(
      paths(
        modal({
          custom_id: "m",
          title: "M",
          components: [{ type: 18, label: "C", component: { type: 28, custom_id: "c", default: 0x1000000 } }],
        }),
      ),
    ).toEqual(["components[0].component.default"])
    expect(
      validateMessage(
        msg({
          flags: 32768,
          components: [
            { type: 24, items: [{ label: "A", components: [{ type: 1, components: [btn("a")] }] }] },
            {
              type: 9,
              components: [{ type: 10, content: "s" }],
              accessory: { type: 25, groups: [{ components: [item(1)] }] },
            },
          ],
        }),
      ),
    ).toEqual([])
  })
})
