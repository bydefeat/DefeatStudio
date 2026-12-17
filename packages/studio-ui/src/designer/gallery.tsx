import { X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { IconButton, Segmented } from "../components/ui"
import { Preview } from "./preview"
import { TEMPLATES, type Template } from "./templates"

type Filter = "all" | Template["variant"]

export function Gallery({
  open,
  onClose,
  onPick,
}: {
  open: boolean
  onClose: () => void
  onPick: (t: Template) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [filter, setFilter] = useState<Filter>("all")
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  const shown = TEMPLATES.filter((t) => filter === "all" || t.variant === filter)
  return (
    <dialog
      ref={ref}
      aria-labelledby="templates-title"
      onClose={onClose}
      className="m-auto h-[min(820px,90vh)] w-[min(1120px,92vw)] overflow-hidden rounded-xl border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-[2px]"
    >
      {open && (
        <div className="flex h-full flex-col">
          <header className="flex h-12 shrink-0 items-center gap-3 border-b bg-panel px-4">
            <h2 id="templates-title" className="text-[14px] font-semibold">
              Templates
            </h2>
            <Segmented
              label="Filter templates"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: "All" },
                { value: "Embed", label: "Embed" },
                { value: "Components V2", label: "Components V2" },
                { value: "Modal", label: "Modal" },
              ]}
            />
            <IconButton icon={X} label="Close templates" className="ml-auto" onClick={onClose} />
          </header>
          <ul className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(300px,1fr))] content-start gap-4 overflow-y-auto p-4">
            {shown.map((t) => (
              <li key={t.id} className="grid">
                <button
                  type="button"
                  onClick={() => onPick(t)}
                  className="group grid h-full w-full grid-rows-[auto_1fr] content-start overflow-hidden rounded-lg border bg-panel text-left outline-none transition-[border-color,box-shadow] hover:border-brand/50 hover:shadow-[0_0_0_3px_color-mix(in_oklch,var(--color-brand)_12%,transparent)] focus-visible:border-brand focus-visible:ring-3 focus-visible:ring-brand/25"
                >
                  <div className="pointer-events-none relative h-52 overflow-hidden border-b bg-[#313338]" aria-hidden>
                    <div className="w-[200%] origin-top-left scale-50">
                      <Preview doc={t.doc} dark />
                    </div>
                    <div className="absolute inset-x-0 bottom-0 h-10 bg-linear-to-b from-transparent to-[#313338]" />
                  </div>
                  <div className="grid gap-0.5 px-3 py-2.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-medium">{t.name}</span>
                      <span className="text-[11.5px] text-muted-foreground">{t.variant}</span>
                    </div>
                    <span className="text-[12px] leading-4 text-muted-foreground">{t.description}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </dialog>
  )
}
