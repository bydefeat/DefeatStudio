import { nodeAt } from "@bydefeat/defeat.studio/core"
import { EditorView } from "@codemirror/view"
import { Check, Copy, FileCode, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { CodeEditor } from "../components/code-editor"
import { IconButton } from "../components/ui"
import type { CompiledFlow } from "../lib/api"

export function CodePanel({
  result,
  selected,
  onHover,
  onPick,
  onClose,
  path,
}: {
  result?: CompiledFlow
  selected?: string
  onHover: (id?: string) => void
  onPick: (id: string) => void
  onClose: () => void
  path: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)
  const map = result?.map ?? []
  const highlight = useMemo(() => {
    const ranges = map.filter((m) => m[2] === selected)
    return ranges.length
      ? { start: Math.min(...ranges.map((r) => r[0])), end: Math.max(...ranges.map((r) => r[1])) }
      : null
  }, [map, selected])
  const errors = useMemo(
    () =>
      (result?.errors ?? []).flatMap((e) =>
        e.span ? [{ start: e.span.start, end: e.span.end, message: e.message }] : [],
      ),
    [result],
  )
  const code = result?.code ?? ""
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1200)
    return () => clearTimeout(t)
  }, [copied])
  const hover = useRef({ map, onHover })
  hover.current = { map, onHover }
  useEffect(() => {
    const el = host.current
    if (!el) return
    let last: string | undefined
    const emit = (id?: string) => {
      if (id === last) return
      last = id
      hover.current.onHover(id)
    }
    const move = (e: MouseEvent) => {
      const editor = el.querySelector(".cm-editor")
      const view = editor ? EditorView.findFromDOM(editor as HTMLElement) : null
      const pos = view?.posAtCoords({ x: e.clientX, y: e.clientY }, false)
      emit(pos === undefined || pos === null ? undefined : nodeAt(hover.current.map, pos))
    }
    const leave = () => emit(undefined)
    el.addEventListener("mousemove", move)
    el.addEventListener("mouseleave", leave)
    return () => {
      el.removeEventListener("mousemove", move)
      el.removeEventListener("mouseleave", leave)
    }
  }, [])
  return (
    <section className="flex h-full min-h-0 flex-col bg-panel" aria-label="Generated code">
      <header className="flex h-9 shrink-0 items-center gap-2 border-b pr-1.5 pl-3 text-[12px]">
        <FileCode className="size-3.5 text-muted-foreground" />
        <span className="font-medium">Generated code</span>
        <span className="truncate text-muted-foreground">{path}</span>
        {result && !result.checked && (
          <span className="text-[11.5px] text-muted-foreground">(DefeatScript not installed, graph checks only)</span>
        )}
        <div className="ml-auto flex items-center">
          <IconButton
            icon={copied ? Check : Copy}
            label="Copy code"
            onClick={() =>
              navigator.clipboard
                ?.writeText(code)
                .then(() => setCopied(true))
                .catch(() => {})
            }
          />
          <IconButton icon={X} label="Hide code" onClick={onClose} />
        </div>
      </header>
      <div ref={host} className="min-h-0 flex-1">
        {code ? (
          <CodeEditor
            value={code}
            readOnly
            errors={errors}
            highlight={highlight}
            className="h-full"
            onCursor={(offset) => {
              if (!host.current?.contains(document.activeElement)) return
              const id = nodeAt(map, offset)
              if (id && id !== selected) onPick(id)
            }}
          />
        ) : (
          <p className="p-4 text-muted-foreground">Connect a node to the trigger to generate code.</p>
        )}
      </div>
    </section>
  )
}
