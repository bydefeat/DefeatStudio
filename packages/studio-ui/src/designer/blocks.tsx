import type {
  CollapsibleItem,
  Component,
  Embed,
  EmbedField,
  MediaItem,
  MenuGroup,
  SelectOption,
} from "@bydefeat/defeat.studio/core"
import { LIMITS } from "@bydefeat/defeat.studio/core"
import {
  AppWindow,
  AtSign,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ChevronUp,
  CircleDot,
  Columns2,
  CopyPlus,
  Ellipsis,
  FileText,
  GripVertical,
  Hash,
  Image,
  Images,
  LayoutPanelLeft,
  ListChecks,
  ListCollapse,
  ListTodo,
  type LucideIcon,
  MousePointerClick,
  Palette,
  Plus,
  RectangleHorizontal,
  Rows3,
  SeparatorHorizontal,
  Shield,
  Square,
  SquareCheck,
  Tag,
  TextCursorInput,
  Trash,
  Type,
  Upload,
  UserRound,
} from "lucide-react"
import { createContext, memo, type ReactNode, use, useEffect, useId, useRef, useState } from "react"
import { Button, cx, DropdownMenu, Field, Segmented, Select, useContextMenu } from "../components/ui"
import { Check, ColorField, DateField, IdContext, NumberField, TextField, useErrors, useNested } from "./fields"
import { create, emojiText, hexColor, move, parseEmoji, put } from "./model"

export const META: Record<number, { icon: LucideIcon; name: string }> = {
  1: { icon: Rows3, name: "Action row" },
  2: { icon: RectangleHorizontal, name: "Button" },
  3: { icon: ListChecks, name: "String select" },
  4: { icon: TextCursorInput, name: "Text input" },
  5: { icon: UserRound, name: "User select" },
  6: { icon: Shield, name: "Role select" },
  7: { icon: AtSign, name: "Mentionable select" },
  8: { icon: Hash, name: "Channel select" },
  9: { icon: LayoutPanelLeft, name: "Section" },
  10: { icon: Type, name: "Text" },
  11: { icon: Image, name: "Thumbnail" },
  12: { icon: Images, name: "Media gallery" },
  13: { icon: FileText, name: "File" },
  14: { icon: SeparatorHorizontal, name: "Separator" },
  17: { icon: Square, name: "Container" },
  18: { icon: Tag, name: "Label" },
  19: { icon: Upload, name: "File upload" },
  21: { icon: CircleDot, name: "Radio group" },
  22: { icon: ListTodo, name: "Checkbox group" },
  23: { icon: SquareCheck, name: "Checkbox" },
  24: { icon: ListCollapse, name: "Collapsible" },
  25: { icon: Ellipsis, name: "Overflow menu" },
  26: { icon: MousePointerClick, name: "Menu item" },
  28: { icon: Palette, name: "Color picker" },
}

export const V2Context = createContext(false)

const SELECTS = [3, 5, 6, 7, 8]
export const V2_TOP = [17, 9, 10, 12, 13, 14, 1, 24]
const CONTAINER = [9, 10, 12, 13, 14, 1, 24]
const COLLAPSIBLE = [10, 9, 12, 13, 14, 1]
export const MODAL_INPUTS = [4, 3, 5, 6, 7, 8, 19, 21, 22, 23, 28]

let dragging: { list: string; index: number } | null = null

export const reveal = (path: string) => dispatchEvent(new CustomEvent("designer-reveal", { detail: path }))

const contains = (outer: string, inner: string) =>
  inner === outer || inner.startsWith(`${outer}.`) || inner.startsWith(`${outer}[`)

type Controls = {
  index: number
  count: number
  onMove: (to: number) => void
  onDuplicate?: () => void
  onRemove: () => void
  list: string
  onDrop: (from: number, to: number) => void
}

