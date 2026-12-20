import { describe, expect, test } from "bun:test"
import { escapeText, messageCode } from "../src/core/message"
import type { DesignerDoc, MessagePayload, ModalPayload } from "../src/core/types"
import { docOf, errorsOf, GUIDES, guideExamples, runText } from "./helpers"

const msg = (message: MessagePayload): DesignerDoc => ({ version: 1, kind: "message", name: "t", message })
const modal = (m: ModalPayload): DesignerDoc => ({ version: 1, kind: "modal", name: "t", modal: m })

describe("escapeText", () => {
  test("escapes DefeatScript syntax characters", () => {
    expect(escapeText("a;b[c]d\\e")).toBe("a\\;b\\[c\\]d\\\\e")
    expect(escapeText("costs $5")).toBe("costs \\$5")
  })

  test("passes known variables and calls through", () => {
    expect(escapeText("Hi $username!")).toBe("Hi $username!")
    expect(escapeText("Coins: $getUserVar[coins;$authorID] ;)")).toBe("Coins: $getUserVar[coins;$authorID] \\;)")
    expect(escapeText("$!username $#authorID")).toBe("$!username $#authorID")
  })

  test("escapes unknown functions and calls missing their brackets", () => {
    expect(escapeText("$notAFunction")).toBe("\\$notAFunction")
    expect(escapeText("$setUserVar: failed")).toBe("\\$setUserVar: failed")
    expect(escapeText("$getUserVar[coins")).toBe("\\$getUserVar\\[coins")
  })

  test("function names are case-sensitive like DefeatScript, so other casings stay literal", async () => {
    expect(escapeText("Try $Ping or $USERNAME")).toBe("Try \\$Ping or \\$USERNAME")
    expect(errorsOf(escapeText("Try $Ping or $USERNAME"))).toEqual([])
    expect(await runText(escapeText("Try $Ping or $USERNAME"))).toBe("Try $Ping or $USERNAME")
  })

  test("escaped text evaluates back to itself, at top level and inside arguments", async () => {
    const samples = ["a;b", "[x]", "]]", "back\\slash", "$5 and $ alone", "semi;colon]and[brackets", "\\x"]
    for (const s of samples) {
      expect(await runText(escapeText(s))).toBe(s)
      expect(await runText(`$let[v;${escapeText(s)}]$get[v]`)).toBe(s)
    }
  })
})

