import { describe, expect, test } from "bun:test"
import { type ChildProcess, fork } from "node:child_process"
import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { isDeepStrictEqual } from "node:util"
import { messageCode } from "../src/core/message"
import { docOf, GUIDES, guideExamples } from "./helpers"

const MESSAGE_KEYS = new Set(["content", "embeds", "components", "flags"])
const worker = (() => {
  try {
    return createRequire(import.meta.url).resolve("@bydefeat/defeat.sim/worker")
  } catch {
    return undefined
  }
})()

const connect = (child: ChildProcess) => {
  let seq = 0
  return (method: string, params: unknown = {}) =>
    new Promise<{ replies: unknown[] }>((resolve, reject) => {
      const id = ++seq
      const on = (m: { id?: number; result?: unknown; error?: string }) => {
        if (m.id !== id) return
        child.off("message", on)
        if (m.error) reject(new Error(m.error))
        else resolve(m.result as { replies: unknown[] })
      }
      child.on("message", on)
      child.send({ id, method, params })
    })
}

describe.skipIf(!worker || !existsSync(worker) || !GUIDES)("semantic round trip in the simulator", () => {
  test(
    "guide message payloads come back unchanged",
    async () => {
      const cases = guideExamples().flatMap((ex) => {
        const reply = ex.reply?.[0] as Record<string, unknown> | undefined
        if (!reply || typeof reply !== "object") return []
        const keys = Object.keys(reply)
        if (reply.modal ? keys.length !== 1 : !keys.every((k) => MESSAGE_KEYS.has(k))) return []
        return [{ ex, reply, code: messageCode(docOf(reply)) }]
      })
      const messages = cases.filter((c) => !c.reply.modal)
      const modals = cases.filter((c) => c.reply.modal)
      const child = fork(worker as string, [], { stdio: ["ignore", "ignore", "ignore", "ipc"] })
      const call = connect(child)
      const failures: string[] = []
      let passed = 0
      try {
        await call("start", {
          root: process.cwd(),
          commands: [
            ...messages.map((c, i) => ({ name: `t${i}`, code: c.code })),
            ...modals.map((c, i) => ({ type: "interactionCreate", name: `m${i}`, code: c.code })),
          ],
        })
        let seen = 0
        const act = async (method: string, params: unknown) => {
          if (seen >= 40) {
            await call("reset")
            seen = 0
          }
          const { replies } = await call(method, params)
          const got = replies.length > seen ? replies.at(-1) : undefined
          seen = replies.length
          return got
        }
        const check = (c: (typeof cases)[number], got: unknown) => {
          if (isDeepStrictEqual(got, c.reply)) passed++
          else
            failures.push(
              `${c.ex.file} ${c.ex.input}\n  code: ${JSON.stringify(c.code)}\n  want: ${JSON.stringify(c.reply)}\n  got:  ${JSON.stringify(got)}`,
            )
        }
        for (const [i, c] of messages.entries()) check(c, await act("say", { text: `!t${i}` }))
        for (const [i, c] of modals.entries()) check(c, await act("click", { target: `m${i}` }))
        await call("stop")
      } finally {
        child.kill()
      }
      console.log(`round trip: ${passed}/${cases.length} payloads equal`)
      if (failures.length) console.log(failures.join("\n"))
      expect(cases.length).toBeGreaterThan(1400)
      expect(cases.length - passed).toBeLessThanOrEqual(5)
    },
    { timeout: 600000 },
  )
})

describe.skipIf(!worker || !existsSync(worker))("new components round trip in the simulator", () => {
  test("collapsibles, overflow menus, thumbnail sizes and color pickers come back unchanged", async () => {
    const message = {
      flags: 32768,
      components: [
        {
          type: 24,
          items: [
            {
              label: "Patch 1.2",
              description: "Today",
              expanded: true,
              components: [
                { type: 10, content: "a" },
                { type: 1, components: [{ type: 2, style: 1, disabled: false, custom_id: "x", label: "X" }] },
              ],
            },
            { label: "Patch 1.1", components: [{ type: 10, content: "b" }] },
          ],
        },
        {
          type: 9,
          components: [{ type: 10, content: "s" }],
          accessory: { type: 11, media: { url: "https://i.png" }, spoiler: false, size: 4 },
        },
        {
          type: 9,
          components: [{ type: 10, content: "t" }],
          accessory: { type: 25, groups: [{ components: [{ type: 26, label: "Edit", style: 1, custom_id: "edit" }] }] },
        },
        {
          type: 1,
          components: [
            { type: 2, style: 1, disabled: false, custom_id: "mute", label: "Mute" },
            {
              type: 25,
              groups: [
                {
                  label: "More",
                  components: [
                    { type: 26, label: "Kick", style: 1, custom_id: "kick" },
                    { type: 26, label: "Ban", style: 2, custom_id: "ban", description: "Bans them", disabled: true },
                  ],
                },
                { components: [{ type: 26, label: "History", style: 3, url: "https://x.y" }] },
              ],
            },
          ],
        },
      ],
    }
    const modal = {
      modal: {
        custom_id: "form",
        title: "Theme",
        components: [
          { type: 18, label: "Color", component: { type: 28, custom_id: "c", required: true, default: 0x5865f2 } },
        ],
      },
    }
    const child = fork(worker as string, [], { stdio: ["ignore", "ignore", "ignore", "ipc"] })
    const call = connect(child)
    try {
      await call("start", {
        root: process.cwd(),
        commands: [
          { name: "t", code: messageCode(docOf(message)) },
          { type: "interactionCreate", name: "m", code: messageCode(docOf(modal)) },
        ],
      })
      expect((await call("say", { text: "!t" })).replies.at(-1)).toEqual(message)
      expect((await call("click", { target: "m" })).replies.at(-1)).toEqual(modal)
      await call("stop")
    } finally {
      child.kill()
    }
  }, 60000)
})