export function Block({
  icon: Icon,
  title,
  summary,
  path,
  accent,
  controls,
  children,
}: {
  icon: LucideIcon
  title: string
  summary?: string
  path: string
  accent?: string
  controls?: Controls
  children?: ReactNode
}) {
  const [open, setOpen] = useState(true)
  const [over, setOver] = useState<"before" | "after" | null>(null)
  const errors = useErrors(path)
  const nested = useNested(path)
  const [armed, setArmed] = useState(false)
  const body = useId()
  useEffect(() => {
    const on = (e: Event) => {
      if (contains(path, (e as CustomEvent<string>).detail)) setOpen(true)
    }
    addEventListener("designer-reveal", on)
    return () => removeEventListener("designer-reveal", on)
  }, [path])
  const c = controls
  const menu = useContextMenu(() => [
    {
      key: "toggle",
      label: open ? `Collapse ${title}` : `Expand ${title}`,
      icon: open ? ChevronsDownUp : ChevronsUpDown,
      disabled: !children,
      onSelect: () => setOpen(!open),
    },
    ...(c
      ? [
          { type: "separator" as const },
          {
            key: "up",
            label: "Move up",
            icon: ChevronUp,
            hint: "Alt+↑",
            disabled: c.index === 0,
            onSelect: () => c.onMove(c.index - 1),
          },
          {
            key: "down",
            label: "Move down",
            icon: ChevronDown,
            hint: "Alt+↓",
            disabled: c.index === c.count - 1,
            onSelect: () => c.onMove(c.index + 1),
          },
          ...(c.onDuplicate ? [{ key: "duplicate", label: "Duplicate", icon: CopyPlus, onSelect: c.onDuplicate }] : []),
          { type: "separator" as const },
          { key: "remove", label: `Remove ${title}`, icon: Trash, danger: true, onSelect: c.onRemove },
        ]
      : []),
  ])
  return (
    <li
      data-path={path}
      onContextMenu={menu}
      draggable={armed}
      onPointerDown={(e) => {
        setArmed(!!c && (e.target as Element).closest("[data-grip]")?.parentElement === e.currentTarget)
      }}
      onPointerUp={() => setArmed(false)}
      onDragStart={(e) => {
        if (!c || !armed) return
        e.stopPropagation()
        dragging = { list: c.list, index: c.index }
        e.dataTransfer.effectAllowed = "move"
        e.dataTransfer.setData("text/plain", title)
      }}
      onDragEnd={() => {
        dragging = null
        setArmed(false)
      }}
      onDragOver={(e) => {
        if (!c || dragging?.list !== c.list) return
        e.preventDefault()
        e.stopPropagation()
        const box = e.currentTarget.getBoundingClientRect()
        setOver(e.clientY < box.top + Math.min(box.height / 2, 24) ? "before" : "after")
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null)
      }}
      onDrop={(e) => {
        if (!c || dragging?.list !== c.list) return
        e.preventDefault()
        e.stopPropagation()
        const from = dragging.index
        const to = over === "after" ? c.index + (from < c.index ? 0 : 1) : c.index - (from < c.index ? 1 : 0)
        setOver(null)
        dragging = null
        if (from !== to) c.onDrop(from, to)
      }}
      className={cx(
        "relative",
        over === "before" &&
          "before:absolute before:inset-x-1 before:-top-px before:z-10 before:h-0.5 before:rounded-full before:bg-brand",
        over === "after" &&
          "after:absolute after:inset-x-1 after:-bottom-px after:z-10 after:h-0.5 after:rounded-full after:bg-brand",
      )}
    >
      <header
        data-grip={c ? "" : undefined}
        className="group/head flex h-8 items-center gap-1 rounded-md pr-1 hover:bg-accent/60"
      >
        {c ? (
          <GripVertical
            aria-hidden
            className="size-3.5 shrink-0 cursor-grab text-muted-foreground/40 group-hover/head:text-muted-foreground active:cursor-grabbing"
          />
        ) : (
          <span className="w-3.5 shrink-0" />
        )}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={body}
          aria-keyshortcuts={c ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
          onClick={() => setOpen(!open)}
          onKeyDown={(e) => {
            if (!c || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return
            e.preventDefault()
            const to = c.index + (e.key === "ArrowUp" ? -1 : 1)
            if (to >= 0 && to < c.count) c.onMove(to)
          }}
          className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
        >
          {open ? (
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="relative grid size-5 shrink-0 place-items-center rounded-[5px] bg-accent text-foreground/70">
            <Icon className="size-3" />
            {accent && (
              <span
                className="absolute -bottom-0.5 left-1/2 h-0.5 w-3 -translate-x-1/2 rounded-full"
                style={{ background: accent }}
              />
            )}
          </span>
          <span className="shrink-0 font-medium">{title}</span>
          {summary && <span className="min-w-0 truncate text-muted-foreground">{summary}</span>}
          {nested && (
            <span className="ml-auto size-1.5 shrink-0 rounded-full bg-danger" data-tip="Has issues">
              <span className="sr-only">Has issues</span>
            </span>
          )}
        </button>
        {c && (
          <div className="flex items-center opacity-0 transition-opacity group-focus-within/head:opacity-100 group-hover/head:opacity-100">
            <HeadButton
              icon={ChevronUp}
              label={`Move ${title} up`}
              disabled={c.index === 0}
              onClick={() => c.onMove(c.index - 1)}
            />
            <HeadButton
              icon={ChevronDown}
              label={`Move ${title} down`}
              disabled={c.index === c.count - 1}
              onClick={() => c.onMove(c.index + 1)}
            />
            {c.onDuplicate && <HeadButton icon={CopyPlus} label={`Duplicate ${title}`} onClick={c.onDuplicate} />}
            <HeadButton icon={Trash} label={`Remove ${title}`} onClick={c.onRemove} danger />
          </div>
        )}
      </header>
      {errors.map((e) => (
        <p key={e} className="pb-1 pl-[46px] text-[11.5px] text-danger">
          {e}
        </p>
      ))}
      {open && children && (
        <div id={body} className="ml-[18px] grid grid-cols-1 gap-3 border-l py-2 pr-1 pb-3 pl-4">
          {children}
        </div>
      )}
    </li>
  )
}

function HeadButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  danger,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
  disabled?: boolean
  danger?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={label}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "grid size-6 place-items-center rounded text-muted-foreground outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-brand/50 disabled:opacity-25",
        danger ? "hover:text-danger" : "hover:text-foreground",
      )}
    >
      <Icon className="size-3.5" />
    </button>
  )
}

type Render<T> = (item: T, set: (item: T) => void, path: string, controls: Controls) => ReactNode

const Item = memo(
  function Item<T>({
    render,
    item,
    set,
    path,
    controls,
  }: {
    render: Render<T>
    item: T
    set: (item: T) => void
    path: string
    controls: Controls
  }) {
    return render(item, set, path, controls)
  },
  (a, b) =>
    a.item === b.item &&
    a.path === b.path &&
    a.set === b.set &&
    a.controls.index === b.controls.index &&
    a.controls.count === b.controls.count &&
    !!a.controls.onDuplicate === !!b.controls.onDuplicate,
) as <T>(props: { render: Render<T>; item: T; set: (item: T) => void; path: string; controls: Controls }) => ReactNode

export function List<T>({
  items,
  onChange,
  path,
  render,
  duplicate = true,
  max,
}: {
  items: T[]
  onChange: (items: T[]) => void
  path: string
  render: Render<T>
  duplicate?: boolean
  max?: number
}) {
  const list = useId()
  const seq = useRef(0)
  const keys = useRef<number[]>([])
  if (keys.current.length !== items.length) keys.current = items.map(() => seq.current++)
  const latest = useRef({ items, onChange })
  latest.current = { items, onChange }
  const setters = useRef(new Map<number, (item: T) => void>())
  const setter = (key: number) => {
    let f = setters.current.get(key)
    if (!f) {
      f = (v: T) => {
        const { items: now, onChange: emit } = latest.current
        const at = keys.current.indexOf(key)
        if (at >= 0) emit(now.map((x, j) => (j === at ? v : x)))
      }
      setters.current.set(key, f)
    }
    return f
  }
  const errors = useErrors(path)
  const op = (next: (list: T[]) => T[], nextKeys: number[]) => {
    const now = latest.current.items
    keys.current = nextKeys
    latest.current.onChange(next(now))
  }
  return (
    <div className="grid grid-cols-1 gap-0.5" data-path={path}>
      {errors.map((e) => (
        <p key={e} className="text-[11.5px] text-danger">
          {e}
        </p>
      ))}
      <ul className="grid grid-cols-1 gap-0.5">
        {items.map((item, i) => {
          const key = keys.current[i] as number
          const index = () => keys.current.indexOf(key)
          const controls: Controls = {
            index: i,
            count: items.length,
            list,
            onMove: (to) => {
              const from = index()
              op((l) => move(l, from, to), move(keys.current, from, to))
            },
            onDrop: (from, to) => op((l) => move(l, from, to), move(keys.current, from, to)),
            onRemove: () => {
              const at = index()
              setters.current.delete(key)
              op(
                (l) => l.filter((_, j) => j !== at),
                keys.current.filter((_, j) => j !== at),
              )
            },
            onDuplicate:
              duplicate && (max === undefined || items.length < max)
                ? () => {
                    const at = index()
                    op(
                      (l) => [...l.slice(0, at + 1), structuredClone(l[at] as T), ...l.slice(at + 1)],
                      [...keys.current.slice(0, at + 1), seq.current++, ...keys.current.slice(at + 1)],
                    )
                  }
                : undefined,
          }
          return (
            <Item key={key} render={render} item={item} set={setter(key)} path={`${path}[${i}]`} controls={controls} />
          )
        })}
      </ul>
    </div>
  )
}

