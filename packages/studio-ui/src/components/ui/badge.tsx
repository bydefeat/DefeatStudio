import type { ReactNode } from "react"
import { cx } from "./utils"

const TONES = {
  neutral: "bg-accent text-muted-foreground",
  brand: "bg-brand/12 text-brand",
  ok: "bg-ok/12 text-ok",
  danger: "bg-danger/12 text-danger",
  solid: "bg-brand text-white",
}

export function Badge({
  tone = "neutral",
  className,
  children,
}: {
  tone?: keyof typeof TONES
  className?: string
  children: ReactNode
}) {
  return (
    <span
      className={cx(
        "inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center gap-1 rounded-full px-1.5 text-[10.5px] font-semibold tabular-nums",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}
