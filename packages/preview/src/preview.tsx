import {
  Check,
  ChevronDown,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  FileText,
  Forward,
  Pipette,
  Rocket,
  ShoppingBag,
  Sticker as StickerIcon,
  Upload,
  X,
} from "lucide-react"
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import {
  Act,
  channelName,
  Form,
  fake,
  hex,
  type Labels,
  looseFiles,
  role,
  stickerName,
  usePreview,
  userName,
} from "./context"
import { Emoji, formatTime, inline, LINK, Markdown } from "./markdown"
import type {
  Attachment,
  ChatExample,
  CollapsibleItem,
  DiscordComponent,
  DiscordEmbed,
  Handlers,
  Media,
  MessagePayload,
  Modal as ModalData,
  ModalValues,
  Poll as PollData,
  Reply,
  World,
} from "./types"

export const PALETTE = [
  "[--dc-bg:#ffffff] dark:[--dc-bg:#2e2e33]",
  "[--dc-embed:#ffffff] dark:[--dc-embed:#37373d]",
  "[--dc-border:#e2e2e4] dark:[--dc-border:#434349]",
  "[--dc-bar:#d9d9dc] dark:[--dc-bar:#4a4a50]",
  "[--dc-text:#2e2e33] dark:[--dc-text:#dbdee1]",
  "[--dc-header:#060607] dark:[--dc-header:#f2f3f5]",
  "[--dc-muted:#5c5e66] dark:[--dc-muted:#949ba4]",
  "[--dc-link:#3172db] dark:[--dc-link:#86afef]",
  "[--dc-code:#eff0f3] dark:[--dc-code:#202225]",
  "[--dc-code-border:#e3e5e8] dark:[--dc-code-border:#17181a]",
  "[--dc-mention-bg:rgba(88,101,242,.15)] dark:[--dc-mention-bg:rgba(88,101,242,.3)]",
  "[--dc-mention:#5865f2] dark:[--dc-mention:#c9cdfb]",
  "[--dc-secondary:rgba(151,151,159,.16)] dark:[--dc-secondary:rgba(151,151,159,.12)]",
  "[--dc-secondary-border:rgba(151,151,159,.2)] dark:[--dc-secondary-border:rgba(151,151,159,.04)]",
  "[--dc-secondary-text:#0c0c0e] dark:[--dc-secondary-text:#ebebed]",
  "[--dc-select:#ebebeb] dark:[--dc-select:#1e1f22]",
  "[--dc-select-border:rgba(0,0,0,.08)] dark:[--dc-select-border:transparent]",
  "[--dc-quote:#c4c9ce] dark:[--dc-quote:#4e5058]",
  "[--dc-spoiler:#c4c9ce] dark:[--dc-spoiler:#1e1f22]",
  "[--dc-spoiler-open:rgba(0,0,0,.1)] dark:[--dc-spoiler-open:rgba(255,255,255,.1)]",
  "[--dc-chip:rgba(128,132,142,.24)] dark:[--dc-chip:rgba(78,80,88,.48)]",
  "[--dc-divider:rgba(96,96,105,.2)] dark:[--dc-divider:rgba(96,96,105,.5)]",
  "[--dc-file:#f2f3f5] dark:[--dc-file:#232428]",
  "[--dc-file-border:#ebedef] dark:[--dc-file-border:#232428]",
  "[--dc-input:#ebebeb] dark:[--dc-input:#383a40]",
  "[--dc-danger:#d22d39] dark:[--dc-danger:#f57d7f]",
].join(" ")
const PANEL = "border border-(--dc-border) bg-(--dc-embed)"
const MAX = "max-w-[min(100%,520px)]"
const WIDE = "max-w-[min(100%,600px)]"
const Files = createContext<Attachment[]>([])
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg)$|^data:image\//i

const SIM_IMAGE = /^https:\/\/cdn\.discordapp\.com\/(?:avatars|icons|guilds\/\d+\/users)\/(\d+)\//
const stand = (url: string) => {
  const id = SIM_IMAGE.exec(url)?.[1]
  return id && fake(id) ? `https://cdn.discordapp.com/embed/avatars/${Number((BigInt(id) >> 22n) % 6n)}.png` : url
}