describe("messageCode", () => {
  test("classic embed with every field", () => {
    const code = messageCode(
      msg({
        content: "Hello; world",
        embeds: [
          {
            title: "Title",
            url: "https://e.com",
            author: { name: "Author", icon_url: "https://e.com/a.png", url: "https://e.com/a" },
            description: "Desc",
            color: 0x5865f2,
            thumbnail: { url: "https://e.com/t.png" },
            image: { url: "https://e.com/i.png" },
            fields: [
              { name: "A", value: "1", inline: true },
              { name: "B", value: "2", inline: false },
            ],
            footer: { text: "Foot", icon_url: "https://e.com/f.png" },
            timestamp: "2026-01-02T03:04:05.000Z",
          },
          { description: "Second" },
        ],
      }),
    )
    expect(code).toBe(
      [
        "$title[Title;https://e.com]",
        "$author[Author;https://e.com/a.png;https://e.com/a]",
        "$description[Desc]",
        "$color[#5865f2]",
        "$thumbnail[https://e.com/t.png]",
        "$image[https://e.com/i.png]",
        "$addField[A;1;true]",
        "$addField[B;2]",
        "$footer[Foot;https://e.com/f.png]",
        `$timestamp[${Date.parse("2026-01-02T03:04:05.000Z")}]`,
        "$description[Second;1]",
        "Hello\\; world",
      ].join("\n"),
    )
    expect(errorsOf(code)).toEqual([])
  })

  test("buttons in every style and every select menu", () => {
    const code = messageCode(
      msg({
        content: "Pick",
        components: [
          {
            type: 1,
            components: [
              { type: 2, style: 1, custom_id: "a", label: "A", emoji: { name: "🔥" } },
              { type: 2, style: 2, custom_id: "b", label: "B", disabled: true },
              {
                type: 2,
                style: 3,
                custom_id: "c",
                label: "C",
                emoji: { id: "123456789012345678", name: "x", animated: true },
              },
              { type: 2, style: 4, custom_id: "d", label: "D" },
              { type: 2, style: 5, url: "https://e.com", label: "Link" },
            ],
          },
          { type: 1, components: [{ type: 2, style: 6, sku_id: "999" }] },
          {
            type: 1,
            components: [
              {
                type: 3,
                custom_id: "s",
                placeholder: "Choose",
                min_values: 1,
                max_values: 2,
                options: [
                  { label: "One", value: "1", description: "first", emoji: { name: "1️⃣" }, default: true },
                  { label: "Two", value: "2" },
                ],
              },
            ],
          },
          {
            type: 1,
            components: [
              {
                type: 7,
                custom_id: "m",
                default_values: [
                  { id: "1", type: "user" },
                  { id: "2", type: "role" },
                ],
              },
            ],
          },
          { type: 1, components: [{ type: 8, custom_id: "ch", channel_types: [0, 5] }] },
        ],
      }),
    )
    expect(code).toBe(
      [
        "$addActionRow",
        "$addButton[a;A;Primary;🔥]",
        "$addButton[b;B;Secondary;;true]",
        "$addButton[c;C;Success;<a:x:123456789012345678>]",
        "$addButton[d;D;Danger]",
        "$addButton[https://e.com;Link;Link]",
        "$addActionRow",
        "$addButton[999;;Premium]",
        "$addActionRow",
        "$addStringSelectMenu[s;Choose;;1;2]",
        "$addOption[One;first;1;1️⃣;true]",
        "$addOption[Two;;2]",
        "$addActionRow",
        "$addMentionableSelectMenu[m]",
        "$addDefaultUserOption[1]",
        "$addDefaultRoleOption[2]",
        "$addActionRow",
        "$addChannelSelectMenu[ch]",
        "$addChannelType[GuildText;GuildAnnouncement]",
        "Pick",
      ].join("\n"),
    )
    expect(errorsOf(code)).toEqual([])
  })

  test("Components V2", () => {
    const code = messageCode(
      msg({
        flags: 32768,
        components: [
          {
            type: 17,
            accent_color: 0xff0000,
            spoiler: true,
            components: [
              { type: 10, content: "# Hi $username" },
              {
                type: 9,
                components: [{ type: 10, content: "Side" }],
                accessory: { type: 11, media: { url: "https://e.com/t.png" }, description: "thumb" },
              },
              { type: 14, spacing: 2, divider: false },
              { type: 12, items: [{ media: { url: "https://e.com/1.png" }, spoiler: true }] },
              { type: 1, components: [{ type: 2, style: 1, custom_id: "go", label: "Go" }] },
            ],
          },
          {
            type: 9,
            components: [{ type: 10, content: "Buy" }],
            accessory: { type: 2, style: 5, url: "https://e.com", label: "Open" },
          },
          { type: 14 },
          { type: 13, file: { url: "attachment://a.txt" } },
        ],
      }),
    )
    expect(code).toBe(
      [
        "$addContainer[",
        "  $addTextDisplay[# Hi $username]",
        "  $addSection[",
        "    $addTextDisplay[Side]",
        "    $addThumbnail[https://e.com/t.png;thumb]",
        "  ]",
        "  $addSeparator[Large;false]",
        "  $addMediaGallery[",
        "    $addMediaItem[https://e.com/1.png;;true]",
        "  ]",
        "  $addActionRow",
        "  $addButton[go;Go;Primary]",
        ";#ff0000;true]",
        "$addSection[",
        "  $addTextDisplay[Buy]",
        "  $addButton[https://e.com;Open;Link]",
        "]",
        "$addSeparator",
        "$addFile[attachment://a.txt]",
      ].join("\n"),
    )
    expect(errorsOf(code)).toEqual([])
  })

  test("flags", () => {
    expect(messageCode(msg({ content: "x", flags: 64 | 4096 }))).toBe("$ephemeral\n$silent\nx")
  })

  test("modal with every field type", () => {
    const code = messageCode(
      modal({
        custom_id: "form",
        title: "Form",
        components: [
          { type: 18, label: "Name", component: { type: 4, custom_id: "n", style: 1, required: true, max_length: 20 } },
          {
            type: 18,
            label: "Bio",
            description: "About you",
            component: { type: 4, custom_id: "b", style: 2, placeholder: "Write", value: "Hi", min_length: 5 },
          },
          { type: 10, content: "Pick below" },
          {
            type: 18,
            label: "Color",
            component: { type: 3, custom_id: "c", required: true, options: [{ label: "Red", value: "r" }] },
          },
          { type: 18, label: "Who", component: { type: 5, custom_id: "u", max_values: 3 } },
          { type: 18, label: "Files", component: { type: 19, custom_id: "f", min_values: 1, max_values: 2 } },
        ],
      }),
    )
    expect(code).toBe(
      [
        "$modal[form;Form]",
        "$addTextInput[n;Name;Short;true;;;;20]",
        "$addLabel[Bio;About you;",
        "  $addTextInput[b;Bio;Paragraph;;Write;Hi;5]",
        "]",
        "$addTextDisplay[Pick below]",
        "$addLabel[Color;;",
        "  $addStringSelectMenu[c;;;;;true]",
        "  $addOption[Red;;r]",
        "]",
        "$addLabel[Who;;",
        "  $addUserSelectMenu[u;;;3]",
        "]",
        "$addLabel[Files;;",
        "  $addFileUpload[f;1;2]",
        "]",
        "$showModal",
      ].join("\n"),
    )
    expect(errorsOf(code)).toEqual([])
  })

  test("radio, checkbox group and checkbox", () => {
    const code = messageCode(
      modal({
        custom_id: "m",
        title: "M",
        components: [
          {
            type: 18,
            label: "R",
            component: {
              type: 21,
              custom_id: "r",
              required: true,
              options: [{ label: "A", value: "a", default: true }],
            },
          },
          {
            type: 18,
            label: "G",
            component: {
              type: 22,
              custom_id: "g",
              min_values: 1,
              options: [{ label: "B", value: "b", description: "d" }],
            },
          },
          { type: 18, label: "C", component: { type: 23, custom_id: "c", default: false } },
        ],
      }),
    )
    expect(code).toContain("$addRadioGroup[r;true]\n  $addRadioOption[A;a;;true]")
    expect(code).toContain("$addCheckboxGroup[g;1]\n  $addCheckboxOption[B;b;d]")
    expect(code).toContain("$addCheckbox[c;false]")
    expect(errorsOf(code)).toEqual([])
  })

  test("collapsibles, overflow menus and thumbnail sizes", () => {
    const code = messageCode(
      msg({
        flags: 32768,
        components: [
          {
            type: 24,
            items: [
              { label: "Patch 1.2", description: "Today", expanded: true, components: [{ type: 10, content: "a" }] },
              { label: "Patch 1.1", components: [{ type: 10, content: "b" }] },
            ],
          },
          {
            type: 9,
            components: [{ type: 10, content: "s" }],
            accessory: { type: 11, media: { url: "https://i.png" }, size: 4 },
          },
          {
            type: 9,
            components: [{ type: 10, content: "t" }],
            accessory: { type: 25, groups: [{ components: [{ type: 26, label: "Edit", custom_id: "edit" }] }] },
          },
          {
            type: 1,
            components: [
              { type: 2, style: 1, label: "Mute", custom_id: "mute" },
              {
                type: 25,
                groups: [
                  {
                    label: "More",
                    components: [
                      { type: 26, label: "Kick", custom_id: "kick" },
                      { type: 26, style: 2, label: "Ban", custom_id: "ban", description: "Bans them" },
                    ],
                  },
                  { components: [{ type: 26, style: 3, label: "History", url: "https://x.y" }] },
                ],
              },
            ],
          },
        ],
      }),
    )
    expect(code).toContain("$addCollapsible[")
    expect(code).toContain("$addCollapsibleItem[Patch 1.2;Today;true;")
    expect(code).toContain("$addThumbnail[https://i.png;;;Small]")
    expect(code).toContain("$addOverflowMenu")
    expect(code).toContain("$addMenuGroup[More]")
    expect(code).toContain("$addMenuItem[ban;Ban;Danger;Bans them]")
    expect(code).toContain("$addMenuItem[https://x.y;History;Link]")
    expect(errorsOf(code)).toEqual([])
  })

  test("color picker", () => {
    const code = messageCode(
      modal({
        custom_id: "m",
        title: "M",
        components: [{ type: 18, label: "Color", component: { type: 28, custom_id: "c", default: 0x5865f2 } }],
      }),
    )
    expect(code).toContain("$addColorPicker[c;true;#5865f2]")
    expect(errorsOf(code)).toEqual([])
  })

  test.skipIf(!GUIDES)("every message payload in the docs guides compiles", () => {
    let n = 0
    for (const ex of guideExamples()) {
      const reply = ex.reply?.[0]
      if (!reply || typeof reply !== "object") continue
      const code = messageCode(docOf(reply as Record<string, unknown>))
      const errors = errorsOf(code)
      if (errors.length) throw new Error(`${ex.file} ${ex.input}\n${code}\n${errors.join("\n")}`)
      n++
    }
    expect(n).toBeGreaterThan(1500)
  })
})
