import { type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { clamp, cx } from "./utils"

export function SplitPane({
  children,
  defaultSize = 50,
  min = 240,
  max,
  stackBelow = 0,
  storageKey,
  label = "Resize panels",
  className,
  secondClassName,
}: {
  children: [ReactNode, ReactNode]
  defaultSize?: number
  min?: number
  max?: number
  stackBelow?: number
  storageKey?: string
  label?: string
  className?: string
  secondClassName?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(() => {
    let saved = Number.NaN
    try {
      if (storageKey) saved = Number(localStorage.getItem(storageKey))
    } catch {}
    return Number.isFinite(saved) && saved > 0 ? saved : defaultSize
  })
  const [stacked, setStacked] = useState(false)
  useLayoutEffect(() => {
    const el = root.current
    if (!el || !stackBelow) return
    const check = () => setStacked(el.clientWidth < stackBelow)
    check()
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [stackBelow])
  const bounds = () => {
    const total = (stacked ? root.current?.clientHeight : root.current?.clientWidth) || 1
    return [(min / total) * 100, max ? (max / total) * 100 : 100 - (min / total) * 100] as const
  }
  const commit = (next: number) => {
    const [lo, hi] = bounds()
    const value = clamp(next, lo, Math.max(lo, hi))
    root.current?.style.setProperty("--split", `${value}%`)
    return value
  }
  const save = (value: number) => {
    setSize(value)
    try {
      if (storageKey) localStorage.setItem(storageKey, String(Math.round(value * 10) / 10))
    } catch {}
  }
  return (
    <div
      ref={root}
      style={{ "--split": `${size}%` } as React.CSSProperties}
      className={cx("flex min-h-0 min-w-0 flex-1", stacked ? "flex-col" : "flex-row", className)}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children[0]}</div>
      <div
        role="separator"
        tabIndex={0}
        aria-label={label}
        aria-orientation={stacked ? "horizontal" : "vertical"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(size)}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          const el = e.currentTarget
          el.setPointerCapture(e.pointerId)
          const rect = root.current?.getBoundingClientRect()
          if (!rect) return
          let value = size
          const move = (ev: PointerEvent) => {
            value = commit(
              stacked
                ? ((rect.bottom - ev.clientY) / rect.height) * 100
                : ((rect.right - ev.clientX) / rect.width) * 100,
            )
          }
          const up = () => {
            el.removeEventListener("pointermove", move)
            el.removeEventListener("pointerup", up)
            el.removeEventListener("pointercancel", up)
            save(value)
          }
          el.addEventListener("pointermove", move)
          el.addEventListener("pointerup", up)
          el.addEventListener("pointercancel", up)
        }}
        onDoubleClick={() => save(commit(defaultSize))}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 10 : 2
          const by = { ArrowLeft: step, ArrowUp: step, ArrowRight: -step, ArrowDown: -step }[e.key]
          if (by === undefined) return
          e.preventDefault()
          save(commit(size + by))
        }}
        className={cx(
          "group relative z-10 shrink-0 bg-border outline-none focus-visible:bg-brand",
          stacked ? "h-px w-full cursor-row-resize" : "h-full w-px cursor-col-resize",
        )}
      >
        <span
          className={cx(
            "absolute transition-colors group-hover:bg-brand/40 group-active:bg-brand/60",
            stacked ? "inset-x-0 -top-1 -bottom-1" : "inset-y-0 -right-1 -left-1",
          )}
        />
      </div>
      <div
        className={cx(
          "flex min-h-0 min-w-0 shrink-0 flex-col",
          stacked ? "h-(--split)" : "w-(--split)",
          secondClassName,
        )}
      >
        {children[1]}
      </div>
    </div>
  )
}