const BROKEN = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 24 24"><rect width="24" height="24" fill="#80848e" fill-opacity=".24"/><g transform="translate(6 6) scale(.5)" fill="none" stroke="#80848e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 2l20 20M10.41 10.41a2 2 0 1 1-2.83-2.83M13.5 13.5 6 21M18 12l3 3M3.59 3.59A2 2 0 0 0 3 5v14a2 2 0 0 0 2 2h14c.55 0 1.052-.22 1.41-.59M21 15V5a2 2 0 0 0-2-2H9"/></g></svg>`,
)}`

function Picture({ src, onError, ...props }: ComponentProps<"img">) {
  const [failed, setFailed] = useState<string>()
  return (
    <img
      {...props}
      alt={props.alt ?? ""}
      src={failed === src ? BROKEN : src}
      onError={(e) => {
        setFailed(src)
        onError?.(e)
      }}
    />
  )
}

function Img({
  media,
  spoiler,
  fill,
  className = "",
}: {
  media: Media
  spoiler?: boolean
  fill?: boolean
  className?: string
}) {
  const files = use(Files)
  const { asset } = usePreview()
  const [shown, setShown] = useState(false)
  const hidden = spoiler && !shown
  const name = media.url.startsWith("attachment://") ? media.url.slice(13) : undefined
  const file = name ? files.find((f) => f.name === name) : undefined
  const img = (
    <Picture
      src={asset(file?.url ?? stand(media.url))}
      alt={name ?? ""}
      width={media.width ?? file?.width}
      height={media.height ?? file?.height}
      loading="lazy"
      className={`${className} ${hidden ? "blur-2xl" : ""}`}
    />
  )
  if (!spoiler) return img
  return (
    <span className={`relative block overflow-hidden rounded-lg ${fill ? "size-full" : "w-fit max-w-full"}`}>
      {img}
      {hidden && (
        <button
          type="button"
          data-spoiler
          onClick={() => setShown(true)}
          className="absolute inset-0 grid cursor-pointer place-items-center bg-black/10 hover:bg-transparent"
        >
          <span className="rounded-full bg-black/60 px-3 py-1 text-[0.9375rem] font-semibold tracking-wide text-white">
            SPOILER
          </span>
        </button>
      )}
    </span>
  )
}

const tile = (n: number, i: number) =>
  n === 4
    ? "col-span-3 aspect-[298/173]"
    : i >= n % 3
      ? "col-span-2 aspect-square"
      : n % 3 === 1
        ? "col-span-6 aspect-[12/5]"
        : "col-span-3 aspect-square"

function Gallery({ items }: { items: { media: Media; spoiler?: boolean }[] }) {
  const n = items.length
  if (n === 1 && items[0])
    return (
      <Img
        media={items[0].media}
        spoiler={items[0].spoiler}
        className={`h-auto max-h-[350px] w-auto rounded-lg object-contain ${WIDE}`}
      />
    )
  return (
    <div
      className={`grid w-full gap-1 overflow-hidden rounded-lg ${WIDE} ${n === 3 ? "h-[350px] grid-cols-[2fr_1fr] grid-rows-2" : "grid-cols-6"}`}
    >
      {items.map((it, i) => (
        <div
          key={i}
          className={`min-h-0 overflow-hidden rounded-[4px] ${n === 3 ? (i ? "" : "row-span-2") : tile(n, i)}`}
        >
          <Img media={it.media} spoiler={it.spoiler} fill className="size-full object-cover" />
        </div>
      ))}
    </div>
  )
}

function FileCard({ name, url }: { name: string; url: string }) {
  const { asset } = usePreview()
  return (
    <div className="flex w-full max-w-[min(100%,432px)] items-center gap-2 rounded-lg border border-(--dc-file-border) bg-(--dc-file) p-2.5">
      <FileText strokeWidth={1.5} className="h-10 w-9 shrink-0 text-[#a4b9fd]" />
      <a href={asset(url)} className={`${LINK} min-w-0 flex-1 truncate`}>
        {name}
      </a>
      <Download className="size-6 shrink-0 text-(--dc-muted)" />
    </div>
  )
}

function rows(fields: NonNullable<DiscordEmbed["fields"]>, max: number) {
  const out: (typeof fields)[] = []
  for (const f of fields) {
    const last = out.at(-1)
    if (f.inline && last?.[0]?.inline && last.length < max) last.push(f)
    else out.push([f])
  }
  return out
}

const stamp = (d: Date, timeZone?: string) =>
  `${d.toLocaleDateString("en-US", { timeZone })} ${formatTime(d, "t", timeZone)}`

function Embed({ embed: e }: { embed: DiscordEmbed }) {
  const { timeZone } = usePreview()
  const footer = [e.footer?.text, e.timestamp && stamp(new Date(e.timestamp), timeZone)].filter(Boolean).join(" • ")
  return (
    <div
      className={`flex gap-4 rounded-[4px] border border-l-4 border-(--dc-border) border-l-(--dc-bar) bg-(--dc-embed) pt-0.5 pr-4 pb-4 pl-3 text-sm leading-[1.125rem] text-(--dc-header) ${MAX} ${e.image ? "w-full" : "w-fit"}`}
      style={{ borderLeftColor: hex(e.color) }}
    >
      <div className="grid min-w-0 flex-1 content-start gap-2 pt-2">
        {e.author && (
          <div className="flex items-center gap-2 py-0.5 leading-5 font-medium">
            {e.author.icon_url && <Img media={{ url: e.author.icon_url }} className="size-6 rounded-full" />}
            {e.author.url ? (
              <a href={e.author.url} target="_blank" rel="noreferrer" className="hover:underline">
                {e.author.name}
              </a>
            ) : (
              e.author.name
            )}
          </div>
        )}
        {e.title && (
          <div className="text-base leading-[1.375rem] font-semibold">
            {e.url ? (
              <a href={e.url} target="_blank" rel="noreferrer" className={LINK}>
                {inline(e.title)}
              </a>
            ) : (
              inline(e.title)
            )}
          </div>
        )}
        {e.description && <Markdown text={e.description} className="leading-5" />}
        {rows(e.fields ?? [], 3).map((row, i) => (
          <div
            key={i}
            className="grid gap-x-2"
            style={{ gridTemplateColumns: `repeat(${row.length}, minmax(0, 1fr))` }}
          >
            {row.map((f, j) => (
              <div key={j} className="min-w-0">
                <div className="mb-px font-semibold">{inline(f.name)}</div>
                <Markdown text={f.value} />
              </div>
            ))}
          </div>
        ))}
        {e.image && (
          <Img media={e.image} className="h-auto max-h-[400px] w-auto max-w-full rounded-lg object-contain" />
        )}
        {footer && (
          <div className="flex items-center gap-2 text-xs leading-4 font-medium text-(--dc-text)">
            {e.footer?.icon_url && <Img media={{ url: e.footer.icon_url }} className="size-5 rounded-full" />}
            {footer}
          </div>
        )}
      </div>
      {e.thumbnail && (
        <Img
          media={e.thumbnail}
          className="mt-2 h-auto max-h-20 w-20 shrink-0 self-start rounded-[4px] object-contain"
        />
      )}
    </div>
  )
}

const SOLID = "border-white/8 text-white"
const BUTTON: Record<number, string> = {
  1: `bg-[#5865f2] ${SOLID}`,
  2: "border-(--dc-secondary-border) bg-(--dc-secondary) text-(--dc-secondary-text)",
  3: `bg-[#00863a] ${SOLID}`,
  4: `bg-[#d22d39] ${SOLID}`,
  5: "border-(--dc-secondary-border) bg-(--dc-secondary) text-(--dc-secondary-text)",
  6: `bg-[#5865f2] ${SOLID}`,
}

function Button({ c }: { c: DiscordComponent }) {
  const { onClick, reply } = use(Act)
  const link = c.style === 5 && c.url
  const className = `inline-flex h-8 max-w-full min-w-[60px] shrink-0 items-center justify-center gap-1.5 rounded-lg border px-4 text-sm leading-5 font-medium whitespace-nowrap ${BUTTON[c.style ?? 2]} ${c.disabled ? "cursor-not-allowed opacity-50" : ""}`
  const body = (
    <>
      {c.style === 6 && <ShoppingBag className="size-4" />}
      {c.emoji && (
        <span className="grid size-[22px] shrink-0 place-items-center text-xl leading-none [&_img]:size-full">
          <Emoji emoji={c.emoji} />
        </span>
      )}
      {c.label ?? (c.style === 6 ? "Premium" : "")}
      {c.style === 5 && <ExternalLink strokeWidth={2.5} className="size-3.5 shrink-0" />}
    </>
  )
  if (!c.disabled && onClick && reply && c.style !== 5 && c.style !== 6)
    return (
      <button
        type="button"
        onClick={() => onClick(c, reply)}
        className={`${className} cursor-pointer hover:brightness-110`}
      >
        {body}
      </button>
    )
  if (link && onClick && !c.disabled)
    return (
      <a href={link} target="_blank" rel="noreferrer" className={`${className} hover:brightness-110`}>
        {body}
      </a>
    )
  return <span className={className}>{body}</span>
}

