import type { Trigger } from "@bydefeat/defeat.studio/core"
import {
  ArrowLeft,
  CopyPlus,
  LayoutTemplate,
  Pencil,
  Plus,
  SquareArrowOutUpRight,
  Trash2,
  Workflow,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Button, cx, IconButton, Popover, useContextMenu } from "../components/ui"
import { focusOnMount } from "./fields"
import { FLOW_NAME, TRIGGER_KINDS, triggerSummary } from "./graph"
import { TRIGGER_ICONS } from "./meta"
import { TEMPLATES, type Template } from "./templates"

export interface Entry {
  name: string
  trigger?: Trigger
  broken?: boolean
}

export const uniqueName = (base: string, taken: Set<string>) => {
  if (!taken.has(base.toLowerCase())) return base
  let i = 2
  while (taken.has(`${base}-${i}`.toLowerCase())) i++
  return `${base}-${i}`
}

function NewFlow({
  taken,
  onCreate,
  onTemplates,
  request,
}: {
  taken: Set<string>
  onCreate: (kind: Trigger["kind"], name: string) => Promise<string | undefined>
  onTemplates: () => void
  request?: number
}) {
  const [open, setOpen] = useState(false)
  const [handled, setHandled] = useState(request)
  if (request !== handled) {
    setHandled(request)
    if (request) setOpen(true)
  }
  const [submitting, setSubmitting] = useState(false)
  const [kind, setKind] = useState<Trigger["kind"]>()
  const [name, setName] = useState("")
  const [error, setError] = useState<string>()
  const close = () => {
    setOpen(false)
    setKind(undefined)
    setError(undefined)
  }
  return (
    <div className="relative">
      <Button icon={Plus} onClick={() => (open ? close() : setOpen(true))} aria-expanded={open}>
        New
      </Button>
      <Popover open={open} onClose={close} className="top-8 left-0 w-72">
        {kind ? (
          <form
            className="grid gap-3 p-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (!FLOW_NAME.test(name)) return setError("Use 1-64 letters, digits, - or _")
              if (taken.has(name.toLowerCase())) return setError("A flow with this name already exists")
              if (submitting) return
              setSubmitting(true)
              onCreate(kind, name)
                .then((err) => (err ? setError(err) : close()))
                .finally(() => setSubmitting(false))
            }}
          >
            <button
              type="button"
              onClick={() => setKind(undefined)}
              className="flex items-center gap-1.5 justify-self-start text-[12px] text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              {TRIGGER_KINDS.find((k) => k.kind === kind)?.label}
            </button>
            <label className="grid gap-1.5">
              <span className="text-[12px] font-medium">Flow name</span>
              <input
                ref={focusOnMount}
                value={name}
                onChange={(e) => {
                  setName(e.target.value)
                  setError(undefined)
                }}
                className="h-7 rounded-md border bg-panel px-2 text-[13px] outline-none focus:border-brand focus:ring-3 focus:ring-brand/15"
              />
              <span className={cx("text-[11.5px]", error ? "text-danger" : "text-muted-foreground")}>
                {error ?? "Also the name of the generated file."}
              </span>
            </label>
            <Button type="submit" variant="brand" disabled={submitting}>
              Create flow
            </Button>
          </form>
        ) : (
          <div className="grid p-1">
            <div className="px-2 pt-1.5 pb-1 text-[11px] font-medium text-muted-foreground">Start when</div>
            {TRIGGER_KINDS.map((k) => {
              const Icon = TRIGGER_ICONS[k.kind]
              return (
                <button
                  key={k.kind}
                  type="button"
                  onClick={() => {
                    setKind(k.kind)
                    setName(
                      uniqueName(
                        k.kind === "event" ? "on-event" : k.kind === "component" ? "on-click" : "new-command",
                        taken,
                      ),
                    )
                  }}
                  className="flex items-start gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-accent"
                >
                  <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  <span className="grid">
                    <span className="text-[12.5px] font-medium">{k.label}</span>
                    <span className="text-[11.5px] text-muted-foreground">{k.description}</span>
                  </span>
                </button>
              )
            })}
            <div className="my-1 h-px bg-border" />
            <button
              type="button"
              onClick={() => {
                close()
                onTemplates()
              }}
              className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[12.5px] font-medium hover:bg-accent"
            >
              <LayoutTemplate className="size-3.5 text-muted-foreground" />
              From a template
            </button>
          </div>
        )}
      </Popover>
    </div>
  )
}

