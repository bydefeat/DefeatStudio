import { describe, expect, test } from "bun:test"
import { findFunction } from "../src/core/catalog"
import { checkFlow, commandKeys, compileFlow, freeTrigger, nodeAt, ports, triggerClashes } from "../src/core/flow"
import type { FlowDoc, FlowEdge, FlowNode, Trigger } from "../src/core/types"
import { DS, errorsOf, registry, runText } from "./helpers"

const at = { x: 0, y: 0 }
const trigger: FlowNode = { id: "t", type: "trigger", position: at }
const code = (id: string, c: string): FlowNode => ({ id, type: "code", position: at, data: { code: c } })
const flow = (nodes: FlowNode[], edges: FlowEdge[], t: Trigger = { kind: "prefix", name: "test" }): FlowDoc => ({
  version: 1,
  name: "test",
  trigger: t,
  nodes: [trigger, ...nodes],
  edges,
})
const e = (from: string, to: string, port = "next"): FlowEdge => ({ from, port, to })
const messages = (f: FlowDoc) => checkFlow(f).map((x) => [x.nodeId, x.message])

describe("ports and catalog lookups", () => {
  test("ports per node type", () => {
    expect(ports(trigger)).toEqual(["next"])
    expect(ports({ id: "i", type: "if", position: at, data: { conditions: ["a", "b"], else: true } })).toEqual([
      "branch:0",
      "branch:1",
      "else",
      "next",
    ])
    expect(ports({ id: "s", type: "switch", position: at, data: { value: "v", cases: ["x"], default: true } })).toEqual(
      ["case:0", "default", "next"],
    )
    expect(ports({ id: "l", type: "loop", position: at, data: { times: "2" } })).toEqual(["body", "next"])
    expect(ports(code("c", "x"))).toEqual(["next"])
  })

  test("findFunction ignores case and the $ prefix", () => {
    expect(findFunction("$ADDBUTTON")?.name).toBe("$addButton")
    expect(findFunction("addButton")?.args.map((a) => a.name)).toEqual([
      "customID",
      "label",
      "style",
      "emoji",
      "disabled",
    ])
    expect(findFunction("$nope")).toBeUndefined()
  })
})

