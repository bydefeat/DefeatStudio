import { Check, Minus } from "lucide-react"
import type { ReactNode } from "react"
import { cx, ring } from "./utils"

export function Checkbox({
  checked,
  onChange,
  label,
  description,
  indeterminate,
  disabled,
  id,
  className,
  "aria-label": ariaLabel,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: ReactNode
  description?: ReactNode
  indeterminate?: boolean
  disabled?: boolean
  id?: string
  className?: string
  "aria-label"?: string
}) {
  const on = checked || indeterminate
  return (
    <button
      type="button"
      role="checkbox"
      id={id}
      aria-checked={indeterminate ? "mixed" : checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "group inline-flex shrink-0 cursor-pointer items-start gap-2 rounded-md text-left text-[12.5px] select-none disabled:cursor-default disabled:opacity-50",
        ring,
        className,
      )}
    >
      <span
        aria-hidden
        className={cx(
          "mt-px grid size-3.5 shrink-0 place-items-center rounded-[4px] border transition-colors duration-100",
          on ? "border-brand bg-brand text-white" : "border-foreground/25 bg-panel group-hover:border-foreground/40",
        )}
      >
        {indeterminate ? (
          <Minus className="size-2.5" strokeWidth={3.5} />
        ) : (
          checked && <Check className="size-2.5" strokeWidth={3.5} />
        )}
      </span>
      {(label || description) && (
        <span className="grid min-w-0 gap-0.5 leading-4">
          {label}
          {description && <span className="text-[11.5px] text-muted-foreground">{description}</span>}
        </span>
      )}
    </button>
  )
}