function Row({
  entry,
  active,
  dirty,
  taken,
  onOpen,
  onRename,
  onDuplicate,
  onDelete,
}: {
  entry: Entry
  active: boolean
  dirty: boolean
  taken: Set<string>
  onOpen: () => void
  onRename: (to: string) => Promise<string | undefined>
  onDuplicate: () => void
  onDelete: () => Promise<void>
}) {
  const [mode, setMode] = useState<"rename" | "delete">()
  const [draft, setDraft] = useState(entry.name)
  const [error, setError] = useState<string>()
  const self = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (active) self.current?.scrollIntoView({ block: "nearest" })
  }, [active])
  const menu = useContextMenu([
    { key: "open", label: "Open", icon: SquareArrowOutUpRight, onSelect: onOpen },
    { key: "rename", label: "Rename", icon: Pencil, onSelect: () => setMode("rename") },
    { key: "duplicate", label: "Duplicate", icon: CopyPlus, onSelect: onDuplicate },
    { type: "separator" },
    { key: "delete", label: "Delete", icon: Trash2, danger: true, onSelect: () => setMode("delete") },
  ])
  const Icon = entry.trigger ? TRIGGER_ICONS[entry.trigger.kind] : Workflow
  if (mode === "rename")
    return (
      <form
        className="grid gap-1 rounded-md bg-accent p-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          if (draft === entry.name) return setMode(undefined)
          if (!FLOW_NAME.test(draft)) return setError("Use 1-64 letters, digits, - or _")
          if (draft.toLowerCase() !== entry.name.toLowerCase() && taken.has(draft.toLowerCase()))
            return setError("That name is taken")
          onRename(draft).then((err) => (err ? setError(err) : setMode(undefined)))
        }}
      >
        <input
          ref={focusOnMount}
          aria-label={`New name for ${entry.name}`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setMode(undefined)}
          className="h-7 rounded-md border bg-panel px-2 text-[12.5px] outline-none focus:border-brand"
        />
        {error && <p className="px-0.5 text-[11.5px] text-danger">{error}</p>}
      </form>
    )
  if (mode === "delete")
    return (
      <div className="grid gap-2 rounded-md border border-danger/30 bg-danger/5 p-2.5 text-[12px]" role="alertdialog">
        <p>
          Delete <b>{entry.name}</b> and its generated file?
        </p>
        <div className="flex gap-1.5">
          <Button variant="danger" onClick={() => onDelete().then(() => setMode(undefined))}>
            Delete
          </Button>
          <Button variant="ghost" onClick={() => setMode(undefined)}>
            Cancel
          </Button>
        </div>
      </div>
    )
  return (
    <div
      className={cx(
        "group flex items-center rounded-md pr-1 transition-colors",
        active ? "bg-accent text-foreground" : "text-foreground/85 hover:bg-accent/60",
      )}
    >
      <button
        ref={self}
        type="button"
        onClick={onOpen}
        onDoubleClick={() => setMode("rename")}
        onContextMenu={menu}
        className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5 pl-2 text-left"
        aria-current={active ? "page" : undefined}
      >
        <Icon className={cx("size-3.5 shrink-0", active ? "text-brand" : "text-muted-foreground")} />
        <span className="grid min-w-0">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[12.5px] font-medium">{entry.name}</span>
            {dirty && (
              <span className="size-1.5 shrink-0 rounded-full bg-brand" data-tip="Unsaved changes">
                <span className="sr-only">Unsaved changes</span>
              </span>
            )}
          </span>
          <span className={cx("truncate text-[11.5px]", entry.broken ? "text-danger" : "text-muted-foreground")}>
            {entry.broken ? "Cannot be read" : triggerSummary(entry.trigger)}
          </span>
        </span>
      </button>
      <span className="flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <IconButton icon={Pencil} label={`Rename ${entry.name}`} className="size-6" onClick={() => setMode("rename")} />
        <IconButton
          icon={Trash2}
          label={`Delete ${entry.name}`}
          className="size-6 hover:text-danger"
          onClick={() => setMode("delete")}
        />
      </span>
    </div>
  )
}

