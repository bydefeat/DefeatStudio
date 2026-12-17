import type { CatalogFunction, FlowDoc, FlowNode } from "@bydefeat/defeat.studio/core"
import { ReactFlowProvider, useReactFlow, type XYPosition } from "@xyflow/react"
import {
  CircleAlert,
  CircleCheck,
  Code,
  LoaderCircle,
  Maximize,
  Network,
  Pencil,
  Play,
  Plus,
  Redo2,
  Save,
  TriangleAlert,
  Undo2,
  X,
} from "lucide-react"
import { type ReactNode, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react"
import { Button, cx, IconButton } from "../components/ui"
import { api, type CompiledFlow } from "../lib/api"
import { useProject } from "../lib/project"
import { go } from "../lib/route"
import { useServer } from "../lib/ws"
import { type Anchor, Canvas } from "./canvas"
import { CodePanel } from "./code-panel"
import { focusOnMount } from "./fields"
import {
  type Clip,
  chainEnd,
  FLOW_NAME,
  flowPath,
  insertAt,
  nextId,
  paste,
  removeNodes,
  triggerLabel,
  triggerSummary,
} from "./graph"
import { initial, reducer } from "./history"
import { Inspector } from "./inspector"
import { layout } from "./layout"
import { createNode, NodePicker, type Pick } from "./palette"

let clipboard: Clip | undefined

const editable = (t: EventTarget | null) =>
  t instanceof HTMLElement && !!t.closest("input, textarea, select, [contenteditable=true], .cm-editor")

const snap = (p: XYPosition) => ({ x: Math.round(p.x / 16) * 16, y: Math.round(p.y / 16) * 16 })

export interface EditorProps {
  name: string
  doc: FlowDoc
  onRename: (doc: FlowDoc, to: string) => Promise<string | undefined>
  current: { doc?: FlowDoc }
}

export function Editor(props: EditorProps) {
  return (
    <ReactFlowProvider>
      <EditorBody {...props} />
    </ReactFlowProvider>
  )
}

function useFunctions() {
  const { catalog, project } = useProject()
  const installed = useMemo(
    () => new Set(["@bydefeat/defeatscript", ...(project?.extensions ?? []).map((e) => e.name)]),
    [project],
  )
  const byName = useMemo(() => {
    const map = new Map<string, CatalogFunction>()
    for (const f of catalog?.functions ?? []) {
      const key = f.name.toLowerCase()
      if (!map.has(key) || installed.has(f.package)) map.set(key, f)
    }
    return map
  }, [catalog, installed])
  const fn = useCallback(
    (name: string) => byName.get((name.startsWith("$") ? name : `$${name}`).toLowerCase()),
    [byName],
  )
  return { catalog, installed, fn }
}

function Status({ result, pending, error }: { result?: CompiledFlow; pending: boolean; error?: string }) {
  if (error)
    return (
      <span className="flex items-center gap-1.5 text-danger">
        <CircleAlert className="size-3.5" />
        {error}
      </span>
    )
  if (pending || !result)
    return (
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <LoaderCircle className="size-3.5 animate-spin" />
        Checking
      </span>
    )
  if (result.errors.length)
    return (
      <span className="flex items-center gap-1.5 text-danger">
        <CircleAlert className="size-3.5" />
        {result.errors.length} problem{result.errors.length === 1 ? "" : "s"}
      </span>
    )
  return (
    <span className="flex items-center gap-1.5 text-ok">
      <CircleCheck className="size-3.5" />
      {result.checked ? "Compiles" : "Graph is valid"}
    </span>
  )
}

function EditorBody({ name, doc: loaded, onRename, current }: EditorProps) {
  const [state, dispatch] = useReducer(reducer, loaded, initial)
  const { doc } = state
  current.doc = doc
  const flow = useReactFlow()
  const { catalog, installed, fn } = useFunctions()
  const [selected, setSelected] = useState<string[]>([])
  const [result, setResult] = useState<CompiledFlow>()
  const [pending, setPending] = useState(true)
  const [compileError, setCompileError] = useState<string>()
  const [hot, setHot] = useState<string>()
  const [palette, setPalette] = useState(() => localStorage.getItem("flows.palette") === "1")
  const [showCode, setShowCode] = useState(() => localStorage.getItem("flows.code") === "1")
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ tone: "ok" | "warn" | "error"; text: ReactNode }>()
  const [conflict, setConflict] = useState<FlowDoc | "deleted">()
  const live = useRef({ doc, selected, state })
  live.current = { doc, selected, state }
  const dirty = JSON.stringify(doc) !== state.saved
  const seq = useRef(0)

  useEffect(() => localStorage.setItem("flows.palette", palette ? "1" : "0"), [palette])
  useEffect(() => localStorage.setItem("flows.code", showCode ? "1" : "0"), [showCode])

  const shape = useMemo(() => JSON.stringify({ ...doc, nodes: doc.nodes.map(({ position: _, ...n }) => n) }), [doc])
  useEffect(() => {
    setPending(true)
    const id = ++seq.current
    const timer = setTimeout(() => {
      api
        .compileFlow(JSON.parse(shape))
        .then((r) => {
          if (id !== seq.current) return
          setResult(r)
          setCompileError(undefined)
        })
        .catch((e: Error) => id === seq.current && setCompileError(e.message))
        .finally(() => id === seq.current && setPending(false))
    }, 220)
    return () => clearTimeout(timer)
  }, [shape])

  const errors = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const e of result?.errors ?? []) if (e.nodeId) map.set(e.nodeId, [...(map.get(e.nodeId) ?? []), e.message])
    return map
  }, [result])
  const flowErrors = (result?.errors ?? []).filter((e) => !e.nodeId || !doc.nodes.some((n) => n.id === e.nodeId))

  const change = useCallback(
    (next: FlowDoc, key?: string) => dispatch({ type: "change", doc: next, key, now: Date.now() }),
    [],
  )
  const select = useCallback((ids: string[]) => setSelected(ids), [])
  const visibleSelection = selected.filter((id) => doc.nodes.some((n) => n.id === id))

  const save = useCallback(async () => {
    const snapshot = live.current.doc
    setSaving(true)
    try {
      const r = await api.saveFlow(snapshot)
      dispatch({ type: "saved", doc: snapshot })
      setResult(r)
      setNotice(
        r.errors.length
          ? {
              tone: "warn",
              text: `Saved ${r.saved.join(", ")}. The bot keeps the last working code until the ${r.errors.length} problem${r.errors.length === 1 ? " is" : "s are"} fixed.`,
            }
          : {
              tone: "ok",
              text: `Saved ${r.saved.join(", ")}${r.removed.length ? `, removed ${r.removed.join(", ")}` : ""}`,
            },
      )
      return r
    } catch (e) {
      setNotice({ tone: "error", text: `Could not save: ${(e as Error).message}` })
    } finally {
      setSaving(false)
    }
  }, [])

  useEffect(() => {
    if (notice?.tone !== "ok") return
    const t = setTimeout(() => setNotice(undefined), 4000)
    return () => clearTimeout(t)
  }, [notice])

  useServer((m) => {
    if (m.type !== "file" || m.path !== flowPath(name)) return
    if (m.kind === "delete") return setConflict("deleted")
    api
      .read(m.path)
      .then((text) => {
        const disk = JSON.parse(text) as FlowDoc
        const { state: s, doc: d } = live.current
        if (JSON.stringify(disk) === s.saved || JSON.stringify(disk) === JSON.stringify(d)) return
        if (JSON.stringify(d) === s.saved) {
          dispatch({ type: "load", doc: disk })
          setNotice({ tone: "ok", text: "Reloaded the flow, it changed on disk" })
        } else setConflict(disk)
      })
      .catch(() => {})
  })

  const center = () => {
    const el = document.querySelector(".flow-canvas")?.getBoundingClientRect()
    const screen = el
      ? { x: el.left + el.width / 2, y: el.top + el.height / 2 }
      : { x: innerWidth / 2, y: innerHeight / 2 }
    return { screen, at: flow.screenToFlowPosition(screen) }
  }

  const add = (pick: Pick, at?: Anchor) => {
    const d = live.current.doc
    const id = nextId(d)
    let from = at?.from
    let position = at?.at
    if (!at) {
      const base =
        live.current.selected.length === 1 ? d.nodes.find((n) => n.id === live.current.selected[0]) : chainEnd(d)
      if (base) {
        const port =
          base.type === "if" ? "branch:0" : base.type === "switch" ? "case:0" : base.type === "loop" ? "body" : "next"
        from = {
          id: base.id,
          port: d.edges.some((e) => e.from === base.id && e.port === port) && port !== "next" ? "next" : port,
        }
        position = { x: base.position.x + 328, y: base.position.y }
      } else position = center().at
    }
    const node = createNode(pick, id, snap(position ?? { x: 0, y: 0 }))
    change(insertAt(d, from, node))
    setSelected([id])
    setAnchor(null)
  }

  const copy = () => {
    const d = live.current.doc
    const ids = new Set(live.current.selected)
    const nodes = d.nodes.filter((n) => ids.has(n.id) && n.type !== "trigger")
    if (!nodes.length) return false
    clipboard = { nodes, edges: d.edges.filter((e) => ids.has(e.from) && ids.has(e.to)) }
    navigator.clipboard?.writeText(JSON.stringify({ defeatFlowClip: clipboard })).catch(() => {})
    return true
  }

  const pasteClip = async () => {
    let clip = clipboard
    try {
      const text = await navigator.clipboard?.readText()
      const parsed = text ? (JSON.parse(text) as { defeatFlowClip?: Clip }) : undefined
      if (parsed?.defeatFlowClip?.nodes) clip = parsed.defeatFlowClip
    } catch {}
    if (!clip?.nodes.length) return
    const r = paste(live.current.doc, clip, 48)
    change(r.doc)
    setSelected(r.ids)
  }

  const arrange = () => {
    const heights: Record<string, number> = {}
    for (const n of flow.getNodes()) if (n.measured?.height) heights[n.id] = n.measured.height
    change(layout(live.current.doc, heights))
    requestAnimationFrame(() => flow.fitView({ padding: 0.2, maxZoom: 1, duration: 300 }))
  }

  const remove = (ids: string[]) => {
    change(removeNodes(live.current.doc, ids))
    setSelected([])
  }

  const focusNode = (id: string) => {
    setSelected([id])
    flow.fitView({ nodes: [{ id }], maxZoom: 1, duration: 300, padding: 0.6 })
  }

  const run = async () => {
    if (JSON.stringify(live.current.doc) !== live.current.state.saved) await save()
    go("playground")
  }

  const keys = useRef({ save, copy, pasteClip, add, center })
  keys.current = { save, copy, pasteClip, add, center }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector("[data-flow-dialog]")) return
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      if (mod && k === "s") {
        e.preventDefault()
        keys.current.save()
        return
      }
      if (editable(e.target)) return
      if (mod && k === "z") dispatch({ type: e.shiftKey ? "redo" : "undo" })
      else if (mod && k === "y") dispatch({ type: "redo" })
      else if (mod && k === "c") {
        if (!keys.current.copy()) return
      } else if (mod && k === "v") keys.current.pasteClip()
      else if (mod && k === "a") setSelected(live.current.doc.nodes.map((n) => n.id))
      else if (!mod && e.key === "/") {
        const c = keys.current.center()
        setAnchor({ at: c.at, screen: c.screen })
      } else if (e.key === "Escape") {
        setAnchor(null)
        setSelected([])
      } else return
      e.preventDefault()
    }
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  }, [])

  const trigger = doc.nodes.find((n) => n.type === "trigger")
  const path =
    result?.file?.path ??
    (["slash", "context"].includes(doc.trigger.kind) ? `slash/flows/${name}.js` : `commands/flows/${name}.js`)

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-3 border-b bg-panel px-3">
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-[13.5px] font-semibold">{name}</h1>
          <span className="truncate text-[12px] text-muted-foreground" title={triggerLabel(doc.trigger)}>
            {triggerSummary(doc.trigger)}
          </span>
          {dirty && (
            <span className="flex items-center gap-1 text-[11.5px] text-muted-foreground" title="Unsaved changes">
              <span className="size-1.5 rounded-full bg-brand" />
              Unsaved
            </span>
          )}
        </div>
        <div className="text-[12px]">
          <button
            type="button"
            onClick={() => {
              const first = result?.errors.find((e) => e.nodeId && doc.nodes.some((n) => n.id === e.nodeId))
              if (first?.nodeId) focusNode(first.nodeId)
            }}
            className="rounded-md px-1.5 py-1 hover:bg-accent"
          >
            <Status result={result} pending={pending} error={compileError} />
          </button>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <IconButton
            icon={Undo2}
            label="Undo (Ctrl+Z)"
            disabled={!state.past.length}
            onClick={() => dispatch({ type: "undo" })}
          />
          <IconButton
            icon={Redo2}
            label="Redo (Ctrl+Shift+Z)"
            disabled={!state.future.length}
            onClick={() => dispatch({ type: "redo" })}
          />
          <div className="mx-1 h-4 w-px bg-border" />
          <IconButton icon={Plus} label="Nodes" active={palette} onClick={() => setPalette(!palette)} />
          <IconButton icon={Network} label="Tidy up layout" onClick={arrange} />
          <IconButton
            icon={Maximize}
            label="Fit view"
            onClick={() => flow.fitView({ padding: 0.2, maxZoom: 1, duration: 300 })}
          />
          <IconButton icon={Code} label="Generated code" active={showCode} onClick={() => setShowCode(!showCode)} />
          <div className="mx-1 h-4 w-px bg-border" />
          <Button
            icon={saving ? LoaderCircle : Save}
            onClick={save}
            disabled={saving}
            title="Save (Ctrl+S)"
            className={cx(saving && "[&_svg]:animate-spin")}
          >
            Save
          </Button>
          <Button icon={Play} variant="brand" onClick={run} title="Save, then open the Playground">
            Run in Playground
          </Button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1">
            <Canvas
              doc={doc}
              errors={errors}
              hot={hot}
              selected={visibleSelection}
              onSelect={select}
              onChange={change}
              onMove={(d) => dispatch({ type: "move", doc: d })}
              onMoved={(before) => dispatch({ type: "moved", before })}
              onOpenPalette={setAnchor}
              onDropNode={(payload, at) => {
                const pick = JSON.parse(payload) as Pick
                const d = live.current.doc
                const node = createNode(pick, nextId(d), snap(at))
                change({ ...d, nodes: [...d.nodes, node] })
                setSelected([node.id])
              }}
              fn={fn}
            />
            <div className="pointer-events-none absolute inset-x-3 top-3 z-10 grid justify-items-center gap-2">
              {conflict && (
                <Banner tone="warn" icon={TriangleAlert}>
                  {conflict === "deleted" ? (
                    <>
                      This flow was deleted on disk.
                      <Button onClick={() => save().then(() => setConflict(undefined))}>Save it again</Button>
                    </>
                  ) : (
                    <>
                      This flow changed on disk while you were editing.
                      <Button
                        onClick={() => {
                          dispatch({ type: "load", doc: conflict })
                          setConflict(undefined)
                        }}
                      >
                        Load the disk version
                      </Button>
                      <Button variant="ghost" onClick={() => setConflict(undefined)}>
                        Keep mine
                      </Button>
                    </>
                  )}
                </Banner>
              )}
              {flowErrors.map((e) => (
                <Banner key={e.message} tone="error" icon={CircleAlert}>
                  {e.message}
                </Banner>
              ))}
              {notice && (
                <Banner
                  tone={notice.tone}
                  icon={notice.tone === "ok" ? CircleCheck : TriangleAlert}
                  onClose={() => setNotice(undefined)}
                >
                  {notice.text}
                </Banner>
              )}
            </div>
            {palette && (
              <div className="absolute top-3 bottom-3 left-3 z-10 flex w-72 flex-col overflow-hidden rounded-xl border bg-panel shadow-[0_8px_24px_-12px_rgb(0_0_0/0.25)]">
                <div className="flex h-9 shrink-0 items-center justify-between border-b pr-1 pl-3">
                  <span className="text-[12px] font-semibold">Add a node</span>
                  <IconButton icon={X} label="Close" onClick={() => setPalette(false)} />
                </div>
                <NodePicker catalog={catalog} installed={installed} onPick={(p) => add(p)} className="min-h-0 flex-1" />
              </div>
            )}
            {anchor && (
              <div className="absolute inset-0 z-30" data-flow-palette>
                <button
                  type="button"
                  aria-label="Close"
                  className="absolute inset-0 cursor-default bg-background/30"
                  onClick={() => setAnchor(null)}
                />
                <div className="absolute top-[12%] left-1/2 flex h-[min(480px,70%)] w-[440px] max-w-[90%] -translate-x-1/2 flex-col overflow-hidden rounded-xl border bg-panel shadow-[0_24px_64px_-16px_rgb(0_0_0/0.35)]">
                  <NodePicker
                    catalog={catalog}
                    installed={installed}
                    focus
                    onPick={(p) => add(p, anchor)}
                    className="min-h-0 flex-1"
                  />
                </div>
              </div>
            )}
          </div>
          {showCode && (
            <div className="h-[260px] shrink-0 border-t">
              <CodePanel
                result={result}
                selected={visibleSelection.length === 1 ? visibleSelection[0] : undefined}
                onHover={setHot}
                onPick={(id) => setSelected([id])}
                onClose={() => setShowCode(false)}
                path={path}
              />
            </div>
          )}
        </div>
        <Inspector
          doc={doc}
          selected={visibleSelection}
          errors={errors}
          catalog={catalog}
          fn={fn}
          onChange={change}
          onDelete={remove}
        >
          <FlowPanel
            doc={doc}
            name={name}
            path={path}
            result={result}
            onRename={(to) => onRename(live.current.doc, to)}
            onFocus={focusNode}
            onTrigger={() => trigger && setSelected([trigger.id])}
          />
        </Inspector>
      </div>
    </div>
  )
}

