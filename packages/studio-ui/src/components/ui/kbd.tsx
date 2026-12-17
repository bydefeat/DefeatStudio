import type { ReactNode } from "react"
import { cx } from "./utils"

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cx(
        "rounded border bg-background px-1 font-sans text-[10.5px] font-medium text-muted-foreground tabular-nums",
        className,
      )}
    >
      {children}
    </kbd>
  )
}
