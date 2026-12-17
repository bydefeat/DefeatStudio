import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { cx, ring, roveKey } from "./utils"

export type RadioOption<T> = {
  value: T
  label: ReactNode
  description?: ReactNode
  icon?: LucideIcon
  tip?: string
  title?: string
  disabled?: boolean
}

export function RadioGroup<T extends string | number>({
  value,
  options,
  onChange,
  label,
  orientation = "vertical",
  className,
}: {
  value: T | undefined
  options: RadioOption<T>[]
  onChange: (value: T) => void
  label: string
  orientation?: "horizontal" | "vertical"
  className?: string
}) {
  const values = options.map((o) => o.value)
  const focusable = values.includes(value as T) ? value : options.find((o) => !o.disabled)?.value
  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-orientation={orientation}
      onKeyDown={(e) =>
        roveKey(e, values, (v) => !!options.find((o) => o.value === v)?.disabled, value as T, onChange, "both")
      }
      className={cx("flex gap-x-4 gap-y-2", orientation === "vertical" ? "flex-col" : "flex-wrap", className)}
    >
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            data-rove
            aria-checked={on}
            tabIndex={o.value === focusable ? 0 : -1}
            disabled={o.disabled}
            data-tip={o.tip ?? o.title}
            onClick={() => onChange(o.value)}
            className={cx(
              "group inline-flex items-start gap-2 rounded-md text-left text-[12.5px] select-none disabled:opacity-50",
              ring,
            )}
          >
            <span
              aria-hidden
              className={cx(
                "mt-px grid size-3.5 shrink-0 place-items-center rounded-full border transition-colors duration-100",
                on ? "border-brand bg-brand" : "border-foreground/25 bg-panel group-hover:border-foreground/40",
              )}
            >
              <span
                className={cx("size-1.5 rounded-full bg-white transition-transform", on ? "scale-100" : "scale-0")}
              />
            </span>
            <span className="grid min-w-0 gap-0.5 leading-4">
              {o.label}
              {o.description && <span className="text-[11.5px] text-muted-foreground">{o.description}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T
  options: RadioOption<T>[]
  onChange: (value: T) => void
  label: string
  className?: string
}) {
  const values = options.map((o) => o.value)
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={(e) =>
        roveKey(e, values, (v) => !!options.find((o) => o.value === v)?.disabled, value, onChange, "horizontal")
      }
      className={cx("inline-flex min-w-0 shrink-0 rounded-md bg-accent p-0.5", className)}
    >
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            data-rove
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            disabled={o.disabled}
            data-tip={o.tip ?? o.title}
            onClick={() => onChange(o.value)}
            className={cx(
              "inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-[5px] px-2 text-[12px] font-medium whitespace-nowrap transition-colors select-none disabled:opacity-40",
              ring,
              on ? "bg-panel text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.icon && <o.icon className="size-3.5" />}
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