describe("graph rules", () => {
  test("a simple chain is valid", () => {
    expect(checkFlow(flow([code("a", "A"), code("b", "B")], [e("t", "a"), e("a", "b")]))).toEqual([])
  })

  test("exactly one trigger", () => {
    const none: FlowDoc = { version: 1, name: "x", trigger: { kind: "prefix", name: "x" }, nodes: [], edges: [] }
    expect(messages(none)).toEqual([[undefined, "Add a trigger"]])
    const two = flow([{ id: "t2", type: "trigger", position: at }], [])
    expect(messages(two)).toEqual([["t2", "A flow has only one trigger"]])
  })

  test("one wire per output port", () => {
    const f = flow([code("a", "A"), code("b", "B")], [e("t", "a"), e("t", "b")])
    expect(messages(f)).toContainEqual([
      "t",
      'Output "next" has more than one wire, chain the nodes one after another instead',
    ])
  })

  test("no cycles", () => {
    const f = flow([code("a", "A"), code("b", "B")], [e("t", "a"), e("a", "b"), e("b", "a")])
    const out = messages(f)
    expect(out).toContainEqual(["a", "This node is part of a loop of wires, use a Loop node to repeat"])
    expect(out).toContainEqual(["b", "This node is part of a loop of wires, use a Loop node to repeat"])
  })

  test("branches cannot leave their block or merge", () => {
    const ifNode: FlowNode = { id: "if", type: "if", position: at, data: { conditions: ["1 == 1"], else: true } }
    const f = flow(
      [ifNode, code("a", "A"), code("b", "B"), code("after", "C")],
      [e("t", "if"), e("if", "a", "branch:0"), e("if", "b", "else"), e("if", "after", "next"), e("a", "after")],
    )
    expect(messages(f)).toEqual([
      ["after", "Two wires lead into this node: paths cannot merge and branches cannot leave their block"],
    ])
  })

  test("ports must exist, wires must hit real nodes, nothing enters the trigger", () => {
    const f = flow([code("a", "A")], [e("t", "a"), e("a", "zz", "next"), e("a", "a", "body"), e("a", "t", "next")])
    expect(messages(f)).toEqual([
      ["a", "A wire connects to a missing node (zz)"],
      ["a", 'Node has no output "body"'],
      ["a", "Nothing can connect into the trigger"],
    ])
  })

  test("unconnected nodes, duplicate and invalid IDs", () => {
    const f = flow([code("a", "A"), code("a", "B"), code("b c", "C")], [])
    expect(messages(f)).toEqual([
      ["a", 'Node ID "a" is used twice'],
      ["b c", 'Node ID "b c" can only have letters, digits, - and _'],
      ["a", "This node is not connected to the trigger"],
    ])
  })

  test("node and trigger settings", () => {
    const f = flow(
      [
        { id: "i", type: "if", position: at, data: { conditions: [] } },
        { id: "s", type: "switch", position: at, data: { value: "", cases: ["default"] } },
        { id: "l", type: "loop", position: at, data: { times: " " } },
        { id: "c", type: "call", position: at, data: { fn: "$nope", args: [] } },
      ],
      [e("t", "i"), e("i", "s"), e("s", "l"), e("l", "c")],
      { kind: "event", event: "notAnEvent" },
    )
    expect(messages(f)).toEqual([
      ["t", 'Unknown Discord event "notAnEvent"'],
      ["i", "Add a condition"],
      ["s", "The value to compare is empty"],
      ["s", 'Case 1 cannot be named "default"'],
      ["l", "Set how many times to loop"],
      ["c", "Unknown function $nope"],
    ])
  })

  test("modals need an interaction trigger", () => {
    const m: FlowNode = {
      id: "m",
      type: "message",
      position: at,
      data: {
        doc: {
          version: 1,
          kind: "modal",
          name: "f",
          modal: { custom_id: "f", title: "F", components: [{ type: 10, content: "hi" }] },
        },
      },
    }
    expect(messages(flow([m], [e("t", "m")]))).toEqual([
      ["m", "A modal can only be shown in reply to a slash command, context menu or component"],
    ])
    expect(messages(flow([m], [e("t", "m")], { kind: "component", customId: "open" }))).toEqual([])
  })
})