export function AddMenu({
  label,
  types,
  onAdd,
  disabled,
  className,
}: {
  label: string
  types: { key: number; label?: string; disabled?: boolean }[]
  onAdd: (type: number) => void
  disabled?: boolean
  className?: string
}) {
  if (types.length === 1 && types[0])
    return (
      <Button
        variant="ghost"
        icon={Plus}
        disabled={disabled}
        onClick={() => onAdd(types[0]?.key ?? 0)}
        className={className}
      >
        {label}
      </Button>
    )
  return (
    <DropdownMenu
      label={label}
      items={types.map((t) => ({
        key: String(t.key),
        label: t.label ?? META[t.key]?.name ?? `Type ${t.key}`,
        icon: META[t.key]?.icon,
        disabled: t.disabled,
      }))}
      onPick={(k) => onAdd(Number(k))}
    >
      <Button variant="ghost" icon={Plus} disabled={disabled} className={className}>
        {label}
      </Button>
    </DropdownMenu>
  )
}

const Grid = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 [&>.wide]:col-span-2">{children}</div>
)

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-2">
      <h4 className="flex items-center gap-2 text-[11.5px] font-medium text-muted-foreground after:h-px after:flex-1 after:bg-border">
        {title}
      </h4>
      {children}
    </section>
  )
}

