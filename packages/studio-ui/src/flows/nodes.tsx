import { type CatalogFunction, type FlowNode, ports, type Trigger } from "@bydefeat/defeat.studio/core"
import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
  Handle,
  type Node,
  type NodeProps,
  Position,
} from "@xyflow/react"
import { CircleAlert, Plus, X } from "lucide-react"
import { type CSSProperties, createContext, memo, type ReactNode, use } from "react"
import { tokenize } from "../components/code-editor"
import { cx } from "../components/ui"
import { triggerLabel, triggerSummary } from "./graph"
import { NODE_META, nodeIcon } from "./meta"

export interface NodeData extends Record<string, unknown> {
  node: FlowNode
  trigger: Trigger
  wired: string[]
  errors?: string[]
  hot?: boolean
  fn?: CatalogFunction
}

export type CanvasNode = Node<NodeData>
export type CanvasEdge = Edge<{ branch: boolean }>

export const CanvasActions = createContext<{
  addFrom: (id: string, port: string) => void
  removeEdge: (id: string) => void
}>({
  addFrom: () => {},
  removeEdge: () => {},
})

const TOKEN: Record<string, string> = {
  fn: "text-[oklch(0.5_0.2_277)] dark:text-[oklch(0.78_0.12_277)]",
  sep: "text-[oklch(0.55_0.16_330)] dark:text-[oklch(0.75_0.13_330)]",
  number: "text-[oklch(0.55_0.15_40)] dark:text-[oklch(0.78_0.12_50)]",
  op: "text-[oklch(0.5_0.12_160)] dark:text-[oklch(0.78_0.12_160)]",
  bracket: "text-muted-foreground",
  comment: "text-muted-foreground italic",
}

export function Snippet({ text, className, nowrap }: { text: string; className?: string; nowrap?: boolean }) {
  const parts: ReactNode[] = []
  let at = 0
  for (const [from, to, kind] of tokenize(text)) {
    if (from > at) parts.push(text.slice(at, from))
    parts.push(
      <span key={from} className={TOKEN[kind]}>
        {text.slice(from, to)}
      </span>,
    )
    at = to
  }
  parts.push(text.slice(at))
  return <span className={cx(nowrap ? "whitespace-nowrap" : "break-words whitespace-pre-wrap", className)}>{parts}</span>
}

const handle =
  "size-3! min-h-0! min-w-0! rounded-full! border-2! border-panel! transition-transform hover:scale-125 [&.connectingfrom]:scale-125"

function Stub({ id, port }: { id: string; port: string }) {
  const { addFrom } = use(CanvasActions)
  return (
    <button
      type="button"
      aria-label="Add a node here"
      title="Add a node here"
      onClick={(e) => {
        e.stopPropagation()
        addFrom(id, port)
      }}
      className="nodrag nopan absolute top-1/2 left-full ml-3.5 flex -translate-y-1/2 items-center opacity-0 transition-opacity group-hover/node:opacity-100 focus-visible:opacity-100"
    >
      <span className="h-px w-4 bg-muted-foreground/50" />
      <span className="grid size-5 place-items-center rounded-md border bg-panel text-muted-foreground shadow-xs hover:border-brand hover:text-brand">
        <Plus className="size-3" />
      </span>
    </button>
  )
}

function Out({ id, port, wired, branch }: { id: string; port: string; wired: boolean; branch?: boolean }) {
  return (
    <>
      <Handle
        type="source"
        position={Position.Right}
        id={port}
        className={cx(handle, branch ? "bg-(--node)!" : "bg-muted-foreground!")}
      />
      {!wired && <Stub id={id} port={port} />}
    </>
  )
}

function Row({
  id,
  port,
  wired,
  label,
  children,
  after,
}: {
  id: string
  port: string
  wired: boolean
  label: ReactNode
  children?: ReactNode
  after?: boolean
}) {
  return (
    <div
      className={cx(
        "relative flex min-h-[34px] items-center gap-2 py-1.5 pr-4 pl-3",
        after && "border-t border-dashed text-muted-foreground",
      )}
      data-port={port}
    >
      <span
        className={cx(
          "shrink-0 text-[11px] font-medium",
          after ? "text-muted-foreground" : "text-[color-mix(in_oklch,var(--node)_80%,var(--foreground))]",
        )}
      >
        {label}
      </span>
      <span className="min-w-0 flex-1 truncate text-right text-[11.5px] text-foreground/90">{children}</span>
      <Out id={id} port={port} wired={wired} branch={!after} />
    </div>
  )
}

const argLabel = (fn: CatalogFunction | undefined, i: number) => {
  const specs = fn?.args ?? []
  const spec = specs[Math.min(i, specs.length - 1)]
  return spec ? (spec.rest && i >= specs.length ? `${spec.name} ${i - specs.length + 2}` : spec.name) : `arg ${i + 1}`
}

