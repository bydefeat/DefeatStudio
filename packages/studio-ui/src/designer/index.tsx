import { type DesignerDoc, messageCode } from "@bydefeat/defeat.studio/core"
import {
  AppWindow,
  Check,
  Copy,
  CopyPlus,
  ExternalLink,
  FilePlus,
  LayoutTemplate,
  LoaderCircle,
  MessageSquare,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash,
  TriangleAlert,
} from "lucide-react"
import { type FormEvent, memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  Button,
  confirm,
  cx,
  DropdownMenu,
  IconButton,
  Input,
  Kbd,
  type MenuItem,
  toast,
  useContextMenu,
} from "../components/ui"
import { api } from "../lib/api"
import { go } from "../lib/route"
import { useServer } from "../lib/ws"
import { MessageEditor } from "./editor"
import { Gallery } from "./gallery"
import { docName, docPath, emptyDoc, parseDoc, stringify, usedVars, validName } from "./model"
import { useCopy } from "./preview"

type Entry = { path: string; kind?: "message" | "modal"; broken?: boolean }
type Draft = { doc: DesignerDoc; saved: string }

const useStable = <A extends unknown[], R>(f: (...args: A) => R) => {
  const ref = useRef(f)
  ref.current = f
  return useCallback((...args: A) => ref.current(...args), [])
}

const isDoc = (p: string) => p.startsWith("messages/") && p.endsWith(".message.json")
const isDirty = (d?: Draft) => !!d && stringify(d.doc) !== d.saved

const unique = (name: string, taken: string[]) => {
  if (!taken.includes(docPath(name))) return name
  let n = 2
  while (taken.includes(docPath(`${name}-${n}`))) n++
  return `${name}-${n}`
}

function NameForm({
  initial,
  onSubmit,
  onCancel,
  taken,
  label,
}: {
  initial: string
  onSubmit: (name: string) => void
  onCancel: () => void
  taken: string[]
  label: string
}) {
  const [name, setName] = useState(initial)
  const trimmed = name.trim()
  const error = !trimmed
    ? undefined
    : !validName(trimmed)
      ? "Use letters, digits, spaces, dots, - and _"
      : trimmed !== initial && taken.includes(docPath(trimmed))
        ? "A message with this name exists"
        : undefined
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (trimmed && !error) onSubmit(trimmed)
  }
  return (
    <form onSubmit={submit} className="grid gap-1 px-1 py-1">
      <Input
        autoFocus
        aria-label={label}
        value={name}
        aria-invalid={!!error || undefined}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && onCancel()}
        onBlur={() => !trimmed && onCancel()}
      />
      {error ? (
        <p className="px-0.5 text-[11.5px] text-danger">{error}</p>
      ) : (
        <p className="px-0.5 text-[11.5px] text-muted-foreground">
          <Kbd>Enter</Kbd> to confirm, <Kbd>Esc</Kbd> to cancel
        </p>
      )}
    </form>
  )
}

