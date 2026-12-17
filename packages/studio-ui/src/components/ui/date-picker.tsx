import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react"
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react"
import { Button } from "./button"
import { IconButton } from "./icon-button"
import { NumberInput } from "./number-input"
import { Popover } from "./popover"
import { cx, field, ring } from "./utils"

const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
const addMonths = (d: Date, n: number) => {
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  return new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), last))
}

const WEEKDAYS = Array.from({ length: 7 }, (_, i) =>
  new Date(2024, 0, 7 + i).toLocaleDateString(undefined, { weekday: "short" }).slice(0, 2),
)

export const formatDateTime = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
}

export function DateTimePicker({
  value,
  onChange,
  placeholder = "No date",
  clearable = true,
  id,
  className,
  "aria-label": ariaLabel,
}: {
  value: string | undefined
  onChange: (iso: string | undefined) => void
  placeholder?: string
  clearable?: boolean
  id?: string
  className?: string
  "aria-label"?: string
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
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
          "flex h-7 cursor-pointer items-center gap-2 text-left select-none aria-expanded:border-brand aria-expanded:ring-3 aria-expanded:ring-brand/15",
          className,
        )}
      >
        <CalendarDays className="size-3.5 shrink-0 text-muted-foreground" />
        <span className={cx("min-w-0 flex-1 truncate tabular-nums", !value && "text-muted-foreground/70")}>
          {value ? formatDateTime(value) : placeholder}
        </span>
      </button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchor={trigger}
        label={ariaLabel ?? "Pick a date"}
        className="w-72"
      >
        {open && <Calendar value={value} onChange={onChange} clearable={clearable} />}
      </Popover>
    </>
  )
}

function Calendar({
  value,
  onChange,
  clearable,
}: {
  value: string | undefined
  onChange: (iso: string | undefined) => void
  clearable: boolean
}) {
  const parsed = value ? new Date(value) : undefined
  const date = parsed && !Number.isNaN(parsed.getTime()) ? parsed : undefined
  const [cursor, setCursor] = useState(() => day(date ?? new Date()))
  const grid = useRef<HTMLDivElement>(null)
  const focusDay = useRef(false)
  const today = day(new Date())
  const days = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1)
    const start = addDays(first, -first.getDay())
    return Array.from({ length: 42 }, (_, i) => addDays(start, i))
  }, [cursor])
  useEffect(() => {
    if (!focusDay.current) return
    focusDay.current = false
    grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true })
  })
  const emit = (d: Date, hours = date?.getHours() ?? 12, minutes = date?.getMinutes() ?? 0) =>
    onChange(new Date(d.getFullYear(), d.getMonth(), d.getDate(), hours, minutes).toISOString())
  const key = (e: KeyboardEvent) => {
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => addDays(cursor, -1),
      ArrowRight: () => addDays(cursor, 1),
      ArrowUp: () => addDays(cursor, -7),
      ArrowDown: () => addDays(cursor, 7),
      Home: () => addDays(cursor, -cursor.getDay()),
      End: () => addDays(cursor, 6 - cursor.getDay()),
      PageUp: () => addMonths(cursor, e.shiftKey ? -12 : -1),
      PageDown: () => addMonths(cursor, e.shiftKey ? 12 : 1),
    }
    const next = moves[e.key]
    if (!next) return
    e.preventDefault()
    focusDay.current = true
    setCursor(next())
  }
  const rows = Array.from({ length: 6 }, (_, r) => days.slice(r * 7, r * 7 + 7))
  return (
    <div className="grid gap-2 p-2.5">
      <div className="flex items-center gap-1">
        <IconButton icon={ChevronLeft} label="Previous month" onClick={() => setCursor(addMonths(cursor, -1))} />
        <div className="flex-1 text-center text-[12.5px] font-semibold" aria-live="polite">
          {cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
        </div>
        <IconButton icon={ChevronRight} label="Next month" onClick={() => setCursor(addMonths(cursor, 1))} />
      </div>
      <div ref={grid} role="group" aria-label="Calendar" onKeyDown={key} className="grid gap-0.5">
        <div aria-hidden className="grid grid-cols-7">
          {WEEKDAYS.map((w) => (
            <span key={w} className="py-1 text-center text-[10.5px] font-medium text-muted-foreground">
              {w}
            </span>
          ))}
        </div>
        {rows.map((row) => (
          <div key={row[0]?.toDateString()} className="grid grid-cols-7 gap-0.5">
            {row.map((d) => {
              const selected = !!date && same(d, date)
              const outside = d.getMonth() !== cursor.getMonth()
              return (
                <button
                  key={d.toDateString()}
                  type="button"
                  aria-pressed={selected}
                  aria-label={d.toLocaleDateString(undefined, { dateStyle: "full" })}
                  tabIndex={same(d, cursor) ? 0 : -1}
                  onClick={() => {
                    setCursor(d)
                    emit(d)
                  }}
                  className={cx(
                    "grid h-7 place-items-center rounded-md text-[12px] tabular-nums transition-colors",
                    ring,
                    selected
                      ? "bg-brand font-semibold text-white"
                      : outside
                        ? "text-muted-foreground/45 hover:bg-accent"
                        : "hover:bg-accent",
                    !selected && same(d, today) && "font-semibold text-brand",
                  )}
                >
                  {d.getDate()}
                </button>
              )
            })}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1.5 border-t pt-2">
        <span className="text-[11.5px] font-medium text-muted-foreground">Time</span>
        <NumberInput
          aria-label="Hour"
          value={date?.getHours()}
          min={0}
          max={23}
          disabled={!date}
          onChange={(h) => date && emit(date, h ?? 0)}
          className="w-12"
        />
        <span className="text-muted-foreground">:</span>
        <NumberInput
          aria-label="Minute"
          value={date?.getMinutes()}
          min={0}
          max={59}
          disabled={!date}
          onChange={(m) => date && emit(date, date.getHours(), m ?? 0)}
          className="w-12"
        />
        <div className="flex-1" />
        <Button
          variant="ghost"
          onClick={() => {
            const now = new Date()
            setCursor(day(now))
            onChange(now.toISOString())
          }}
        >
          Now
        </Button>
        {clearable && (
          <Button variant="ghost" disabled={!value} onClick={() => onChange(undefined)}>
            Clear
          </Button>
        )}
      </div>
    </div>
  )
}
