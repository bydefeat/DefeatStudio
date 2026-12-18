import type { CatalogEvent } from "@bydefeat/defeat.studio/core"
import { ArrowLeft, Search, Zap } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { useProject } from "../lib/project"

export function EventMenu({
  onFire,
  disabled,
}: {
  onFire: (name: string, data?: unknown) => void
  disabled?: boolean
}) {
  const { catalog, project } = useProject()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [event, setEvent] = useState<CatalogEvent>()
  const [data, setData] = useState("")
  const [error, setError] = useState("")
  const root = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)

  const events = useMemo(() => {
    const installed = new Set(["@bydefeat/defeatscript", ...(project?.extensions ?? []).map((e) => e.name)])
    const q = query.trim().toLowerCase()
    return (catalog?.events ?? [])
      .filter((e) => installed.has(e.package))
      .filter((e) => !q || e.name.toLowerCase().includes(q) || e.description.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [catalog, project, query])

  useEffect(() => {
    if (!open) return
    search.current?.focus()
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    addEventListener("pointerdown", close)
    addEventListener("keydown", key)
    return () => {
      removeEventListener("pointerdown", close)
      removeEventListener("keydown", key)
    }
  }, [open])

  const fire = () => {
    if (!event) return
    let parsed: unknown
    if (data.trim()) {
      try {
        parsed = JSON.parse(data)
      } catch (e) {
        setError(e instanceof Error ? e.message : "Invalid JSON")
        return
      }
    }
    onFire(event.name, parsed)
    setOpen(false)
  }

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        disabled={disabled}
        aria-expanded={open}
        className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-(--dc-muted) hover:bg-(--dc-chip) hover:text-(--dc-header) disabled:opacity-40"
      >
        <Zap className="size-3.5" />
        Fire event
      </button>
      {open && (
        <div className="absolute top-full right-0 z-30 mt-1.5 w-[340px] overflow-hidden rounded-lg whitespace-normal border bg-panel text-[13px] text-foreground shadow-xl shadow-black/10">
          {event ? (
            <div className="grid gap-3 p-3">
              <button
                type="button"
                onClick={() => {
                  setEvent(undefined)
                  setError("")
                }}
                className="flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft className="size-3.5" />
                All events
              </button>
              <div>
                <div className="font-semibold">{event.name}</div>
                <p className="mt-1 text-muted-foreground">{event.description}</p>
              </div>
              <label className="grid gap-1.5">
                <span className="text-xs font-medium">Event data</span>
                <textarea
                  value={data}
                  onChange={(e) => {
                    setData(e.target.value)
                    setError("")
                  }}
                  placeholder='Optional JSON, such as {"user": "bob"}'
                  rows={4}
                  spellCheck={false}
                  className="resize-none rounded-md border bg-background px-2 py-1.5 text-xs tabular-nums outline-none focus:border-brand"
                />
                {error && <span className="text-xs text-danger">{error}</span>}
              </label>
              <button
                type="button"
                onClick={fire}
                className="flex h-8 items-center justify-center gap-1.5 rounded-md bg-primary text-xs font-medium text-primary-foreground hover:opacity-90"
              >
                <Zap className="size-3.5" />
                Fire {event.name}
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 border-b px-3">
                <Search className="size-3.5 text-muted-foreground" />
                <input
                  ref={search}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search events"
                  aria-label="Search events"
                  className="h-9 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
                />
              </div>
              <div className="max-h-80 overflow-y-auto py-1">
                {events.map((e) => (
                  <button
                    key={e.name}
                    type="button"
                    onClick={() => setEvent(e)}
                    className="grid w-full gap-0.5 px-3 py-1.5 text-left hover:bg-accent"
                  >
                    <span className="flex items-baseline gap-2">
                      <span className="font-medium">{e.name}</span>
                      {e.package !== "@bydefeat/defeatscript" && (
                        <span className="text-[11px] text-muted-foreground">{e.package.replace("@bydefeat/", "")}</span>
                      )}
                    </span>
                    <span className="line-clamp-1 text-xs text-muted-foreground">{e.description}</span>
                  </button>
                ))}
                {!events.length && <div className="px-3 py-6 text-center text-muted-foreground">No event matches.</div>}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
