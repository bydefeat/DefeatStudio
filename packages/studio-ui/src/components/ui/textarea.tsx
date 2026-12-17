import type { ComponentProps } from "react"
import { cx, field } from "./utils"

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cx(field, "field-sizing-content min-h-14 resize-none py-1.5", className)} {...props} />
}