const Sidebar = memo(function Sidebar({
  entries,
  current,
  dirty,
  onCreate,
  onRename,
  onDelete,
  onDuplicate,
  onTemplates,
  loading,
  creating,
  setCreating,
}: {
  entries: Entry[]
  current?: string
  dirty: string
  onCreate: (kind: "message" | "modal", name: string) => void
  onRename: (path: string, name: string) => void
  onDelete: (path: string) => void
  onDuplicate: (path: string) => void
  onTemplates: () => void
  loading: boolean
  creating: "message" | "modal" | null
  setCreating: (kind: "message" | "modal" | null) => void
}) {
  const [renaming, setRenaming] = useState<string | null>(null)
  const ask = (path: string) =>
    confirm({
      title: `Delete ${docName(path)}?`,
      body: "The file is removed from your project. This cannot be undone.",
      confirmLabel: "Delete",
      danger: true,
    }).then((ok) => ok && onDelete(path))
  const taken = entries.map((e) => e.path)
  const newItems: MenuItem[] = [
    { key: "message", label: "New message", icon: MessageSquare, onSelect: () => setCreating("message") },
    { key: "modal", label: "New modal", icon: AppWindow, onSelect: () => setCreating("modal") },
    { key: "templates", label: "From a template", icon: LayoutTemplate, onSelect: onTemplates },
  ]
  const listMenu = useContextMenu(() => newItems)
  const itemMenu = useContextMenu((ev): MenuItem[] => {
    const e = entries.find((x) => x.path === (ev.currentTarget as HTMLElement).dataset.entry)
    if (!e) return []
    const name = docName(e.path)
    return [
      { key: "open", label: "Open", icon: ExternalLink, onSelect: () => go("designer", e.path) },
      { key: "rename", label: "Rename", icon: Pencil, hint: "F2", onSelect: () => setRenaming(e.path) },
      { key: "duplicate", label: "Duplicate", icon: CopyPlus, disabled: e.broken, onSelect: () => onDuplicate(e.path) },
      {
        key: "copy",
        label: "Copy file path",
        icon: Copy,
        onSelect: () =>
          navigator.clipboard
            .writeText(e.path)
            .then(() => toast.success("Path copied"))
            .catch(() => {}),
      },
      { type: "separator" },
      {
        key: "delete",
        label: `Delete ${name}`,
        icon: Trash,
        danger: true,
        hint: "Del",
        onSelect: () => ask(e.path),
      },
    ]
  })
  return (
    <nav aria-label="Messages" className="flex w-60 shrink-0 flex-col border-r bg-panel" onContextMenu={listMenu}>
      <div className="flex h-11 shrink-0 items-center gap-1.5 border-b pr-2 pl-3">
        <h2 className="text-[12.5px] font-semibold">Messages</h2>
        <span className="text-[11.5px] text-muted-foreground tabular-nums">{entries.length}</span>
        <DropdownMenu items={newItems} align="end" label="New">
          <IconButton icon={Plus} label="New message or modal" className="ml-auto" />
        </DropdownMenu>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1.5">
        {creating && (
          <div className="px-1.5">
            <NameForm
              label={`Name of the new ${creating}`}
              initial={unique(creating === "modal" ? "new-modal" : "new-message", taken)}
              taken={taken}
              onCancel={() => setCreating(null)}
              onSubmit={(name) => {
                setCreating(null)
                onCreate(creating, name)
              }}
            />
          </div>
        )}
        {loading && !entries.length && (
          <div className="flex items-center gap-2 px-3 py-2 text-muted-foreground">
            <LoaderCircle className="size-3.5 animate-spin" />
            Loading
          </div>
        )}
        {!loading && !entries.length && !creating && (
          <p className="px-3 py-2 text-[12px] text-muted-foreground">No messages yet.</p>
        )}
        <ul className="grid gap-px px-1.5">
          {entries.map((e) => {
            const name = docName(e.path)
            const changed = dirty.split("\n").includes(e.path)
            const Icon = e.broken ? TriangleAlert : e.kind === "modal" ? AppWindow : MessageSquare
            if (renaming === e.path)
              return (
                <li key={e.path}>
                  <NameForm
                    label={`Rename ${name}`}
                    initial={name}
                    taken={taken}
                    onCancel={() => setRenaming(null)}
                    onSubmit={(next) => {
                      setRenaming(null)
                      if (next !== name) onRename(e.path, next)
                    }}
                  />
                </li>
              )
            return (
              <li key={e.path} className="group/item relative" data-entry={e.path} onContextMenu={itemMenu}>
                <a
                  href={`#/designer/${e.path}`}
                  onKeyDown={(ev) => {
                    if (ev.key === "F2") {
                      ev.preventDefault()
                      setRenaming(e.path)
                    } else if (ev.key === "Delete") {
                      ev.preventDefault()
                      ask(e.path)
                    }
                  }}
                  aria-current={current === e.path ? "page" : undefined}
                  className={cx(
                    "flex h-8 items-center gap-2 rounded-md pr-2 pl-2 outline-none group-focus-within/item:pr-16 group-hover/item:pr-16 focus-visible:ring-2 focus-visible:ring-brand/50",
                    current === e.path
                      ? "bg-accent font-medium text-foreground"
                      : "text-foreground/80 hover:bg-accent/60",
                  )}
                >
                  <Icon className={cx("size-3.5 shrink-0", e.broken ? "text-danger" : "text-muted-foreground")} />
                  <span className="truncate">{name}</span>
                  {changed && (
                    <span className="ml-auto size-1.5 shrink-0 rounded-full bg-brand" data-tip="Unsaved changes">
                      <span className="sr-only">Unsaved changes</span>
                    </span>
                  )}
                </a>
                <div className="absolute top-0.5 right-1 hidden group-focus-within/item:flex group-hover/item:flex">
                  <IconButton icon={Pencil} label={`Rename ${name}`} onClick={() => setRenaming(e.path)} />
                  <IconButton
                    icon={Trash}
                    label={`Delete ${name}`}
                    className="hover:text-danger"
                    onClick={() => ask(e.path)}
                  />
                </div>
              </li>
            )
          })}
        </ul>
      </div>
      <div className="shrink-0 border-t p-1.5">
        <Button icon={LayoutTemplate} className="w-full justify-start" variant="ghost" onClick={onTemplates}>
          Templates
        </Button>
      </div>
    </nav>
  )
})

