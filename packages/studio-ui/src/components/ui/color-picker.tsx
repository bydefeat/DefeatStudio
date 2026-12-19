import { ChevronDown, X } from "lucide-react"
import { type KeyboardEvent, type PointerEvent, type RefObject, useId, useRef, useState } from "react"
import { Popover } from "./popover"
import { clamp, cx, field, ring } from "./utils"

export const DISCORD_COLORS = [
  "#5865F2",
  "#57F287",
  "#FEE75C",
  "#EB459E",
  "#ED4245",
  "#FFFFFF",
  "#99AAB5",
  "#2C2F33",
  "#23272A",
  "#000001",
  "#1ABC9C",
  "#2ECC71",
  "#3498DB",
  "#9B59B6",
  "#E91E63",
  "#F1C40F",
  "#E67E22",
  "#E74C3C",
  "#95A5A6",
  "#607D8B",
  "#11806A",
  "#1F8B4C",
  "#206694",
  "#71368A",
  "#AD1457",
  "#C27C0E",
  "#A84300",
  "#992D22",
  "#979C9F",
  "#546E7A",
]

type Hsv = { h: number; s: number; v: number }

export const normalizeHex = (text: string) => {
  const t = text.trim().replace(/^#/, "")
  const full = /^[0-9a-f]{3}$/i.test(t) ? [...t].map((c) => c + c).join("") : t
  return /^[0-9a-f]{6}$/i.test(full) ? `#${full.toUpperCase()}` : undefined
}

const toHsv = (hex: string): Hsv => {
  const n = Number.parseInt(hex.slice(1), 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  const h = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: (h * 60 + 360) % 360, s: max === 0 ? 0 : d / max, v: max }
}

const toHex = ({ h, s, v }: Hsv) => {
  const f = (n: number) => {
    const k = (n + h / 60) % 6
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255)
  }
  return `#${[f(5), f(3), f(1)].map((x) => x.toString(16).padStart(2, "0")).join("")}`.toUpperCase()
}

const CHECKER =
  "repeating-conic-gradient(color-mix(in oklab, var(--foreground) 12%, transparent) 0 25%, transparent 0 50%) 0 0 / 8px 8px"

export function Swatch({ color, className }: { color?: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cx("size-4 shrink-0 rounded-[4px] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)]", className)}
      style={{ background: color ?? CHECKER }}
    />
  )
}

export function ColorPicker({
  value,
  onChange,
  presets = DISCORD_COLORS,
  clearable = true,
  placeholder = "None",
  id,
  className,
  "aria-label": ariaLabel,
}: {
  value: string | undefined
  onChange: (hex: string | undefined) => void
  presets?: string[]
  clearable?: boolean
  placeholder?: string
  id?: string
  className?: string
  "aria-label"?: string
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const hex = value ? normalizeHex(value) : undefined
  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen(!open)}
        className={cx(
          field,
          "flex h-7 cursor-pointer items-center gap-2 pl-1.5 text-left select-none aria-expanded:border-brand aria-expanded:ring-3 aria-expanded:ring-brand/15",
          className,
        )}
      >
        <Swatch color={hex} />
        <span className={cx("min-w-0 flex-1 truncate tabular-nums", !hex && "text-muted-foreground/70")}>
          {hex ?? placeholder}
        </span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
      <ColorPopover
        open={open}
        onClose={() => setOpen(false)}
        anchor={trigger}
        label={ariaLabel}
        value={hex}
        onChange={onChange}
        presets={presets}
        clearable={clearable}
      />
    </>
  )
}

export function ColorPopover({
  open,
  onClose,
  anchor,
  label = "Color",
  value,
  onChange,
  presets = DISCORD_COLORS,
  clearable = true,
}: {
  open: boolean
  onClose: () => void
  anchor: RefObject<Element | null>
  label?: string
  value: string | undefined
  onChange: (hex: string | undefined) => void
  presets?: string[]
  clearable?: boolean
}) {
  return (
    <Popover open={open} onClose={onClose} anchor={anchor} label={label} className="w-60">
      {open && <Panel value={value} onChange={onChange} presets={presets} clearable={clearable} />}
    </Popover>
  )
}

