import type { ReactNode } from "react"
import { cx, ring } from "./utils"

export function Switch({
  checked,
  onChange,
  label,
  disabled,
  id,
  className,
  "aria-label": ariaLabel,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: ReactNode
  disabled?: boolean
  id?: string
  className?: string
  "aria-label"?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "group inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-md text-[12.5px] select-none disabled:cursor-default disabled:opacity-50",
        ring,
        className,
      )}
    >
      <span
        aria-hidden
        className={cx(
          "relative h-4 w-7 shrink-0 rounded-full transition-colors duration-150",
          checked ? "bg-brand" : "bg-foreground/15 group-hover:bg-foreground/22",
        )}
      >
        <span
          className={cx(
            "absolute top-0.5 left-0.5 size-3 rounded-full bg-white shadow-sm transition-transform duration-150",
            checked && "translate-x-3",
          )}
        />
      </span>
      {label}
    </button>
  )
}