describe("flow codegen", () => {
  const nested = flow(
    [
      {
        id: "n1",
        type: "call",
        position: at,
        data: { fn: "$randomNumber", args: ["1", "10"] },
      },
      { id: "if", type: "if", position: at, data: { conditions: ["$get[n1] > 5", "$get[n1] > 2"], else: true } },
      { id: "sw", type: "switch", position: at, data: { value: "$message", cases: ["a", "b;c"], default: true } },
      { id: "loop", type: "loop", position: at, data: { times: "3", variable: "i", ascending: true } },
      code("hi", "$c[big]"),
      code("mid", "$c[mid]"),
      code("low", "$c[low]"),
      code("ca", "$c[case a]"),
      code("cb", "$c[case b]"),
      code("cd", "$c[default]"),
      code("body", "$c[loop $get[i]]"),
      {
        id: "send",
        type: "message",
        position: at,
        data: {
          doc: {
            version: 1,
            kind: "message",
            name: "m",
            message: { content: "Rolled $get[n1]; done", embeds: [{ title: "Dice" }] },
          },
        },
      },
    ],
    [
      e("t", "n1"),
      e("n1", "if"),
      e("if", "hi", "branch:0"),
      e("if", "mid", "branch:1"),
      e("if", "low", "else"),
      e("hi", "sw"),
      e("sw", "ca", "case:0"),
      e("sw", "cb", "case:1"),
      e("sw", "cd", "default"),
      e("sw", "loop", "next"),
      e("loop", "body", "body"),
      e("if", "send", "next"),
    ],
  )

  test("nested if/switch/loop generate structured code that compiles", () => {
    const r = compileFlow(nested)
    expect(r.errors).toEqual([])
    expect(r.code).toBe(
      [
        "$let[n1;$randomNumber[1;10]]",
        "$ifx[",
        "  $if[$get[n1] > 5;",
        "    $c[big]",
        "    $switch[$message;",
        "      $case[a;",
        "        $c[case a]",
        "      ]",
        "      $case[b\\;c;",
        "        $c[case b]",
        "      ]",
        "      $case[default;",
        "        $c[default]",
        "      ]",
        "    ]",
        "    $loop[3;",
        "      $c[loop $get[i]]",
        "    ;i;true]",
        "  ]",
        "  $elseIf[$get[n1] > 2;",
        "    $c[mid]",
        "  ]",
        "  $else[",
        "    $c[low]",
        "  ]",
        "]",
        "$title[Dice]",
        "$sendMessage[$channelID;Rolled $get[n1]\\; done]",
      ].join("\n"),
    )
    expect(errorsOf(r.code)).toEqual([])
    expect(r.file?.path).toBe("commands/flows/test.js")
  })

  test("the code map points every offset to the innermost node", () => {
    const r = compileFlow(nested)
    const find = (text: string) => r.code.indexOf(text)
    expect(nodeAt(r.map, find("$c[case b]"))).toBe("cb")
    expect(nodeAt(r.map, find("$case[b"))).toBe("sw")
    expect(nodeAt(r.map, find("$elseIf"))).toBe("if")
    expect(nodeAt(r.map, find("$randomNumber"))).toBe("n1")
    expect(nodeAt(r.map, find("$sendMessage"))).toBe("send")
    expect(nodeAt(r.map, find("$c[loop"))).toBe("body")
  })

  test("compile errors map back to the node that caused them", () => {
    const bad = flow(
      [
        code("ok", "$c[fine]"),
        code("broken", "$definitelyNotAFunction[x]"),
        { id: "c", type: "call", position: at, data: { fn: "$addField", args: ["only one"] } },
      ],
      [e("t", "ok"), e("ok", "broken"), e("broken", "c")],
    )
    const r = compileFlow(bad)
    const errors = DS.check(DS.parse(r.code), registry(), r.code, {})
    const nodes = errors.map((x) => nodeAt(r.map, x.span?.start ?? -1))
    expect(nodes).toEqual(["broken", "c"])
  })

  test("output files for every trigger kind", () => {
    const body = [code("a", "$c[x]")]
    const wire = [e("t", "a")]
    const file = (t: Trigger) => {
      const r = compileFlow(flow(body, wire, t))
      return [r.file?.path, JSON.parse((r.file?.content ?? "").replace(/^export default /, ""))]
    }
    expect(file({ kind: "prefix", name: "rank", aliases: ["r"] })).toEqual([
      "commands/flows/test.js",
      { name: "rank", aliases: ["r"], type: "messageCreate", code: "$c[x]" },
    ])
    expect(file({ kind: "component", customId: "open" })).toEqual([
      "commands/flows/test.js",
      { name: "open", type: "interactionCreate", code: "$c[x]" },
    ])
    expect(file({ kind: "event", event: "guildMemberAdd" })).toEqual([
      "commands/flows/test.js",
      { type: "guildMemberAdd", code: "$c[x]" },
    ])
    expect(file({ kind: "extension", event: "trackStart" })).toEqual([
      "commands/flows/test.js",
      { type: "trackStart", code: "$c[x]" },
    ])
    const options = [{ type: 3, name: "who", description: "Who", required: true }]
    expect(file({ kind: "slash", name: "rank", description: "Show rank", options, scope: "guild" })).toEqual([
      "slash/flows/test.js",
      { data: { name: "rank", description: "Show rank", options }, type: "guild", independent: true, code: "$c[x]" },
    ])
    expect(file({ kind: "context", target: "user", name: "Profile" })).toEqual([
      "slash/flows/test.js",
      { data: { name: "Profile", type: 2 }, independent: true, code: "$c[x]" },
    ])
  })

  test("interaction triggers reply to the interaction and can show modals", () => {
    const f = flow(
      [
        {
          id: "m",
          type: "message",
          position: at,
          data: { doc: { version: 1, kind: "message", name: "m", message: { content: "Hi", flags: 64 } } },
        },
      ],
      [e("t", "m")],
      { kind: "slash", name: "hi", description: "Say hi" },
    )
    expect(compileFlow(f).code).toBe("$ephemeral\n$interactionReply[Hi]")
  })

  test("call nodes escape plain arguments and keep code arguments raw", () => {
    const f = flow(
      [
        { id: "v", type: "call", position: at, data: { fn: "$setUserVar", args: ["coins", "1;2", "", ""] } },
        {
          id: "w",
          type: "call",
          position: at,
          data: { fn: "$while", args: ["$get[x] < 3", "$let[x;$sum[$get[x];1]]"] },
        },
        { id: "a", type: "call", position: at, data: { fn: "$authorID", args: [] } },
      ],
      [e("t", "v"), e("v", "w"), e("w", "a")],
    )
    expect(compileFlow(f).code).toBe(
      "$setUserVar[coins;1\\;2]\n$while[$get[x] < 3;$let[x;$sum[$get[x];1]]]\n$let[a;$authorID]",
    )
  })

  test("raw code keeps its meaning inside blocks and code arguments", async () => {
    const text = "Price: 5; tax [incl.] ][ $sum[1;2]"
    const nested = flow(
      [{ id: "if", type: "if", position: at, data: { conditions: ["1 == 1"] } }, code("c", text)],
      [e("t", "if"), e("if", "c", "branch:0")],
    )
    const top = flow([code("c", text)], [e("t", "c")])
    const arg = flow(
      [{ id: "i", type: "call", position: at, data: { fn: "$if", args: ["1 == 1", text] } }],
      [e("t", "i")],
    )
    for (const f of [nested, top, arg]) expect(errorsOf(compileFlow(f).code)).toEqual([])
    const shown = "Price: 5; tax [incl.] ][ 3"
    expect((await runText(compileFlow(nested).code))?.trim()).toBe(shown)
    expect(await runText(compileFlow(top).code)).toBe(shown)
    expect(await runText(compileFlow(arg).code)).toBe(shown)
  })
})

