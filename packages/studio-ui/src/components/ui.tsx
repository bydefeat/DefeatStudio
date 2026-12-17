import type { LucideIcon } from "lucide-react"
import {
  type ButtonHTMLAttributes,
  type ComponentProps,
  type ReactNode,
  type SelectHTMLAttributes,
  useEffect,
  useId,
  useRef,
} from "react"

export const cx = (...parts: (string | false | 0 | null | undefined)[]) => parts.filter(Boolean).join(" ")

const BUTTON = {
  default: "border bg-panel hover:bg-accent",
  primary: "bg-primary text-primary-foreground hover:opacity-90",
  brand: "bg-brand text-white hover:brightness-110",
  ghost: "hover:bg-accent",
  danger: "bg-danger text-white hover:brightness-110",
}

export function Button({
  variant = "default",
  icon: Icon,
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON; icon?: LucideIcon }) {
  return (
    <button
      type="button"
      className={cx(
        "inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium whitespace-nowrap transition-[background-color,opacity,filter] outline-none focus-visible:ring-2 focus-visible:ring-brand/50 disabled:pointer-events-none disabled:opacity-40",
        BUTTON[variant],
        className,
      )}
      {...props}
    >
      {Icon && <Icon className="size-3.5 shrink-0" />}
      {children}
    </button>
  )
}

export function IconButton({
  icon: Icon,
  label,
  className,
  active,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={cx(
        "grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 disabled:pointer-events-none disabled:opacity-30",
        active && "bg-accent text-foreground",
        className,
      )}
      {...props}
    >
      <Icon className="size-3.5" />
    </button>
  )
}

export const field =
  "w-full min-w-0 rounded-md border bg-panel px-2 text-[13px] outline-none transition-[border-color,box-shadow] placeholder:text-muted-foreground/55 hover:border-foreground/20 focus:border-brand focus:ring-3 focus:ring-brand/15 disabled:opacity-50 aria-invalid:border-danger/70 aria-invalid:focus:ring-danger/15"

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cx(field, "h-7", className)} {...props} />
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cx(field, "field-sizing-content min-h-14 resize-none py-1.5", className)} {...props} />
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(field, "h-7 cursor-pointer pr-6", className)} {...props}>
      {children}
    </select>
  )
}

export function Field({
  label,
  id,
  count,
  errors,
  hint,
  className,
  children,
  path,
}: {
  label: ReactNode
  id?: string
  count?: [number, number]
  errors?: string[]
  hint?: ReactNode
  className?: string
  children: ReactNode
  path?: string
}) {
  const over = count && count[0] > count[1]
  const near = count && count[0] >= count[1] * 0.8
  return (
    <div className={cx("grid min-w-0 content-start gap-1", className)} data-path={path}>
      <div className="flex min-h-4 items-baseline justify-between gap-2">
        <label htmlFor={id} className="truncate text-[11.5px] font-medium text-muted-foreground">
          {label}
        </label>
        {count && near && (
          <span className={cx("text-[11px] tabular-nums", over ? "font-medium text-danger" : "text-muted-foreground")}>
            {count[0]}/{count[1]}
          </span>
        )}
      </div>
      {children}
      {errors?.map((e) => (
        <p key={e} className="text-[11.5px] leading-4 text-danger">
          {e}
        </p>
      ))}
      {hint && !errors?.length && <p className="text-[11.5px] leading-4 text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  className,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  label: ReactNode
  className?: string
}) {
  return (
    <label className={cx("inline-flex cursor-pointer items-center gap-2 text-[12.5px] select-none", className)}>
      <input
        type="checkbox"
        role="switch"
        aria-checked={checked}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={cx(
          "relative h-4 w-7 shrink-0 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-brand/50",
          checked ? "bg-brand" : "bg-foreground/15",
        )}
      >
        <span
          className={cx(
            "absolute top-0.5 left-0.5 size-3 rounded-full bg-white shadow-sm transition-transform",
            checked && "translate-x-3",
          )}
        />
      </span>
      {label}
    </label>
  )
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T
  options: { value: T; label: ReactNode; icon?: LucideIcon; title?: string }[]
  onChange: (value: T) => void
  label: string
  className?: string
}) {
  const name = useId()
  return (
    <fieldset
      aria-label={label}
      className={cx("m-0 inline-flex min-w-0 rounded-md border-0 bg-accent p-0.5", className)}
    >
      {options.map((o) => (
        <label
          key={o.value}
          title={o.title}
          className={cx(
            "inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-[5px] px-2 text-[12px] font-medium whitespace-nowrap transition-colors has-focus-visible:ring-2 has-focus-visible:ring-brand/50",
            o.value === value ? "bg-panel text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <input
            type="radio"
            name={name}
            checked={o.value === value}
            onChange={() => onChange(o.value)}
            className="sr-only"
          />
          {o.icon && <o.icon className="size-3.5" />}
          {o.label}
        </label>
      ))}
    </fieldset>
  )
}

export function Popover({
  open,
  onClose,
  className,
  children,
}: {
  open: boolean
  onClose: () => void
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => {
      const parent = ref.current?.parentElement
      if (parent && !parent.contains(e.target as Node)) close.current()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation()
        close.current()
      }
    }
    document.addEventListener("mousedown", down)
    document.addEventListener("keydown", key, true)
    return () => {
      document.removeEventListener("mousedown", down)
      document.removeEventListener("keydown", key, true)
    }
  }, [open])
  if (!open) return null
  return (
    <div
      ref={ref}
      className={cx(
        "absolute z-40 overflow-hidden rounded-lg border bg-panel shadow-[0_12px_32px_-8px_rgb(0_0_0/0.25),0_2px_6px_-2px_rgb(0_0_0/0.1)]",
        className,
      )}
    >
      {children}
    </div>
  )
}

export function Menu({
  items,
  onPick,
}: {
  items: { key: string; label: ReactNode; icon?: LucideIcon; hint?: ReactNode; disabled?: boolean }[]
  onPick: (key: string) => void
}) {
  return (
    <div role="menu" className="grid min-w-44 p-1">
      {items.map((i) => (
        <button
          key={i.key}
          type="button"
          role="menuitem"
          disabled={i.disabled}
          onClick={() => onPick(i.key)}
          className="flex h-7 items-center gap-2 rounded-md px-2 text-left text-[12.5px] outline-none hover:bg-accent focus-visible:bg-accent disabled:opacity-40"
        >
          {i.icon && <i.icon className="size-3.5 text-muted-foreground" />}
          <span className="flex-1">{i.label}</span>
          {i.hint && <span className="text-[11px] text-muted-foreground">{i.hint}</span>}
        </button>
      ))}
    </div>
  )
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border bg-background px-1 text-[10.5px] font-medium text-muted-foreground tabular-nums">
      {children}
    </kbd>
  )
}
