import {
  type Component,
  countComponents,
  type DesignerDoc,
  type Issue,
  isV2,
  LIMITS,
  type MessagePayload,
  type ModalPayload,
  validateMessage,
} from "@bydefeat/defeat.studio/core"
import {
  AppWindow,
  BellOff,
  CircleCheck,
  CircleExclamationPoint,
  EyeOff,
  LayoutGrid,
  type LucideIcon,
  MessageSquare,
  Plus,
  Redo2,
  Undo2,
} from "lucide-react"
import {
  type ReactNode,
  use,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react"
import { confirm, cx, hasLayers, IconButton, isEditable, Popover, Segmented, SplitPane, Switch } from "../components/ui"
import {
  AddMenu,
  Block,
  ComponentList,
  EmbedEditor,
  embedSummary,
  List,
  MODAL_INPUTS,
  reveal,
  V2_TOP,
  V2Context,
} from "./blocks"
import { IdContext, IssueStore, IssuesContext, TextField } from "./fields"
import { createHistory, type DocHistory, record, step } from "./history"
import { create, EPHEMERAL, hexColor, label, lostInV2, nextId, put, SILENT, toClassic, toV2 } from "./model"
import { PreviewPane, type VarsUpdate } from "./preview"

const LEAF: Record<string, string> = {
  custom_id: "custom ID",
  url: "URL",
  sku_id: "SKU ID",
  min_values: "min values",
  max_values: "max values",
  min_length: "min length",
  max_length: "max length",
  icon_url: "icon URL",
}
const NODE: Record<string, string> = {
  embeds: "Embed",
  fields: "Field",
  components: "Component",
  options: "Option",
  items: "Item",
  accessory: "Accessory",
  component: "Input",
  author: "Author",
  footer: "Footer",
  media: "Media",
  thumbnail: "Thumbnail",
  image: "Image",
  file: "File",
}

export const prettyPath = (path: string) =>
  path
    ? [...path.matchAll(/(\w+)(?:\[(\d+)\])?/g)]
        .map(([, key = "", i]) =>
          i !== undefined ? `${NODE[key] ?? key} ${Number(i) + 1}` : (NODE[key] ?? LEAF[key] ?? key.replace(/_/g, " ")),
        )
        .join(" › ")
    : "Message"

const focusPath = (path: string) => {
  reveal(path)
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      let p = path
      for (;;) {
        const el = document.querySelector<HTMLElement>(`[data-path="${CSS.escape(p)}"]`)
        if (el) {
          el.scrollIntoView({ block: "center", behavior: "smooth" })
          el.querySelector<HTMLElement>("input, textarea, select, button")?.focus({ preventScroll: true })
          el.animate([{ backgroundColor: "color-mix(in oklch, var(--color-danger) 14%, transparent)" }, {}], {
            duration: 1200,
          })
          return
        }
        const cut = Math.max(p.lastIndexOf("."), p.lastIndexOf("["))
        if (cut <= 0) return
        p = p.slice(0, cut)
      }
    }),
  )
}

function Section({
  title,
  meta,
  action,
  children,
  path,
}: {
  title: string
  meta?: ReactNode
  action?: ReactNode
  children: ReactNode
  path?: string
}) {
  return (
    <section className="grid grid-cols-1 gap-2 border-b px-4 pt-3 pb-4 last:border-b-0" data-path={path}>
      <header className="flex h-7 items-center gap-2">
        <h3 className="text-[12.5px] font-semibold">{title}</h3>
        {meta && <span className="text-[11.5px] text-muted-foreground tabular-nums">{meta}</span>}
        <div className="ml-auto">{action}</div>
      </header>
      {children}
    </section>
  )
}

function Errors({ issues, path }: { issues: Issue[]; path: string }) {
  return issues
    .filter((i) => i.path === path)
    .map((i) => (
      <p key={i.message} className="text-[11.5px] text-danger">
        {i.message}
      </p>
    ))
}

const length = (s?: string) => (s ? [...s].length : 0)
const embedChars = (m: MessagePayload) =>
  (m.embeds ?? []).reduce(
    (n, e) =>
      n +
      length(e.title) +
      length(e.description) +
      length(e.footer?.text) +
      length(e.author?.name) +
      (e.fields ?? []).reduce((k, f) => k + length(f.name) + length(f.value), 0),
    0,
  )
