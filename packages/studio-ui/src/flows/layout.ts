import { type FlowDoc, type FlowNode, ports } from "@bydefeat/defeat.studio/core"

export const NODE_WIDTH = 256
const GAP_X = 72
const GAP_Y = 36

const ROW = 34
const HEADER = 54

export const estimateHeight = (node: FlowNode) => {
  switch (node.type) {
    case "if":
      return HEADER + ROW * (node.data.conditions.length + (node.data.else ? 1 : 0) + 1)
    case "switch":
      return HEADER + ROW * (node.data.cases.length + (node.data.default ? 1 : 0) + 1)
    case "loop":
      return HEADER + ROW * 2
    case "code":
      return HEADER + 24 + 17 * Math.min(4, node.data.code.trim().split("\n").length)
    case "call": {
      const n = Math.min(5, node.data.args.filter((a) => a !== "").length)
      return HEADER + (n ? 12 + 21 * n : 0)
    }
    case "message": {
      const m = node.data.doc.kind === "message" ? node.data.doc.message : undefined
      const lines = m ? Math.min(3, (m.content ? 1 : 0) + (m.embeds?.length ?? 0) + (m.components?.length ? 1 : 0)) : 2
      return HEADER + 12 + 17 * Math.max(1, lines) + (m?.content && m.content.length > 34 ? 17 : 0)
    }
    default:
      return HEADER
  }
}

export function layout(doc: FlowDoc, heights: Record<string, number> = {}): FlowDoc {
  const byId = new Map(doc.nodes.map((n) => [n.id, n]))
  const targets = new Map(doc.edges.map((e) => [`${e.from}\u0000${e.port}`, e.to]))
  const placed = new Map<string, { x: number; y: number }>()
  const place = (id: string, x: number, y: number): number => {
    const node = byId.get(id)
    if (!node || placed.has(id)) return y - GAP_Y
    placed.set(id, { x, y })
    let childY = y
    let bottom = y + (heights[id] ?? estimateHeight(node))
    for (const port of ports(node)) {
      const child = targets.get(`${id}\u0000${port}`)
      if (!child || placed.has(child)) continue
      const end = place(child, x + NODE_WIDTH + GAP_X, childY)
      bottom = Math.max(bottom, end)
      childY = end + GAP_Y
    }
    return bottom
  }
  let y = 0
  const trigger = doc.nodes.find((n) => n.type === "trigger")
  if (trigger) y = place(trigger.id, 0, 0) + GAP_Y * 2
  for (const n of doc.nodes) if (!placed.has(n.id)) y = place(n.id, 0, y) + GAP_Y * 2
  return { ...doc, nodes: doc.nodes.map((n) => ({ ...n, position: placed.get(n.id) ?? n.position })) }
}
