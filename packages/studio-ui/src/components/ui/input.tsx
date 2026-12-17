import type { ComponentProps } from "react"
import { cx, field } from "./utils"

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cx(field, "h-7", className)} {...props} />
}
