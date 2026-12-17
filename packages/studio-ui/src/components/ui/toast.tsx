import { CircleAlert, CircleCheck, Info, X } from "lucide-react"
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from "react"
import { overlays, type ToastData, type Tone } from "./store"
import { cx, ring, surface } from "./utils"

type Options = Partial<Pick<ToastData, "description" | "duration" | "action">>

const push = (tone: Tone, message: ReactNode, options: Options = {}) => {
  const id = overlays.id()
  const duration = options.duration ?? (tone === "error" ? 7000 : 4000)
  overlays.set({ toasts: [...overlays.get().toasts.slice(-4), { id, message, tone, ...options, duration }] })
  return id
}

export const toast = Object.assign((message: ReactNode, options?: Options) => push("info", message, options), {
  success: (message: ReactNode, options?: Options) => push("success", message, options),
  error: (message: ReactNode, options?: Options) => push("error", message, options),
  info: (message: ReactNode, options?: Options) => push("info", message, options),
  dismiss: (id: number) => overlays.set({ toasts: overlays.get().toasts.filter((t) => t.id !== id) }),
})

const ICONS = { info: Info, success: CircleCheck, error: CircleAlert }
const TONES = { info: "text-brand", success: "text-ok", error: "text-danger" }

function Toast({ data }: { data: ToastData }) {
  const timer = useRef(0)
  const left = useRef(data.duration)
  const started = useRef(0)
  const Icon = ICONS[data.tone]
  const start = () => {
    if (!Number.isFinite(left.current)) return
    clearTimeout(timer.current)
    started.current = Date.now()
    timer.current = window.setTimeout(() => toast.dismiss(data.id), Math.max(left.current, 800))
  }
  const pause = () => {
    clearTimeout(timer.current)
    left.current -= Date.now() - started.current
  }
  const begin = useRef(start)
  useEffect(() => {
    begin.current()
    return () => clearTimeout(timer.current)
  }, [])
  return (
    <li
      onPointerEnter={pause}
      onPointerLeave={start}
      className={cx("ui-toast pointer-events-auto flex w-80 items-start gap-2.5 p-3", surface)}
    >
      <Icon className={cx("mt-px size-4 shrink-0", TONES[data.tone])} />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <div className="text-[12.5px] font-medium break-words">{data.message}</div>
        {data.description && <div className="text-[12px] text-muted-foreground break-words">{data.description}</div>}
        {data.action && (
          <button
            type="button"
            onClick={() => {
              data.action?.onClick()
              toast.dismiss(data.id)
            }}
            className={cx("mt-1 justify-self-start text-[12px] font-medium text-brand hover:underline", ring)}
          >
            {data.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => toast.dismiss(data.id)}
        className={cx(
          "-m-1 grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-accent",
          ring,
        )}
      >
        <X className="size-3.5" />
      </button>
    </li>
  )
}

export function ToastHost() {
  const toasts = useSyncExternalStore(overlays.subscribe, () => overlays.get().toasts)
  return (
    <section aria-label="Notifications" aria-live="polite" data-layer-ignore>
      <ol className="pointer-events-none fixed right-4 bottom-4 z-[60] flex flex-col items-end gap-2">
        {toasts.map((t) => (
          <Toast key={t.id} data={t} />
        ))}
      </ol>
    </section>
  )
}
