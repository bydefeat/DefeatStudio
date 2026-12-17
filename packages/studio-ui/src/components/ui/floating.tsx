import { type ReactNode, type RefObject, useLayoutEffect, useRef } from "react"
import { createPortal } from "react-dom"

export type Point = { x: number; y: number }
export type Anchor = Element | Point | null | undefined
export type Side = "top" | "bottom" | "left" | "right"
export type Align = "start" | "center" | "end"

const MARGIN = 8

const rectOf = (anchor: Anchor) =>
  !anchor ? null : anchor instanceof Element ? anchor.getBoundingClientRect() : new DOMRect(anchor.x, anchor.y, 0, 0)

export function place(panel: HTMLElement, anchor: DOMRect, side: Side, align: Align, offset: number) {
  const vw = document.documentElement.clientWidth
  const vh = document.documentElement.clientHeight
  panel.style.setProperty("--available-height", `${vh}px`)
  const w = panel.offsetWidth
  const h = panel.offsetHeight
  let top: number
  let left: number
  let actual = side
  if (side === "top" || side === "bottom") {
    const below = vh - anchor.bottom - offset - MARGIN
    const above = anchor.top - offset - MARGIN
    if (side === "bottom" && h > below && above > below) actual = "top"
    if (side === "top" && h > above && below > above) actual = "bottom"
    const space = actual === "bottom" ? below : above
    const height = Math.min(h, space)
    panel.style.setProperty("--available-height", `${Math.max(space, 80)}px`)
    top = actual === "bottom" ? anchor.bottom + offset : anchor.top - offset - height
    left = align === "start" ? anchor.left : align === "end" ? anchor.right - w : anchor.left + anchor.width / 2 - w / 2
  } else {
    const right = vw - anchor.right - offset - MARGIN
    const leftSpace = anchor.left - offset - MARGIN
    if (side === "right" && w > right && leftSpace > right) actual = "left"
    if (side === "left" && w > leftSpace && right > leftSpace) actual = "right"
    left = actual === "right" ? anchor.right + offset : anchor.left - offset - w
    top = align === "start" ? anchor.top : align === "end" ? anchor.bottom - h : anchor.top + anchor.height / 2 - h / 2
    panel.style.setProperty("--available-height", `${vh - 2 * MARGIN}px`)
  }
  const height = panel.offsetHeight
  panel.style.left = `${Math.round(Math.min(Math.max(left, MARGIN), Math.max(MARGIN, vw - w - MARGIN)))}px`
  panel.style.top = `${Math.round(Math.min(Math.max(top, MARGIN), Math.max(MARGIN, vh - height - MARGIN)))}px`
  panel.dataset.side = actual
}

export function useFloating(
  open: boolean,
  panel: RefObject<HTMLElement | null>,
  anchor: () => Anchor,
  { side = "bottom", align = "start", offset = 4, matchWidth = false }: FloatingOptions = {},
) {
  const getAnchor = useRef(anchor)
  getAnchor.current = anchor
  useLayoutEffect(() => {
    const el = panel.current
    if (!open || !el) return
    let frame = 0
    const update = () => {
      const target = getAnchor.current()
      const rect = rectOf(target)
      if (!rect) return
      if (matchWidth) el.style.minWidth = `${Math.round(rect.width)}px`
      place(el, rect, side, align, offset)
    }
    update()
    const schedule = (e?: Event) => {
      if (e?.target instanceof Node && el.contains(e.target)) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    const observer = new ResizeObserver(() => schedule())
    observer.observe(el)
    const target = getAnchor.current()
    if (target instanceof Element) observer.observe(target)
    addEventListener("scroll", schedule, true)
    addEventListener("resize", schedule)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      removeEventListener("scroll", schedule, true)
      removeEventListener("resize", schedule)
    }
  }, [open, panel, side, align, offset, matchWidth])
}

export type FloatingOptions = { side?: Side; align?: Align; offset?: number; matchWidth?: boolean }

type Layer = {
  panel: HTMLElement | null
  anchor?: () => Anchor
  close: () => void
  modal?: boolean
}

const stack: Layer[] = []
let installed = false

const inside = (layer: Layer, target: Node) => {
  if (layer.panel?.contains(target)) return true
  const anchor = layer.anchor?.()
  return anchor instanceof Element && anchor.contains(target)
}

function install() {
  if (installed) return
  installed = true
  document.addEventListener(
    "pointerdown",
    (e) => {
      const target = e.target
      if (!(target instanceof Node) || (target instanceof Element && target.closest("[data-layer-ignore]"))) return
      for (let i = stack.length - 1; i >= 0; i--) {
        const layer = stack[i]
        if (!layer || inside(layer, target)) return
        if (layer.modal) {
          if (target instanceof Element && target.closest("[data-backdrop]")) layer.close()
          return
        }
        layer.close()
      }
    },
    true,
  )
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || e.isComposing || !stack.length) return
      e.preventDefault()
      e.stopImmediatePropagation()
      stack[stack.length - 1]?.close()
    },
    true,
  )
}

export const hasLayers = () => stack.length > 0

export function useLayer(
  open: boolean,
  panel: RefObject<HTMLElement | null>,
  close: () => void,
  options: { anchor?: () => Anchor; modal?: boolean; restore?: boolean } = {},
) {
  const latest = useRef({ close, options })
  latest.current = { close, options }
  useLayoutEffect(() => {
    if (!open) return
    install()
    const el = panel.current
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const layer: Layer = {
      panel: el,
      anchor: () => latest.current.options.anchor?.(),
      close: () => latest.current.close(),
      modal: latest.current.options.modal,
    }
    stack.push(layer)
    return () => {
      stack.splice(stack.indexOf(layer), 1)
      if (latest.current.options.restore === false) return
      const active = document.activeElement
      if (previous?.isConnected && (!active || active === document.body || el?.contains(active)))
        previous.focus({ preventScroll: true })
    }
  }, [open, panel])
}

export function Portal({ children }: { children: ReactNode }) {
  return createPortal(children, document.body)
}
