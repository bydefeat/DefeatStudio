import type { LucideIcon } from "lucide-react"
import type { ComponentProps } from "react"
import { cx, ring } from "./utils"

const VARIANTS = {
  default: "border bg-panel hover:bg-accent",
  primary: "bg-primary text-primary-foreground hover:opacity-90",
  brand: "bg-brand text-white hover:brightness-110",
  ghost: "hover:bg-accent",
  danger: "bg-danger text-white hover:brightness-110",
}

export type ButtonProps = ComponentProps<"button"> & {
  variant?: keyof typeof VARIANTS
  icon?: LucideIcon
  tip?: string
  shortcut?: string
}

export function Button({ variant = "default", icon: Icon, tip, shortcut, className, children, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      data-tip={tip}
      data-tip-kbd={shortcut}
      className={cx(
        "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium whitespace-nowrap transition-[background-color,opacity,filter] select-none disabled:pointer-events-none disabled:opacity-40",
        ring,
        VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {Icon && <Icon className="size-3.5 shrink-0" />}
      {children}
    </button>
  )
}