function messageSummary(node: FlowNode & { type: "message" }) {
  const { doc } = node.data
  if (doc.kind === "modal")
    return { title: doc.modal.title || "Untitled modal", lines: [`${doc.modal.components.length} field(s)`] }
  const m = doc.message
  const lines: string[] = []
  if (m.content) lines.push(m.content)
  for (const e of m.embeds ?? []) lines.push(e.title || e.description || "Embed")
  const count = (m.components ?? []).flatMap((c) => c.components ?? [c]).length
  if (count) lines.push(`${count} component${count === 1 ? "" : "s"}`)
  return { title: lines[0] ?? "Empty message", lines: lines.slice(1) }
}

function Body({ data, id }: { data: NodeData; id: string }) {
  const { node, wired } = data
  const has = (p: string) => wired.includes(p)
  switch (node.type) {
    case "trigger":
      return data.trigger.kind === "slash" && data.trigger.options?.length ? (
        <div className="flex flex-wrap gap-1 px-3 pb-2.5">
          {data.trigger.options.map((o) => (
            <span key={o.name} className="rounded bg-accent px-1.5 py-0.5 text-[11px] text-muted-foreground">
              {o.name}
              {o.required ? "" : "?"}
            </span>
          ))}
        </div>
      ) : null
    case "if":
      return (
        <div className="border-t">
          {ports(node)
            .filter((p) => p.startsWith("branch:"))
            .map((p) => [p, node.data.conditions[Number(p.slice(7))] ?? ""] as const)
            .map(([p, c]) => (
              <Row key={p} id={id} port={p} wired={has(p)} label={p === "branch:0" ? "If" : "Else if"}>
                {c ? (
                  <Snippet text={c} nowrap />
                ) : (
                  <span className="text-muted-foreground">empty</span>
                )}
              </Row>
            ))}
          {node.data.else && <Row id={id} port="else" wired={has("else")} label="Else" />}
          <Row id={id} port="next" wired={has("next")} label="After" after />
        </div>
      )
    case "switch":
      return (
        <div className="border-t">
          {ports(node)
            .filter((p) => p.startsWith("case:"))
            .map((p) => [p, node.data.cases[Number(p.slice(5))] ?? ""] as const)
            .map(([p, c]) => (
              <Row key={p} id={id} port={p} wired={has(p)} label="Is">
                {c || <span className="text-muted-foreground">empty</span>}
              </Row>
            ))}
          {node.data.default && <Row id={id} port="default" wired={has("default")} label="Otherwise" />}
          <Row id={id} port="next" wired={has("next")} label="After" after />
        </div>
      )
    case "loop":
      return (
        <div className="border-t">
          <Row id={id} port="body" wired={has("body")} label="Each time">
            {node.data.variable ? <Snippet text={`$get[${node.data.variable}]`} /> : null}
          </Row>
          <Row id={id} port="next" wired={has("next")} label="After" after />
        </div>
      )
    case "code":
      return (
        <div className="mx-3 mb-3 line-clamp-4 rounded-md bg-accent/60 px-2 py-1.5 text-[11.5px] leading-[1.45]">
          {node.data.code.trim() ? (
            <Snippet text={node.data.code.trim()} />
          ) : (
            <span className="text-muted-foreground">Empty</span>
          )}
        </div>
      )
    case "call": {
      const args = node.data.args.map((a, i) => [argLabel(data.fn, i), a] as const).filter(([, a]) => a !== "")
      if (!args.length) return null
      return (
        <dl className="mx-3 mb-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-1 text-[11.5px]">
          {args.slice(0, 4).map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="truncate">
                <Snippet text={v} nowrap />
              </dd>
            </div>
          ))}
          {args.length > 4 && <dd className="col-span-2 text-muted-foreground">+{args.length - 4} more</dd>}
        </dl>
      )
    }
    case "message": {
      const { title, lines } = messageSummary(node)
      return (
        <div className="mx-3 mb-3 grid gap-0.5 border-l-2 border-(--node)/50 pl-2.5 text-[11.5px]">
          <span className="line-clamp-2">
            <Snippet text={title} />
          </span>
          {lines.slice(0, 2).map((l) => (
            <span key={l} className="truncate text-muted-foreground">
              {l}
            </span>
          ))}
        </div>
      )
    }
  }
}