const firstLine = (s?: string) =>
  s
    ?.split("\n")
    .find((l) => l.trim())
    ?.replace(/^[#\-*> ]+/, "")

export function EmbedEditor({ embed: e, set, path }: { embed: Embed; set: (e: Embed) => void; path: string }) {
  const author = (key: "name" | "icon_url" | "url", v: string) => {
    const next = put({ name: "", ...e.author }, key, v)
    set(put(e, "author", Object.values(next).some(Boolean) ? (next as Embed["author"]) : undefined))
  }
  const footer = (key: "text" | "icon_url", v: string) => {
    const next = put({ text: "", ...e.footer }, key, v)
    set(put(e, "footer", Object.values(next).some(Boolean) ? (next as Embed["footer"]) : undefined))
  }
  const fields = e.fields ?? []
  return (
    <>
      <Group title="Author">
        <Grid>
          <TextField
            className="wide"
            label="Name"
            value={e.author?.name}
            onChange={(v) => author("name", v)}
            path={`${path}.author.name`}
            limit={LIMITS.author}
          />
          <TextField
            label="Icon URL"
            value={e.author?.icon_url}
            onChange={(v) => author("icon_url", v)}
            path={`${path}.author.icon_url`}
          />
          <TextField
            label="Link"
            value={e.author?.url}
            onChange={(v) => author("url", v)}
            path={`${path}.author.url`}
          />
        </Grid>
      </Group>
      <Group title="Body">
        <Grid>
          <TextField
            label="Title"
            value={e.title}
            onChange={(v) => set(put(e, "title", v))}
            path={`${path}.title`}
            limit={LIMITS.title}
          />
          <TextField label="Title link" value={e.url} onChange={(v) => set(put(e, "url", v))} path={`${path}.url`} />
          <TextField
            className="wide"
            label="Description"
            multiline
            value={e.description}
            onChange={(v) => set(put(e, "description", v))}
            path={`${path}.description`}
            limit={LIMITS.description}
          />
          <ColorField label="Color" value={e.color} onChange={(v) => set(put(e, "color", v))} path={`${path}.color`} />
          <DateField
            label="Timestamp"
            value={e.timestamp}
            onChange={(v) => set(put(e, "timestamp", v))}
            path={`${path}.timestamp`}
          />
        </Grid>
      </Group>
      <Group title="Images">
        <Grid>
          <TextField
            label="Thumbnail URL"
            value={e.thumbnail?.url}
            onChange={(v) => set(put(e, "thumbnail", v ? { url: v } : undefined))}
            path={`${path}.thumbnail.url`}
          />
          <TextField
            label="Image URL"
            value={e.image?.url}
            onChange={(v) => set(put(e, "image", v ? { url: v } : undefined))}
            path={`${path}.image.url`}
          />
        </Grid>
      </Group>
      <Group title={`Fields ${fields.length}/${LIMITS.fields}`}>
        <List
          items={fields}
          path={`${path}.fields`}
          max={LIMITS.fields}
          onChange={(v) => set(put(e, "fields", v))}
          render={(f: EmbedField, setField, at, controls) => (
            <Block icon={Columns2} title="Field" summary={f.name} path={at} controls={controls}>
              <Grid>
                <TextField
                  className="wide"
                  label="Name"
                  value={f.name}
                  onChange={(v) => setField({ ...f, name: v })}
                  path={`${at}.name`}
                  limit={LIMITS.fieldName}
                />
                <TextField
                  className="wide"
                  label="Value"
                  multiline
                  value={f.value}
                  onChange={(v) => setField({ ...f, value: v })}
                  path={`${at}.value`}
                  limit={LIMITS.fieldValue}
                />
                <Check label="Inline" checked={f.inline} onChange={(v) => setField(put(f, "inline", v || undefined))} />
              </Grid>
            </Block>
          )}
        />
        <AddMenu
          label="Add field"
          className="justify-self-start"
          disabled={fields.length >= LIMITS.fields}
          types={[{ key: 0 }]}
          onAdd={() => set({ ...e, fields: [...fields, { name: "Field name", value: "Field value", inline: true }] })}
        />
      </Group>
      <Group title="Footer">
        <Grid>
          <TextField
            label="Text"
            value={e.footer?.text}
            onChange={(v) => footer("text", v)}
            path={`${path}.footer.text`}
            limit={LIMITS.footer}
          />
          <TextField
            label="Icon URL"
            value={e.footer?.icon_url}
            onChange={(v) => footer("icon_url", v)}
            path={`${path}.footer.icon_url`}
          />
        </Grid>
      </Group>
    </>
  )
}

export const embedSummary = (e: Embed) => e.title || firstLine(e.description) || e.author?.name || e.footer?.text

const STYLES = [
  { value: 1, label: "Primary", color: "#5865f2" },
  { value: 2, label: "Secondary", color: "#6d6f78" },
  { value: 3, label: "Success", color: "#248046" },
  { value: 4, label: "Danger", color: "#da373c" },
  { value: 5, label: "Link", color: "#6d6f78" },
  { value: 6, label: "Premium", color: "#5865f2" },
]

function ButtonEditor({ c, set, path }: { c: Component; set: (c: Component) => void; path: string }) {
  const id = use(IdContext)
  const style = c.style ?? 1
  const setStyle = (s: number) => {
    const next: Component = { ...c, style: s }
    delete next.url
    delete next.sku_id
    if (s === 5) {
      delete next.custom_id
      next.url = c.url ?? "https://"
    } else if (s === 6) {
      delete next.custom_id
      next.sku_id = c.sku_id ?? ""
    } else next.custom_id = c.custom_id ?? id("button")
    set(next)
  }
  return (
    <Grid>
      <Field label="Style" path={`${path}.style`} errors={useErrors(`${path}.style`)} className="wide">
        <Segmented
          label="Button style"
          value={style}
          onChange={setStyle}
          className="flex-wrap justify-self-start"
          options={STYLES.map((s) => ({
            value: s.value,
            label: (
              <>
                <span className="size-2 rounded-full" style={{ background: s.color }} />
                {s.label}
              </>
            ),
          }))}
        />
      </Field>
      {style !== 6 && (
        <>
          <TextField
            label="Label"
            value={c.label}
            onChange={(v) => set(put(c, "label", v))}
            path={`${path}.label`}
            limit={LIMITS.label}
          />
          <TextField
            label="Emoji"
            vars={false}
            placeholder="👋 or <:name:id>"
            value={emojiText(c.emoji)}
            onChange={(v) => set(put(c, "emoji", parseEmoji(v)))}
            path={`${path}.emoji`}
          />
        </>
      )}
      {style === 5 ? (
        <TextField
          className="wide"
          label="URL"
          value={c.url}
          onChange={(v) => set({ ...c, url: v })}
          path={`${path}.url`}
        />
      ) : style === 6 ? (
        <TextField
          className="wide"
          label="SKU ID"
          vars={false}
          value={c.sku_id}
          onChange={(v) => set({ ...c, sku_id: v })}
          path={`${path}.sku_id`}
        />
      ) : (
        <TextField
          className="wide"
          label="Custom ID"
          vars={false}
          value={c.custom_id}
          onChange={(v) => set({ ...c, custom_id: v })}
          path={`${path}.custom_id`}
          limit={LIMITS.customId}
        />
      )}
      <Check label="Disabled" checked={c.disabled} onChange={(v) => set(put(c, "disabled", v || undefined))} />
    </Grid>
  )
}

const CHANNEL_TYPES = [
  [0, "Text"],
  [2, "Voice"],
  [4, "Category"],
  [5, "Announcement"],
  [13, "Stage"],
  [15, "Forum"],
  [16, "Media"],
  [11, "Public thread"],
  [12, "Private thread"],
  [10, "Announcement thread"],
] as const

function OptionsEditor({
  c,
  set,
  path,
  emoji,
}: {
  c: Component
  set: (c: Component) => void
  path: string
  emoji?: boolean
}) {
  const options = c.options ?? []
  return (
    <Group title={`Options ${options.length}/${LIMITS.options}`}>
      <List
        items={options}
        path={`${path}.options`}
        max={LIMITS.options}
        onChange={(v) => set({ ...c, options: v })}
        render={(o: SelectOption, setOption, at, controls) => (
          <Block icon={CircleDot} title="Option" summary={o.label} path={at} controls={controls}>
            <Grid>
              <TextField
                label="Label"
                value={o.label}
                onChange={(v) => setOption({ ...o, label: v })}
                path={`${at}.label`}
                limit={LIMITS.optionText}
              />
              <TextField
                label="Value"
                vars={false}
                value={o.value}
                onChange={(v) => setOption({ ...o, value: v })}
                path={`${at}.value`}
                limit={LIMITS.optionText}
              />
              <TextField
                className={emoji ? undefined : "wide"}
                label="Description"
                value={o.description}
                onChange={(v) => setOption(put(o, "description", v))}
                path={`${at}.description`}
                limit={LIMITS.optionText}
              />
              {emoji && (
                <TextField
                  label="Emoji"
                  vars={false}
                  placeholder="🍕 or <:name:id>"
                  value={emojiText(o.emoji)}
                  onChange={(v) => setOption(put(o, "emoji", parseEmoji(v)))}
                  path={`${at}.emoji`}
                />
              )}
              <Check
                label="Selected by default"
                checked={o.default}
                onChange={(v) => setOption(put(o, "default", v || undefined))}
              />
            </Grid>
          </Block>
        )}
      />
      <AddMenu
        label="Add option"
        className="justify-self-start"
        disabled={options.length >= LIMITS.options}
        types={[{ key: 0 }]}
        onAdd={() => {
          let n = options.length + 1
          while (options.some((o) => o.value === `option_${n}`)) n++
          set({ ...c, options: [...options, { label: `Option ${n}`, value: `option_${n}` }] })
        }}
      />
    </Group>
  )
}

function SelectEditor({
  c,
  set,
  path,
  modal,
}: {
  c: Component
  set: (c: Component) => void
  path: string
  modal?: boolean
}) {
  const changeType = (type: number) => {
    const next: Component = { ...c, type }
    if (type === 3) next.options = c.options?.length ? c.options : [{ label: "Option 1", value: "option_1" }]
    else delete next.options
    if (type !== 8) delete next.channel_types
    delete next.default_values
    set(next)
  }
  const types = c.channel_types ?? []
  return (
    <>
      <Grid>
        {!modal && (
          <Field label="Kind" className="wide">
            <Select
              aria-label="Select kind"
              value={c.type}
              onChange={changeType}
              options={SELECTS.map((t) => ({ value: t, label: META[t]?.name ?? String(t), icon: META[t]?.icon }))}
            />
          </Field>
        )}
        <TextField
          label="Custom ID"
          vars={false}
          value={c.custom_id}
          onChange={(v) => set({ ...c, custom_id: v })}
          path={`${path}.custom_id`}
          limit={LIMITS.customId}
        />
        <TextField
          label="Placeholder"
          value={c.placeholder}
          onChange={(v) => set(put(c, "placeholder", v))}
          path={`${path}.placeholder`}
          limit={LIMITS.placeholder}
        />
        <NumberField
          label="Min values"
          min={0}
          max={25}
          placeholder="1"
          value={c.min_values}
          onChange={(v) => set(put(c, "min_values", v))}
          path={`${path}.min_values`}
        />
        <NumberField
          label="Max values"
          min={1}
          max={25}
          placeholder="1"
          value={c.max_values}
          onChange={(v) => set(put(c, "max_values", v))}
          path={`${path}.max_values`}
        />
        {modal ? (
          <Check
            label="Required"
            checked={c.required !== false}
            onChange={(v) => set(put(c, "required", v ? undefined : false))}
          />
        ) : (
          <Check label="Disabled" checked={c.disabled} onChange={(v) => set(put(c, "disabled", v || undefined))} />
        )}
      </Grid>
      {c.type === 8 && (
        <Group title="Channel types">
          <div className="flex flex-wrap gap-1">
            {CHANNEL_TYPES.map(([t, name]) => {
              const on = types.includes(t)
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={on}
                  onClick={() => set(put(c, "channel_types", on ? types.filter((x) => x !== t) : [...types, t]))}
                  className={cx(
                    "h-6 rounded-md border px-2 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-brand/50",
                    on ? "border-brand/50 bg-brand/10 text-brand" : "text-muted-foreground hover:bg-accent",
                  )}
                >
                  {name}
                </button>
              )
            })}
          </div>
          {!types.length && <p className="text-[11.5px] text-muted-foreground">All channel types are allowed.</p>}
        </Group>
      )}
      {c.type === 3 && <OptionsEditor c={c} set={set} path={path} emoji />}
    </>
  )
}

const summary = (c: Component): string | undefined => {
  switch (c.type) {
    case 1:
      return (c.components ?? []).map((k) => k.label ?? META[k.type]?.name).join(", ")
    case 2:
      return c.label ?? emojiText(c.emoji)
    case 10:
      return firstLine(c.content)
    case 9:
      return firstLine(c.components?.[0]?.content)
    case 12:
    case 24:
      return `${c.items?.length ?? 0} item${c.items?.length === 1 ? "" : "s"}`
    case 25: {
      const n = (c.groups ?? []).reduce((t, g) => t + (g.components?.length ?? 0), 0)
      return `${n} action${n === 1 ? "" : "s"}`
    }
    case 13:
      return c.file?.url?.replace("attachment://", "")
    case 14:
      return `${c.spacing === 2 ? "Large" : "Small"}${c.divider === false ? ", no divider" : ""}`
    case 17:
      return `${c.components?.length ?? 0} item${c.components?.length === 1 ? "" : "s"}`
    case 18:
      return c.label
    default:
      return c.placeholder ?? c.custom_id
  }
}

function RowEditor({ c, set, path }: { c: Component; set: (c: Component) => void; path: string }) {
  const id = use(IdContext)
  const v2 = use(V2Context)
  const kids = c.components ?? []
  const hasSelect = kids.some((k) => SELECTS.includes(k.type))
  return (
    <>
      <ComponentList items={kids} onChange={(v) => set({ ...c, components: v })} path={`${path}.components`} />
      <AddMenu
        label="Add to row"
        className="justify-self-start"
        disabled={hasSelect || kids.length >= LIMITS.rowButtons}
        types={[2, ...(v2 ? [25] : []), ...SELECTS].map((t) => ({
          key: t,
          disabled: t !== 2 && t !== 25 && kids.length > 0,
        }))}
        onAdd={(t) => set({ ...c, components: [...kids, create(t, id)] })}
      />
    </>
  )
}

function MediaEditor({
  c,
  set,
  path,
}: {
  c: { media?: { url: string }; description?: string; spoiler?: boolean }
  set: (c: { media?: { url: string }; description?: string; spoiler?: boolean }) => void
  path: string
}) {
  return (
    <Grid>
      <TextField
        className="wide"
        label="Media URL"
        value={c.media?.url}
        onChange={(v) => set({ ...c, media: { url: v } })}
        path={`${path}.media.url`}
        placeholder="https:// or attachment://"
      />
      <TextField
        className="wide"
        label="Description"
        value={c.description}
        onChange={(v) => set(put(c, "description", v))}
        path={`${path}.description`}
        limit={LIMITS.mediaDescription}
      />
      <Check label="Spoiler" checked={c.spoiler} onChange={(v) => set(put(c, "spoiler", v || undefined))} />
    </Grid>
  )
}

function SectionEditor({ c, set, path }: { c: Component; set: (c: Component) => void; path: string }) {
  const id = use(IdContext)
  const texts = c.components ?? []
  const acc = c.accessory
  const sizeErrors = useErrors(`${path}.accessory.size`)
  return (
    <>
      <Group title={`Texts ${texts.length}/${LIMITS.sectionTexts}`}>
        <ComponentList items={texts} onChange={(v) => set({ ...c, components: v })} path={`${path}.components`} />
        <AddMenu
          label="Add text"
          className="justify-self-start"
          disabled={texts.length >= LIMITS.sectionTexts}
          types={[{ key: 10 }]}
          onAdd={() => set({ ...c, components: [...texts, create(10, id)] })}
        />
      </Group>
      <Group title="Accessory">
        <div data-path={`${path}.accessory`} className="grid grid-cols-1 gap-2.5">
          <Segmented
            label="Accessory kind"
            value={acc?.type === 2 ? "button" : acc?.type === 25 ? "menu" : "thumbnail"}
            options={[
              { value: "thumbnail", label: "Thumbnail", icon: Image },
              { value: "button", label: "Button", icon: RectangleHorizontal },
              { value: "menu", label: "Overflow menu", icon: Ellipsis },
            ]}
            onChange={(v) => set({ ...c, accessory: create(v === "button" ? 2 : v === "menu" ? 25 : 11, id) })}
            className="justify-self-start"
          />
          {useErrors(`${path}.accessory`).map((e) => (
            <p key={e} className="text-[11.5px] text-danger">
              {e}
            </p>
          ))}
          {acc?.type === 2 ? (
            <ButtonEditor c={acc} set={(v) => set({ ...c, accessory: v })} path={`${path}.accessory`} />
          ) : acc?.type === 25 ? (
            <MenuEditor c={acc} set={(v) => set({ ...c, accessory: v })} path={`${path}.accessory`} />
          ) : acc ? (
            <>
              <MediaEditor c={acc} set={(v) => set({ ...c, accessory: { ...acc, ...v } })} path={`${path}.accessory`} />
              <Field label="Size" path={`${path}.accessory.size`} errors={sizeErrors}>
                <Select
                  aria-label="Thumbnail size"
                  value={acc.size ?? 0}
                  onChange={(v) => set({ ...c, accessory: put(acc, "size", v || undefined) })}
                  options={THUMBNAIL_SIZES.map((name, value) => ({ value, label: name }))}
                />
              </Field>
            </>
          ) : null}
        </div>
      </Group>
    </>
  )
}

const THUMBNAIL_SIZES = ["Large, responsive", "Large", "Medium, responsive", "Medium", "Small"]

const MENU_STYLES = [
  { value: 1, label: "Default", color: "#6d6f78" },
  { value: 2, label: "Danger", color: "#da373c" },
  { value: 3, label: "Link", color: "#6d6f78" },
]

function MenuItemEditor({ c, set, path }: { c: Component; set: (c: Component) => void; path: string }) {
  const id = use(IdContext)
  const style = c.style ?? 1
  const setStyle = (s: number) => {
    const next: Component = { ...c, style: s }
    if (s === 3) {
      delete next.custom_id
      next.url = c.url ?? "https://"
    } else {
      delete next.url
      next.custom_id = c.custom_id ?? id("action")
    }
    set(next)
  }
  return (
    <Grid>
      <Field label="Style" path={`${path}.style`} errors={useErrors(`${path}.style`)} className="wide">
        <Segmented
          label="Menu item style"
          value={style}
          onChange={setStyle}
          className="justify-self-start"
          options={MENU_STYLES.map((s) => ({
            value: s.value,
            label: (
              <>
                <span className="size-2 rounded-full" style={{ background: s.color }} />
                {s.label}
              </>
            ),
          }))}
        />
      </Field>
      <TextField
        label="Label"
        value={c.label}
        onChange={(v) => set({ ...c, label: v })}
        path={`${path}.label`}
        limit={LIMITS.label}
      />
      <TextField
        label="Emoji"
        vars={false}
        placeholder="🔨 or <:name:id>"
        value={emojiText(c.emoji)}
        onChange={(v) => set(put(c, "emoji", parseEmoji(v)))}
        path={`${path}.emoji`}
      />
      <TextField
        className="wide"
        label="Description"
        value={c.description}
        onChange={(v) => set(put(c, "description", v))}
        path={`${path}.description`}
        limit={LIMITS.menuDescription}
      />
      {style === 3 ? (
        <TextField
          className="wide"
          label="URL"
          value={c.url}
          onChange={(v) => set({ ...c, url: v })}
          path={`${path}.url`}
          limit={LIMITS.menuUrl}
        />
      ) : (
        <TextField
          className="wide"
          label="Custom ID"
          vars={false}
          value={c.custom_id}
          onChange={(v) => set({ ...c, custom_id: v })}
          path={`${path}.custom_id`}
          limit={LIMITS.customId}
        />
      )}
      <Check label="Disabled" checked={c.disabled} onChange={(v) => set(put(c, "disabled", v || undefined))} />
    </Grid>
  )
}

function MenuEditor({ c, set, path }: { c: Component; set: (c: Component) => void; path: string }) {
  const id = use(IdContext)
  const groups = c.groups ?? []
  const total = groups.reduce((n, g) => n + (g.components?.length ?? 0), 0)
  const full = total >= LIMITS.menuItems
  return (
    <Group title={`Actions ${total}/${LIMITS.menuItems}`}>
      <List
        items={groups}
        path={`${path}.groups`}
        max={LIMITS.menuGroups}
        duplicate={!full}
        onChange={(v) => set({ ...c, groups: v })}
        render={(g: MenuGroup, setGroup, at, controls) => {
          const kids = g.components ?? []
          return (
            <Block icon={Rows3} title="Group" summary={g.label} path={at} controls={controls}>
              <TextField
                label="Header"
                value={g.label}
                onChange={(v) => setGroup(put(g, "label", v))}
                path={`${at}.label`}
                limit={LIMITS.label}
              />
              <List
                items={kids}
                path={`${at}.components`}
                duplicate={!full}
                onChange={(v) => setGroup({ ...g, components: v })}
                render={(m: Component, setItem, mat, mcontrols) => (
                  <Block icon={MousePointerClick} title="Menu item" summary={m.label} path={mat} controls={mcontrols}>
                    <MenuItemEditor c={m} set={setItem} path={mat} />
                  </Block>
                )}
              />
              <AddMenu
                label="Add action"
                className="justify-self-start"
                disabled={full}
                types={[{ key: 26 }]}
                onAdd={() => setGroup({ ...g, components: [...kids, create(26, id)] })}
              />
            </Block>
          )
        }}
      />
      <AddMenu
        label="Add group"
        className="justify-self-start"
        disabled={full || groups.length >= LIMITS.menuGroups}
        types={[{ key: 0 }]}
        onAdd={() => set({ ...c, groups: [...groups, { components: [create(26, id)] }] })}
      />
    </Group>
  )
}

function CollapsibleEditor({ c, set, path }: { c: Component; set: (c: Component) => void; path: string }) {
  const id = use(IdContext)
  const items = (c.items ?? []) as CollapsibleItem[]
  return (
    <>
      <List
        items={items}
        path={`${path}.items`}
        max={LIMITS.collapsibleItems}
        onChange={(v) => set({ ...c, items: v })}
        render={(it: CollapsibleItem, setItem, at, controls) => {
          const kids = it.components ?? []
          return (
            <Block icon={ChevronsUpDown} title="Item" summary={it.label} path={at} controls={controls}>
              <Grid>
                <TextField
                  label="Label"
                  value={it.label}
                  onChange={(v) => setItem({ ...it, label: v })}
                  path={`${at}.label`}
                  limit={LIMITS.collapsibleText}
                />
                <TextField
                  label="Description"
                  value={it.description}
                  onChange={(v) => setItem(put(it, "description", v))}
                  path={`${at}.description`}
                  limit={LIMITS.collapsibleText}
                />
                <Check
                  label="Expanded at first"
                  checked={it.expanded}
                  onChange={(v) => setItem(put(it, "expanded", v || undefined))}
                />
              </Grid>
              <ComponentList
                items={kids}
                onChange={(v) => setItem({ ...it, components: v })}
                path={`${at}.components`}
              />
              <AddMenu
                label="Add to item"
                className="justify-self-start"
                types={COLLAPSIBLE.map((t) => ({ key: t }))}
                onAdd={(t) => setItem({ ...it, components: [...kids, create(t, id)] })}
              />
            </Block>
          )
        }}
      />
      <AddMenu
        label="Add item"
        className="justify-self-start"
        disabled={items.length >= LIMITS.collapsibleItems}
        types={[{ key: 0 }]}
        onAdd={() =>
          set({ ...c, items: [...items, { label: `Item ${items.length + 1}`, components: [create(10, id)] }] })
        }
      />
    </>
  )
}

function GalleryEditor({ c, set, path }: { c: Component; set: (c: Component) => void; path: string }) {
  const items = (c.items ?? []) as MediaItem[]
  return (
    <>
      <List
        items={items}
        path={`${path}.items`}
        max={LIMITS.galleryItems}
        onChange={(v) => set({ ...c, items: v })}
        render={(item: MediaItem, setItem, at, controls) => (
          <Block icon={Image} title="Item" summary={item.description ?? item.media?.url} path={at} controls={controls}>
            <MediaEditor c={item} set={(v) => setItem({ ...item, ...v, media: v.media ?? item.media })} path={at} />
          </Block>
        )}
      />
      <AddMenu
        label="Add item"
        className="justify-self-start"
        disabled={items.length >= LIMITS.galleryItems}
        types={[{ key: 0 }]}
        onAdd={() =>
          set({ ...c, items: [...items, { media: { url: "https://cdn.discordapp.com/embed/avatars/1.png" } }] })
        }
      />
    </>
  )
}

function TextInputEditor({ c, set, path }: { c: Component; set: (c: Component) => void; path: string }) {
  return (
    <Grid>
      <TextField
        label="Custom ID"
        vars={false}
        value={c.custom_id}
        onChange={(v) => set({ ...c, custom_id: v })}
        path={`${path}.custom_id`}
        limit={LIMITS.customId}
      />
      <Field label="Style" path={`${path}.style`} errors={useErrors(`${path}.style`)}>
        <Segmented
          label="Text input style"
          value={c.style === 2 ? 2 : 1}
          options={[
            { value: 1, label: "Short" },
            { value: 2, label: "Paragraph" },
          ]}
          onChange={(v) => set({ ...c, style: v })}
          className="justify-self-start"
        />
      </Field>
      <TextField
        className="wide"
        label="Placeholder"
        value={c.placeholder}
        onChange={(v) => set(put(c, "placeholder", v))}
        path={`${path}.placeholder`}
        limit={LIMITS.textInputPlaceholder}
      />
      <TextField
        className="wide"
        label="Prefilled value"
        multiline={c.style === 2}
        value={c.value}
        onChange={(v) => set(put(c, "value", v))}
        path={`${path}.value`}
        limit={LIMITS.textInputLength}
      />
      <NumberField
        label="Min length"
        min={0}
        max={LIMITS.textInputLength}
        placeholder="0"
        value={c.min_length}
        onChange={(v) => set(put(c, "min_length", v))}
        path={`${path}.min_length`}
      />
      <NumberField
        label="Max length"
        min={1}
        max={LIMITS.textInputLength}
        placeholder="4000"
        value={c.max_length}
        onChange={(v) => set(put(c, "max_length", v))}
        path={`${path}.max_length`}
      />
      <Check
        label="Required"
        checked={c.required !== false}
        onChange={(v) => set(put(c, "required", v ? undefined : false))}
      />
    </Grid>
  )
}

function ModalInputEditor({ c, set, path }: { c: Component; set: (c: Component) => void; path: string }) {
  const customId = (
    <TextField
      label="Custom ID"
      vars={false}
      value={c.custom_id}
      onChange={(v) => set({ ...c, custom_id: v })}
      path={`${path}.custom_id`}
      limit={LIMITS.customId}
    />
  )
  const required = (
    <Check
      label="Required"
      checked={c.required !== false}
      onChange={(v) => set(put(c, "required", v ? undefined : false))}
    />
  )
  if (c.type === 4) return <TextInputEditor c={c} set={set} path={path} />
  if (SELECTS.includes(c.type)) return <SelectEditor c={c} set={set} path={path} modal />
  if (c.type === 23)
    return (
      <Grid>
        {customId}
        <Check
          label="Checked by default"
          checked={c.default === true}
          onChange={(v) => set(put(c, "default", v || undefined))}
        />
      </Grid>
    )
  if (c.type === 28)
    return (
      <Grid>
        {customId}
        <ColorField
          label="Default color"
          value={typeof c.default === "number" ? c.default : undefined}
          onChange={(v) => set(put(c, "default", v))}
          path={`${path}.default`}
        />
        {required}
      </Grid>
    )
  const range = (
    <>
      <NumberField
        label="Min"
        min={0}
        max={c.type === 19 ? 10 : 25}
        value={c.min_values}
        onChange={(v) => set(put(c, "min_values", v))}
        path={`${path}.min_values`}
      />
      <NumberField
        label="Max"
        min={1}
        max={c.type === 19 ? 10 : 25}
        value={c.max_values}
        onChange={(v) => set(put(c, "max_values", v))}
        path={`${path}.max_values`}
      />
    </>
  )
  return (
    <>
      <Grid>
        {customId}
        {required}
        {c.type !== 21 && range}
      </Grid>
      {(c.type === 21 || c.type === 22) && <OptionsEditor c={c} set={set} path={path} />}
    </>
  )
}

function LabelEditor({ c, set, path }: { c: Component; set: (c: Component) => void; path: string }) {
  const id = use(IdContext)
  const inner = c.component
  return (
    <>
      <Grid>
        <TextField
          label="Label"
          value={c.label}
          onChange={(v) => set({ ...c, label: v })}
          path={`${path}.label`}
          limit={LIMITS.modalLabel}
        />
        <TextField
          label="Description"
          value={c.description}
          onChange={(v) => set(put(c, "description", v))}
          path={`${path}.description`}
          limit={LIMITS.modalDescription}
        />
        <Field label="Input" className="wide">
          <Select
            aria-label="Input kind"
            value={inner?.type ?? 4}
            onChange={(t) =>
              set({
                ...c,
                component: { ...create(t, id), ...(inner?.custom_id ? { custom_id: inner.custom_id } : {}) },
              })
            }
            options={MODAL_INPUTS.map((t) => ({ value: t, label: META[t]?.name ?? String(t), icon: META[t]?.icon }))}
          />
        </Field>
      </Grid>
      <div data-path={`${path}.component`} className="grid grid-cols-1 gap-3">
        {useErrors(`${path}.component`).map((e) => (
          <p key={e} className="text-[11.5px] text-danger">
            {e}
          </p>
        ))}
        {inner && <ModalInputEditor c={inner} set={(v) => set({ ...c, component: v })} path={`${path}.component`} />}
      </div>
    </>
  )
}

function SeparatorEditor({ c, set, path }: { c: Component; set: (c: Component) => void; path: string }) {
  return (
    <Grid>
      <Field label="Spacing" path={`${path}.spacing`} errors={useErrors(`${path}.spacing`)}>
        <Segmented
          label="Separator spacing"
          value={c.spacing === 2 ? 2 : 1}
          options={[
            { value: 1, label: "Small" },
            { value: 2, label: "Large" },
          ]}
          onChange={(v) => set({ ...c, spacing: v })}
          className="justify-self-start"
        />
      </Field>
      <Check
        label="Divider line"
        checked={c.divider !== false}
        onChange={(v) => set({ ...c, divider: v })}
        className="self-end"
      />
    </Grid>
  )
}

function ComponentBody({ c, set, path }: { c: Component; set: (c: Component) => void; path: string }) {
  const id = use(IdContext)
  switch (c.type) {
    case 1:
      return <RowEditor c={c} set={set} path={path} />
    case 2:
      return <ButtonEditor c={c} set={set} path={path} />
    case 3:
    case 5:
    case 6:
    case 7:
    case 8:
      return <SelectEditor c={c} set={set} path={path} />
    case 9:
      return <SectionEditor c={c} set={set} path={path} />
    case 10:
      return (
        <TextField
          label="Markdown"
          multiline
          value={c.content}
          onChange={(v) => set({ ...c, content: v })}
          path={`${path}.content`}
          limit={LIMITS.v2Text}
        />
      )
    case 12:
      return <GalleryEditor c={c} set={set} path={path} />
    case 24:
      return <CollapsibleEditor c={c} set={set} path={path} />
    case 25:
      return <MenuEditor c={c} set={set} path={path} />
    case 13:
      return (
        <Grid>
          <TextField
            className="wide"
            label="File"
            value={c.file?.url}
            placeholder="attachment://report.pdf"
            onChange={(v) => set({ ...c, file: { url: v } })}
            path={`${path}.file.url`}
            hint="Attach the file when sending and refer to it by name."
          />
          <Check label="Spoiler" checked={c.spoiler} onChange={(v) => set(put(c, "spoiler", v || undefined))} />
        </Grid>
      )
    case 14:
      return <SeparatorEditor c={c} set={set} path={path} />
    case 17: {
      const kids = c.components ?? []
      return (
        <>
          <Grid>
            <ColorField
              label="Accent color"
              value={c.accent_color}
              onChange={(v) => set(put(c, "accent_color", v))}
              path={`${path}.accent_color`}
            />
            <Check
              label="Spoiler"
              checked={c.spoiler}
              onChange={(v) => set(put(c, "spoiler", v || undefined))}
              className="self-start mt-5"
            />
          </Grid>
          <ComponentList items={kids} onChange={(v) => set({ ...c, components: v })} path={`${path}.components`} />
          <AddMenu
            label="Add to container"
            className="justify-self-start"
            types={CONTAINER.map((t) => ({ key: t }))}
            onAdd={(t) => set({ ...c, components: [...kids, create(t, id)] })}
          />
        </>
      )
    }
    case 18:
      return <LabelEditor c={c} set={set} path={path} />
    default:
      return <p className="text-muted-foreground">This component type ({c.type}) has no editor. It is kept as is.</p>
  }
}

export function ComponentList({
  items,
  onChange,
  path,
}: {
  items: Component[]
  onChange: (items: Component[]) => void
  path: string
}) {
  return (
    <List
      items={items}
      path={path}
      onChange={onChange}
      render={(c, set, at, controls) => {
        const meta = META[c.type] ?? { icon: AppWindow, name: `Type ${c.type}` }
        const inner = c.type === 18 && c.component ? META[c.component.type]?.name : undefined
        return (
          <Block
            icon={c.type === 18 && c.component ? (META[c.component.type]?.icon ?? meta.icon) : meta.icon}
            title={inner ?? meta.name}
            summary={summary(c)}
            path={at}
            accent={c.type === 17 ? hexColor(c.accent_color) || undefined : undefined}
            controls={controls}
          >
            <ComponentBody c={c} set={set} path={at} />
          </Block>
        )
      }}
    />
  )
}