function Banner({
  tone,
  icon: Icon,
  children,
  onClose,
}: {
  tone: "ok" | "warn" | "error"
  icon: typeof CircleAlert
  children: ReactNode
  onClose?: () => void
}) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cx(
        "pointer-events-auto flex max-w-[640px] items-center gap-2 rounded-lg border bg-panel py-1.5 pr-1.5 pl-3 text-[12.5px] shadow-[0_6px_20px_-10px_rgb(0_0_0/0.3)]",
        tone === "error" && "border-danger/40 text-danger",
        tone === "warn" && "border-[oklch(0.75_0.15_75/0.5)]",
      )}
    >
      <Icon
        className={cx("size-3.5 shrink-0", tone === "ok" && "text-ok", tone === "warn" && "text-[oklch(0.7_0.15_62)]")}
      />
      <span className="flex flex-wrap items-center gap-2">{children}</span>
      {onClose && <IconButton icon={X} label="Dismiss" onClick={onClose} className="size-6" />}
    </div>
  )
}

function FlowPanel({
  doc,
  name,
  path,
  result,
  onRename,
  onFocus,
  onTrigger,
}: {
  doc: FlowDoc
  name: string
  path: string
  result?: CompiledFlow
  onRename: (to: string) => Promise<string | undefined>
  onFocus: (id: string) => void
  onTrigger: () => void
}) {
  const [renaming, setRenaming] = useState(false)
  const [draft, setDraft] = useState(name)
  const [error, setError] = useState<string>()
  const problems = result?.errors ?? []
  const nodeOf = (id?: string) => doc.nodes.find((n) => n.id === id)
  const label = (n?: FlowNode) =>
    n ? (n.type === "call" ? `${n.data.fn} (${n.id})` : n.type === "trigger" ? "Trigger" : `${n.type} ${n.id}`) : "Flow"
  return (
    <>
      <section className="grid gap-3 border-b px-4 py-4">
        <div className="flex items-center justify-between">
          <h3 className="text-[12px] font-semibold">Flow</h3>
          {!renaming && (
            <Button icon={Pencil} variant="ghost" onClick={() => setRenaming(true)}>
              Rename
            </Button>
          )}
        </div>
        {renaming ? (
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!FLOW_NAME.test(draft)) return setError("Use 1-64 letters, digits, - or _")
              onRename(draft).then((err) => {
                setError(err)
                if (!err) setRenaming(false)
              })
            }}
          >
            <input
              ref={focusOnMount}
              aria-label="Flow name"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              className="h-7 rounded-md border bg-panel px-2 text-[13px] outline-none focus:border-brand"
            />
            {error && <p className="text-[11.5px] text-danger">{error}</p>}
            <div className="flex gap-1.5">
              <Button type="submit" variant="brand">
                Rename
              </Button>
              <Button variant="ghost" onClick={() => setRenaming(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <dl className="grid grid-cols-[88px_1fr] gap-y-2 text-[12.5px]">
            <dt className="text-muted-foreground">Name</dt>
            <dd className="truncate font-medium">{name}</dd>
            <dt className="text-muted-foreground">Trigger</dt>
            <dd>
              <button type="button" onClick={onTrigger} className="text-left hover:text-brand">
                {triggerLabel(doc.trigger)}, {triggerSummary(doc.trigger)}
              </button>
            </dd>
            <dt className="text-muted-foreground">Writes</dt>
            <dd className="truncate" title={path}>
              {path}
            </dd>
            <dt className="text-muted-foreground">Nodes</dt>
            <dd className="tabular-nums">{doc.nodes.length}</dd>
          </dl>
        )}
      </section>
      <section className="grid gap-2 border-b px-4 py-4">
        <h3 className="text-[12px] font-semibold">Problems</h3>
        {problems.length ? (
          problems.map((e) => (
            <button
              key={`${e.nodeId}:${e.message}`}
              type="button"
              onClick={() => e.nodeId && nodeOf(e.nodeId) && onFocus(e.nodeId)}
              className="grid gap-0.5 rounded-md border border-danger/25 bg-danger/5 px-2.5 py-2 text-left hover:border-danger/50"
            >
              <span className="text-[11px] text-muted-foreground">{label(nodeOf(e.nodeId))}</span>
              <span className="text-[12.5px] text-danger">{e.message}</span>
            </button>
          ))
        ) : (
          <p className="text-muted-foreground">{result ? "None. Save to write the bot file." : "Checking…"}</p>
        )}
      </section>
      <section className="grid gap-2 px-4 py-4 text-[12px]">
        <h3 className="font-semibold">Shortcuts</h3>
        {(
          [
            ["Add a node", "/"],
            ["Save", "Ctrl S"],
            ["Undo, redo", "Ctrl Z, Ctrl Shift Z"],
            ["Copy, paste", "Ctrl C, Ctrl V"],
            ["Delete selection", "Delete"],
            ["Select several", "Shift drag"],
          ] as const
        ).map(([what, key]) => (
          <div key={what} className="flex items-center justify-between gap-2 text-muted-foreground">
            <span>{what}</span>
            <span className="flex gap-1">
              {key.split(", ").map((k) => (
                <span
                  key={k}
                  className="rounded border bg-background px-1.5 text-[11px] leading-[18px] text-muted-foreground"
                >
                  {k}
                </span>
              ))}
            </span>
          </div>
        ))}
        <p className="pt-1 text-[11.5px] leading-4 text-muted-foreground">
          Double-click the canvas or drop a wire on empty space to add a node there.
        </p>
      </section>
    </>
  )
}