function heading(data: NodeData): [string, string] {
  const { node, trigger, fn } = data
  switch (node.type) {
    case "trigger":
      return [triggerSummary(trigger), triggerLabel(trigger)]
    case "call":
      return [fn?.name ?? node.data.fn, fn ? fn.moduleTitle : "Unknown function"]
    case "message":
      return node.data.doc.kind === "modal"
        ? ["Show modal", "Opens a form"]
        : [
            "Send message",
            (node.data.send ??
              (["slash", "context", "component"].includes(trigger.kind) ? "interaction" : "channel")) === "interaction"
              ? "Replies to the interaction"
              : node.data.channel
                ? `To ${node.data.channel}`
                : "To this channel",
          ]
    case "switch":
      return ["Switch", node.data.value ? `On ${node.data.value}` : "No value"]
    case "loop":
      return ["Loop", node.data.times ? `${node.data.times} times` : "No count"]
    case "if":
      return ["If", `${node.data.conditions.length} condition${node.data.conditions.length === 1 ? "" : "s"}`]
    default:
      return [NODE_META[node.type].label, ""]
  }
}

export const FlowNodeView = memo(function FlowNodeView({ id, data, selected }: NodeProps<CanvasNode>) {
  const { node, errors, hot } = data
  const meta = NODE_META[node.type]
  const Icon = nodeIcon(node, data.trigger)
  const [title, subtitle] = heading(data)
  const block = node.type === "if" || node.type === "switch" || node.type === "loop"
  const trigger = node.type === "trigger"
  return (
    <div
      style={{ "--node": meta.color } as CSSProperties}
      className={cx(
        "group/node relative w-64 border bg-panel text-[12.5px] transition-shadow",
        trigger ? "rounded-l-[30px] rounded-r-xl" : "rounded-xl",
        "shadow-[0_1px_2px_rgb(0_0_0/0.05),0_4px_12px_-6px_rgb(0_0_0/0.12)]",
        errors?.length && "border-danger/60",
        selected
          ? "ring-2 ring-brand ring-offset-2 ring-offset-background"
          : errors?.length
            ? "ring-2 ring-danger/25"
            : hot && "ring-[3px] ring-brand/35",
      )}
      data-node={node.type}
    >
      {!trigger && (
        <Handle
          type="target"
          position={Position.Left}
          id="in"
          className={cx(handle, "h-4! w-1.5! rounded-[3px]! bg-muted-foreground/70!")}
        />
      )}
      <div className={cx("flex items-center gap-2.5 py-2.5 pr-3", trigger ? "pl-4" : "pl-3")}>
        <span
          className={cx(
            "grid size-8 shrink-0 place-items-center bg-(--node)/12 text-(--node)",
            trigger ? "rounded-full" : "rounded-lg",
          )}
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium leading-5">{title}</div>
          {subtitle && <div className="truncate text-[11.5px] leading-4 text-muted-foreground">{subtitle}</div>}
        </div>
        {!trigger && (
          <span className="self-start pt-0.5 text-[10.5px] text-muted-foreground/70 tabular-nums">{id}</span>
        )}
      </div>
      <Body data={data} id={id} />
      {!block && <Out id={id} port="next" wired={data.wired.includes("next")} />}
      {!!errors?.length && (
        <div className="flex gap-1.5 rounded-b-[11px] border-t border-danger/25 bg-danger/6 px-3 py-1.5 text-[11.5px] leading-4 text-danger">
          <CircleAlert className="mt-px size-3.5 shrink-0" />
          <span className="min-w-0">
            {errors[0]}
            {errors.length > 1 && <span className="text-danger/70"> +{errors.length - 1} more</span>}
          </span>
        </div>
      )}
    </div>
  )
})

export const NODE_TYPES = {
  trigger: FlowNodeView,
  if: FlowNodeView,
  switch: FlowNodeView,
  loop: FlowNodeView,
  message: FlowNodeView,
  code: FlowNodeView,
  call: FlowNodeView,
}

export const WIRE_NEXT = "oklch(0.6 0.01 265)"
export const WIRE_BRANCH = "oklch(0.7 0.15 62)"
export const WIRE_SELECTED = "oklch(0.585 0.204 277)"

export const Wire = memo(function Wire({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  selected,
  data,
}: EdgeProps<CanvasEdge>) {
  const { removeEdge } = use(CanvasActions)
  const [path, x, y] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition })
  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        interactionWidth={20}
        style={{
          stroke: selected ? WIRE_SELECTED : data?.branch ? WIRE_BRANCH : WIRE_NEXT,
          strokeWidth: selected ? 2.25 : 1.75,
        }}
      />
      {selected && (
        <EdgeLabelRenderer>
          <button
            type="button"
            aria-label="Delete wire"
            title="Delete wire"
            onClick={() => removeEdge(id)}
            style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
            className="nodrag nopan pointer-events-auto absolute grid size-6 place-items-center rounded-full border bg-panel text-muted-foreground shadow-sm hover:border-danger hover:text-danger"
          >
            <X className="size-3.5" />
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  )
})

export const EDGE_TYPES = { wire: Wire }
