import { cloneElement, type ReactElement, useEffect, useLayoutEffect, useRef, useState } from "react"
import { hasLayers, place } from "./floating"

export function Tooltip({
  content,
  shortcut,
  children,
}: {
  content: string
  shortcut?: string
  children: ReactElement<Record<string, unknown>>
}) {
  return cloneElement(children, { "data-tip": content, "data-tip-kbd": shortcut })
}

type Tip = { el: HTMLElement; text: string; kbd?: string }

export function TooltipHost() {
  const [tip, setTip] = useState<Tip | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let timer = 0
    let current: HTMLElement | null = null
    let hidden = 0
    const hide = () => {
      clearTimeout(timer)
      if (current) hidden = Date.now()
      current = null
      setTip(null)
    }
    const show = (el: HTMLElement, delay: number) => {
      clearTimeout(timer)
      current = el
      const run = () => {
        const text = el.dataset.tip
        if (!text || !el.isConnected || (el.closest("[aria-expanded='true']") && hasLayers())) return
        setTip({ el, text, kbd: el.dataset.tipKbd })
      }
      if (delay) timer = window.setTimeout(run, delay)
      else run()
    }
    const over = (e: PointerEvent) => {
      if (e.pointerType === "touch") return
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip]") : null
      if (el === current) return
      if (!el) return hide()
      const warm = Date.now() - hidden < 400 || current !== null
      hide()
      show(el, warm ? 0 : 500)
    }
    const focus = (e: FocusEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null
      if (el?.dataset.tip && el.matches(":focus-visible")) show(el, 300)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" || current) hide()
    }
    document.addEventListener("pointerover", over)
    document.addEventListener("pointerdown", hide, true)
    document.addEventListener("focusin", focus)
    document.addEventListener("focusout", hide)
    document.addEventListener("keydown", key, true)
    addEventListener("scroll", hide, true)
    addEventListener("blur", hide)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("pointerover", over)
      document.removeEventListener("pointerdown", hide, true)
      document.removeEventListener("focusin", focus)
      document.removeEventListener("focusout", hide)
      document.removeEventListener("keydown", key, true)
      removeEventListener("scroll", hide, true)
      removeEventListener("blur", hide)
    }
  }, [])
  useLayoutEffect(() => {
    if (tip && panel.current) place(panel.current, tip.el.getBoundingClientRect(), "top", "center", 6)
  }, [tip])
  if (!tip) return null
  return (
    <div
      ref={panel}
      role="tooltip"
      className="ui-tip pointer-events-none fixed top-0 left-0 z-[70] flex max-w-72 items-center gap-1.5 rounded-md bg-foreground px-2 py-1 text-[11.5px] leading-4 font-medium text-background shadow-md"
    >
      <span className="break-words">{tip.text}</span>
      {tip.kbd && <span className="text-background/60 tabular-nums">{tip.kbd}</span>}
    </div>
  )
}
