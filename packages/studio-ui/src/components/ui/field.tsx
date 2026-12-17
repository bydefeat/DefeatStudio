import type { ReactNode } from "react"
import { cx } from "./utils"

export function Field({
  label,
  id,
  count,
  errors,
  hint,
  className,
  children,
  path,
}: {
  label: ReactNode
  id?: string
  count?: [number, number]
  errors?: string[]
  hint?: ReactNode
  className?: string
  children: ReactNode
  path?: string
}) {
  const over = count && count[0] > count[1]
  const near = count && count[0] >= count[1] * 0.8
  return (
    <div className={cx("grid min-w-0 content-start gap-1", className)} data-path={path}>
      <div className="flex min-h-4 items-baseline justify-between gap-2">
        <label htmlFor={id} className="truncate text-[11.5px] font-medium text-muted-foreground">
          {label}
        </label>
        {count && near && (
          <span className={cx("text-[11px] tabular-nums", over ? "font-medium text-danger" : "text-muted-foreground")}>
            {count[0]}/{count[1]}
          </span>
        )}
      </div>
      {children}
      {errors?.map((e) => (
        <p key={e} className="text-[11.5px] leading-4 text-danger">
          {e}
        </p>
      ))}
      {hint && !errors?.length && <p className="text-[11.5px] leading-4 text-muted-foreground">{hint}</p>}
    </div>
  )
}