type Field = { id: string; labelledBy: string; describedBy?: string; required?: boolean }

function Box({
  children,
  muted,
  tall,
  onClick,
  field,
  open,
  popup = "listbox",
}: {
  children: ReactNode
  muted?: boolean
  tall?: boolean
  onClick?: () => void
  field?: Field
  open?: boolean
  popup?: "listbox" | "dialog"
}) {
  const className = `dc-box flex w-full max-w-[min(100%,400px)] justify-between gap-2 rounded-lg text-base border border-(--dc-select-border) bg-(--dc-select) pr-2 pl-3 font-medium ${tall ? "min-h-20 py-2" : "h-10 items-center"} ${muted ? "text-(--dc-muted)" : "text-(--dc-header)"}`
  if (onClick)
    return (
      <button
        type="button"
        id={field?.id}
        onClick={onClick}
        aria-haspopup={popup}
        aria-expanded={open}
        aria-labelledby={field && `${field.labelledBy} ${field.id}`}
        aria-describedby={field?.describedBy}
        className={`${className} cursor-pointer text-left`}
      >
        {children}
      </button>
    )
  return <div className={className}>{children}</div>
}

const mentionName = (world: World, { id, type }: { id: string; type: string }) =>
  type === "role"
    ? `@${role(world, id)?.name ?? "deleted-role"}`
    : type === "channel"
      ? `#${channelName(world, id)}`
      : `@${userName(world, id)}`

function choices(
  c: DiscordComponent,
  world: World,
): { value: string; label: string; description?: string; emoji?: DiscordComponent["emoji"] }[] {
  const users = [world.author, world.bot, ...world.users].map((u) => ({
    value: u.id,
    label: `@${u.displayName ?? u.name}`,
  }))
  const roles = world.roles.map((r) => ({ value: r.id, label: `@${r.name}` }))
  const channels = world.channels.map((ch) => ({ value: ch.id, label: `#${ch.name}` }))
  if (c.type === 5) return users
  if (c.type === 6) return roles
  if (c.type === 7) return [...users, ...roles]
  if (c.type === 8) return channels
  return (c.options ?? []).map((o) => ({
    value: o.value ?? o.label,
    label: o.label,
    description: o.description,
    emoji: o.emoji,
  }))
}

const selected = (c: DiscordComponent) => [
  ...(c.options ?? []).filter((o) => o.default).map((o) => o.value ?? o.label),
  ...(c.default_values ?? []).map((d) => d.id),
]

function usePopup(open: boolean, close: () => void) {
  const wrap = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [side, setSide] = useState({ up: false, end: false })
  const latest = useRef(close)
  latest.current = close
  useLayoutEffect(() => {
    const box = wrap.current
    const list = menu.current
    if (!open || !box || !list) return setSide({ up: false, end: false })
    const rect = box.getBoundingClientRect()
    let top = 0
    let bottom = innerHeight
    let right = innerWidth
    for (let p = box.parentElement; p; p = p.parentElement) {
      if (getComputedStyle(p).overflowY === "visible") continue
      const r = p.getBoundingClientRect()
      top = Math.max(top, r.top)
      bottom = Math.min(bottom, r.bottom)
      right = Math.min(right, r.right)
    }
    const below = bottom - rect.bottom
    setSide({
      up: below < list.offsetHeight + 8 && rect.top - top > below,
      end: rect.left + list.offsetWidth > right && rect.right - list.offsetWidth >= 0,
    })
    requestAnimationFrame(() => list.scrollIntoView?.({ block: "nearest" }))
  }, [open])
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !wrap.current?.contains(e.target)) latest.current()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.stopPropagation()
      latest.current()
    }
    document.addEventListener("pointerdown", outside)
    wrap.current?.addEventListener("keydown", key)
    const el = wrap.current
    return () => {
      document.removeEventListener("pointerdown", outside)
      el?.removeEventListener("keydown", key)
    }
  }, [open])
  return { wrap, menu, ...side }
}

