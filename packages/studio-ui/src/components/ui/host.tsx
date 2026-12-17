import { createRoot, type Root } from "react-dom/client"
import { ContextMenuHost, installContextMenu } from "./context-menu"
import { DialogHost } from "./dialog"
import { ToastHost } from "./toast"
import { TooltipHost } from "./tooltip"

function Overlays() {
  return (
    <>
      <ContextMenuHost />
      <DialogHost />
      <ToastHost />
      <TooltipHost />
    </>
  )
}

const global = globalThis as { __defeatOverlays?: Root }

if (typeof document !== "undefined" && !global.__defeatOverlays) {
  const container = document.createElement("div")
  container.dataset.overlays = ""
  document.body.append(container)
  global.__defeatOverlays = createRoot(container)
  installContextMenu()
}
global.__defeatOverlays?.render(<Overlays />)
