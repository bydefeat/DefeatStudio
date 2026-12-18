import type { CatalogFunction, FlowDoc, FlowNode } from "@bydefeat/defeat.studio/core"
import {
  Background,
  BackgroundVariant,
  type Connection,
  type Dimensions,
  MarkerType,
  MiniMap,
  type OnConnectEnd,
  type OnDelete,
  type OnEdgesChange,
  type OnNodesChange,
  Panel,
  ReactFlow,
  useReactFlow,
  type XYPosition,
} from "@xyflow/react"
import { Maximize, Minus, Plus } from "lucide-react"
import {
  type CSSProperties,
  type Dispatch,
  type DragEvent,
  type MouseEvent as PointerClick,
  type SetStateAction,
  useMemo,
  useRef,
  useState,
} from "react"
import { IconButton } from "../components/ui"
import { connect, edgeId, removeEdges, removeNodes } from "./graph"
import { NODE_META } from "./meta"
import {
  CanvasActions,
  type CanvasEdge,
  type CanvasNode,
  EDGE_TYPES,
  NODE_TYPES,
  WIRE_BRANCH,
  WIRE_NEXT,
  WIRE_SELECTED,
} from "./nodes"

const VARS = {
  "--xy-background-color": "var(--background)",
  "--xy-background-pattern-dots-color": "color-mix(in oklch, var(--foreground) 24%, transparent)",
  "--xy-controls-button-background-color": "var(--panel)",
  "--xy-controls-button-background-color-hover": "var(--accent)",
  "--xy-controls-button-color": "var(--muted-foreground)",
  "--xy-controls-button-color-hover": "var(--foreground)",
  "--xy-controls-button-border-color": "var(--border)",
  "--xy-controls-box-shadow": "none",
  "--xy-minimap-background-color": "var(--panel)",
  "--xy-minimap-mask-background-color": "color-mix(in oklch, var(--background) 60%, transparent)",
  "--xy-minimap-mask-stroke-color": "var(--border)",
  "--xy-connectionline-stroke": "var(--brand)",
  "--xy-connectionline-stroke-width": "2",
  "--xy-selection-background-color": "color-mix(in oklch, var(--brand) 7%, transparent)",
  "--xy-selection-border": "1px dashed color-mix(in oklch, var(--brand) 60%, transparent)",
  "--xy-node-boxshadow-selected": "none",
  "--xy-node-border-radius": "12px",
} as CSSProperties

const NONE: string[] = []

export const DRAG_TYPE = "application/x-defeat-flow-node"

export interface Anchor {
  from?: { id: string; port: string }
  at: XYPosition
  screen: XYPosition
}

export type CanvasTarget = { node?: string; edge?: string; selection?: boolean }

type Update = FlowDoc | ((doc: FlowDoc) => FlowDoc)

export interface CanvasProps {
  doc: FlowDoc
  errors: Map<string, string[]>
  hot?: string
  selected: string[]
  onSelect: Dispatch<SetStateAction<string[]>>
  onChange: (doc: Update, key?: string) => void
  onOpenPalette: (anchor: Anchor) => void
  onDropNode: (payload: string, at: XYPosition) => void
  onContextMenu: (e: { preventDefault: () => void; clientX: number; clientY: number }, target: CanvasTarget) => void
  fn: (name: string) => CatalogFunction | undefined
}

const SNAP: [number, number] = [16, 16]
export const FIT = { padding: "12%", maxZoom: 1 } as const
const DELETE_KEYS = ["Delete", "Backspace"]
const MULTI_KEYS = ["Meta", "Control", "Shift"]
const PRO = { hideAttribution: true }
const MINIMAP_STYLE = { width: 168, height: 112 }
const minimapColor = (n: CanvasNode) => NODE_META[n.data.node.type].color

const toggle = (ids: string[], changes: Iterable<{ type: string; id?: string; selected?: boolean }>) => {
  let sel: Set<string> | undefined
  for (const c of changes)
    if (c.type === "select" && c.id) {
      sel ??= new Set(ids)
      if (c.selected) sel.add(c.id)
      else sel.delete(c.id)
    }
  return sel ? [...sel] : ids
}

const place = (moved: Record<string, XYPosition>) => (doc: FlowDoc) =>
  Object.keys(moved).length
    ? { ...doc, nodes: doc.nodes.map((n) => (moved[n.id] ? ({ ...n, position: moved[n.id] } as FlowNode) : n)) }
    : doc

