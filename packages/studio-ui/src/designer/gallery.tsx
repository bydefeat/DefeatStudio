import { useState } from "react"
import { Dialog, Segmented } from "../components/ui"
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
  const [filter, setFilter] = useState<Filter>("all")
  const shown = TEMPLATES.filter((t) => filter === "all" || t.variant === filter)
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Templates"
      description="Start from a ready-made message. Everything stays editable."
      className="h-[min(820px,90vh)] max-w-[min(1120px,92vw)]"
      bodyClassName="border-t bg-background p-4"
      actions={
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
      }
    >
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] content-start gap-4">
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
    </Dialog>
  )
}
