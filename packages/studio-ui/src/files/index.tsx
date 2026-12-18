import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CopyPlus,
  FileCode2,
  FilePlus,
  Folder,
  LoaderCircle,
  Lock,
  Pencil,
  RotateCcw,
  Save,
  SquareArrowOutUpRight,
  Trash2,
  TriangleAlert,
  Workflow,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CodeEditor, type CodeSpan } from "../components/code-editor"
import { Button, confirm, cx, IconButton, type MenuItem, prompt, toast, useContextMenu } from "../components/ui"
import { ApiError, api, type CheckError } from "../lib/api"
import { setDirty } from "../lib/dirty"
import { consume, useIntent } from "../lib/intent"
import { go } from "../lib/route"
import { useServer } from "../lib/ws"
import {
  baseName,
  checkPath,
  copyPath,
  dirOf,
  flowOf,
  freePath,
  isCode,
  isGenerated,
  isScript,
  offsetOf,
  type Row,
  rows,
} from "./paths"

type Draft = { text: string; saved: string | null }
type Check = { path: string; text: string; errors: CheckError[]; state: "done" | "missing" | "failed" }
type Reveal = { path: string; line: number; col: number; length: number }

const dirtyOf = (d?: Draft) => !!d && d.text !== d.saved

export function Files({ file }: { file?: string }) {
  const path = file && isCode(file) ? file : undefined
  const [list, setList] = useState<string[]>()
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [failed, setFailed] = useState<{ path: string; message: string }>()
  const [conflict, setConflict] = useState<{ path: string; text: string } | null>(null)
  const [check, setCheck] = useState<Check>()
  const [target, setTarget] = useState<CodeSpan | null>(null)
  const [pending, setPending] = useState<Reveal | null>(null)
  const [saving, setSaving] = useState<string[]>([])
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const draftsRef = useRef(drafts)
  draftsRef.current = drafts
  const pathRef = useRef(path)
  pathRef.current = path
  const listRef = useRef(list)
  listRef.current = list
  const busy = useRef(new Set<string>())
  const again = useRef(new Set<string>())
  const quiet = useRef(new Set<string>())
  const written = useRef(new Map<string, Set<string>>())
  const listing = useRef(0)
  const checks = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const autoOpened = useRef(false)
  const intent = useIntent()

  const refresh = useCallback(async () => {
    const id = ++listing.current
    const files = (await api.files().catch(() => [])).map((f) => f.path).filter(isCode)
    if (id === listing.current) setList(files)
    return files
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (autoOpened.current || !list) return
    autoOpened.current = true
    const first = list.find((p) => !isGenerated(p))
    if (!file && first) go("files", first)
  }, [list, file])

  const load = useCallback((p: string) => {
    api
      .read(p)
      .then((text) => {
        setFailed((f) => (f?.path === p ? undefined : f))
        setDrafts((all) => (dirtyOf(all[p]) ? all : { ...all, [p]: { text, saved: text } }))
      })
      .catch((e: Error) => {
        if (pathRef.current === p) setFailed({ path: p, message: e.message })
      })
  }, [])

  useEffect(() => {
    if (path && !dirtyOf(draftsRef.current[path])) load(path)
  }, [path, load])

  useEffect(() => {
    if (intent?.type !== "reveal") return
    consume(intent.id)
    setPending({ path: intent.path, line: intent.line, col: intent.col, length: intent.length })
  }, [intent])

  const draft = path ? drafts[path] : undefined

  useEffect(() => {
    if (!pending || !draft || pending.path !== path) return
    const start = offsetOf(draft.text, pending.line, pending.col)
    setTarget({ start, end: Math.min(draft.text.length, start + pending.length) })
    setPending(null)
  }, [pending, draft, path])

  const text = draft?.text
  const checkable = !!path && isScript(path) && !isGenerated(path)
  useEffect(() => {
    if (!checkable || text === undefined || !path) return
    const id = ++checks.current
    const t = setTimeout(() => {
      api
        .check(text, true)
        .then((errors) => id === checks.current && setCheck({ path, text, errors, state: "done" }))
        .catch(
          (e) =>
            id === checks.current &&
            setCheck({
              path,
              text,
              errors: [],
              state: e instanceof ApiError && e.status === 409 ? "missing" : "failed",
            }),
        )
    }, 300)
    return () => clearTimeout(t)
  }, [checkable, text, path])

  const anyDirty = useMemo(() => Object.values(drafts).some(dirtyOf), [drafts])
  useEffect(() => {
    setDirty("files", anyDirty)
  }, [anyDirty])

  const hush = (...paths: string[]) => {
    for (const p of paths) quiet.current.add(p)
    setTimeout(() => {
      for (const p of paths) quiet.current.delete(p)
    }, 2000)
  }

  const save = useCallback(async (p: string) => {
    if (busy.current.has(p)) {
      again.current.add(p)
      return
    }
    const d = draftsRef.current[p]
    if (!d || isGenerated(p) || d.text === d.saved) return
    const content = d.text
    busy.current.add(p)
    setSaving((s) => [...s, p])
    const mine = written.current.get(p) ?? new Set()
    mine.add(content)
    written.current.set(p, mine)
    setTimeout(() => mine.delete(content), 5000)
    try {
      await api.write(p, content)
      setDrafts((all) => (all[p] ? { ...all, [p]: { text: all[p].text, saved: content } } : all))
      setConflict((c) => (c?.path === p ? null : c))
      setList((l) => (l && !l.includes(p) ? [...l, p] : l))
    } catch (e) {
      again.current.delete(p)
      toast.error("Could not save", { description: (e as Error).message })
    } finally {
      busy.current.delete(p)
      setSaving((s) => s.filter((x) => x !== p))
    }
    if (again.current.delete(p)) queueMicrotask(() => void saveRef.current(p))
  }, [])
  const saveRef = useRef(save)
  saveRef.current = save

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault()
        if (pathRef.current) void saveRef.current(pathRef.current)
      }
    }
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  }, [])

  const drop = (p: string) =>
    setDrafts((all) => {
      if (!(p in all)) return all
      const next = { ...all }
      delete next[p]
      return next
    })

  useServer((m) => {
    if (m.type === "reconnect") {
      void refresh()
      if (pathRef.current) load(pathRef.current)
      return
    }
    if (m.type !== "file" || !isCode(m.path)) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void refresh(), 120)
    const p = m.path
    const d = draftsRef.current[p]
    if (!d || quiet.current.has(p)) return
    if (m.kind === "delete") {
      if (busy.current.has(p)) return
      if (p !== pathRef.current && !dirtyOf(d)) return drop(p)
      if (p === pathRef.current) toast(`${baseName(p)} was deleted on disk`, { description: "Save to keep it." })
      setDrafts((all) => (all[p] ? { ...all, [p]: { text: all[p].text, saved: null } } : all))
      return
    }
    api
      .read(p)
      .then((content) => {
        const cur = draftsRef.current[p]
        if (!cur || written.current.get(p)?.has(content) || content === cur.saved) return
        if (content === cur.text)
          return setDrafts((all) => (all[p] ? { ...all, [p]: { text: all[p].text, saved: content } } : all))
        if (!dirtyOf(cur)) {
          setDrafts((all) => (all[p] === cur ? { ...all, [p]: { text: content, saved: content } } : all))
          if (p === pathRef.current) toast(`Reloaded ${baseName(p)}`, { description: "It changed on disk." })
        } else if (p === pathRef.current) setConflict({ path: p, text: content })
      })
      .catch(() => {})
  })

  const taken = () => listRef.current ?? []

  const create = async (dir: string) => {
    const to = await prompt({
      title: "New command file",
      body: ".ds files hold DefeatScript. .js, .mjs and .ts files export a command object.",
      label: "File path",
      initial: freePath(`${dir}/new-command.ds`, taken()),
      confirmLabel: "Create",
      validate: (v) => checkPath(v, taken()),
    })
    if (to === null) return
    const p = to.trim().replaceAll("\\", "/")
    try {
      await api.create(p, "")
    } catch (e) {
      return void toast.error("Could not create the file", { description: (e as Error).message })
    }
    setDrafts((all) => ({ ...all, [p]: { text: "", saved: "" } }))
    await refresh()
    go("files", p)
  }

  const rename = async (from: string) => {
    const to = await prompt({
      title: `Rename ${baseName(from)}`,
      label: "File path",
      initial: from,
      confirmLabel: "Rename",
      validate: (v) => checkPath(v, taken(), from),
    })
    const p = to?.trim().replaceAll("\\", "/")
    if (!p || p === from) return
    if (busy.current.has(from)) return void toast.error("Wait for the save to finish, then rename")
    hush(from, p)
    busy.current.add(from)
    try {
      await api.move(from, p)
    } catch (e) {
      return void toast.error("Could not rename the file", { description: (e as Error).message })
    } finally {
      busy.current.delete(from)
    }
    setDrafts((all) => {
      const next = { ...all }
      if (all[from]) next[p] = all[from]
      delete next[from]
      return next
    })
    setConflict((c) => (c?.path === from ? { ...c, path: p } : c))
    await refresh()
    if (pathRef.current === from) go("files", p)
  }

  const duplicate = async (from: string) => {
    const p = copyPath(from, taken())
    try {
      const content = draftsRef.current[from]?.text ?? (await api.read(from))
      await api.create(p, content)
      setDrafts((all) => ({ ...all, [p]: { text: content, saved: content } }))
    } catch (e) {
      return void toast.error("Could not duplicate the file", { description: (e as Error).message })
    }
    await refresh()
    go("files", p)
  }

  const remove = async (p: string) => {
    const ok = await confirm({
      title: `Delete ${baseName(p)}?`,
      body: dirtyOf(draftsRef.current[p])
        ? "It has unsaved changes. The file and your changes are removed."
        : "The file is removed from the project.",
      confirmLabel: "Delete",
      danger: true,
    })
    if (!ok) return
    hush(p)
    try {
      await api.remove(p)
    } catch (e) {
      return void toast.error("Could not delete the file", { description: (e as Error).message })
    }
    drop(p)
    setConflict((c) => (c?.path === p ? null : c))
    const files = await refresh()
    if (pathRef.current === p)
      go(
        "files",
        files.find((f) => !isGenerated(f)),
      )
  }

  const fileMenu = (p: string): MenuItem[] =>
    isGenerated(p)
      ? [
          { key: "open", label: "Open", icon: SquareArrowOutUpRight, onSelect: () => go("files", p) },
          ...(flowOf(p)
            ? [{ key: "flow", label: "Open the flow", icon: Workflow, onSelect: () => go("flows", flowOf(p)) }]
            : []),
        ]
      : [
          { key: "open", label: "Open", icon: SquareArrowOutUpRight, onSelect: () => go("files", p) },
          { key: "rename", label: "Rename", icon: Pencil, hint: "F2", onSelect: () => void rename(p) },
          { key: "duplicate", label: "Duplicate", icon: CopyPlus, onSelect: () => void duplicate(p) },
          { type: "separator" },
          { key: "delete", label: "Delete", icon: Trash2, danger: true, onSelect: () => void remove(p) },
        ]

  const menuFor = (row?: Row): MenuItem[] => {
    if (row?.kind === "file") return fileMenu(row.path)
    const dir = row?.path ?? "commands"
    if (isGenerated(`${dir}/`)) return []
    return [{ key: "new", label: "New file here", icon: FilePlus, onSelect: () => void create(dir) }]
  }

  const shown = useMemo(() => rows(list ?? [], collapsed), [list, collapsed])

  const menu = useContextMenu((e) => {
    const el = (e.target as Element).closest<HTMLElement>("[data-row]")
    const row = el ? shown.find((r) => r.path === el.dataset.row) : undefined
    return menuFor(row)
  }, "Files")

  const errors = check && check.path === path && check.text === text ? check.errors : undefined
  const dirty = dirtyOf(draft)
  const generated = !!path && isGenerated(path)
  const flow = path ? flowOf(path) : undefined

  return (
    <div className="flex min-w-0 flex-1">
      <nav
        aria-label="Files"
        className="flex w-60 shrink-0 flex-col border-r bg-panel"
        onContextMenu={menu}
        onKeyDown={(e) => {
          const p = (e.target as HTMLElement).closest<HTMLElement>("[data-row]")?.dataset.row
          if (!p || !isCode(p) || isGenerated(p)) return
          if (e.key === "F2") {
            e.preventDefault()
            void rename(p)
          } else if (e.key === "Delete") {
            e.preventDefault()
            void remove(p)
          }
        }}
      >
        <div className="flex h-11 shrink-0 items-center justify-between border-b pr-2 pl-3">
          <h2 className="text-[13px] font-semibold">Files</h2>
          <Button icon={FilePlus} onClick={() => void create(path && !isGenerated(path) ? dirOf(path) : "commands")}>
            New
          </Button>
        </div>
        <div className="grid min-h-0 flex-1 content-start gap-px overflow-y-auto p-2">
          {!list && (
            <div className="grid place-items-center py-6 text-muted-foreground" aria-busy="true">
              <LoaderCircle className="size-4 motion-safe:animate-spin" />
            </div>
          )}
          {list &&
            shown.map((r) => (
              <TreeRow
                key={`${r.kind}:${r.path}`}
                row={r}
                active={r.path === path}
                dirty={dirtyOf(drafts[r.path])}
                open={!collapsed.has(r.path)}
                onToggle={() =>
                  setCollapsed((s) => {
                    const next = new Set(s)
                    if (!next.delete(r.path)) next.add(r.path)
                    return next
                  })
                }
                onRename={() => void rename(r.path)}
                onDelete={() => void remove(r.path)}
              />
            ))}
        </div>
        <p className="shrink-0 border-t px-3 py-2 text-[11.5px] leading-4 text-muted-foreground">
          Files in flows folders are generated by Flows and open read-only.
        </p>
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {path && conflict?.path === path && (
          <div
            role="alert"
            className="flex shrink-0 items-center gap-3 border-b bg-[oklch(0.96_0.05_85)] px-4 py-1.5 text-[12.5px] text-[oklch(0.38_0.09_70)] dark:bg-[oklch(0.3_0.05_80)] dark:text-[oklch(0.92_0.06_85)]"
          >
            <TriangleAlert className="size-4 shrink-0" />
            <span className="flex-1">This file changed on disk while you were editing it.</span>
            <Button
              icon={RotateCcw}
              className="h-6"
              onClick={() => {
                setDrafts((all) => ({ ...all, [path]: { text: conflict.text, saved: conflict.text } }))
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
        {path && generated && (
          <div className="flex shrink-0 items-center gap-3 border-b bg-accent/50 px-4 py-1.5 text-[12.5px] text-muted-foreground">
            <Lock className="size-3.5 shrink-0" />
            <span className="flex-1">
              Generated by Flows{flow ? ` from flows/${flow}.flow.json` : ""}. Saving the flow rewrites this file.
            </span>
            {flow && (
              <Button icon={Workflow} className="h-6" onClick={() => go("flows", flow)}>
                Open the flow
              </Button>
            )}
          </div>
        )}
        {path && failed?.path === path && !draft ? (
          <div className="grid flex-1 place-items-center p-8">
            <div className="grid max-w-md justify-items-center gap-2 text-center">
              <CircleAlert className="size-5 text-danger" />
              <p className="font-medium">Could not open {path}</p>
              <p className="text-muted-foreground">{failed.message}</p>
              <Button onClick={() => load(path)}>Try again</Button>
            </div>
          </div>
        ) : path && draft ? (
          <>
            <div className="flex h-11 shrink-0 items-center gap-2 border-b bg-panel px-3">
              <FileCode2 className="size-4 shrink-0 text-muted-foreground" />
              <h1 className="min-w-0 truncate text-[13px] font-semibold" data-file-title>
                {path}
              </h1>
              {dirty && (
                <span className="size-1.5 shrink-0 rounded-full bg-brand" data-unsaved-file>
                  <span className="sr-only">Unsaved changes</span>
                </span>
              )}
              <span className="ml-auto flex items-center gap-2">
                {checkable && <Status check={check?.path === path ? check : undefined} errors={errors} />}
                {!generated && (
                  <Button
                    icon={Save}
                    variant={dirty ? "brand" : "default"}
                    disabled={!dirty || saving.includes(path)}
                    shortcut="Ctrl+S"
                    tip="Save"
                    onClick={() => void save(path)}
                  >
                    {saving.includes(path) ? "Saving…" : dirty ? "Save" : "Saved"}
                  </Button>
                )}
              </span>
            </div>
            <CodeEditor
              key={path}
              value={draft.text}
              readOnly={generated}
              plain={!isScript(path)}
              errors={errors}
              highlight={target}
              placeholder={isScript(path) ? "Write DefeatScript, the reply is the text this command sends" : undefined}
              onChange={(v) => {
                setTarget((t) => (t ? null : t))
                setDrafts((all) => {
                  const cur = all[path]
                  return cur && cur.text !== v ? { ...all, [path]: { text: v, saved: cur.saved } } : all
                })
              }}
              className="flex-1"
            />
            {checkable && !!errors?.length && (
              <section
                aria-label="Problems"
                className="max-h-40 shrink-0 overflow-y-auto border-t bg-panel py-1 text-[12.5px]"
              >
                {errors.map((e) => (
                  <button
                    key={`${e.start}:${e.end}:${e.message}`}
                    type="button"
                    data-problem
                    onClick={() => setTarget({ start: e.start, end: Math.max(e.end, e.start + 1) })}
                    className="flex w-full items-baseline gap-2.5 px-3 py-1 text-left hover:bg-accent"
                  >
                    <CircleAlert className="size-3.5 shrink-0 translate-y-0.5 text-danger" />
                    <span className="min-w-0 flex-1">{e.message}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      {e.line}:{e.col}
                    </span>
                  </button>
                ))}
              </section>
            )}
          </>
        ) : path ? (
          <div className="grid flex-1 place-items-center text-muted-foreground" aria-busy="true">
            <LoaderCircle className="size-4 motion-safe:animate-spin" />
          </div>
        ) : (
          <div className="grid flex-1 place-items-center p-8">
            <div className="grid max-w-md justify-items-center gap-3 text-center">
              <div className="grid size-10 place-items-center rounded-lg bg-brand/10 text-brand">
                <FileCode2 className="size-5" />
              </div>
              <h1 className="text-[17px] font-semibold tracking-tight">Edit your command files</h1>
              <p className="leading-5 text-muted-foreground">
                Open a file from commands or slash, or create one. DefeatScript files are checked as you type.
              </p>
              <Button icon={FilePlus} variant="brand" onClick={() => void create("commands")}>
                New file
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function Status({ check, errors }: { check?: Check; errors?: CheckError[] }) {
  if (check?.state === "missing")
    return <span className="text-[12px] text-muted-foreground">DefeatScript is not installed</span>
  if (check?.state === "failed") return <span className="text-[12px] text-danger">Could not check</span>
  if (!errors)
    return (
      <span className="flex items-center gap-1.5 text-[12px] text-muted-foreground" data-check="checking">
        <LoaderCircle className="size-3.5 motion-safe:animate-spin" />
        Checking
      </span>
    )
  return errors.length ? (
    <span className="flex items-center gap-1.5 text-[12px] text-danger" data-check="errors">
      <CircleAlert className="size-3.5" />
      {errors.length} problem{errors.length === 1 ? "" : "s"}
    </span>
  ) : (
    <span className="flex items-center gap-1.5 text-[12px] text-ok" data-check="ok">
      <CircleCheck className="size-3.5" />
      No problems
    </span>
  )
}

function TreeRow({
  row,
  active,
  dirty,
  open,
  onToggle,
  onRename,
  onDelete,
}: {
  row: Row
  active: boolean
  dirty: boolean
  open: boolean
  onToggle: () => void
  onRename: () => void
  onDelete: () => void
}) {
  const self = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    if (active) self.current?.scrollIntoView({ block: "nearest" })
  }, [active])
  const pad = { paddingLeft: `${8 + row.depth * 12}px` }
  if (row.kind === "dir")
    return (
      <button
        type="button"
        data-row={row.path}
        aria-expanded={open}
        onClick={onToggle}
        style={pad}
        className="flex h-7 items-center gap-1.5 rounded-md pr-2 text-left text-[12.5px] text-muted-foreground hover:bg-accent/60 hover:text-foreground"
      >
        <ChevronRight className={cx("size-3.5 shrink-0 transition-transform", open && "rotate-90")} />
        <Folder className="size-3.5 shrink-0" />
        <span className="truncate">{row.name}</span>
      </button>
    )
  const generated = isGenerated(row.path)
  return (
    <div
      data-row={row.path}
      className={cx(
        "group flex items-center rounded-md pr-1 transition-colors",
        active ? "bg-accent text-foreground" : "text-foreground/85 hover:bg-accent/60",
      )}
    >
      <a
        ref={self}
        href={`#/files/${row.path}`}
        aria-current={active ? "page" : undefined}
        onDoubleClick={() => !generated && onRename()}
        style={{ paddingLeft: `${8 + row.depth * 12 + 20}px` }}
        className="flex h-7 min-w-0 flex-1 items-center gap-2 text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
      >
        {generated ? (
          <Lock className="size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <FileCode2 className={cx("size-3.5 shrink-0", active ? "text-brand" : "text-muted-foreground")} />
        )}
        <span className={cx("truncate", generated && "text-muted-foreground")}>{row.name}</span>
        {dirty && (
          <span className="size-1.5 shrink-0 rounded-full bg-brand" data-tip="Unsaved changes">
            <span className="sr-only">Unsaved changes</span>
          </span>
        )}
      </a>
      {!generated && (
        <span className="flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          <IconButton icon={Pencil} label={`Rename ${row.name}`} className="size-6" onClick={onRename} />
          <IconButton
            icon={Trash2}
            label={`Delete ${row.name}`}
            className="size-6 hover:text-danger"
            onClick={onDelete}
          />
        </span>
      )}
    </div>
  )
}