export function Sidebar({
  entries,
  active,
  dirty,
  request,
  onOpen,
  onCreate,
  onTemplates,
  onRename,
  onDuplicate,
  onDelete,
}: {
  entries?: Entry[]
  active?: string
  dirty: Set<string>
  request?: number
  onOpen: (name: string) => void
  onCreate: (kind: Trigger["kind"], name: string) => Promise<string | undefined>
  onTemplates: () => void
  onRename: (from: string, to: string) => Promise<string | undefined>
  onDuplicate: (name: string) => void
  onDelete: (name: string) => Promise<void>
}) {
  const taken = new Set((entries ?? []).map((e) => e.name.toLowerCase()))
  return (
    <aside className="flex w-60 shrink-0 flex-col border-r bg-panel" aria-label="Flows">
      <div className="flex h-11 shrink-0 items-center justify-between border-b pr-2 pl-3">
        <h2 className="text-[13px] font-semibold">Flows</h2>
        <NewFlow taken={taken} onCreate={onCreate} onTemplates={onTemplates} request={request} />
      </div>
      <nav className="grid min-h-0 flex-1 content-start gap-0.5 overflow-y-auto p-2">
        {entries?.map((e) => (
          <Row
            key={e.name}
            entry={e}
            active={e.name === active}
            dirty={dirty.has(e.name)}
            taken={taken}
            onOpen={() => onOpen(e.name)}
            onRename={(to) => onRename(e.name, to)}
            onDuplicate={() => onDuplicate(e.name)}
            onDelete={() => onDelete(e.name)}
          />
        ))}
        {entries && !entries.length && (
          <p className="px-2 py-3 text-[12px] leading-5 text-muted-foreground">
            No flows yet. Create one or start from a template.
          </p>
        )}
      </nav>
      <div className="shrink-0 border-t p-2">
        <button
          type="button"
          onClick={onTemplates}
          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <LayoutTemplate className="size-3.5" />
          Templates
        </button>
      </div>
    </aside>
  )
}

export function TemplateGallery({ onPick, busy }: { onPick: (t: Template) => void; busy?: string }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3">
      {TEMPLATES.map((t) => {
        const Icon = TRIGGER_ICONS[t.flows[0]?.trigger.kind ?? "prefix"]
        return (
          <button
            key={t.id}
            type="button"
            disabled={!!busy}
            onClick={() => onPick(t)}
            className="group grid content-start gap-2 rounded-xl border bg-panel p-4 text-left transition-[border-color,box-shadow] hover:border-brand/50 hover:shadow-[0_6px_20px_-12px_rgb(0_0_0/0.3)] disabled:opacity-60"
          >
            <span className="flex items-center gap-2">
              <Icon className="size-4 text-brand" />
              <span className="text-[13.5px] font-semibold">{t.title}</span>
              {busy === t.id && <span className="ml-auto text-[11.5px] text-muted-foreground">Creating…</span>}
            </span>
            <span className="text-[12.5px] leading-5 text-muted-foreground">{t.description}</span>
            <span className="flex flex-wrap gap-1 pt-1">
              {t.flows.map((f) => (
                <span key={f.name} className="rounded bg-accent px-1.5 py-0.5 text-[11px] text-muted-foreground">
                  {triggerSummary(f.trigger)}
                </span>
              ))}
            </span>
          </button>
        )
      })}
    </div>
  )
}