const textChars = (list: Component[]): number =>
  list.reduce(
    (n, c) =>
      n +
      (c.type === 10 ? length(c.content) : 0) +
      textChars(c.components ?? []) +
      (c.type === 24
        ? ((c.items ?? []) as { components?: Component[] }[]).reduce((m, i) => m + textChars(i.components ?? []), 0)
        : 0),
    0,
  )

function MessageBody({ m, set, issues }: { m: MessagePayload; set: (m: MessagePayload) => void; issues: Issue[] }) {
  const v2 = isV2(m)
  const embeds = m.embeds ?? []
  const components = m.components ?? []
  const id = use(IdContext)
  if (v2) {
    const total = countComponents(components)
    return (
      <Section
        title="Components"
        path="components"
        meta={`${total}/${LIMITS.v2Components} · ${textChars(components)}/${LIMITS.v2Text} characters`}
        action={
          <AddMenu
            label="Add"
            types={V2_TOP.map((t) => ({ key: t }))}
            onAdd={(t) => set({ ...m, components: [...components, create(t, id)] })}
          />
        }
      >
        <Errors issues={issues} path="components" />
        <Errors issues={issues} path="content" />
        <Errors issues={issues} path="embeds" />
        <V2Context value>
          <ComponentList items={components} onChange={(v) => set({ ...m, components: v })} path="components" />
        </V2Context>
        {!components.length && <Empty icon={LayoutGrid} text="Add a container, section or text to start." />}
      </Section>
    )
  }
  return (
    <>
      <Section title="Content" path="content">
        <TextField
          label="Message text"
          multiline
          value={m.content}
          onChange={(v) => set(v ? { ...m, content: v } : withoutKey(m, "content"))}
          path="content"
          limit={LIMITS.content}
          placeholder="Markdown, mentions and $functions"
        />
      </Section>
      <Section
        title="Embeds"
        path="embeds"
        meta={`${embeds.length}/${LIMITS.embeds} · ${embedChars(m)}/${LIMITS.embedTotal} characters`}
        action={
          <AddMenu
            label="Add embed"
            types={[{ key: 0 }]}
            disabled={embeds.length >= LIMITS.embeds}
            onAdd={() =>
              set({
                ...m,
                embeds: [...embeds, { title: "Embed title", description: "Embed description", color: 0x5865f2 }],
              })
            }
          />
        }
      >
        <List
          items={embeds}
          path="embeds"
          max={LIMITS.embeds}
          onChange={(v) => set(v.length ? { ...m, embeds: v } : withoutKey(m, "embeds"))}
          render={(e, setEmbed, at, controls) => (
            <Block
              icon={MessageSquare}
              title={`Embed ${controls.index + 1}`}
              summary={embedSummary(e)}
              path={at}
              accent={hexColor(e.color) || undefined}
              controls={controls}
            >
              <EmbedEditor embed={e} set={setEmbed} path={at} />
            </Block>
          )}
        />
        {!embeds.length && <Empty icon={MessageSquare} text="No embeds. Up to 10 rich cards with fields and images." />}
      </Section>
      <Section
        title="Action rows"
        path="components"
        meta={`${components.length}/${LIMITS.rows}`}
        action={
          <AddMenu
            label="Add row"
            disabled={components.length >= LIMITS.rows}
            types={[
              { key: 2, label: "Row of buttons" },
              { key: 3, label: "Row with a select menu" },
            ]}
            onAdd={(t) => set({ ...m, components: [...components, { type: 1, components: [create(t, id)] }] })}
          />
        }
      >
        <ComponentList
          items={components}
          onChange={(v) => set(v.length ? { ...m, components: v } : withoutKey(m, "components"))}
          path="components"
        />
        {!components.length && <Empty icon={Plus} text="No buttons or select menus." />}
      </Section>
    </>
  )
}

