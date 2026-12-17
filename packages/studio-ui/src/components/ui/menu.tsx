import { Check, type LucideIcon } from "lucide-react"
import {
  cloneElement,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import type { Align, Side } from "./floating"
import { Popover } from "./popover"
import { cx, matchText, typeahead } from "./utils"

export type MenuItem =
  | {
      type?: "item"
      key?: string
      label: ReactNode
      text?: string
      icon?: LucideIcon
      hint?: ReactNode
      danger?: boolean
      disabled?: boolean
      checked?: boolean
      onSelect?: () => void
    }
  | { type: "separator"; key?: string }
  | { type: "label"; key?: string; label: ReactNode }

type Action = Extract<MenuItem, { label: ReactNode; type?: "item" }>

const isAction = (item: MenuItem): item is Action => item.type === undefined || item.type === "item"
const textOf = (item: Action) => item.text ?? (typeof item.label === "string" ? item.label : (item.key ?? ""))

export function Menu({
  items,
  onPick,
  onClose,
  label,
  focus = "menu",
  className,
}: {
  items: MenuItem[]
  onPick?: (key: string) => void
  onClose?: () => void
  label?: string
  focus?: "menu" | "first" | "none"
  className?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const find = useMemo(typeahead, [])
  const keyed = useMemo(
    () =>
      items.map((item, i) => ({
        item,
        id: item.key ?? (isAction(item) ? `${textOf(item)}:${i}` : `${item.type}:${i}`),
      })),
    [items],
  )
  useEffect(() => {
    if (focus === "none") return
    const el = root.current
    if (!el) return
    const first = el.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')
    ;(focus === "first" && first ? first : el).focus({ preventScroll: true })
  }, [focus])
  const buttons = () => [...(root.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])]
  const keyDown = (e: KeyboardEvent) => {
    const list = buttons()
    const at = list.indexOf(document.activeElement as HTMLElement)
    const go = (i: number) => {
      e.preventDefault()
      list[(i + list.length) % list.length]?.focus()
    }
    if (e.key === "ArrowDown") go(at + 1)
    else if (e.key === "ArrowUp") go(at < 0 ? list.length - 1 : at - 1)
    else if (e.key === "Home" || e.key === "PageUp") go(0)
    else if (e.key === "End" || e.key === "PageDown") go(list.length - 1)
    else if (e.key === "Tab") {
      e.preventDefault()
      onClose?.()
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") {
      const texts = list.map((b) => b.dataset.text ?? b.textContent ?? "")
      const match = matchText(texts, find(e.key), at)
      if (match >= 0) go(match)
    }
  }
  const pick = (item: Action) => {
    onClose?.()
    item.onSelect?.()
    if (item.key) onPick?.(item.key)
  }
  return (
    <div
      ref={root}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={keyDown}
      className={cx("grid min-h-0 min-w-44 overflow-y-auto p-1 outline-none", className)}
    >
      {keyed.map(({ item, id }) =>
        item.type === "separator" ? (
          <hr key={id} className="-mx-1 my-1 h-px border-0 bg-border" />
        ) : item.type === "label" ? (
          <div key={id} className="px-2 pt-1.5 pb-1 text-[11px] font-medium text-muted-foreground">
            {item.label}
          </div>
        ) : (
          <button
            key={id}
            type="button"
            {...(item.checked === undefined
              ? { role: "menuitem" }
              : { role: "menuitemcheckbox", "aria-checked": item.checked })}
            tabIndex={-1}
            disabled={item.disabled}
            data-text={textOf(item)}
            onClick={() => pick(item)}
            onPointerMove={(e: MouseEvent<HTMLButtonElement>) => {
              if (document.activeElement !== e.currentTarget) e.currentTarget.focus({ preventScroll: true })
            }}
            onPointerLeave={(e) => {
              if (document.activeElement === e.currentTarget) root.current?.focus({ preventScroll: true })
            }}
            className={cx(
              "flex h-7 shrink-0 items-center gap-2 rounded-md px-2 text-left text-[12.5px] outline-none select-none focus:bg-accent disabled:opacity-40",
              item.danger ? "text-danger focus:bg-danger/10" : "text-foreground",
            )}
          >
            {item.checked !== undefined ? (
              <Check className={cx("size-3.5", !item.checked && "invisible")} />
            ) : (
              item.icon && <item.icon className={cx("size-3.5", item.danger ? "" : "text-muted-foreground")} />
            )}
            <span className="flex-1 truncate">{item.label}</span>
            {item.hint && <span className="pl-4 text-[11px] text-muted-foreground tabular-nums">{item.hint}</span>}
          </button>
        ),
      )}
    </div>
  )
}

type TriggerProps = {
  ref?: unknown
  onClick?: (e: MouseEvent<HTMLElement>) => void
  onKeyDown?: (e: KeyboardEvent<HTMLElement>) => void
}

export function DropdownMenu({
  items,
  onPick,
  children,
  side = "bottom",
  align = "start",
  label,
  className,
}: {
  items: MenuItem[] | (() => MenuItem[])
  onPick?: (key: string) => void
  children: ReactElement<TriggerProps>
  side?: Side
  align?: Align
  label?: string
  className?: string
}) {
  const [open, setOpen] = useState<false | "menu" | "first">(false)
  const anchor = useRef<HTMLElement>(null)
  const trigger = cloneElement(children, {
    ref: anchor,
    "aria-haspopup": "menu",
    "aria-expanded": !!open,
    onClick: (e: MouseEvent<HTMLElement>) => {
      children.props.onClick?.(e)
      setOpen((o) => (o ? false : e.detail === 0 ? "first" : "menu"))
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      children.props.onKeyDown?.(e)
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault()
        setOpen("first")
      }
    },
  } as TriggerProps)
  return (
    <>
      {trigger}
      <Popover open={!!open} onClose={() => setOpen(false)} anchor={anchor} side={side} align={align} role="none">
        {open && (
          <Menu
            items={typeof items === "function" ? items() : items}
            onPick={onPick}
            onClose={() => setOpen(false)}
            label={label}
            focus={open}
            className={className}
          />
        )}
      </Popover>
    </>
  )
}
