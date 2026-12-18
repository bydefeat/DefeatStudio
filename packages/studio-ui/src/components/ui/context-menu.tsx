import { ClipboardPaste, Copy, Scissors, TextSelect } from "lucide-react"
import { type MouseEvent, useCallback, useRef, useSyncExternalStore } from "react"
import { type Anchor, Portal, useFloating, useLayer } from "./floating"
import { Menu, type MenuItem } from "./menu"
import { overlays } from "./store"
import { cx, isEditable, surface } from "./utils"

type Source = MenuItem[] | ((e: MouseEvent) => MenuItem[])

const pointOf = (e: { clientX: number; clientY: number; target: EventTarget | null }): Anchor =>
  e.clientX === 0 && e.clientY === 0 && e.target instanceof Element ? e.target : { x: e.clientX, y: e.clientY }

export const openContextMenu = (items: MenuItem[], at: Anchor, label?: string) => {
  if (items.length) overlays.set({ menu: { id: overlays.id(), items, at, label } })
}

export const closeContextMenu = () => overlays.set({ menu: null })

export function useContextMenu(items: Source, label?: string) {
  const latest = useRef({ items, label })
  latest.current = { items, label }
  return useCallback((e: MouseEvent) => {
    if (isEditable(e.target)) return
    const source = latest.current.items
    const list = typeof source === "function" ? source(e) : source
    if (!list.length) return
    e.preventDefault()
    e.stopPropagation()
    openContextMenu(list, pointOf(e), latest.current.label)
  }, [])
}

export function editMenu(el: HTMLElement): MenuItem[] {
  const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el : null
  const range = field ? [field.selectionStart ?? 0, field.selectionEnd ?? 0] : null
  const selection = getSelection()
  const saved = !field && selection?.rangeCount ? selection.getRangeAt(0).cloneRange() : null
  const selected = field ? !!range && range[0] !== range[1] : !!saved && !saved.collapsed
  const readOnly = field ? field.readOnly || field.disabled : el.closest('[contenteditable="false"]') !== null
  const restore = () => {
    el.focus({ preventScroll: true })
    if (field && range) field.setSelectionRange(range[0] ?? 0, range[1] ?? 0)
    else if (saved) {
      selection?.removeAllRanges()
      selection?.addRange(saved)
    }
  }
  const run = (command: string) => () => {
    restore()
    document.execCommand(command)
  }
  return [
    { key: "cut", label: "Cut", icon: Scissors, hint: "Ctrl+X", disabled: !selected || readOnly, onSelect: run("cut") },
    { key: "copy", label: "Copy", icon: Copy, hint: "Ctrl+C", disabled: !selected, onSelect: run("copy") },
    {
      key: "paste",
      label: "Paste",
      icon: ClipboardPaste,
      hint: "Ctrl+V",
      disabled: readOnly || (!clip.granted && !clip.text),
      onSelect: () => {
        const insert = (text: string) => {
          restore()
          document.execCommand("insertText", false, text)
        }
        if (!clip.granted) return insert(clip.text)
        navigator.clipboard
          .readText()
          .then(insert)
          .catch(() => insert(clip.text))
      },
    },
    { type: "separator" },
    {
      key: "all",
      label: "Select all",
      icon: TextSelect,
      hint: "Ctrl+A",
      onSelect: () => {
        el.focus({ preventScroll: true })
        if (field) field.select()
        else document.execCommand("selectAll")
      },
    },
  ]
}

const clip = { text: "", granted: false }

const selectedText = () => {
  const el = document.activeElement
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
    return el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0)
  return getSelection()?.toString() ?? ""
}

export function installContextMenu() {
  const remember = (e: ClipboardEvent) => {
    const text = e.clipboardData?.getData("text/plain") || selectedText()
    if (text) clip.text = text
  }
  document.addEventListener("copy", remember)
  document.addEventListener("cut", remember)
  document.addEventListener("paste", (e) => {
    const text = e.clipboardData?.getData("text/plain")
    if (text) clip.text = text
  })
  navigator.permissions
    ?.query({ name: "clipboard-read" as PermissionName })
    .then((status) => {
      clip.granted = status.state === "granted"
      status.onchange = () => {
        clip.granted = status.state === "granted"
      }
    })
    .catch(() => {})
  document.addEventListener("contextmenu", (e) => {
    if (e.defaultPrevented) return
    e.preventDefault()
    if (!isEditable(e.target)) return
    const el = (e.target as Element).closest<HTMLElement>(
      'input, textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]',
    )
    if (el) openContextMenu(editMenu(el), pointOf(e), "Edit")
  })
}

export function ContextMenuHost() {
  const menu = useSyncExternalStore(overlays.subscribe, () => overlays.get().menu)
  return menu ? <ContextMenuPanel key={menu.id} {...menu} /> : null
}

function ContextMenuPanel({ items, at, label }: { items: MenuItem[]; at: Anchor; label?: string }) {
  const panel = useRef<HTMLDivElement>(null)
  useLayer(true, panel, closeContextMenu)
  useFloating(true, panel, () => at, {
    side: at instanceof Element ? "bottom" : "right",
    offset: at instanceof Element ? 4 : 2,
  })
  return (
    <Portal>
      <div
        ref={panel}
        className={cx("ui-pop fixed top-0 left-0 z-[55] flex max-h-(--available-height) flex-col", surface)}
      >
        <Menu items={items} label={label ?? "Actions"} onClose={closeContextMenu} />
      </div>
    </Portal>
  )
}