function ModalBody({ m, set, issues }: { m: ModalPayload; set: (m: ModalPayload) => void; issues: Issue[] }) {
  const id = use(IdContext)
  return (
    <>
      <Section title="Modal">
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
          <TextField
            label="Title"
            value={m.title}
            onChange={(v) => set({ ...m, title: v })}
            path="title"
            limit={LIMITS.modalTitle}
          />
          <TextField
            label="Custom ID"
            vars={false}
            value={m.custom_id}
            onChange={(v) => set({ ...m, custom_id: v })}
            path="custom_id"
            limit={LIMITS.customId}
          />
        </div>
      </Section>
      <Section
        title="Components"
        path="components"
        meta={`${m.components.length}/${LIMITS.modalComponents}`}
        action={
          <AddMenu
            label="Add"
            disabled={m.components.length >= LIMITS.modalComponents}
            types={[...MODAL_INPUTS, 10].map((t) => ({ key: t }))}
            onAdd={(t) =>
              set({ ...m, components: [...m.components, t === 10 ? create(10, id) : label(create(t, id), "Question")] })
            }
          />
        }
      >
        <Errors issues={issues} path="components" />
        <ComponentList items={m.components} onChange={(v) => set({ ...m, components: v })} path="components" />
      </Section>
    </>
  )
}

function Empty({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex items-center gap-2 rounded-md border border-dashed px-3 py-2.5 text-[12px] text-muted-foreground">
      <Icon className="size-3.5 shrink-0" />
      {text}
    </div>
  )
}

const withoutKey = <T extends object>(o: T, key: keyof T): T => {
  const next = { ...o }
  delete next[key]
  return next
}

function IssuesButton({ issues }: { issues: Issue[] }) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const ok = issues.length === 0
  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={ok}
        onClick={() => setOpen(!open)}
        className={cx(
          "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
          ok ? "text-ok" : "bg-danger/10 text-danger hover:bg-danger/15",
        )}
      >
        {ok ? <CircleCheck className="size-3.5" /> : <CircleExclamationPoint className="size-3.5" />}
        {ok ? "Valid" : `${issues.length} issue${issues.length === 1 ? "" : "s"}`}
      </button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        align="end"
        label="Issues"
        className="w-[360px]"
      >
        <div className="grid min-h-0 overflow-y-auto p-1">
          {issues.map((i) => (
            <button
              key={`${i.path}|${i.message}`}
              type="button"
              onClick={() => {
                setOpen(false)
                focusPath(i.path)
              }}
              className="grid gap-0.5 rounded-md px-2.5 py-2 text-left outline-none hover:bg-accent focus-visible:bg-accent"
            >
              <span className="text-[11.5px] text-muted-foreground">{prettyPath(i.path)}</span>
              <span className="text-[12.5px]">{i.message}</span>
            </button>
          ))}
        </div>
      </Popover>
    </>
  )
}

export function useHistory(doc: DesignerDoc, onChange: (doc: DesignerDoc) => void, shared?: DocHistory<DesignerDoc>) {
  const [own] = useState(createHistory<DesignerDoc>)
  const history = shared ?? own
  const [, render] = useReducer((n: number) => n + 1, 0)
  const current = useRef(doc)
  current.current = doc
  const change = useCallback(
    (next: DesignerDoc) => {
      record(history, current.current, Date.now())
      current.current = next
      onChange(next)
      render()
    },
    [onChange, history],
  )
  const go = useCallback(
    (direction: "undo" | "redo") => {
      const target = step(history, direction, current.current)
      if (target === undefined) return
      current.current = target
      onChange(target)
      render()
    },
    [onChange, history],
  )
  return {
    change,
    undo: () => go("undo"),
    redo: () => go("redo"),
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  }
}