function Select({ c, field: label }: { c: DiscordComponent; field?: Field }) {
  const { world } = usePreview()
  const { onSelect, reply } = use(Act)
  const form = use(Form)
  const [open, setOpen] = useState(false)
  const [local, setLocal] = useState(() => selected(c))
  const field = form && c.custom_id
  const values = field ? ((form.values[field] as string[] | undefined) ?? []) : local
  const set = (v: string[]) => (field ? form.set(field, v) : setLocal(v))
  const list = choices(c, world)
  const names = new Map([
    ...list.map((o) => [o.value, o.label] as const),
    ...(c.default_values ?? []).map((d) => [d.id, mentionName(world, d)] as const),
    ...(c.options ?? []).map((o) => [o.value ?? o.label, o.label] as const),
  ])
  const multi = (c.max_values ?? 1) > 1
  const commit = (v: string[]) => {
    if (!field && onSelect && reply) onSelect(c, v, reply)
  }
  const pick = (value: string) => {
    if (!multi) {
      set([value])
      setOpen(false)
      commit([value])
      return
    }
    set(values.includes(value) ? values.filter((v) => v !== value) : [...values, value].slice(0, c.max_values))
  }
  const toggle = () => {
    if (open && multi) commit(values)
    setOpen(!open)
  }
  const { wrap, menu, up } = usePopup(open, toggle)
  const live = !c.disabled && (field || (onSelect && reply))
  const box = (
    <Box muted={!values.length} onClick={live ? toggle : undefined} field={label} open={open}>
      <span className="flex min-w-0 items-center gap-1.5 truncate">
        {values.length
          ? values.map((v, i) => <span key={i}>{names.get(v) ?? v}</span>)
          : (c.placeholder ?? "Make a selection")}
      </span>
      <ChevronDown className="size-5 shrink-0 text-(--dc-header)" />
    </Box>
  )
  if (!live) return box
  return (
    <div ref={wrap} className={`relative w-full ${field ? "" : "max-w-[min(100%,400px)]"}`}>
      {box}
      {open && (
        <div
          ref={menu}
          role="listbox"
          aria-multiselectable={multi}
          data-side={up ? "top" : "bottom"}
          className={`absolute inset-x-0 z-10 ${up ? "bottom-full mb-1" : "top-full mt-1"} grid max-h-60 overflow-y-auto rounded-[4px] border border-(--dc-border) bg-(--dc-embed) p-1 shadow-lg`}
        >
          {list.map((o) => (
            <button
              key={o.value}
              type="button"
              role="option"
              aria-selected={values.includes(o.value)}
              onClick={() => pick(o.value)}
              className="flex cursor-pointer items-center justify-between gap-2 rounded-[4px] px-2 py-1.5 text-left text-(--dc-header) hover:bg-(--dc-chip)"
            >
              <span className="flex min-w-0 items-center gap-2">
                {o.emoji && (
                  <span className="grid size-[22px] shrink-0 place-items-center text-xl leading-none [&_img]:size-full">
                    <Emoji emoji={o.emoji} />
                  </span>
                )}
                <span className="grid min-w-0">
                  <span className="truncate">{o.label}</span>
                  {o.description && (
                    <span className="truncate text-sm font-normal text-(--dc-muted)">{o.description}</span>
                  )}
                </span>
              </span>
              {values.includes(o.value) && <Check className="size-4 shrink-0 text-[#5865f2]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function MenuItem({ m, done }: { m: DiscordComponent; done: () => void }) {
  const { onClick, reply } = use(Act)
  const link = m.style === 3 && m.url
  const className = `group flex w-full items-center gap-2 rounded-[4px] px-2 py-1.5 text-left text-sm leading-[1.125rem] font-medium ${m.style === 2 ? "text-(--dc-danger)" : "text-(--dc-header)"} ${m.disabled ? "cursor-not-allowed opacity-50" : `cursor-pointer ${m.style === 2 ? "hover:bg-(--dc-danger) hover:text-white" : "hover:bg-(--dc-chip)"}`}`
  const body = (
    <>
      {m.emoji && (
        <span className="grid size-[18px] shrink-0 place-items-center text-base leading-none [&_img]:size-full">
          <Emoji emoji={m.emoji} />
        </span>
      )}
      <span className="grid min-w-0 flex-1">
        <span className="truncate">{m.label}</span>
        {m.description && (
          <span
            className={`truncate text-xs font-normal text-(--dc-muted) ${m.disabled || m.style !== 2 ? "" : "group-hover:text-white/80"}`}
          >
            {m.description}
          </span>
        )}
      </span>
      {link && <ExternalLink className="size-4 shrink-0" />}
    </>
  )
  if (m.disabled)
    return (
      <button type="button" role="menuitem" disabled className={className}>
        {body}
      </button>
    )
  if (link)
    return (
      <a role="menuitem" href={link} target="_blank" rel="noreferrer" onClick={done} className={className}>
        {body}
      </a>
    )
  return (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        done()
        if (onClick && reply) onClick(m, reply)
      }}
      className={className}
    >
      {body}
    </button>
  )
}

function Overflow({ c }: { c: DiscordComponent }) {
  const [open, setOpen] = useState(false)
  const { wrap, menu, up, end } = usePopup(open, () => setOpen(false))
  const groups = (c.groups ?? []).filter((g) => g.components?.length)
  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg border hover:brightness-110 ${BUTTON[2]}`}
      >
        <Ellipsis className="size-5" />
      </button>
      {open && (
        <div
          ref={menu}
          role="menu"
          data-side={up ? "top" : "bottom"}
          className={`absolute z-10 ${up ? "bottom-full mb-1" : "top-full mt-1"} ${end ? "right-0" : "left-0"} grid w-max max-w-[min(320px,calc(100vw-32px))] min-w-[200px] rounded-lg border border-(--dc-border) bg-(--dc-embed) p-1.5 shadow-lg`}
        >
          {groups.map((g, i) => (
            <div key={i} className={i ? "mt-1.5 border-t border-(--dc-divider) pt-1.5" : ""}>
              {g.label && <div className="px-2 pt-1 pb-1.5 text-xs font-semibold text-(--dc-muted)">{g.label}</div>}
              {g.components?.map((m, j) => (
                <MenuItem key={j} m={m} done={() => setOpen(false)} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Fold({ item }: { item: CollapsibleItem }) {
  const [open, setOpen] = useState(!!item.expanded)
  const body = useId()
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={body}
        onClick={() => setOpen(!open)}
        className="group flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left"
      >
        <span className="grid min-w-0 flex-1">
          <span className="font-semibold text-(--dc-header)">{item.label}</span>
          {item.description && <span className="text-sm text-(--dc-muted)">{item.description}</span>}
        </span>
        <ChevronDown
          className={`size-5 shrink-0 text-(--dc-muted) transition-transform group-hover:text-(--dc-header) ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div id={body} className="grid gap-2 px-4 pb-4">
          {item.components?.map((x, i) => (
            <Component key={i} c={x} />
          ))}
        </div>
      )}
    </div>
  )
}

const colorHex = (n: number) => `#${n.toString(16).padStart(6, "0").toUpperCase()}`
const CHECKER = "repeating-conic-gradient(rgba(128,132,142,.35) 0 25%, transparent 0 50%) 0 0 / 8px 8px"

function ColorInput({ c, field }: { c: DiscordComponent; field?: Field }) {
  const form = use(Form)
  const { colorPicker } = usePreview()
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const id = form && c.custom_id
  const fallback = typeof c.default === "number" ? c.default : null
  const value = id ? ((form.values[id] as number | null | undefined) ?? null) : fallback
  const color = value === null ? undefined : colorHex(value)
  return (
    <div ref={anchor} className="w-full">
      <Box
        muted={!color}
        popup="dialog"
        open={open}
        field={field}
        onClick={id && colorPicker ? () => setOpen(!open) : undefined}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span
            className="size-6 shrink-0 rounded-md shadow-[inset_0_0_0_1px_rgba(0,0,0,.15)]"
            style={{ background: color ?? CHECKER }}
          />
          <span className="truncate tabular-nums">{color ?? "No color"}</span>
        </span>
        <Pipette className="size-5 shrink-0 text-(--dc-header)" />
      </Box>
      {open &&
        id &&
        colorPicker?.({
          anchor,
          value,
          onChange: (v) => form.set(id, v),
          onClose: () => setOpen(false),
          required: c.required !== false,
        })}
    </div>
  )
}

const THUMBNAIL = [
  "size-[85px] @max-[420px]:size-16",
  "size-[85px]",
  "size-16 @max-[420px]:size-12",
  "size-16",
  "size-12",
]

function Hidden({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false)
  if (shown) return <div className="grid gap-2">{children}</div>
  return (
    <div className="relative">
      <div aria-hidden className="pointer-events-none grid gap-2 blur-md select-none">
        {children}
      </div>
      <button
        type="button"
        data-spoiler
        onClick={() => setShown(true)}
        className="absolute inset-0 grid cursor-pointer place-items-center"
      >
        <span className="rounded-full bg-black/60 px-3 py-1 text-[0.9375rem] font-semibold tracking-wide text-white">
          SPOILER
        </span>
      </button>
    </div>
  )
}

function Tick({ radio, on }: { radio?: boolean; on: boolean }) {
  return (
    <span
      className={`mt-px grid size-5 shrink-0 place-items-center border-2 ${radio ? "rounded-full" : "rounded-[4px]"} ${on ? `border-[#5865f2] ${radio ? "" : "bg-[#5865f2]"}` : "border-(--dc-muted)"}`}
    >
      {on &&
        (radio ? (
          <span className="size-2.5 rounded-full bg-[#5865f2]" />
        ) : (
          <Check strokeWidth={3} className="size-3.5 text-white" />
        ))}
    </span>
  )
}

function Toggle({ on, children }: { on?: () => void; children: ReactNode }) {
  if (!on) return children
  return (
    <button type="button" onClick={on} className="cursor-pointer text-left">
      {children}
    </button>
  )
}

const LABEL = "text-xs font-bold text-(--dc-header) uppercase"

function TextInput({ c, field }: { c: DiscordComponent; field?: Field }) {
  const form = use(Form)
  const own = useId()
  const id = c.custom_id
  const inputId = field?.id ?? own
  if (!form || !id) {
    return (
      <div className="grid gap-2">
        {c.label && <div className={LABEL}>{c.label}</div>}
        <Box muted={!c.value} tall={c.style === 2}>
          {c.value ?? c.placeholder}
        </Box>
      </div>
    )
  }
  const Input = c.style === 2 ? "textarea" : "input"
  const required = field?.required ?? c.required
  return (
    <div className="grid gap-2">
      {c.label && !field && (
        <label htmlFor={inputId} className={LABEL}>
          {c.label}
        </label>
      )}
      <Input
        id={inputId}
        name={id}
        value={(form.values[id] as string | undefined) ?? ""}
        placeholder={c.placeholder}
        required={required}
        aria-describedby={field?.describedBy}
        onChange={(e) => form.set(id, e.target.value)}
        className={`w-full rounded-lg border border-(--dc-select) bg-(--dc-select) px-3 text-(--dc-header) outline-none placeholder:text-(--dc-muted) focus:border-[#5865f2] ${c.style === 2 ? "field-sizing-content min-h-20 max-h-60 resize-none py-2" : "h-10"}`}
      />
    </div>
  )
}

function Labelled({ c }: { c: DiscordComponent }) {
  const form = use(Form)
  const id = useId()
  const inner = c.component
  if (inner?.type === 23) {
    const key = form && inner.custom_id
    return (
      <Toggle on={key ? () => form.set(key, !form.values[key]) : undefined}>
        <div className="flex items-start gap-2">
          <Component c={inner} />
          <div>
            <div className="font-semibold text-(--dc-header)">{c.label}</div>
            {c.description && <div className="text-sm text-(--dc-muted)">{c.description}</div>}
          </div>
        </div>
      </Toggle>
    )
  }
  const live = !!form && !!inner?.custom_id
  const required = inner?.type === 28 ? inner.required !== false : inner?.required
  const field = live
    ? {
        id,
        labelledBy: `${id}-label`,
        describedBy: c.description ? `${id}-description` : undefined,
        required,
      }
    : undefined
  const Label = live && inner?.type === 4 ? "label" : "div"
  return (
    <div className="grid gap-2">
      <div>
        <Label
          id={field?.labelledBy}
          htmlFor={Label === "label" ? id : undefined}
          className="block font-semibold text-(--dc-header)"
        >
          {c.label}
          {required && (
            <span aria-hidden className="text-[#f23f43]">
              {" *"}
            </span>
          )}
        </Label>
        {c.description && (
          <div id={field?.describedBy} className="text-sm text-(--dc-muted)">
            {c.description}
          </div>
        )}
      </div>
      {inner && <Component c={inner} field={field} />}
    </div>
  )
}

function Component({ c, field }: { c: DiscordComponent; field?: Field }): ReactNode {
  const form = use(Form)
  const id = form && c.custom_id
  const kids = c.components?.map((x, i) => <Component key={i} c={x} />)
  switch (c.type) {
    case 1:
      return <div className="flex flex-wrap gap-2">{kids}</div>
    case 2:
      return <Button c={c} />
    case 3:
    case 5:
    case 6:
    case 7:
    case 8:
      return <Select key={JSON.stringify(c)} c={c} field={field} />
    case 4:
      return <TextInput c={c} field={field} />
    case 9:
      return (
        <div className={`flex gap-3 ${c.accessory?.type === 2 || c.accessory?.type === 25 ? "items-center" : ""}`}>
          <div className="grid min-w-0 flex-1 content-start gap-1">{kids}</div>
          {c.accessory && (
            <div className="flex max-w-[calc(50%-12px)] shrink-0">
              <Component c={c.accessory} />
            </div>
          )}
        </div>
      )
    case 10:
      return <Markdown text={c.content ?? ""} />
    case 11:
      return (
        c.media && (
          <Img
            media={c.media}
            spoiler={c.spoiler}
            className={`${THUMBNAIL[c.size ?? 0] ?? THUMBNAIL[0]} rounded-lg object-cover`}
          />
        )
      )
    case 12:
      return <Gallery items={(c.items ?? []) as { media: Media }[]} />
    case 13:
      return c.file && <FileCard name={c.file.url.replace("attachment://", "")} url={c.file.url} />
    case 21:
    case 22: {
      const values = id ? ((form.values[id] as string[] | undefined) ?? []) : undefined
      return (
        <div className="grid gap-2">
          {c.options?.map((o, i) => {
            const value = o.value ?? o.label
            const on = values ? values.includes(value) : !!o.default
            const flip = id
              ? () =>
                  form.set(
                    id,
                    c.type === 21
                      ? [value]
                      : on
                        ? (values ?? []).filter((v) => v !== value)
                        : [...(values ?? []), value],
                  )
              : undefined
            return (
              <Toggle key={i} on={flip}>
                <div className="flex items-start gap-2">
                  <Tick radio={c.type === 21} on={on} />
                  <div className="min-w-0">
                    <div className="text-(--dc-header)">{o.label}</div>
                    {o.description && <div className="text-sm text-(--dc-muted)">{o.description}</div>}
                  </div>
                </div>
              </Toggle>
            )
          })}
        </div>
      )
    }
    case 23:
      return <Tick on={id ? !!form.values[id] : !!c.default} />
    case 14:
      return (
        <hr
          className={`rounded-[4px] ${c.divider === false ? "border-transparent" : "border-(--dc-divider)"} ${c.spacing === 2 ? "my-2" : ""}`}
        />
      )
    case 17:
      return (
        <div
          className={`dc-flat w-full rounded-lg p-4 text-sm leading-5 ${c.spoiler ? "overflow-hidden" : ""} ${PANEL} ${MAX}`}
          style={hex(c.accent_color) ? { boxShadow: `inset 4px 0 0 ${hex(c.accent_color)}` } : undefined}
        >
          {c.spoiler ? <Hidden>{kids}</Hidden> : <div className="grid gap-2">{kids}</div>}
        </div>
      )
    case 18:
      return <Labelled c={c} />
    case 24:
      return (
        <div className={`grid w-full divide-y divide-(--dc-border) rounded-lg ${PANEL} ${MAX}`}>
          {((c.items ?? []) as CollapsibleItem[]).map((it, i) => (
            <Fold key={`${i}${it.expanded ? "+" : ""}`} item={it} />
          ))}
        </div>
      )
    case 25:
      return <Overflow c={c} />
    case 28:
      return <ColorInput c={c} field={field} />
    case 19:
      return (
        <div className="flex h-24 w-full flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-(--dc-border) bg-(--dc-select) text-sm text-(--dc-muted)">
          <Upload className="size-6" />
          <span>
            Drag and drop or <span className={LINK}>browse</span>
          </span>
        </div>
      )
    default:
      return kids
  }
}

function Sticker({ id }: { id: string }) {
  const { world } = usePreview()
  const [broken, setBroken] = useState(fake(id))
  const name = stickerName(world, id)
  if (broken)
    return (
      <div className="grid size-40 place-content-center justify-items-center gap-2 rounded-lg bg-(--dc-embed) p-2 text-center text-sm text-(--dc-muted)">
        <StickerIcon strokeWidth={1.5} className="size-10" />
        {name}
      </div>
    )
  return (
    <img
      src={`https://media.discordapp.net/stickers/${id}.png?size=160`}
      alt={name}
      width={160}
      height={160}
      loading="lazy"
      onError={() => setBroken(true)}
      className="size-40 object-contain"
    />
  )
}

function Poll({ poll, labels }: { poll: PollData; labels: Labels }) {
  return (
    <div className={`grid w-full max-w-[min(100%,440px)] gap-3 rounded-lg p-4 ${PANEL}`}>
      <div>
        <div className="text-[1.0625rem] leading-[1.375rem] font-semibold text-(--dc-header)">{poll.question.text}</div>
        <div className="text-sm text-(--dc-muted)">{poll.allow_multiselect ? labels.selectMany : labels.selectOne}</div>
      </div>
      <div className="grid gap-2">
        {poll.answers.map((a, i) => (
          <div
            key={i}
            className="flex min-h-12 items-center gap-2 rounded-lg border border-(--dc-secondary-border) bg-(--dc-secondary) px-3 py-2"
          >
            {a.poll_media.emoji && (
              <span className="text-xl leading-none [&_img]:size-6">
                <Emoji emoji={a.poll_media.emoji} />
              </span>
            )}
            <span className="min-w-0 flex-1 font-medium text-(--dc-header)">{a.poll_media.text}</span>
            <Tick radio={!poll.allow_multiselect} on={false} />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-4 text-sm">
        <span className="flex-1 text-(--dc-muted)">{labels.pollFooter(poll.duration ?? 24)}</span>
        <span className="font-medium text-(--dc-header)">{labels.showResults}</span>
        <span className="grid h-8 place-items-center rounded-lg border border-white/8 bg-[#5865f2] px-4 font-medium text-white opacity-50">
          {labels.vote}
        </span>
      </div>
    </div>
  )
}

function Forwarded({ reply }: { reply: Reply }) {
  const { world, labels } = usePreview()
  const origin = reply.channel ?? world.channels[0]?.name ?? "general"
  return (
    <div className="grid gap-1 border-l-4 border-(--dc-quote) pl-3">
      <div className="flex items-center gap-1 text-sm text-(--dc-muted) italic">
        <Forward className="size-4" />
        {labels.forwarded}
      </div>
      <Body reply={{ ...reply, channel: undefined }} />
      <div className="text-xs text-(--dc-muted)">
        {/^dm$/i.test(origin) ? labels.inDm : `#${channelName(world, origin)}`} • {labels.today}
      </div>
    </div>
  )
}

function Body({ reply: r }: { reply: Reply }) {
  const { world, labels } = usePreview()
  const act = use(Act)
  const loose = looseFiles(r)
  const images = loose.filter((f) => IMAGE.test(f.name) || IMAGE.test(f.url))
  return (
    <Act value={{ ...act, reply: r }}>
      <Files value={r.files ?? []}>
        <div className="grid min-w-0 justify-items-start gap-1 pb-0.5">
          {r.channel && (
            <div className="text-xs text-(--dc-muted)">
              {/^dm$/i.test(r.channel) ? labels.inDm : `${labels.inChannel} #${channelName(world, r.channel)}`}
            </div>
          )}
          {r.deferred && (
            <div className="flex items-end gap-1 text-(--dc-muted)">
              {labels.thinking(world.bot.name)}
              <span className="mb-1.5 flex gap-[3px]">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="size-1 animate-pulse rounded-full bg-current"
                    style={{ animationDelay: `${i * 0.2}s` }}
                  />
                ))}
              </span>
            </div>
          )}
          {r.content && (
            <Markdown
              text={r.content}
              after={
                r.edited ? (
                  <span className="text-[0.625rem] leading-none text-(--dc-muted)">{labels.edited}</span>
                ) : undefined
              }
            />
          )}
          {r.edited && !r.content && (
            <div className="text-[0.625rem] leading-none text-(--dc-muted)">{labels.edited}</div>
          )}
          {r.forwarded && <Forwarded reply={r.forwarded} />}
          {r.premiumRequired && (
            <>
              <Markdown text={labels.premium} />
              <Button c={{ type: 2, style: 6, label: labels.upgrade }} />
            </>
          )}
          {images.length > 0 && <Gallery items={images.map((media) => ({ media }))} />}
          {loose
            .filter((f) => !images.includes(f))
            .map((f) => (
              <FileCard key={f.name} name={f.name} url={f.url} />
            ))}
          {r.sticker_ids?.map((id) => (
            <Sticker key={id} id={id} />
          ))}
          {r.embeds?.map((e, i) => (
            <Embed key={i} embed={e} />
          ))}
          {r.poll && <Poll poll={r.poll} labels={labels} />}
          {r.components?.length ? (
            <div
              className={`@container grid w-full ${r.components.some((c) => c.type !== 1) ? "gap-2" : "gap-1.5 py-0.5"}`}
            >
              {r.components.map((c, i) => (
                <Component key={i} c={c} />
              ))}
            </div>
          ) : null}
          {r.reactions?.length ? (
            <div className="flex flex-wrap gap-1">
              {r.reactions.map((e, i) => (
                <span
                  key={i}
                  className="flex items-center gap-1.5 rounded-lg border border-(--dc-secondary-border) bg-(--dc-secondary) px-1.5 py-0.5 [&_img]:size-4"
                >
                  {inline(e)}
                  <span className="text-sm font-semibold text-(--dc-muted) tabular-nums">1</span>
                </span>
              ))}
            </div>
          ) : null}
          {(r.flags ?? 0) & 64 || r.premiumRequired ? (
            <div className="flex items-center gap-1 text-xs text-(--dc-muted)">
              <Eye className="size-4" />
              <span>
                {labels.onlyYou} • <span className={LINK}>{labels.dismiss}</span>
              </span>
            </div>
          ) : null}
        </div>
      </Files>
    </Act>
  )
}

function Header({ name, app, time }: { name: string; app?: string; time: string }) {
  return (
    <div className="flex h-[1.375rem] items-center">
      <span className="font-medium text-(--dc-header)">{name}</span>
      {app && (
        <span className="ml-1 inline-flex h-[0.9375rem] items-center rounded-[4px] bg-[#5865f2] px-[0.275rem] text-xs leading-3 font-semibold text-white">
          {app}
        </span>
      )}
      <span className="ml-1 text-xs font-medium text-(--dc-muted)">{time}</span>
    </div>
  )
}

const USER_AVATAR = "https://cdn.discordapp.com/embed/avatars/0.png"
const MARK = [
  "M230.74 28.45 L279.01 28.45 C400.79 28.45 499.5 127.59 499.5 249.87 C499.5 372.16 400.79 471.3 279.01 471.3 L34.58 471.3 C15.48 471.3 0 455.82 0 436.72 C0 417.62 15.48 402.14 34.58 402.14 L279.01 402.14 C358.86 402.14 423.59 333.97 423.59 249.87 C423.59 165.78 358.86 97.61 279.01 97.61 L230.74 97.61 C211.64 97.61 196.16 82.13 196.16 63.03 C196.16 43.93 211.64 28.45 230.74 28.45 Z",
  "M170.52 153.14 L284.08 153.14 C303.18 153.14 318.66 168.62 318.66 187.72 C318.66 206.82 303.18 222.3 284.08 222.3 L170.52 222.3 C151.42 222.3 135.94 206.82 135.94 187.72 C135.94 168.62 151.42 153.14 170.52 153.14 Z",
  "M104.24 277.45 L284.08 277.45 C303.18 277.45 318.66 292.93 318.66 312.03 C318.66 331.13 303.18 346.61 284.08 346.61 L104.24 346.61 C85.14 346.61 69.66 331.13 69.66 312.03 C69.66 292.93 85.14 277.45 104.24 277.45 Z",
]

function BotAvatar({ className }: { className: string }) {
  return (
    <div className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-black text-white ${className}`}>
      <svg viewBox="0 28.45 499.5 442.85" fill="currentColor" aria-hidden className="h-[40%] w-auto">
        {MARK.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    </div>
  )
}

function WebhookAvatar({ url }: { url: string | null }) {
  const { asset } = usePreview()
  const [broken, setBroken] = useState(!url || fake(url))
  return (
    <Picture
      src={broken || !url ? USER_AVATAR : asset(url)}
      alt=""
      onError={() => setBroken(true)}
      className="absolute top-0.5 left-4 size-10 rounded-full object-cover"
    />
  )
}

function Autocomplete({ choices, input }: { choices: NonNullable<Reply["choices"]>; input: string }) {
  const [command, ...rest] = input.split(" ")
  const options = [...rest.join(" ").matchAll(/(\w+):\s*((?:(?!\s\w+:).)*)/g)]
  return (
    <div className="grid gap-2 px-4">
      <div className="grid gap-0.5 rounded-lg border border-(--dc-border) bg-(--dc-embed) p-2 shadow-lg">
        {options.at(-1) && (
          <div className="px-2 pb-1 text-xs font-bold text-(--dc-muted) uppercase">{options.at(-1)?.[1]}</div>
        )}
        {choices.map((c, i) => (
          <div
            key={i}
            className={`truncate rounded-[4px] px-2 py-1.5 text-(--dc-header) ${i === 0 ? "bg-(--dc-chip)" : ""}`}
          >
            {c.name}
          </div>
        ))}
      </div>
      <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-lg bg-(--dc-input) px-4 py-2">
        <span className="font-medium text-(--dc-header)">{command}</span>
        {options.map(([, name, value], i) => (
          <span key={i} className="flex overflow-hidden rounded-[4px] text-sm">
            <span className="bg-(--dc-chip) px-1.5 py-0.5 text-(--dc-muted)">{name}</span>
            <span className="bg-(--dc-bg) px-1.5 py-0.5 text-(--dc-header)">{value}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

function initial(components: DiscordComponent[], out: ModalValues = {}) {
  for (const c of components) {
    if (c.custom_id) {
      if (c.type === 4) out[c.custom_id] = c.value ?? ""
      else if (c.type === 23) out[c.custom_id] = !!c.default
      else if ([3, 5, 6, 7, 8, 21, 22].includes(c.type)) out[c.custom_id] = selected(c)
      else if (c.type === 28) out[c.custom_id] = typeof c.default === "number" ? c.default : null
    }
    initial([...(c.components ?? []), ...(c.component ? [c.component] : [])], out)
  }
  return out
}

const CANCEL =
  "grid h-10 min-w-24 place-items-center rounded-lg border border-(--dc-secondary-border) bg-(--dc-secondary) px-4 text-(--dc-secondary-text)"
const SUBMIT = "grid h-10 min-w-24 place-items-center rounded-lg border border-white/8 bg-[#5865f2] px-4 text-white"

function Modal({ modal }: { modal: ModalData }) {
  const { labels } = usePreview()
  const { onSubmitModal } = use(Act)
  const [values, setValues] = useState(() => initial(modal.components))
  const [closed, setClosed] = useState(false)
  if (closed) return null
  const close = () => setClosed(true)
  const submit = () => {
    onSubmitModal?.(modal, values)
    close()
  }
  const body = modal.components.map((c, i) => <Component key={i} c={c} />)
  return (
    <div className="flex justify-center bg-black/70 px-4 py-8 last:-mb-4">
      <div className="w-full max-w-[440px] overflow-hidden rounded-xl border border-(--dc-border) bg-(--dc-bg) shadow-xl [&_.dc-box]:max-w-none">
        <div className="flex items-center gap-2 p-4">
          <BotAvatar className="size-6" />
          <span className="min-w-0 flex-1 truncate text-xl leading-6 font-semibold text-(--dc-header)">
            {modal.title}
          </span>
          {onSubmitModal ? (
            <button type="button" onClick={close} aria-label={labels.cancel} className="cursor-pointer">
              <X className="size-6 shrink-0 text-(--dc-muted)" />
            </button>
          ) : (
            <X className="size-6 shrink-0 text-(--dc-muted)" />
          )}
        </div>
        <div className="grid gap-4 px-4 pb-6">
          {onSubmitModal ? (
            <Form value={{ values, set: (id, v) => setValues((old) => ({ ...old, [id]: v })) }}>{body}</Form>
          ) : (
            body
          )}
        </div>
        <div className="flex justify-end gap-2 p-4 pt-0 text-sm font-medium">
          {onSubmitModal ? (
            <>
              <button type="button" onClick={close} className={`${CANCEL} cursor-pointer hover:brightness-110`}>
                {labels.cancel}
              </button>
              <button type="button" onClick={submit} className={`${SUBMIT} cursor-pointer hover:brightness-110`}>
                {labels.submit}
              </button>
            </>
          ) : (
            <>
              <span className={CANCEL}>{labels.cancel}</span>
              <span className={SUBMIT}>{labels.submit}</span>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Action({ author, children }: { author: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-1 pr-4 pl-[72px] text-sm text-(--dc-muted)">
      <Picture src={USER_AVATAR} alt="" className="mr-0.5 size-4 rounded-full" />
      <span className="font-medium text-(--dc-header)">{author}</span>
      {children}
    </div>
  )
}

const kind = (r: Reply) =>
  r.modal
    ? "modal"
    : r.choices
      ? "choices"
      : r.activity
        ? "activity"
        : r.webhook
          ? `webhook ${r.webhook.name} ${r.webhook.avatar}`
          : "bot"

export type MessagesProps = Handlers & { replies: Reply[]; input?: string; className?: string }

export function Messages({ replies, input, className = "", ...handlers }: MessagesProps) {
  const { world, labels } = usePreview()
  const author = world.author.displayName ?? world.author.name
  const segments: Reply[][] = []
  for (const r of replies) {
    const last = segments.at(-1)
    if (last?.[0] && kind(last[0]) === kind(r) && !["modal", "choices", "activity"].includes(kind(r))) last.push(r)
    else segments.push([r])
  }
  const first = segments[0]?.[0] ?? {}
  const action = input && /^\((.*)\)$/.exec(input)?.[1]
  const command = !action && input?.startsWith("/") ? input.split(" ")[0] : undefined
  const used = command && (
    <>
      {labels.used}
      <span className={LINK}>{command}</span>
    </>
  )
  return (
    <Act value={handlers}>
      <div
        className={`${PALETTE} grid gap-[17px] bg-(--dc-bg) py-4 [font-family:'gg_sans',var(--font-sans,ui-sans-serif,system-ui,sans-serif)] text-base leading-[1.375rem] text-(--dc-text) ${className}`}
      >
        {action ? (
          <Action author={author}>{action}</Action>
        ) : command ? (
          (first.modal || first.activity) && <Action author={author}>{used}</Action>
        ) : first.choices || input === undefined ? null : (
          <div className="relative min-h-11 pr-4 pl-[72px]">
            <Picture src={USER_AVATAR} alt="" className="absolute top-0.5 left-4 size-10 rounded-full" />
            <Header name={author} time={labels.today} />
            <Markdown text={input} />
          </div>
        )}
        {segments.map((group, i) => {
          const { modal, choices, activity, webhook } = group[0] ?? {}
          if (modal) return <Modal key={`${i} ${JSON.stringify(modal)}`} modal={modal} />
          if (choices) return <Autocomplete key={i} choices={choices} input={input ?? ""} />
          if (activity)
            return (
              <div key={i} className="flex items-center gap-1 pr-4 pl-[72px] text-sm text-(--dc-muted)">
                <Rocket className="mr-0.5 size-4" />
                {labels.launched(world.bot.name)}
              </div>
            )
          const spine = i === 0 && command && !webhook
          return (
            <div key={i} className="relative min-h-11 pr-4 pl-[72px]">
              {spine && (
                <div className="relative mb-1 flex h-[1.375rem] items-center gap-1 text-sm text-(--dc-muted) before:absolute before:top-[0.6875rem] before:right-full before:mr-1 before:h-3.5 before:w-[33px] before:rounded-tl-md before:border-t-2 before:border-l-2 before:border-(--dc-quote)">
                  <Picture src={USER_AVATAR} alt="" className="mr-0.5 size-4 rounded-full" />
                  <span className="font-medium text-(--dc-header)">{author}</span>
                  {used}
                </div>
              )}
              {webhook ? (
                <WebhookAvatar url={webhook.avatar} />
              ) : (
                <BotAvatar className={`absolute left-4 size-10 ${spine ? "top-7" : "top-0.5"}`} />
              )}
              <Header name={webhook?.name ?? world.bot.name} app={labels.app} time={labels.today} />
              {group.map((r, j) => (
                <Body key={j} reply={r} />
              ))}
            </div>
          )
        })}
      </div>
    </Act>
  )
}

export function MessagePreview({
  message: { attachments, ...message },
  ...props
}: Handlers & { message: MessagePayload; className?: string }) {
  return <Messages replies={[{ ...message, files: message.files ?? attachments }]} {...props} />
}

export function ModalPreview({
  modal,
  ...props
}: Pick<Handlers, "onSubmitModal"> & { modal: ModalData; className?: string }) {
  return <Messages replies={[{ modal }]} {...props} />
}

export function ChatPreview({ example, code }: { example: ChatExample; code: ReactNode }) {
  const { labels } = usePreview()
  const [open, setOpen] = useState(false)
  return (
    <div className="not-prose my-6 overflow-hidden rounded-lg border">
      <Messages replies={example.reply ?? [{ content: example.output }]} input={example.input} />
      <div
        className={`relative border-t [&_figure]:my-0 [&_figure]:rounded-none [&_figure]:border-0 ${open ? "" : "max-h-28 overflow-hidden"}`}
      >
        {code}
        {!open && (
          <div className="absolute inset-0 flex items-center justify-center bg-linear-to-b from-fd-card/40 to-fd-card">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="rounded-lg border bg-fd-background px-3 py-1.5 text-xs font-medium shadow-sm hover:bg-fd-accent"
            >
              {labels.viewCode}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
