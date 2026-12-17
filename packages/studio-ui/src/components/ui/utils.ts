export const cx = (...parts: (string | false | 0 | null | undefined)[]) => parts.filter(Boolean).join(" ")

export const field =
  "w-full min-w-0 rounded-md border bg-panel px-2 text-[13px] outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/55 hover:border-foreground/20 focus:border-brand focus:ring-3 focus:ring-brand/15 disabled:opacity-50 aria-invalid:border-danger/70 aria-invalid:focus:ring-danger/15"

export const ring = "outline-none focus-visible:ring-2 focus-visible:ring-brand/50"

export const surface =
  "rounded-lg border bg-panel text-foreground shadow-[0_12px_32px_-8px_rgb(0_0_0/0.25),0_2px_6px_-2px_rgb(0_0_0/0.1)] dark:shadow-[0_16px_40px_-8px_rgb(0_0_0/0.6),0_0_0_1px_rgb(255_255_255/0.02)]"

export const isEditable = (target: EventTarget | null) =>
  target instanceof Element &&
  !!target.closest(
    'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]), textarea, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]',
  )

export const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max)

export const typeahead = () => {
  let buffer = ""
  let timer = 0
  return (key: string) => {
    clearTimeout(timer)
    timer = window.setTimeout(() => {
      buffer = ""
    }, 600)
    buffer += key.toLowerCase()
    return buffer
  }
}

export const matchText = (texts: string[], query: string, from: number) => {
  for (let i = 1; i <= texts.length; i++) {
    const at = (from + (query.length > 1 ? i - 1 : i) + texts.length) % texts.length
    if (texts[at]?.toLowerCase().startsWith(query)) return at
  }
  return -1
}

export function roveKey<T>(
  e: { key: string; preventDefault: () => void; currentTarget: Element },
  values: T[],
  disabled: (value: T) => boolean,
  current: T,
  select: (value: T) => void,
  orientation: "horizontal" | "vertical" | "both" = "both",
) {
  const next =
    orientation === "horizontal"
      ? ["ArrowRight"]
      : orientation === "vertical"
        ? ["ArrowDown"]
        : ["ArrowRight", "ArrowDown"]
  const prev =
    orientation === "horizontal" ? ["ArrowLeft"] : orientation === "vertical" ? ["ArrowUp"] : ["ArrowLeft", "ArrowUp"]
  const enabled = values.filter((v) => !disabled(v))
  if (!enabled.length) return
  const at = enabled.indexOf(current)
  let target: T | undefined
  if (next.includes(e.key)) target = enabled[(at + 1) % enabled.length]
  else if (prev.includes(e.key)) target = enabled[(at - 1 + enabled.length) % enabled.length]
  else if (e.key === "Home") target = enabled[0]
  else if (e.key === "End") target = enabled[enabled.length - 1]
  if (target === undefined) return
  e.preventDefault()
  select(target)
  const root = e.currentTarget
  const index = values.indexOf(target)
  root.querySelectorAll<HTMLElement>("[data-rove]")[index]?.focus()
}