export function MessageEditor({
  doc,
  onChange,
  start,
  end,
  global,
  history,
  copyCode,
}: {
  doc: DesignerDoc
  onChange: (doc: DesignerDoc) => void
  start?: ReactNode
  end?: ReactNode
  global?: boolean
  history?: DocHistory<DesignerDoc>
  copyCode?: boolean
}) {
  const { change, undo, redo, canUndo, canRedo } = useHistory(doc, onChange, history)
  const deferred = useDeferredValue(doc)
  const issues = useMemo(() => validateMessage(deferred), [deferred])
  const [store] = useState(() => new IssueStore())
  useLayoutEffect(() => store.set(issues), [store, issues])
  const latest = useRef(doc)
  latest.current = doc
  const setVars = useCallback(
    (update: VarsUpdate) => change(put(latest.current, "vars", update(latest.current.vars ?? {}))),
    [change],
  )
  const root = useRef<HTMLDivElement>(null)
  const id = useCallback((base: string) => nextId(latest.current, base), [])
  const keys = useRef({ undo, redo })
  keys.current = { undo, redo }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const k = e.key.toLowerCase()
      if (k !== "z" && k !== "y") return
      const target = e.target as Node
      const loose =
        global &&
        target instanceof Element &&
        !isEditable(target) &&
        !hasLayers() &&
        !target.closest('[role="dialog"], [role="menu"], [role="listbox"], .cm-editor')
      if (!root.current?.contains(target) && !loose) return
      e.preventDefault()
      if (k === "y" || e.shiftKey) keys.current.redo()
      else keys.current.undo()
    }
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  }, [global])

  const setMessage = (message: MessagePayload) => doc.kind === "message" && change({ ...doc, message })
  const flags = doc.kind === "message" ? (doc.message.flags ?? 0) : 0
  const flag = (bit: number, on: boolean) => {
    if (doc.kind !== "message") return
    const next = on ? flags | bit : flags & ~bit
    change({ ...doc, message: put(doc.message, "flags", next || undefined) })
  }
  const v2 = doc.kind === "message" && isV2(doc.message)

  return (
    <IssuesContext value={store}>
      <IdContext value={id}>
        <div ref={root} className="@container flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b bg-panel px-3 py-1.5">
            {start}
            {doc.kind === "message" ? (
              <>
                <Segmented
                  label="Message mode"
                  value={v2 ? "v2" : "classic"}
                  options={[
                    { value: "classic", label: "Classic", title: "Content, embeds and action rows" },
                    { value: "v2", label: "Components V2", title: "Containers, sections and text displays" },
                  ]}
                  onChange={(v) => {
                    if ((v === "v2") === v2) return
                    if (v !== "v2") return setMessage(toClassic(doc.message))
                    const lost = lostInV2(doc.message)
                    if (!lost.length) return setMessage(toV2(doc.message))
                    confirm({
                      title: "Switch to Components V2?",
                      body: `Embeds become containers. Components V2 has no place for the ${new Intl.ListFormat("en").format(lost)}, so ${lost.length > 1 ? "they are" : "it is"} left out. Undo brings ${lost.length > 1 ? "them" : "it"} back.`,
                      confirmLabel: "Switch",
                    }).then((ok) => {
                      const now = latest.current
                      if (ok && now.kind === "message" && !isV2(now.message))
                        change({ ...now, message: toV2(now.message) })
                    })
                  }}
                />
                <div className="mx-1 h-4 w-px bg-border" />
                <Switch
                  label={
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <EyeOff className="size-3.5" />
                      Ephemeral
                    </span>
                  }
                  checked={(flags & EPHEMERAL) !== 0}
                  onChange={(on) => flag(EPHEMERAL, on)}
                />
                <Switch
                  label={
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <BellOff className="size-3.5" />
                      Silent
                    </span>
                  }
                  checked={(flags & SILENT) !== 0}
                  onChange={(on) => flag(SILENT, on)}
                />
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
                <AppWindow className="size-3.5" />
                Modal
              </span>
            )}
            <div className="ml-auto flex items-center gap-1">
              <IconButton icon={Undo2} label="Undo" shortcut="Ctrl+Z" disabled={!canUndo} onClick={undo} />
              <IconButton icon={Redo2} label="Redo" shortcut="Ctrl+Shift+Z" disabled={!canRedo} onClick={redo} />
              <div className="mx-1 h-4 w-px bg-border" />
              <IssuesButton issues={issues} />
              {end}
            </div>
          </div>
          <SplitPane
            stackBelow={700}
            defaultSize={46}
            min={320}
            storageKey="designer.split"
            label="Resize preview"
            secondClassName="max-w-[calc(100%-320px)]"
          >
            <section className="min-h-0 flex-1 overflow-y-auto pb-24" aria-label="Message structure">
              {doc.kind === "message" ? (
                <>
                  <div className="px-4 empty:hidden">
                    <Errors issues={issues} path="" />
                  </div>
                  <MessageBody m={doc.message} set={setMessage} issues={issues} />
                </>
              ) : (
                <ModalBody m={doc.modal} set={(modal) => change({ ...doc, modal })} issues={issues} />
              )}
            </section>
            <PreviewPane doc={deferred} onVars={setVars} copyCode={copyCode} />
          </SplitPane>
        </div>
      </IdContext>
    </IssuesContext>
  )
}
