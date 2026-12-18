import { describe, expect, test } from "bun:test"
import type { FlowDoc, FlowNode } from "@bydefeat/defeat.studio/core"
import { createHistory, LIMIT, MERGE_MS, record, step } from "../src/designer/history"
import { checkPath, copyPath, flowOf, offsetOf, rows } from "../src/files/paths"
import { freshIds, paste } from "../src/flows/graph"
import { initial, reducer } from "../src/flows/history"
import { rank } from "../src/lib/rank"
import { href, parse } from "../src/lib/route"

const flow = (nodes: FlowNode[] = []): FlowDoc =>
  ({
    version: 1,
    name: "t",
    trigger: { kind: "prefix", name: "t" },
    nodes: [{ id: "trigger", type: "trigger", position: { x: 0, y: 0 }, data: {} } as unknown as FlowNode, ...nodes],
    edges: [],
  }) as FlowDoc

const call = (id: string, fn = "$sendMessage"): FlowNode =>
  ({ id, type: "call", position: { x: 0, y: 0 }, data: { fn, args: [] } }) as unknown as FlowNode

describe("designer history", () => {
  test("merges quick edits and undoes them in one step", () => {
    const h = createHistory<string>()
    record(h, "a", 1000)
    record(h, "ab", 1000 + MERGE_MS - 1)
    expect(h.past).toEqual(["a"])
    expect(step(h, "undo", "abc")).toBe("a")
    expect(h.future).toEqual(["abc"])
    expect(step(h, "redo", "a")).toBe("abc")
  })

  test("a new edit after undo clears redo", () => {
    const h = createHistory<string>()
    record(h, "a", 0)
    step(h, "undo", "b")
    record(h, "a", 10_000)
    expect(h.future).toEqual([])
  })

  test("undo after a redo does not merge with the next edit", () => {
    const h = createHistory<string>()
    record(h, "a", 0)
    step(h, "undo", "b")
    step(h, "redo", "a")
    record(h, "b", 1)
    expect(h.past).toEqual(["a", "b"])
  })

  test("history is capped", () => {
    const h = createHistory<number>()
    for (let i = 0; i < LIMIT + 50; i++) record(h, i, i * 1000)
    expect(h.past.length).toBe(LIMIT)
    expect(h.past.at(-1)).toBe(LIMIT + 49)
  })

  test("nothing to undo returns undefined and keeps state", () => {
    const h = createHistory<string>()
    expect(step(h, "undo", "x")).toBeUndefined()
    expect(h.future).toEqual([])
  })
})

describe("flow history", () => {
  test("change, undo, redo and saved", () => {
    const a = flow()
    let s = initial(a)
    const b = flow([call("n1")])
    s = reducer(s, { type: "change", doc: b, now: 1 })
    expect(s.doc).toBe(b)
    expect(s.past).toEqual([a])
    s = reducer(s, { type: "undo" })
    expect(s.doc).toBe(a)
    s = reducer(s, { type: "redo" })
    expect(s.doc).toBe(b)
    s = reducer(s, { type: "saved", doc: b })
    expect(s.clean).toBe(b)
  })

  test("same key edits within the window merge", () => {
    let s = initial(flow())
    s = reducer(s, { type: "change", doc: (d) => ({ ...d, name: "x" }), key: "name", now: 0 })
    s = reducer(s, { type: "change", doc: (d) => ({ ...d, name: "xy" }), key: "name", now: 100 })
    expect(s.past.length).toBe(1)
    s = reducer(s, { type: "change", doc: (d) => ({ ...d, name: "xyz" }), key: "name", now: 5000 })
    expect(s.past.length).toBe(2)
  })

  test("a change that returns the same doc is ignored", () => {
    const s = initial(flow())
    expect(reducer(s, { type: "change", doc: (d) => d, now: 0 })).toBe(s)
  })
})

describe("flow ids", () => {
  test("fresh ids never collide with nodes or $get references", () => {
    const d = flow([call("n3"), { ...call("n4"), data: { fn: "$log", args: ["$get[n9]"] } } as unknown as FlowNode])
    expect(freshIds(d, 2)).toEqual(["n10", "n11"])
  })

  test("the floor keeps ids unique after undo removes nodes", () => {
    const d = flow([call("n1")])
    expect(freshIds(d, 1, 7)).toEqual(["n8"])
  })

  test("paste remaps ids and $get references", () => {
    const d = flow([call("n1")])
    const clip = {
      nodes: [call("n1"), { ...call("n2"), data: { fn: "$log", args: ["$get[n1]"] } } as FlowNode],
      edges: [],
    }
    const out = paste(d, clip, { x: 10, y: 10 })
    const ids = out.nodes.map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(JSON.stringify(out.nodes.at(-1))).toContain("$get[n2]")
  })
})

