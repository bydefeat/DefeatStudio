import type { LucideIcon } from "lucide-react"
import type { ComponentProps } from "react"
import { cx, ring } from "./utils"

export function IconButton({
  icon: Icon,
  label,
  shortcut,
  active,
  className,
  ...props
}: ComponentProps<"button"> & { icon: LucideIcon; label: string; shortcut?: string; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tip={label}
      data-tip-kbd={shortcut}
      aria-pressed={active}
      className={cx(
        "grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-30",
        ring,
        active && "bg-accent text-foreground",
        className,
      )}
      {...props}
    >
      <Icon className="size-3.5" />
    </button>
  )
}
