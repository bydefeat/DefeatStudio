import { ChevronDown, Search } from "lucide-react"
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react"
import type { Align } from "./floating"
import { Listbox, move, optionId, optionText, type SelectOption } from "./listbox"
import { Popover } from "./popover"
import { cx, field, matchText, typeahead } from "./utils"

export type { SelectOption }

type Base<T> = {
  options: SelectOption<T>[]
  placeholder?: string
  searchable?: boolean
  disabled?: boolean
  id?: string
  "aria-label"?: string
  "aria-invalid"?: boolean
  className?: string
  align?: Align
  bare?: boolean
}

type Single<T> = Base<T> & { multiple?: false; value: T | undefined; onChange: (value: T) => void }
type Multi<T> = Base<T> & { multiple: true; value: T[]; onChange: (value: T[]) => void }

export function Select<T extends string | number>(props: Single<T> | Multi<T>) {
  const { options, placeholder = "Select…", disabled, id, className, align, bare } = props
  const searchable = props.searchable ?? options.length > 12
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(-1)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useId()
  const find = useMemo(typeahead, [])
  const values = props.multiple ? props.value : props.value === undefined ? [] : [props.value]
  const selected = (v: T) => values.includes(v)
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? options.filter((o) => optionText(o).toLowerCase().includes(q)) : options
  }, [options, query])
  const current = options.filter((o) => values.includes(o.value))
  const show = (at?: number) => {
    if (disabled) return
    setQuery("")
    const index = options.findIndex((o) => o.value === values[0])
    setActive(at ?? (index >= 0 ? index : move(options, -1, "Home")))
    setOpen(true)
  }
  const pick = (o: SelectOption<T>) => {
    if (props.multiple) {
      const has = props.value.includes(o.value)
      props.onChange(
        has
          ? props.value.filter((v) => v !== o.value)
          : options.filter((x) => x.value === o.value || props.value.includes(x.value)).map((x) => x.value),
      )
      return
    }
    setOpen(false)
    if (o.value !== props.value) props.onChange(o.value)
  }
  const triggerKey = (e: KeyboardEvent) => {
    if (open) return
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      show()
    } else if (!props.multiple && e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const texts = options.map(optionText)
      const at = matchText(
        texts,
        find(e.key),
        options.findIndex((o) => o.value === props.value),
      )
      const o = options[at]
      if (o && !o.disabled) {
        e.preventDefault()
        pick(o)
      }
    }
  }
  const panelKey = (e: KeyboardEvent) => {
    if (["ArrowDown", "ArrowUp", "Home", "End", "PageDown", "PageUp"].includes(e.key)) {
      if (searchable && (e.key === "Home" || e.key === "End")) return
      e.preventDefault()
      setActive(move(shown, active, e.key))
    } else if (e.key === "Enter" || (e.key === " " && !searchable)) {
      e.preventDefault()
      const o = shown[active]
      if (o && !o.disabled) pick(o)
    } else if (e.key === "Tab") {
      setOpen(false)
    } else if (!searchable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const at = matchText(shown.map(optionText), find(e.key), active)
      if (at >= 0) setActive(at)
    }
  }
  const label = props.multiple
    ? current.length === 0
      ? null
      : current.length <= 2
        ? current.map(optionText).join(", ")
        : `${current.length} selected`
    : current[0]?.label
  const one = !props.multiple ? current[0] : undefined
  return (
    <>
      <button
        ref={trigger}
        type="button"
        id={id}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? list : undefined}
        aria-label={props["aria-label"]}
        aria-invalid={props["aria-invalid"]}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={triggerKey}
        className={cx(
          bare
            ? "rounded-md px-1 outline-none focus-visible:ring-2 focus-visible:ring-brand/50 disabled:opacity-50"
            : cx(field, "aria-expanded:border-brand aria-expanded:ring-3 aria-expanded:ring-brand/15"),
          "flex h-7 min-w-0 cursor-pointer items-center gap-1.5 text-left select-none",
          className,
        )}
      >
        {one?.swatch && (
          <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ backgroundColor: one.swatch }} />
        )}
        {one?.icon && <one.icon className="size-3.5 shrink-0 text-muted-foreground" />}
        <span className={cx("min-w-0 flex-1 truncate", label == null && "text-muted-foreground/70")}>
          {label ?? placeholder}
        </span>
        <ChevronDown
          className={cx(
            "size-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
            open && "rotate-180",
          )}
        />
      </button>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchor={trigger}
        align={align}
        matchWidth
        role="none"
        className="max-h-[min(var(--available-height),320px)] max-w-[min(420px,calc(100vw-16px))] min-w-40"
      >
        {open && (
          <>
            {searchable && (
              <SearchBox
                list={list}
                query={query}
                active={active}
                onKey={panelKey}
                onQuery={(q) => {
                  setQuery(q)
                  setActive(
                    move(
                      options.filter((o) => optionText(o).toLowerCase().includes(q.trim().toLowerCase())),
                      -1,
                      "Home",
                    ),
                  )
                }}
              />
            )}
            <Listbox
              id={list}
              options={shown}
              active={active}
              onActive={setActive}
              selected={selected}
              onPick={pick}
              multiple={props.multiple}
              label={props["aria-label"]}
              onKeyDown={searchable ? undefined : panelKey}
            />
          </>
        )}
      </Popover>
    </>
  )
}

function SearchBox({
  list,
  query,
  active,
  onKey,
  onQuery,
}: {
  list: string
  query: string
  active: number
  onKey: (e: KeyboardEvent) => void
  onQuery: (q: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus({ preventScroll: true }), [])
  return (
    <div className="flex shrink-0 items-center gap-2 border-b px-2.5">
      <Search className="size-3.5 shrink-0 text-muted-foreground" />
      <input
        ref={input}
        role="combobox"
        aria-expanded
        aria-controls={list}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? optionId(list, active) : undefined}
        aria-label="Search options"
        value={query}
        onChange={(e) => onQuery(e.target.value)}
        onKeyDown={onKey}
        placeholder="Search…"
        className="h-8 min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-muted-foreground/60"
      />
    </div>
  )
}
