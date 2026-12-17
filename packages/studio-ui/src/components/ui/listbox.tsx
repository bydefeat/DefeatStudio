import { Check, type LucideIcon } from "lucide-react"
import { Fragment, type KeyboardEvent, type ReactNode, useEffect, useRef } from "react"
import { cx } from "./utils"

export type SelectOption<T> = {
  value: T
  label: ReactNode
  text?: string
  description?: ReactNode
  hint?: ReactNode
  icon?: LucideIcon
  swatch?: string
  disabled?: boolean
  group?: string
}

export const optionText = <T,>(o: SelectOption<T>) =>
  o.text ?? (typeof o.label === "string" || typeof o.label === "number" ? String(o.label) : String(o.value))

export const optionId = (base: string, index: number) => `${base}-o${index}`

export function move<T>(options: SelectOption<T>[], from: number, key: string) {
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0)
  if (!enabled.length) return -1
  const at = enabled.indexOf(from)
  if (key === "ArrowDown") return enabled[Math.min(at + 1, enabled.length - 1)] ?? -1
  if (key === "ArrowUp") return enabled[at < 0 ? enabled.length - 1 : Math.max(at - 1, 0)] ?? -1
  if (key === "Home") return enabled[0] ?? -1
  if (key === "End") return enabled[enabled.length - 1] ?? -1
  if (key === "PageDown") return enabled[Math.min(Math.max(at, 0) + 8, enabled.length - 1)] ?? -1
  if (key === "PageUp") return enabled[Math.max(Math.max(at, 0) - 8, 0)] ?? -1
  return from
}

export function Listbox<T>({
  id,
  options,
  active,
  onActive,
  selected,
  onPick,
  multiple,
  empty = "No matches",
  label,
  onKeyDown,
}: {
  id: string
  options: SelectOption<T>[]
  active: number
  onActive: (index: number) => void
  selected: (value: T) => boolean
  onPick: (option: SelectOption<T>) => void
  multiple?: boolean
  empty?: ReactNode
  label?: string
  onKeyDown?: (e: KeyboardEvent) => void
}) {
  const root = useRef<HTMLDivElement>(null)
  const focusable = !!onKeyDown
  useEffect(() => {
    if (focusable) root.current?.focus({ preventScroll: true })
  }, [focusable])
  useEffect(() => {
    if (active < 0) return
    root.current?.querySelector(`#${CSS.escape(optionId(id, active))}`)?.scrollIntoView({ block: "nearest" })
  }, [active, id])
  return (
    <div
      ref={root}
      id={id}
      role="listbox"
      aria-label={label}
      aria-multiselectable={multiple || undefined}
      tabIndex={focusable ? -1 : undefined}
      aria-activedescendant={focusable && active >= 0 ? optionId(id, active) : undefined}
      onKeyDown={onKeyDown}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 outline-none"
    >
      {options.length === 0 && <div className="px-2 py-3 text-center text-[12px] text-muted-foreground">{empty}</div>}
      {options.map((o, i) => {
        const on = selected(o.value)
        const heading = o.group && o.group !== options[i - 1]?.group ? o.group : undefined
        return (
          <Fragment key={String(o.value)}>
            {heading && (
              <div role="presentation" className="px-2 pt-2 pb-1 text-[11px] font-medium text-muted-foreground">
                {heading}
              </div>
            )}
            <div
              id={optionId(id, i)}
              role="option"
              tabIndex={-1}
              aria-selected={on}
              aria-disabled={o.disabled || undefined}
              onPointerMove={() => i !== active && !o.disabled && onActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => !o.disabled && onPick(o)}
              className={cx(
                "flex min-h-7 cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-[12.5px] select-none",
                i === active && "bg-accent",
                o.disabled && "cursor-default opacity-40",
              )}
            >
              {multiple ? (
                <span
                  aria-hidden
                  className={cx(
                    "grid size-3.5 shrink-0 place-items-center rounded-[4px] border",
                    on ? "border-brand bg-brand text-white" : "border-foreground/25",
                  )}
                >
                  {on && <Check className="size-2.5" strokeWidth={3.5} />}
                </span>
              ) : null}
              {o.swatch && (
                <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ backgroundColor: o.swatch }} />
              )}
              {o.icon && <o.icon className="size-3.5 shrink-0 text-muted-foreground" />}
              <span className="grid min-w-0 flex-1 leading-4">
                <span className="truncate">{o.label}</span>
                {o.description && <span className="truncate text-[11.5px] text-muted-foreground">{o.description}</span>}
              </span>
              {o.hint && <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{o.hint}</span>}
              {!multiple && <Check className={cx("size-3.5 shrink-0 text-brand", !on && "invisible")} />}
            </div>
          </Fragment>
        )
      })}
    </div>
  )
}
