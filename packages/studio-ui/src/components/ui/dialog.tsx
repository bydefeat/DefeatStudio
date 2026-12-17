import { X } from "lucide-react"
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react"
import { Button } from "./button"
import { Portal, useLayer } from "./floating"
import { IconButton } from "./icon-button"
import { Input } from "./input"
import { type ConfirmData, overlays, type PromptData } from "./store"
import { cx, surface } from "./utils"

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  actions,
  className,
  bodyClassName,
  dismissable = true,
  layer = "z-50",
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  actions?: ReactNode
  className?: string
  bodyClassName?: string
  dismissable?: boolean
  layer?: string
}) {
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  useLayer(open, panel, () => dismissable && onClose(), { modal: true })
  useEffect(() => {
    const el = panel.current
    if (!open || !el) return
    const target =
      el.querySelector<HTMLElement>("[data-autofocus]") ??
      el.querySelector<HTMLElement>("input:not(:disabled), textarea:not(:disabled)") ??
      el
    target.focus({ preventScroll: true })
  }, [open])
  const trap = (e: KeyboardEvent) => {
    if (e.key !== "Tab" || !panel.current) return
    const list = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null)
    if (!list.length) return
    const first = list[0] as HTMLElement
    const last = list[list.length - 1] as HTMLElement
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === panel.current)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }
  if (!open) return null
  return (
    <Portal>
      <div className={cx("fixed inset-0 grid place-items-center p-6", layer)}>
        <div data-backdrop className="ui-fade absolute inset-0 bg-black/45" />
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${id}-title`}
          aria-describedby={description ? `${id}-desc` : undefined}
          tabIndex={-1}
          onKeyDown={trap}
          className={cx(
            "ui-pop relative flex max-h-[calc(100vh-48px)] w-full flex-col overflow-hidden outline-none",
            !className?.includes("max-w-") && "max-w-md",
            surface,
            "rounded-xl",
            className,
          )}
        >
          <header className="flex shrink-0 items-start gap-3 px-5 pt-4 pb-3">
            <div className="min-w-0 flex-1">
              <h2 id={`${id}-title`} className="text-[15px] font-semibold tracking-[-0.01em]">
                {title}
              </h2>
              {description && (
                <p id={`${id}-desc`} className="mt-1 text-[12.5px] leading-5 text-muted-foreground">
                  {description}
                </p>
              )}
            </div>
            {actions}
            {dismissable && <IconButton icon={X} label="Close" onClick={onClose} className="-mt-0.5 -mr-2" />}
          </header>
          {children && <div className={cx("min-h-0 flex-1 overflow-y-auto px-5 pb-4", bodyClassName)}>{children}</div>}
          {footer && (
            <footer className="flex shrink-0 items-center justify-end gap-2 border-t bg-background/60 px-5 py-3">
              {footer}
            </footer>
          )}
        </div>
      </div>
    </Portal>
  )
}

const remove = (id: number) => overlays.set({ dialogs: overlays.get().dialogs.filter((d) => d.id !== id) })

export const confirm = (options: Omit<ConfirmData, "id" | "kind" | "resolve">) =>
  new Promise<boolean>((resolve) => {
    const id = overlays.id()
    overlays.set({
      dialogs: [
        ...overlays.get().dialogs,
        {
          ...options,
          id,
          kind: "confirm",
          resolve: (ok) => {
            remove(id)
            resolve(ok)
          },
        },
      ],
    })
  })

export const prompt = (options: Omit<PromptData, "id" | "kind" | "resolve">) =>
  new Promise<string | null>((resolve) => {
    const id = overlays.id()
    overlays.set({
      dialogs: [
        ...overlays.get().dialogs,
        {
          ...options,
          id,
          kind: "prompt",
          resolve: (value) => {
            remove(id)
            resolve(value)
          },
        },
      ],
    })
  })

function ConfirmDialog({ data }: { data: ConfirmData }) {
  return (
    <Dialog
      open
      layer="z-[55]"
      onClose={() => data.resolve(false)}
      title={data.title}
      description={data.body}
      footer={
        <>
          <Button data-autofocus={data.danger || undefined} onClick={() => data.resolve(false)}>
            {data.cancelLabel ?? "Cancel"}
          </Button>
          <Button
            data-autofocus={!data.danger || undefined}
            variant={data.danger ? "danger" : "brand"}
            onClick={() => data.resolve(true)}
          >
            {data.confirmLabel ?? "Confirm"}
          </Button>
        </>
      }
    />
  )
}

function PromptDialog({ data }: { data: PromptData }) {
  const [value, setValue] = useState(data.initial ?? "")
  const [touched, setTouched] = useState(false)
  const error = data.validate?.(value)
  const submit = () => {
    setTouched(true)
    if (!error) data.resolve(value)
  }
  return (
    <Dialog
      open
      layer="z-[55]"
      onClose={() => data.resolve(null)}
      title={data.title}
      description={data.body}
      footer={
        <>
          <Button onClick={() => data.resolve(null)}>Cancel</Button>
          <Button variant="brand" disabled={touched && !!error} onClick={submit}>
            {data.confirmLabel ?? "OK"}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-1.5"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Input
          aria-label={data.label ?? (typeof data.title === "string" ? data.title : "Value")}
          value={value}
          placeholder={data.placeholder}
          aria-invalid={touched && !!error}
          onChange={(e) => {
            setValue(e.target.value)
            setTouched(true)
          }}
          onFocus={(e) => e.currentTarget.select()}
          className="h-8"
        />
        {touched && error && <p className="text-[11.5px] text-danger">{error}</p>}
      </form>
    </Dialog>
  )
}

export function DialogHost() {
  const dialogs = useSyncExternalStore(overlays.subscribe, () => overlays.get().dialogs)
  return dialogs.map((d) =>
    d.kind === "confirm" ? <ConfirmDialog key={d.id} data={d} /> : <PromptDialog key={d.id} data={d} />,
  )
}