function Welcome({
  onCreate,
  onTemplates,
}: {
  onCreate: (kind: "message" | "modal") => void
  onTemplates: () => void
}) {
  return (
    <div className="grid flex-1 place-items-center p-8">
      <div className="grid max-w-md justify-items-start gap-4">
        <div className="grid size-10 place-items-center rounded-lg bg-brand/10 text-brand">
          <MessageSquare className="size-5" />
        </div>
        <div className="grid gap-1.5">
          <h1 className="text-lg font-semibold tracking-tight">Design a message</h1>
          <p className="leading-5 text-muted-foreground">
            Build embeds, buttons, Components V2 layouts and modals with a live Discord preview, then copy the
            DefeatScript code. Each message is saved as a file in the messages folder of your project.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="brand" icon={FilePlus} onClick={() => onCreate("message")}>
            New message
          </Button>
          <Button icon={AppWindow} onClick={() => onCreate("modal")}>
            New modal
          </Button>
          <Button variant="ghost" icon={LayoutTemplate} onClick={onTemplates}>
            Browse templates
          </Button>
        </div>
      </div>
    </div>
  )
}

export function Designer({ file }: { file?: string }) {
  const [entries, setEntries] = useState<Entry[]>([])
  const [loading, setLoading] = useState(true)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [gallery, setGallery] = useState(false)
  const [creating, setCreating] = useState<"message" | "modal" | null>(null)
  const busy = useRef(new Set<string>())
  const written = useRef(new Map<string, Set<string>>())
  const write = useCallback(async (p: string, content: string) => {
    const mine = written.current.get(p) ?? new Set()
    mine.add(content)
    written.current.set(p, mine)
    setTimeout(() => mine.delete(content), 5000)
    await api.write(p, content)
  }, [])
  const draftsRef = useRef(drafts)
  draftsRef.current = drafts
  const path = file && isDoc(file) ? file : undefined
  const draft = path ? drafts[path] : undefined

  const refresh = useCallback(async () => {
    const files = (await api.files("messages")).filter((f) => isDoc(f.path))
    const list = await Promise.all(
      files.map(async (f): Promise<Entry> => {
        const known = draftsRef.current[f.path]
        if (known) return { path: f.path, kind: known.doc.kind }
        try {
          return { path: f.path, kind: parseDoc(await api.read(f.path), f.path).kind }
        } catch {
          return { path: f.path, broken: true }
        }
      }),
    )
    setEntries(list)
    setLoading(false)
  }, [])

  useEffect(() => {
    refresh().catch((e: Error) => {
      setLoading(false)
      setError(e.message)
    })
  }, [refresh])

  const load = useCallback(async (p: string) => {
    try {
      const doc = parseDoc(await api.read(p), p)
      setDrafts((d) => ({ ...d, [p]: { doc, saved: stringify(doc) } }))
      setError(null)
    } catch (e) {
      setError(`Could not open ${docName(p)}: ${(e as Error).message}`)
    }
  }, [])

  useEffect(() => {
    setConflict(null)
    setError(null)
    if (path && !draftsRef.current[path]) load(path)
  }, [path, load])

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useServer((m) => {
    if (m.type !== "file" || !m.path.startsWith("messages/")) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => refresh().catch(() => {}), 120)
    const d = draftsRef.current[m.path]
    if (m.path !== path) {
      if (d && !isDirty(d))
        setDrafts((all) => {
          const next = { ...all }
          delete next[m.path]
          return next
        })
      return
    }
    if (m.kind === "delete") {
      if (d?.saved) toast(`${docName(m.path)} was deleted on disk`, { description: "Save to keep it." })
      setDrafts((all) => {
        const cur = all[m.path]
        return cur ? { ...all, [m.path]: { doc: cur.doc, saved: "" } } : all
      })
      return
    }
    api
      .read(m.path)
      .then((content) => {
        const current = draftsRef.current[m.path]
        if (!current) return load(m.path)
        const doc = parseDoc(content, m.path)
        const incoming = stringify(doc)
        if (incoming === current.saved || written.current.get(m.path)?.has(content)) return
        if (incoming === stringify(current.doc)) {
          setDrafts((all) => ({ ...all, [m.path]: { doc: current.doc, saved: incoming } }))
          return
        }
        if (!isDirty(current)) {
          setDrafts((all) => ({ ...all, [m.path]: { doc, saved: incoming } }))
          toast(`Reloaded ${docName(m.path)}`, { description: "It changed on disk." })
        } else setConflict(incoming)
      })
      .catch(() => {})
  })

  const dirtyList = useMemo(
    () =>
      Object.entries(drafts)
        .filter(([, d]) => isDirty(d))
        .map(([p]) => p)
        .join("\n"),
    [drafts],
  )
  const dirty = !!path && dirtyList.split("\n").includes(path)
  const anyDirty = dirtyList !== ""
  useEffect(() => {
    if (!anyDirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener("beforeunload", warn)
    return () => removeEventListener("beforeunload", warn)
  }, [anyDirty])

  const save = useCallback(async () => {
    if (!path || busy.current.has(path)) return
    const d = draftsRef.current[path]
    if (!d) return
    const content = stringify(d.doc)
    if (content === d.saved) return
    busy.current.add(path)
    setSaving(true)
    try {
      await write(path, content)
      setDrafts((all) => ({ ...all, [path]: { doc: all[path]?.doc ?? d.doc, saved: content } }))
      setEntries((list) =>
        list.some((e) => e.path === path)
          ? list
          : [...list, { path, kind: d.doc.kind }].sort((a, b) => a.path.localeCompare(b.path)),
      )
      setConflict(null)
    } catch (e) {
      toast.error("Could not save", { description: (e as Error).message })
    } finally {
      busy.current.delete(path)
      setSaving(false)
    }
  }, [path, write])

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault()
        save()
      }
    }
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  }, [save])

  const change = useCallback(
    (doc: DesignerDoc) => {
      if (!path) return
      setDrafts((all) => {
        const cur = all[path]
        return cur ? { ...all, [path]: { doc, saved: cur.saved } } : all
      })
    },
    [path],
  )

  const create = async (doc: DesignerDoc) => {
    const p = docPath(doc.name)
    if (busy.current.has(p)) return
    busy.current.add(p)
    const content = stringify(doc)
    try {
      await write(p, content)
    } finally {
      busy.current.delete(p)
    }
    setDrafts((all) => ({ ...all, [p]: { doc, saved: content } }))
    setEntries((list) =>
      list.some((e) => e.path === p)
        ? list
        : [...list, { path: p, kind: doc.kind }].sort((a, b) => a.path.localeCompare(b.path)),
    )
    go("designer", p)
  }

  const rename = async (from: string, name: string) => {
    const to = docPath(name)
    const d = draftsRef.current[from]
    const doc = d ? d.doc : parseDoc(await api.read(from), from)
    const next = { ...doc, name }
    const content = stringify(next)
    await write(to, content)
    await api.remove(from)
    setDrafts((all) => {
      const out = { ...all, [to]: { doc: next, saved: content } }
      delete out[from]
      return out
    })
    setEntries((list) =>
      list.map((e) => (e.path === from ? { ...e, path: to } : e)).sort((a, b) => a.path.localeCompare(b.path)),
    )
    if (path === from) go("designer", to)
  }

  const remove = async (p: string) => {
    await api.remove(p)
    setDrafts((all) => {
      const out = { ...all }
      delete out[p]
      return out
    })
    setEntries((list) => list.filter((e) => e.path !== p))
    if (path === p) go("designer")
  }

  const duplicate = async (p: string) => {
    const d = draftsRef.current[p]
    const doc = d ? d.doc : parseDoc(await api.read(p), p)
    await create({
      ...structuredClone(doc),
      name: unique(
        `${doc.name}-copy`,
        entries.map((e) => e.path),
      ),
    })
  }

  const fail = (e: Error) => toast.error(e.message)
  const onCreate = useStable((kind: "message" | "modal", name: string) => create(emptyDoc(kind, name)).catch(fail))
  const onRename = useStable((p: string, name: string) => rename(p, name).catch(fail))
  const onDelete = useStable((p: string) => remove(p).catch(fail))
  const onDuplicate = useStable((p: string) => duplicate(p).catch(fail))
  const openGallery = useCallback(() => setGallery(true), [])
  const taken = entries.map((e) => e.path)
  const [copied, copy] = useCopy()

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <Sidebar
        entries={entries}
        current={path}
        dirty={dirtyList}
        loading={loading}
        creating={creating}
        setCreating={setCreating}
        onCreate={onCreate}
        onRename={onRename}
        onDelete={onDelete}
        onDuplicate={onDuplicate}
        onTemplates={openGallery}
      />
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        {conflict && (
          <div
            role="alert"
            className="flex shrink-0 items-center gap-3 border-b bg-[oklch(0.96_0.05_85)] px-4 py-1.5 text-[12.5px] text-[oklch(0.38_0.09_70)] dark:bg-[oklch(0.3_0.05_80)] dark:text-[oklch(0.92_0.06_85)]"
          >
            <TriangleAlert className="size-4 shrink-0" />
            <span className="flex-1">This message changed on disk while you were editing it.</span>
            <Button
              icon={RotateCcw}
              className="h-6"
              onClick={() => {
                if (path) setDrafts((all) => ({ ...all, [path]: { doc: parseDoc(conflict, path), saved: conflict } }))
                setConflict(null)
              }}
            >
              Load from disk
            </Button>
            <Button variant="ghost" className="h-6" onClick={() => setConflict(null)}>
              Keep mine
            </Button>
          </div>
        )}
        {error ? (
          <div className="grid flex-1 place-items-center p-8">
            <div className="grid max-w-md justify-items-start gap-3">
              <TriangleAlert className="size-5 text-danger" />
              <p className="leading-5">{error}</p>
              {path && <Button onClick={() => load(path)}>Try again</Button>}
            </div>
          </div>
        ) : path && draft ? (
          <MessageEditor
            key={path}
            doc={draft.doc}
            onChange={change}
            global
            start={
              <div className="mr-2 flex min-w-0 items-center gap-1.5">
                <span className="truncate text-[13px] font-semibold">{docName(path)}</span>
                {dirty && (
                  <span className="size-1.5 shrink-0 rounded-full bg-brand" data-tip="Unsaved changes">
                    <span className="sr-only">Unsaved changes</span>
                  </span>
                )}
              </div>
            }
            end={
              <>
                <Button
                  icon={copied === "code" ? Check : Copy}
                  onClick={() => draft && copy("code", messageCode(draft.doc))}
                  tip="Copy the DefeatScript code"
                >
                  {copied === "code" ? "Copied" : "Copy code"}
                </Button>
                <Button
                  variant={dirty ? "brand" : "default"}
                  icon={saving ? LoaderCircle : Save}
                  disabled={saving || !dirty}
                  onClick={save}
                  aria-keyshortcuts="Control+S"
                  tip="Save"
                  shortcut="Ctrl+S"
                >
                  {dirty ? "Save" : "Saved"}
                </Button>
              </>
            }
          />
        ) : path ? (
          <div className="grid flex-1 place-items-center text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" />
          </div>
        ) : (
          <Welcome onCreate={(kind) => setCreating(kind)} onTemplates={() => setGallery(true)} />
        )}
      </div>
      <Gallery
        open={gallery}
        onClose={() => setGallery(false)}
        onPick={(t) => {
          setGallery(false)
          const doc = structuredClone(t.doc)
          const used = usedVars(doc)
          const vars = Object.fromEntries(Object.entries(doc.vars ?? {}).filter(([k]) => used.includes(k)))
          const next: DesignerDoc = { ...doc, name: unique(t.id, taken) }
          if (Object.keys(vars).length) next.vars = vars
          else delete next.vars
          create(next).catch(fail)
        }}
      />
    </div>
  )
}