export function Canvas(props: CanvasProps) {
  const { doc, errors, hot, selected, fn } = props
  const flow = useReactFlow<CanvasNode, CanvasEdge>()
  const [measured, setMeasured] = useState<Record<string, Dimensions>>({})
  const [selectedEdges, setSelectedEdges] = useState<string[]>([])
  const [drag, setDrag] = useState<Record<string, XYPosition>>({})
  const live = useRef({ props, selectedEdges, drag: {} as Record<string, XYPosition>, dragging: false, moves: 0 })
  live.current.props = props
  live.current.selectedEdges = selectedEdges

  const cache = useRef(new Map<string, CanvasNode>())
  const nodes = useMemo<CanvasNode[]>(() => {
    const sel = new Set(selected)
    const wired = new Map<string, string[]>()
    for (const e of doc.edges) wired.set(e.from, [...(wired.get(e.from) ?? []), e.port])
    const prev = cache.current
    const next = new Map<string, CanvasNode>()
    const list = doc.nodes.map((node) => {
      const old = prev.get(node.id)
      const was = old?.data
      const ports = wired.get(node.id) ?? NONE
      const call = node.type === "call" ? fn(node.data.fn) : undefined
      const data =
        was &&
        was.node === node &&
        was.trigger === doc.trigger &&
        was.wired.join() === ports.join() &&
        was.errors === errors.get(node.id) &&
        was.hot === (hot === node.id) &&
        was.fn === call
          ? was
          : { node, trigger: doc.trigger, wired: ports, errors: errors.get(node.id), hot: hot === node.id, fn: call }
      const position = drag[node.id] ?? node.position
      const item =
        old &&
        old.data === data &&
        old.position === position &&
        old.selected === sel.has(node.id) &&
        old.measured === measured[node.id]
          ? old
          : {
              id: node.id,
              type: node.type,
              position,
              selected: sel.has(node.id),
              deletable: node.type !== "trigger",
              measured: measured[node.id],
              data,
            }
      next.set(node.id, item)
      return item
    })
    cache.current = next
    return list
  }, [doc, selected, measured, errors, hot, fn, drag])

  const edges = useMemo<CanvasEdge[]>(() => {
    const sel = new Set(selectedEdges)
    return doc.edges.map((e) => {
      const id = edgeId(e)
      const branch = e.port !== "next"
      return {
        id,
        type: "wire",
        source: e.from,
        sourceHandle: e.port,
        target: e.to,
        targetHandle: "in",
        reconnectable: "target" as const,
        selected: sel.has(id),
        data: { branch },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: sel.has(id) ? WIRE_SELECTED : branch ? WIRE_BRANCH : WIRE_NEXT,
        },
      }
    })
  }, [doc.edges, selectedEdges])

  const handlers = useMemo(() => {
    const l = live.current
    const commit = () => {
      const moved = l.drag
      l.drag = {}
      setDrag({})
      l.props.onChange(place(moved), `move:${l.moves}`)
    }
    const start = () => {
      l.dragging = true
      l.moves++
    }
    const stop = () => {
      l.dragging = false
      commit()
    }
    const link = (doc: FlowDoc, c: Connection) =>
      c.sourceHandle ? connect(doc, c.source, c.sourceHandle, c.target) : null
    const onNodesChange: OnNodesChange<CanvasNode> = (changes) => {
      const sizes: Record<string, Dimensions> = {}
      const moved: Record<string, XYPosition> = {}
      let select = false
      for (const c of changes) {
        if (c.type === "dimensions" && c.dimensions) sizes[c.id] = c.dimensions
        else if (c.type === "position" && c.position) moved[c.id] = c.position
        else if (c.type === "select") select = true
      }
      if (Object.keys(sizes).length) setMeasured((m) => ({ ...m, ...sizes }))
      if (Object.keys(moved).length) {
        l.drag = { ...l.drag, ...moved }
        if (l.dragging) setDrag(l.drag)
        else commit()
      }
      if (select) l.props.onSelect((ids) => toggle(ids, changes))
    }
    const onEdgesChange: OnEdgesChange<CanvasEdge> = (changes) => setSelectedEdges((ids) => toggle(ids, changes))
    const onDelete: OnDelete<CanvasNode, CanvasEdge> = ({ nodes: gone, edges: cut }) => {
      const picked = new Set(cut.map((e) => e.id).filter((id) => l.selectedEdges.includes(id)))
      const ids = gone.map((n) => n.id)
      l.props.onChange((doc) => {
        const next = removeNodes(doc, ids)
        return picked.size ? removeEdges(next, picked) : next
      })
      setSelectedEdges([])
      l.props.onSelect((sel) => sel.filter((id) => !ids.includes(id)))
    }
    const onConnectEnd: OnConnectEnd = (event, state) => {
      if (state.isValid || state.toNode || !state.fromNode || state.fromHandle?.type !== "source") return
      const point = "changedTouches" in event ? (event.changedTouches[0] as Touch) : (event as MouseEvent)
      const screen = { x: point.clientX, y: point.clientY }
      const over = document.elementFromPoint(screen.x, screen.y)?.closest(".react-flow__node")?.getAttribute("data-id")
      if (over) {
        const c = {
          source: state.fromNode.id,
          sourceHandle: state.fromHandle.id ?? "next",
          target: over,
          targetHandle: "in",
        }
        l.props.onChange((doc) => link(doc, c) ?? doc)
        return
      }
      l.props.onOpenPalette({
        from: { id: state.fromNode.id, port: state.fromHandle.id ?? "next" },
        at: flow.screenToFlowPosition(screen),
        screen,
      })
    }
    return {
      onNodesChange,
      onEdgesChange,
      onDelete,
      onConnectEnd,
      onConnect: (c: Connection) => l.props.onChange((doc) => link(doc, c) ?? doc),
      isValidConnection: (c: Connection | CanvasEdge) => !!link(l.props.doc, c as Connection),
      onReconnect: (old: CanvasEdge, c: Connection) =>
        l.props.onChange((doc) => link(removeEdges(doc, new Set([old.id])), c) ?? doc),
      onPaneContextMenu: (e: PointerClick | MouseEvent) => l.props.onContextMenu(e, {}),
      onNodeContextMenu: (e: PointerClick, n: CanvasNode) => l.props.onContextMenu(e, { node: n.id }),
      onEdgeContextMenu: (e: PointerClick, edge: CanvasEdge) => l.props.onContextMenu(e, { edge: edge.id }),
      onSelectionContextMenu: (e: PointerClick) => l.props.onContextMenu(e, { selection: true }),
      onNodeDragStart: start,
      onNodeDragStop: stop,
      onSelectionDragStart: start,
      onSelectionDragStop: stop,
      onDoubleClick: (e: PointerClick) => {
        if (!(e.target as HTMLElement).classList.contains("react-flow__pane")) return
        const screen = { x: e.clientX, y: e.clientY }
        l.props.onOpenPalette({ at: flow.screenToFlowPosition(screen), screen })
      },
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = "copy"
      },
      onDrop: (e: DragEvent) => {
        const payload = e.dataTransfer.getData(DRAG_TYPE)
        if (!payload) return
        e.preventDefault()
        l.props.onDropNode(payload, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }))
      },
    }
  }, [flow])

  const actions = useMemo(
    () => ({
      addFrom: (id: string, port: string) => {
        const node = flow.getInternalNode(id)
        const box = node
          ? { x: node.internals.positionAbsolute.x, y: node.internals.positionAbsolute.y }
          : { x: 0, y: 0 }
        const at = { x: box.x + (node?.measured.width ?? 256) + 72, y: box.y }
        live.current.props.onOpenPalette({ from: { id, port }, at, screen: flow.flowToScreenPosition(at) })
      },
      removeEdge: (id: string) => {
        live.current.props.onChange((doc) => removeEdges(doc, new Set([id])))
        setSelectedEdges([])
      },
    }),
    [flow],
  )

  return (
    <CanvasActions value={actions}>
      <ReactFlow<CanvasNode, CanvasEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        {...handlers}
        edgesReconnectable
        deleteKeyCode={DELETE_KEYS}
        multiSelectionKeyCode={MULTI_KEYS}
        selectionKeyCode="Shift"
        zoomOnDoubleClick={false}
        snapToGrid
        snapGrid={SNAP}
        minZoom={0.2}
        maxZoom={1.75}
        fitView
        fitViewOptions={FIT}
        style={VARS}
        proOptions={PRO}
        className="flow-canvas @container"
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1.1} className="opacity-60" />
        <MiniMap<CanvasNode>
          pannable
          zoomable
          position="bottom-right"
          nodeBorderRadius={6}
          nodeColor={minimapColor}
          nodeStrokeWidth={0}
          style={MINIMAP_STYLE}
          ariaLabel=""
          className="overflow-hidden rounded-lg! border bg-panel! @max-[560px]:hidden!"
        />
        <Panel position="bottom-left" className="flex flex-col overflow-hidden rounded-lg border bg-panel">
          <IconButton
            icon={Plus}
            label="Zoom in"
            className="rounded-none"
            onClick={() => flow.zoomIn({ duration: 160 })}
          />
          <IconButton
            icon={Minus}
            label="Zoom out"
            className="rounded-none border-t"
            onClick={() => flow.zoomOut({ duration: 160 })}
          />
          <IconButton
            icon={Maximize}
            label="Fit view"
            className="rounded-none border-t"
            onClick={() => flow.fitView({ ...FIT, duration: 240 })}
          />
        </Panel>
      </ReactFlow>
    </CanvasActions>
  )
}
