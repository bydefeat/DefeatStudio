import type { Catalog, CatalogFunction, FlowNode } from "@bydefeat/defeat.studio/core"
import { AppWindow, ChevronRight, Search } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react"
import { cx } from "../components/ui"
import { DRAG_TYPE } from "./canvas"
import { focusOnMount } from "./fields"
import { COLORS, fnKey, NODE_META, packageLabel } from "./meta"

export type Pick =
  { kind: "node"; type: "if" | "switch" | "loop" | "message" | "modal" | "code" } | { kind: "fn"; name: string }

const STRUCTURAL: { pick: Pick; label: string; description: string; icon: typeof AppWindow; color: string }[] = [
  ...(["message", "if", "switch", "loop", "code"] as const).map((type) => ({
    pick: { kind: "node" as const, type },
    label: NODE_META[type].label,
    description: NODE_META[type].description,
    icon: NODE_META[type].icon,
    color: NODE_META[type].color,
  })),
  {
    pick: { kind: "node", type: "modal" },
    label: "Show modal",
    description: "Open a form, needs a slash command, context menu or component trigger",
    icon: AppWindow,
    color: COLORS.message,
  },
]

export function createNode(pick: Pick, id: string, position: { x: number; y: number }): FlowNode {
  if (pick.kind === "fn") return { id, position, type: "call", data: { fn: pick.name, args: [] } }
  switch (pick.type) {
    case "if":
      return { id, position, type: "if", data: { conditions: [""], else: true } }
    case "switch":
      return { id, position, type: "switch", data: { value: "", cases: ["yes"], default: true } }
    case "loop":
      return { id, position, type: "loop", data: { times: "3", variable: "i", ascending: true } }
    case "code":
      return { id, position, type: "code", data: { code: "" } }
    case "modal":
      return {
        id,
        position,
        type: "message",
        data: {
          doc: {
            version: 1,
            kind: "modal",
            name: id,
            modal: {
              custom_id: `${id}-form`,
              title: "Form",
              components: [{ type: 18, label: "Answer", component: { type: 4, custom_id: "answer", style: 1 } }],
            },
          },
        },
      }
    default:
      return {
        id,
        position,
        type: "message",
        data: { doc: { version: 1, kind: "message", name: id, message: { content: "Hello <@$authorID>!" } } },
      }
  }
}

type Item = { key: string; pick: Pick; label: string; description: string; icon?: typeof AppWindow; color: string }

const fnItem = (f: CatalogFunction): Item => ({
  key: fnKey(f),
  pick: { kind: "fn", name: f.name },
  label: f.name,
  description: f.description,
  color: COLORS.call,
})

type Entry = { f: CatalogFunction; name: string; module: string; description: string }

const score = (e: Entry, q: string) => {
  if (e.name === q) return 0
  if (e.name.startsWith(q)) return 1
  if (e.name.includes(q)) return 2
  if (e.module.includes(q)) return 3
  if (e.description.includes(q)) return 4
  return -1
}

