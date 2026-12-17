import { ChevronDown, ChevronUp } from "lucide-react"
import { type ComponentProps, useState } from "react"
import { clamp, cx, field } from "./utils"

export function NumberInput({
  value,
  onChange,
  min = Number.MIN_SAFE_INTEGER,
  max = Number.MAX_SAFE_INTEGER,
  step = 1,
  integer = true,
  className,
  ...props
}: Omit<ComponentProps<"input">, "value" | "onChange" | "min" | "max" | "step" | "type"> & {
  value: number | undefined
  onChange: (value: number | undefined) => void
  min?: number
  max?: number
  step?: number
  integer?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? (value === undefined ? "" : String(value))
  const pattern = integer ? /^-?\d*$/ : /^-?\d*\.?\d*$/
  const nudge = (by: number) => {
    setDraft(null)
    const base = value ?? (min > Number.MIN_SAFE_INTEGER ? min : 0)
    onChange(clamp(value === undefined ? base : base + by, min, max))
  }
  return (
    <div className={cx("group/number relative min-w-0", className)}>
      <input
        {...props}
        type="text"
        inputMode={integer ? "numeric" : "decimal"}
        autoComplete="off"
        value={text}
        onChange={(e) => {
          const next = e.target.value.trim()
          if (!pattern.test(next)) return
          setDraft(next)
          if (next === "") onChange(undefined)
          else if (next !== "-" && next !== "." && Number.isFinite(Number(next))) onChange(Number(next))
        }}
        onBlur={(e) => {
          setDraft(null)
          if (value !== undefined && (value < min || value > max)) onChange(clamp(value, min, max))
          props.onBlur?.(e)
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault()
            nudge((e.key === "ArrowUp" ? step : -step) * (e.shiftKey ? 10 : 1))
          }
          props.onKeyDown?.(e)
        }}
        className={cx(field, "h-7 pr-6 tabular-nums")}
      />
      <div className="absolute inset-y-px right-px flex w-5 flex-col overflow-hidden rounded-r-[5px] opacity-0 transition-opacity group-focus-within/number:opacity-100 group-hover/number:opacity-100">
        {(
          [
            [ChevronUp, "Increase", step],
            [ChevronDown, "Decrease", -step],
          ] as const
        ).map(([Icon, label, by]) => (
          <button
            key={label}
            type="button"
            tabIndex={-1}
            aria-label={label}
            disabled={props.disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => nudge(by)}
            className="grid flex-1 place-items-center text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Icon className="size-3" />
          </button>
        ))}
      </div>
    </div>
  )
}