describe("trigger clashes", () => {
  test("same command trigger is reported on every flow that has it", () => {
    const clashes = triggerClashes([
      { name: "rank", trigger: { kind: "prefix", name: "rank", aliases: ["level"] } },
      { name: "rank-2", trigger: { kind: "prefix", name: "Rank" } },
      { name: "lvl", trigger: { kind: "prefix", name: "stats", aliases: ["LEVEL"] } },
      { name: "slash-rank", trigger: { kind: "slash", name: "rank", description: "x" } },
      { name: "user", trigger: { kind: "context", target: "user", name: "Info" } },
      { name: "message", trigger: { kind: "context", target: "message", name: "Info" } },
      { name: "xp", trigger: { kind: "event", event: "messageCreate" } },
      { name: "xp-2", trigger: { kind: "event", event: "messageCreate" } },
      { name: "buy", trigger: { kind: "component", customId: "shop-buy" } },
      { name: "buy-2", trigger: { kind: "component", customId: "shop-buy" } },
      { name: "self", trigger: { kind: "prefix", name: "self", aliases: ["self"] } },
    ])
    expect(Object.fromEntries(clashes)).toEqual({
      rank: ["rank-2", "lvl"],
      "rank-2": ["rank"],
      lvl: ["rank"],
      buy: ["buy-2"],
      "buy-2": ["buy"],
    })
    expect(commandKeys({ kind: "event", event: "ready" })).toEqual([])
  })

  test("freeTrigger renames clashing command names and drops taken aliases", () => {
    const used = new Set(["prefix:rank", "prefix:rank-2", "prefix:level", "slash:shop"])
    expect(freeTrigger({ kind: "prefix", name: "rank", aliases: ["level", "lv"] }, used)).toEqual({
      kind: "prefix",
      name: "rank-3",
      aliases: ["lv"],
    })
    expect(used.has("prefix:rank-3") && used.has("prefix:lv")).toBe(true)
    expect(freeTrigger({ kind: "slash", name: "shop", description: "d" }, used)).toMatchObject({ name: "shop-2" })
    expect(freeTrigger({ kind: "prefix", name: "poll" }, used)).toEqual({ kind: "prefix", name: "poll" })
    const event = { kind: "event", event: "messageCreate" } as const
    expect(freeTrigger(event, used)).toBe(event)
  })
})