export function NodePicker({
  catalog,
  installed,
  onPick,
  onClose,
  focus,
  className,
}: {
  catalog?: Catalog
  installed: Set<string>
  onPick: (pick: Pick) => void
  onClose?: () => void
  focus?: boolean
  className?: string
}) {
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [active, setActive] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const q = query.trim().toLowerCase().replace(/^\$/, "")

  const groups = useMemo(() => {
    const map = new Map<string, { key: string; title: string; pkg: string; fns: CatalogFunction[] }>()
    for (const f of catalog?.functions ?? []) {
      const key = `${f.package}/${f.module}`
      const title = f.package === "@bydefeat/defeatscript" ? f.moduleTitle : packageLabel(f.package)
      if (!map.has(key)) map.set(key, { key, title, pkg: f.package, fns: [] })
      map.get(key)?.fns.push(f)
    }
    return [...map.values()].sort(
      (a, b) =>
        Number(!installed.has(a.pkg)) - Number(!installed.has(b.pkg)) ||
        Number(a.pkg !== "@bydefeat/defeatscript") - Number(b.pkg !== "@bydefeat/defeatscript") ||
        a.title.localeCompare(b.title),
    )
  }, [catalog, installed])

  const structural = STRUCTURAL.filter(
    (s) => !q || s.label.toLowerCase().includes(q) || s.description.toLowerCase().includes(q),
  ).map((s) => ({ key: s.label, ...s }))

  const index = useMemo<Entry[]>(
    () =>
      (catalog?.functions ?? []).map((f) => ({
        f,
        name: f.name.slice(1).toLowerCase(),
        module: f.moduleTitle.toLowerCase(),
        description: f.description.toLowerCase(),
      })),
    [catalog],
  )

  const hits = useMemo(() => {
    if (!q) return []
    return index
      .map((e) => [e.f, score(e, q) + (installed.has(e.f.package) ? 0 : 10)] as const)
      .filter(([, s]) => s >= 0 && s < 10)
      .sort((a, b) => a[1] - b[1] || a[0].name.length - b[0].name.length)
      .slice(0, 80)
      .map(([f]) => fnItem(f))
  }, [index, q, installed])

  const flat: Item[] = q
    ? [...structural, ...hits]
    : [...structural, ...groups.filter((g) => open.has(g.key)).flatMap((g) => g.fns.map(fnItem))]

  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" })
  }, [active])

  const key = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, flat.length - 1))
    else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0))
    else if (e.key === "Enter" && flat[active]) onPick(flat[active].pick)
    else if (e.key === "Escape" && onClose) onClose()
    else return
    e.preventDefault()
  }

  let n = 0
  const row = (item: Item) => {
    const i = n++
    const Icon = item.icon
    return (
      <button
        key={item.key}
        type="button"
        data-index={i}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(item.pick))
          e.dataTransfer.effectAllowed = "copy"
        }}
        onClick={() => onPick(item.pick)}
        onMouseMove={() => setActive(i)}
        data-tip={item.description}
        className={cx(
          "flex w-full cursor-grab items-start gap-2.5 rounded-md px-2 py-1.5 text-left outline-none active:cursor-grabbing",
          i === active && "bg-accent",
        )}
      >
        <span
          style={{ color: item.color, backgroundColor: `color-mix(in oklch, ${item.color} 12%, transparent)` }}
          className="mt-px grid size-6 shrink-0 place-items-center rounded-md text-[11px] font-semibold"
        >
          {Icon ? <Icon className="size-3.5" /> : "$"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-medium">{item.label}</span>
          <span className="line-clamp-1 text-[11.5px] text-muted-foreground">{item.description}</span>
        </span>
      </button>
    )
  }

  const section = (title: ReactNode, children: ReactNode) => (
    <div className="grid gap-px pb-2">
      <div className="px-2 pt-2 pb-1 text-[11px] font-medium text-muted-foreground">{title}</div>
      {children}
    </div>
  )

  return (
    <div className={cx("flex min-h-0 flex-col", className)} data-flow-picker>
      <label className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
        <Search className="size-3.5 text-muted-foreground" />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
          }}
          onKeyDown={key}
          ref={focus ? focusOnMount : undefined}
          placeholder="Search nodes and 1,400+ functions"
          aria-label="Search nodes and functions"
          className="h-full min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground/60"
        />
      </label>
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5" role="listbox">
        {structural.length > 0 && section("Nodes", structural.map(row))}
        {q
          ? hits.length
            ? section("Functions", hits.map(row))
            : !structural.length && (
                <p className="px-3 py-6 text-center text-muted-foreground">No function matches “{query}”.</p>
              )
          : section(
              "Functions",
              groups.map((g) => {
                const expanded = open.has(g.key)
                return (
                  <div key={g.key}>
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() =>
                        setOpen((s) => {
                          const n = new Set(s)
                          if (expanded) n.delete(g.key)
                          else n.add(g.key)
                          return n
                        })
                      }
                      className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-[12.5px] hover:bg-accent"
                    >
                      <ChevronRight
                        className={cx("size-3.5 text-muted-foreground transition-transform", expanded && "rotate-90")}
                      />
                      <span className={cx("flex-1 truncate", !installed.has(g.pkg) && "text-muted-foreground")}>
                        {g.title}
                      </span>
                      {!installed.has(g.pkg) && (
                        <span className="text-[10.5px] text-muted-foreground">not installed</span>
                      )}
                      <span className="text-[11px] text-muted-foreground tabular-nums">{g.fns.length}</span>
                    </button>
                    {expanded && <div className="grid gap-px py-0.5 pl-3">{g.fns.map(fnItem).map(row)}</div>}
                  </div>
                )
              }),
            )}
      </div>
      <p className="shrink-0 border-t px-3 py-2 text-[11.5px] leading-4 text-muted-foreground">
        Drag onto the canvas, or click to add after the selected node.
      </p>
    </div>
  )
}
