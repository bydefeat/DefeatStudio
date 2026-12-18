import { Dialog, Kbd } from "./ui"

export const SHORTCUTS: { group: string; items: [string, string][] }[] = [
  {
    group: "Everywhere",
    items: [
      ["Command palette", "Ctrl+K"],
      ["Keyboard shortcuts", "?"],
      ["Designer, Flows, Playground, Bot, Files", "Alt+1 … Alt+5"],
      ["Save", "Ctrl+S"],
      ["Close a menu or dialog", "Esc"],
    ],
  },
  {
    group: "Designer",
    items: [
      ["Undo, redo", "Ctrl+Z, Ctrl+Shift+Z"],
      ["Insert a variable", "Ctrl+Space"],
      ["Rename the selected file", "F2"],
      ["Delete the selected file", "Delete"],
    ],
  },
  {
    group: "Flows",
    items: [
      ["Add a node", "/"],
      ["Undo, redo", "Ctrl+Z, Ctrl+Shift+Z"],
      ["Copy, paste, duplicate", "Ctrl+C, Ctrl+V, Ctrl+D"],
      ["Select all", "Ctrl+A"],
      ["Delete the selection", "Delete"],
      ["Select several", "Shift+drag"],
    ],
  },
  {
    group: "Playground",
    items: [
      ["Send again", "Ctrl+Enter"],
      ["Previous messages", "↑, ↓"],
      ["Autocomplete a function", "Ctrl+Space"],
    ],
  },
]

export function ShortcutHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Keyboard shortcuts"
      description="On macOS, use Cmd where Ctrl is shown."
      className="max-w-[640px]"
      bodyClassName="border-t pt-4"
    >
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2" data-shortcuts>
        {SHORTCUTS.map((g) => (
          <section key={g.group} className="grid content-start gap-1.5">
            <h3 className="text-[11.5px] font-semibold text-muted-foreground">{g.group}</h3>
            {g.items.map(([what, keys]) => (
              <div key={what} className="flex min-h-6 items-center justify-between gap-3 text-[12.5px]">
                <span>{what}</span>
                <span className="flex shrink-0 gap-1">
                  {keys.split(", ").map((k) => (
                    <Kbd key={k} className="px-1.5 leading-[18px]">
                      {k}
                    </Kbd>
                  ))}
                </span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Dialog>
  )
}