describe("routing", () => {
  test("tabs and files", () => {
    expect(parse("")).toEqual({ tab: "designer" })
    expect(parse("#/flows/e2e")).toEqual({ tab: "flows", file: "e2e" })
    expect(parse("#/designer/messages/x.message.json")).toEqual({ tab: "designer", file: "messages/x.message.json" })
    expect(parse("#/bot/anything")).toEqual({ tab: "bot" })
    expect(parse("#/files/commands/sub/a.ds")).toEqual({ tab: "files", file: "commands/sub/a.ds" })
    expect(parse("#/nope")).toEqual({ tab: "designer" })
  })

  test("deep links in path form and encoded names", () => {
    expect(parse("#/flows/flows/x.flow.json")).toEqual({ tab: "flows", file: "x" })
    expect(parse("#/designer/hello")).toEqual({ tab: "designer", file: "messages/hello.message.json" })
    expect(parse("#/designer/messages/my%20file.message.json")).toEqual({
      tab: "designer",
      file: "messages/my file.message.json",
    })
    expect(parse("#/designer/messages/%E0%A4%A.message.json").file).toBe("messages/%E0%A4%A.message.json")
  })

  test("href round trips", () => {
    expect(parse(href("flows", "a-b"))).toEqual({ tab: "flows", file: "a-b" })
    expect(parse(href("playground"))).toEqual({ tab: "playground" })
  })
})

describe("command ranking", () => {
  const items = [
    { label: "Designer" },
    { label: "New message", keywords: "create add designer" },
    { label: "welcome", keywords: "messages/welcome.message.json" },
  ]
  test("prefix beats substring and keywords", () => {
    expect(rank(items, "des").map((i) => i.label)).toEqual(["Designer", "New message"])
    expect(rank(items, "mes")[0]?.label).toBe("New message")
    expect(rank(items, "wlcm").map((i) => i.label)).toEqual(["welcome"])
    expect(rank(items, "zzz")).toEqual([])
    expect(rank(items, "  ")).toBe(items)
  })
})

describe("files", () => {
  test("paths are checked before create and rename", () => {
    const taken = ["commands/ping.ds"]
    expect(checkPath("commands/hello.ds", taken)).toBeUndefined()
    expect(checkPath("slash\\deep\\x.ts", taken)).toBeUndefined()
    expect(checkPath("commands/Ping.ds", taken)).toBe("A file with this path already exists")
    expect(checkPath("commands/Ping.ds", taken, "commands/ping.ds")).toBeUndefined()
    expect(checkPath("messages/a.ds", taken)).toContain("commands/ or slash/")
    expect(checkPath("commands/a.txt", taken)).toContain(".ds")
    expect(checkPath("commands/../a.ds", taken)).toContain("..")
    expect(checkPath("commands/flows/a.js", taken)).toContain("Flows")
    expect(checkPath(" ", taken)).toBe("Enter a file path")
  })

  test("copies get a free name, generated files know their flow", () => {
    expect(copyPath("commands/a.ds", ["commands/a.ds", "commands/a-copy.ds"])).toBe("commands/a-copy-2.ds")
    expect(flowOf("slash/flows/greet.js")).toBe("greet")
    expect(flowOf("commands/a.ds")).toBeUndefined()
  })

  test("the tree lists folders before files and hides collapsed folders", () => {
    const files = ["commands/z.ds", "commands/sub/b.ds", "commands/a.js", "slash/x.ts"]
    expect(rows(files, new Set()).map((r) => `${r.depth}${r.kind[0]}:${r.name}`)).toEqual([
      "0d:commands",
      "1d:sub",
      "2f:b.ds",
      "1f:a.js",
      "1f:z.ds",
      "0d:slash",
      "1f:x.ts",
    ])
    expect(rows(files, new Set(["commands"])).map((r) => r.path)).toEqual(["commands", "slash", "slash/x.ts"])
  })

  test("line and column map to an offset", () => {
    expect(offsetOf("ab\ncd\nef", 2, 2)).toBe(4)
    expect(offsetOf("ab", 9, 1)).toBe(2)
  })
})