function Panel({
  value,
  onChange,
  presets,
  clearable,
}: {
  value: string | undefined
  onChange: (hex: string | undefined) => void
  presets: string[]
  clearable: boolean
}) {
  const [hsv, setHsv] = useState<Hsv>(() => toHsv(value ?? "#5865F2"))
  const [seen, setSeen] = useState(value)
  const [draft, setDraft] = useState<string | null>(null)
  const ids = useId()
  if (value !== seen) {
    setSeen(value)
    if (value && value !== toHex(hsv)) setHsv(toHsv(value))
  }
  const set = (next: Hsv) => {
    setHsv(next)
    setDraft(null)
    const hex = toHex(next)
    setSeen(hex)
    onChange(hex)
  }
  const drag = (apply: (x: number, y: number) => void) => ({
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      const el = e.currentTarget
      if (e.button !== 0) return
      e.preventDefault()
      el.setPointerCapture(e.pointerId)
      el.focus({ preventScroll: true })
      const r = el.getBoundingClientRect()
      apply(clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1))
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const el = e.currentTarget
      if (!el.hasPointerCapture(e.pointerId)) return
      const r = el.getBoundingClientRect()
      apply(clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1))
    },
  })
  const areaKey = (e: KeyboardEvent) => {
    const d = e.shiftKey ? 0.1 : 0.01
    const map: Record<string, [number, number]> = {
      ArrowLeft: [-d, 0],
      ArrowRight: [d, 0],
      ArrowUp: [0, d],
      ArrowDown: [0, -d],
    }
    const step = map[e.key]
    if (!step) return
    e.preventDefault()
    set({ ...hsv, s: clamp(hsv.s + step[0], 0, 1), v: clamp(hsv.v + step[1], 0, 1) })
  }
  const hueKey = (e: KeyboardEvent) => {
    const d = e.shiftKey ? 10 : 1
    const by =
      e.key === "ArrowRight" || e.key === "ArrowUp" ? d : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -d : 0
    if (!by) return
    e.preventDefault()
    set({ ...hsv, h: clamp(hsv.h + by, 0, 359) })
  }
  const current = value ? toHex(hsv) : undefined
  return (
    <div className="grid gap-2.5 p-2.5">
      <div
        role="slider"
        tabIndex={0}
        aria-label="Saturation and brightness"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
        onKeyDown={areaKey}
        {...drag((x, y) => set({ ...hsv, s: x, v: 1 - y }))}
        className={cx("relative h-32 cursor-crosshair touch-none rounded-md", ring)}
        style={{
          background: `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(${hsv.h} 100% 50%))`,
        }}
      >
        <span
          className="pointer-events-none absolute size-3.5 -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.3),0_1px_3px_rgb(0_0_0/0.4)]"
          style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: toHex(hsv) }}
        />
      </div>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={359}
        aria-valuenow={Math.round(hsv.h)}
        onKeyDown={hueKey}
        {...drag((x) => set({ ...hsv, h: Math.min(x * 360, 359) }))}
        className={cx("relative h-3 cursor-pointer touch-none rounded-full", ring)}
        style={{
          background: "linear-gradient(to right, #f00, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00)",
        }}
      >
        <span
          className="pointer-events-none absolute top-1/2 size-3.5 -translate-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgb(0_0_0/0.3),0_1px_3px_rgb(0_0_0/0.4)]"
          style={{ left: `${(hsv.h / 360) * 100}%`, background: `hsl(${hsv.h} 100% 50%)` }}
        />
      </div>
      <div className="flex items-center gap-1.5">
        <Swatch color={current} className="size-7 rounded-md" />
        <label htmlFor={`${ids}-hex`} className="sr-only">
          Hex color
        </label>
        <input
          id={`${ids}-hex`}
          value={draft ?? current ?? ""}
          placeholder="#5865F2"
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            setDraft(e.target.value)
            const hex = normalizeHex(e.target.value)
            if (hex) {
              setHsv(toHsv(hex))
              setSeen(hex)
              onChange(hex)
            }
          }}
          onBlur={() => setDraft(null)}
          className={cx(field, "h-7 flex-1 tabular-nums uppercase")}
        />
        {clearable && (
          <button
            type="button"
            aria-label="Clear color"
            data-tip="Clear color"
            disabled={!value}
            onClick={() => {
              setDraft(null)
              setSeen(undefined)
              onChange(undefined)
            }}
            className={cx(
              "grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30",
              ring,
            )}
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <div role="group" aria-label="Preset colors" className="grid grid-cols-10 gap-1">
        {presets.map((c) => {
          const hex = normalizeHex(c) ?? c
          return (
            <button
              key={c}
              type="button"
              aria-label={hex}
              aria-pressed={hex === value}
              data-tip={hex}
              onClick={() => {
                setDraft(null)
                setHsv(toHsv(hex))
                setSeen(hex)
                onChange(hex)
              }}
              className={cx(
                "aspect-square rounded-[4px] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)] transition-transform hover:scale-110",
                ring,
                hex === value && "ring-2 ring-brand ring-offset-1 ring-offset-panel",
              )}
              style={{ backgroundColor: hex }}
            />
          )
        })}
      </div>
    </div>
  )
}
