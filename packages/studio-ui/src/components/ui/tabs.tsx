import type { LucideIcon } from "lucide-react"
import type { ReactNode } from "react"
import { cx, roveKey } from "./utils"

export type TabItem<T> = { value: T; label: ReactNode; icon?: LucideIcon; badge?: ReactNode; disabled?: boolean }

export function Tabs<T extends string>({
  value,
  items,
  onChange,
  label,
  idBase,
  className,
}: {
  value: T
  items: TabItem<T>[]
  onChange: (value: T) => void
  label: string
  idBase?: string
  className?: string
}) {
  const values = items.map((i) => i.value)
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={(e) =>
        roveKey(e, values, (v) => !!items.find((i) => i.value === v)?.disabled, value, onChange, "horizontal")
      }
      className={cx("flex min-w-0 items-stretch gap-1", className)}
    >
      {items.map((t) => {
        const on = t.value === value
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            data-rove
            id={idBase ? `${idBase}-tab-${t.value}` : undefined}
            aria-controls={idBase ? `${idBase}-panel-${t.value}` : undefined}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            disabled={t.disabled}
            onClick={() => onChange(t.value)}
            className={cx(
              "relative inline-flex items-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium whitespace-nowrap transition-colors outline-none select-none focus-visible:bg-accent disabled:opacity-40",
              on ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.icon && <t.icon className="size-3.5" />}
            {t.label}
            {t.badge}
            <span
              aria-hidden
              className={cx(
                "absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-brand transition-opacity",
                on ? "opacity-100" : "opacity-0",
              )}
            />
          </button>
        )
      })}
    </div>
  )
}
