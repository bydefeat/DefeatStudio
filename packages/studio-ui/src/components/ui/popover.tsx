import { type ReactNode, type RefObject, useRef } from "react"
import { type Align, Portal, type Side, useFloating, useLayer } from "./floating"
import { cx, surface } from "./utils"

export function Popover({
  open,
  onClose,
  anchor,
  side = "bottom",
  align,
  offset = 4,
  matchWidth,
  className,
  children,
  label,
  role = "dialog",
}: {
  open: boolean
  onClose: () => void
  anchor?: RefObject<Element | null>
  side?: Side
  align?: Align
  offset?: number
  matchWidth?: boolean
  className?: string
  children: ReactNode
  label?: string
  role?: "dialog" | "menu" | "listbox" | "none"
}) {
  const marker = useRef<HTMLSpanElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const target = () => anchor?.current ?? marker.current?.parentElement ?? null
  useLayer(open, panel, onClose, { anchor: target })
  useFloating(open, panel, target, {
    side,
    align: align ?? (className && /\bright-0\b/.test(className) ? "end" : "start"),
    offset,
    matchWidth,
  })
  return (
    <>
      {!anchor && <span ref={marker} hidden />}
      {open && (
        <Portal>
          <div
            ref={panel}
            {...(role === "none" ? {} : { role, "aria-label": label })}
            className={cx(
              "ui-pop fixed top-0 left-0 z-50 flex flex-col overflow-hidden",
              !className?.includes("max-h-") && "max-h-(--available-height)",
              surface,
              className,
            )}
          >
            {children}
          </div>
        </Portal>
      )}
    </>
  )
}
