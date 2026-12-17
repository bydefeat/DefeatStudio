import { type ComponentProps, type KeyboardEvent, useId, useMemo, useRef, useState } from "react"
import { Listbox, move, optionId, optionText, type SelectOption } from "./listbox"
import { Popover } from "./popover"
import { cx, field } from "./utils"

export function Combobox({
  value,
  onChange,
  options,
  placeholder,
  id,
  className,
  empty,
  "aria-label": ariaLabel,
  "aria-invalid": invalid,
  inputProps,
}: {
  value: string
  onChange: (value: string) => void
  options: (string | SelectOption<string>)[]
  placeholder?: string
  id?: string
  className?: string
  empty?: string
  "aria-label"?: string
  "aria-invalid"?: boolean
  inputProps?: Omit<ComponentProps<"input">, "value" | "onChange">
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [typed, setTyped] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const list = useId()
  const all = useMemo(() => options.map((o) => (typeof o === "string" ? { value: o, label: o } : o)), [options])
  const shown = useMemo(() => {
    const q = typed ? value.trim().toLowerCase() : ""
    return (
      q ? all.filter((o) => optionText(o).toLowerCase().includes(q) || o.value.toLowerCase().includes(q)) : all
    ).slice(0, 100)
  }, [all, value, typed])
  const pick = (o: SelectOption<string>) => {
    onChange(o.value)
    setOpen(false)
    setTyped(false)
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        setActive(move(shown, -1, e.key === "ArrowDown" ? "Home" : "End"))
      } else setActive(move(shown, active, e.key))
    } else if (e.key === "Enter" && open && shown[active]) {
      e.preventDefault()
      pick(shown[active] as SelectOption<string>)
    } else if (e.key === "Tab") setOpen(false)
  }
  return (
    <>
      <input
        {...inputProps}
        ref={input}
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? list : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? optionId(list, active) : undefined}
        aria-label={ariaLabel}
        aria-invalid={invalid}
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value)
          setTyped(true)
          setOpen(true)
          setActive(-1)
        }}
        onKeyDown={key}
        onClick={() => setOpen(true)}
        onBlur={() => {
          setOpen(false)
          setTyped(false)
        }}
        className={cx(field, "h-7", className)}
      />
      <Popover
        open={open && shown.length > 0}
        onClose={() => setOpen(false)}
        anchor={input}
        matchWidth
        role="none"
        className="max-h-[min(var(--available-height),280px)]"
      >
        <Listbox
          id={list}
          options={shown}
          active={active}
          onActive={setActive}
          selected={(v) => v === value}
          onPick={pick}
          empty={empty}
          label={ariaLabel}
        />
      </Popover>
    </>
  )
}
