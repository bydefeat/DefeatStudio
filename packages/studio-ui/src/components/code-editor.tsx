import type { CatalogFunction } from "@bydefeat/defeat.studio/core"
import {
  autocompletion,
  type Completion,
  type CompletionContext,
  closeBrackets,
  closeBracketsKeymap,
  closeCompletion,
  completionStatus,
} from "@codemirror/autocomplete"
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands"
import { bracketMatching, indentOnInput } from "@codemirror/language"
import { type Diagnostic, lintGutter, setDiagnostics } from "@codemirror/lint"
import { Compartment, EditorState, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state"
import {
  Decoration,
  type DecorationSet,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  hoverTooltip,
  keymap,
  lineNumbers,
  placeholder as placeholderText,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view"
import { useEffect, useRef } from "react"
import { useProject } from "../lib/project"

export interface CodeSpan {
  start: number
  end: number
}

export interface CodeError extends CodeSpan {
  message: string
}

export interface CodeEditorProps {
  value: string
  onChange?: (value: string) => void
  readOnly?: boolean
  errors?: CodeError[]
  highlight?: CodeSpan | null
  onCursor?: (offset: number) => void
  placeholder?: string
  className?: string
  plain?: boolean
}

const CALL = /\$[!#]{0,2}[A-Za-z_]\w*/y
const PROP = /\.[A-Za-z_]\w*/y
const NUMBER = /-?\d+(\.\d+)?(?![\w.])/y
const OPERATOR = /==|!=|>=|<=|&&|\|\||[<>]/y

const at = (re: RegExp, text: string, i: number) => {
  re.lastIndex = i
  return re.exec(text)?.[0].length ?? 0
}

export const tokenize = (text: string) => {
  const out: [number, number, string][] = []
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (text.startsWith("$c[", i)) {
      let depth = 0
      let j = i + 2
      for (; j < text.length; j++) {
        if (text[j] === "\\") j++
        else if (text[j] === "[") depth++
        else if (text[j] === "]") {
          depth--
          if (!depth) break
        }
      }
      out.push([i, Math.min(j + 1, text.length), "comment"])
      i = j + 1
      continue
    }
    if (ch === "\\" && i + 1 < text.length) {
      out.push([i, i + 2, "escape"])
      i += 2
      continue
    }
    const call = at(CALL, text, i)
    if (call) {
      out.push([i, i + call, "fn"])
      i += call
      for (let n = at(PROP, text, i); n; n = at(PROP, text, i)) {
        out.push([i, i + n, "prop"])
        i += n
      }
      continue
    }
    const op = at(OPERATOR, text, i)
    const num = /[\d-]/.test(ch ?? "") && !/[\w.]/.test(text[i - 1] ?? "") ? at(NUMBER, text, i) : 0
    const size = ch === "[" || ch === "]" || ch === ";" ? 1 : op || num || 1
    if (ch === "[" || ch === "]") out.push([i, i + 1, "bracket"])
    else if (ch === ";") out.push([i, i + 1, "sep"])
    else if (op) out.push([i, i + op, "op"])
    else if (num) out.push([i, i + num, "number"])
    i += size
  }
  return out
}

const marks = new Map(
  ["fn", "prop", "bracket", "sep", "comment", "escape", "number", "op"].map((k) => [
    k,
    Decoration.mark({ class: `cm-ds-${k}` }),
  ]),
)

const build = (text: string) => {
  const b = new RangeSetBuilder<Decoration>()
  for (const [from, to, kind] of tokenize(text)) b.add(from, to, marks.get(kind) as Decoration)
  return b.finish()
}

const defeatscript = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = build(view.state.doc.toString())
    }
    update(u: ViewUpdate) {
      if (u.docChanged) this.decorations = build(u.state.doc.toString())
    }
  },
  { decorations: (p) => p.decorations },
)

const theme = EditorView.theme({
  "&": {
    "--cm-fn": "oklch(0.5 0.2 277)",
    "--cm-prop": "oklch(0.52 0.11 200)",
    "--cm-bracket": "oklch(0.55 0 0)",
    "--cm-sep": "oklch(0.55 0.16 330)",
    "--cm-comment": "oklch(0.6 0 0)",
    "--cm-escape": "oklch(0.58 0.14 60)",
    "--cm-number": "oklch(0.55 0.15 40)",
    "--cm-op": "oklch(0.5 0.12 160)",
    "--cm-span": "oklch(0.585 0.204 277 / 0.16)",
    "--cm-span-line": "oklch(0.585 0.204 277 / 0.6)",
    height: "100%",
    fontSize: "13px",
    backgroundColor: "transparent",
    color: "var(--foreground)",
  },
  ".dark &": {
    "--cm-fn": "oklch(0.76 0.13 277)",
    "--cm-prop": "oklch(0.78 0.1 200)",
    "--cm-bracket": "oklch(0.62 0 0)",
    "--cm-sep": "oklch(0.74 0.14 330)",
    "--cm-comment": "oklch(0.55 0 0)",
    "--cm-escape": "oklch(0.8 0.13 75)",
    "--cm-number": "oklch(0.78 0.12 50)",
    "--cm-op": "oklch(0.78 0.12 160)",
    "--cm-span": "oklch(0.67 0.17 277 / 0.22)",
    "--cm-span-line": "oklch(0.67 0.17 277 / 0.7)",
  },
  ".cm-scroller": {
    fontFamily: "var(--font-sans)",
    fontVariantNumeric: "tabular-nums",
    fontVariantLigatures: "none",
    lineHeight: "1.65",
  },
  ".cm-content": { padding: "10px 0", caretColor: "var(--foreground)" },
  ".cm-placeholder": {
    color: "color-mix(in oklch, var(--muted-foreground) 58%, transparent)",
    fontStyle: "italic",
    fontWeight: "400",
  },
  ".cm-line": { padding: "0 14px 0 10px" },
  ".cm-gutters": {
    backgroundColor: "transparent",
    border: "none",
    color: "color-mix(in oklch, var(--muted-foreground) 70%, transparent)",
  },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 4px 0 14px", minWidth: "32px" },
  ".cm-activeLine": { backgroundColor: "color-mix(in oklch, var(--accent) 55%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--foreground)" },
  "&.cm-focused": { outline: "none" },
  "&.cm-focused .cm-cursor": { borderLeftColor: "var(--foreground)" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": {
    backgroundColor: "color-mix(in oklch, var(--brand) 22%, transparent) !important",
  },
  ".cm-matchingBracket": {
    backgroundColor: "color-mix(in oklch, var(--brand) 18%, transparent)",
    outline: "1px solid color-mix(in oklch, var(--brand) 45%, transparent)",
  },
  ".cm-ds-fn": { color: "var(--cm-fn)", fontWeight: "500" },
  ".cm-ds-prop": { color: "var(--cm-prop)" },
  ".cm-ds-bracket": { color: "var(--cm-bracket)" },
  ".cm-ds-sep": { color: "var(--cm-sep)", fontWeight: "600" },
  ".cm-ds-comment, .cm-ds-comment *": { color: "var(--cm-comment)", fontStyle: "italic" },
  ".cm-ds-escape": { color: "var(--cm-escape)" },
  ".cm-ds-number": { color: "var(--cm-number)" },
  ".cm-ds-op": { color: "var(--cm-op)" },
  ".cm-trace-span": {
    backgroundColor: "var(--cm-span)",
    boxShadow: "inset 0 -2px 0 var(--cm-span-line)",
    borderRadius: "2px",
  },
  ".cm-gutter-lint": { width: "14px" },
  ".cm-lint-marker": { width: "10px", height: "10px" },
  ".cm-lintRange-error": {
    backgroundImage: "none",
    textDecoration: "underline wavy var(--danger)",
    textUnderlineOffset: "3px",
    textDecorationSkipInk: "none",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--panel)",
    border: "1px solid var(--border)",
    borderRadius: "8px",
    boxShadow: "0 8px 24px -8px rgb(0 0 0 / 0.25)",
    color: "var(--foreground)",
    overflow: "hidden",
  },
  ".cm-tooltip-autocomplete > ul": { fontFamily: "inherit", maxHeight: "18em" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "3px 10px 3px 8px", lineHeight: "1.5" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "color-mix(in oklch, var(--brand) 16%, transparent)",
    color: "var(--foreground)",
  },
  ".cm-completionLabel": { color: "var(--cm-fn)" },
  ".cm-completionMatchedText": { textDecoration: "none", fontWeight: "700" },
  ".cm-completionDetail": { color: "var(--muted-foreground)", fontStyle: "normal", marginLeft: "10px" },
  ".cm-completionInfo": { padding: "8px 10px", maxWidth: "340px", lineHeight: "1.5" },
  ".cm-diagnostic": { padding: "6px 10px", borderLeft: "3px solid var(--danger)" },
  ".cm-fn-doc": { padding: "8px 10px", maxWidth: "380px", lineHeight: "1.5", fontFamily: "var(--font-sans)" },
  ".cm-fn-usage": { color: "var(--cm-fn)", fontWeight: "600", marginBottom: "4px", wordBreak: "break-word" },
  ".cm-fn-tier": { marginTop: "6px", fontSize: "11px", color: "var(--muted-foreground)" },
})

const setSpan = StateEffect.define<CodeSpan | null>()
const spanMark = Decoration.mark({ class: "cm-trace-span" })
const spanField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    let next = deco.map(tr.changes)
    for (const e of tr.effects)
      if (e.is(setSpan))
        next =
          e.value && e.value.end > e.value.start
            ? Decoration.set([spanMark.range(e.value.start, e.value.end)])
            : Decoration.none
    return next
  },
  provide: (f) => EditorView.decorations.from(f),
})

const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max))

const docNode = (fn: CatalogFunction) => {
  const node = document.createElement("div")
  node.className = "cm-fn-doc"
  const usage = document.createElement("div")
  usage.className = "cm-fn-usage"
  usage.textContent = fn.usage
  const text = document.createElement("div")
  text.textContent = fn.description
  node.append(usage, text)
  if (fn.tier !== "safe" || fn.package !== "@bydefeat/defeatscript") {
    const tier = document.createElement("div")
    tier.className = "cm-fn-tier"
    tier.textContent = [fn.package.replace("@bydefeat/", ""), fn.tier !== "safe" ? fn.tier : ""]
      .filter(Boolean)
      .join(", ")
    node.append(tier)
  }
  return node
}

export function CodeEditor({
  value,
  onChange,
  readOnly = false,
  errors,
  highlight,
  onCursor,
  placeholder,
  className = "",
  plain = false,
}: CodeEditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView>(null)
  const { catalog } = useProject()
  const functions = useRef(new Map<string, CatalogFunction>())
  const handlers = useRef({ onChange, onCursor })
  handlers.current = { onChange, onCursor }
  const initial = useRef({ value, readOnly, placeholder, errors, highlight, plain })
  initial.current = { value, readOnly, placeholder, errors, highlight, plain }
  const editable = useRef(new Compartment())
  const options = useRef<Completion[]>([])
  const keptState = useRef<{ state: EditorState; scroll: number } | null>(null)

  useEffect(() => {
    functions.current = new Map((catalog?.functions ?? []).map((f) => [f.name.toLowerCase(), f]))
    options.current = [...functions.current.values()].map((f) => ({
      label: f.name.slice(1),
      detail: f.usage.slice(f.name.length),
      type: "function",
      info: () => docNode(f),
      apply: (v: EditorView, _c: unknown, start: number, end: number) => {
        const insert = f.name.slice(1) + (f.brackets === "required" ? "[]" : "")
        const cursor = start + f.name.length - (f.brackets === "required" ? 0 : 1)
        v.dispatch({ changes: { from: start, to: end, insert }, selection: { anchor: cursor } })
      },
    }))
  }, [catalog])

  useEffect(() => {
    const lookup = (name: string) => functions.current.get(`$${name.replace(/^\$[!#]*/, "").toLowerCase()}`)
    const complete = (ctx: CompletionContext) => {
      const word = ctx.matchBefore(/\$[!#]{0,2}\w*/)
      if (!word || (word.from === word.to && !ctx.explicit)) return null
      const from = word.from + (/^\$[!#]*/.exec(word.text)?.[0].length ?? 1)
      return { from, validFor: /^\w*$/, options: options.current }
    }
    const hover = hoverTooltip((v, pos) => {
      const line = v.state.doc.lineAt(pos)
      for (const m of line.text.matchAll(/\$[!#]{0,2}[A-Za-z_]\w*/g)) {
        const from = line.from + (m.index ?? 0)
        const to = from + m[0].length
        if (pos < from || pos > to) continue
        const fn = lookup(m[0])
        if (!fn) return null
        return { pos: from, end: to, above: true, create: () => ({ dom: docNode(fn) }) }
      }
      return null
    })
    const kept = keptState.current
    keptState.current = null
    const v = new EditorView({
      parent: host.current as HTMLElement,
      state:
        kept && kept.state.doc.toString() === initial.current.value
          ? kept.state
          : EditorState.create({
              doc: initial.current.value,
              extensions: [
                lineNumbers(),
                highlightActiveLineGutter(),
                lintGutter(),
                history(),
                drawSelection(),
                indentOnInput(),
                bracketMatching(),
                closeBrackets(),
                highlightActiveLine(),
                initial.current.plain
                  ? []
                  : [
                      defeatscript,
                      autocompletion({ override: [complete], icons: false, activateOnTyping: true }),
                      hover,
                    ],
                spanField,
                theme,
                EditorView.lineWrapping,
                initial.current.placeholder ? placeholderText(initial.current.placeholder) : [],
                editable.current.of([
                  EditorState.readOnly.of(initial.current.readOnly),
                  EditorView.editable.of(!initial.current.readOnly),
                ]),
                keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
                EditorView.updateListener.of((u) => {
                  if (u.docChanged) handlers.current.onChange?.(u.state.doc.toString())
                  if (u.selectionSet) handlers.current.onCursor?.(u.state.selection.main.head)
                  if (!u.view.hasFocus && completionStatus(u.state)) queueMicrotask(() => closeCompletion(u.view))
                }),
              ],
            }),
    })
    view.current = v
    if (kept) requestAnimationFrame(() => v.scrollDOM.scrollTo({ top: kept.scroll }))
    return () => {
      keptState.current = { state: v.state, scroll: v.scrollDOM.scrollTop }
      v.destroy()
      view.current = null
    }
  }, [])

  useEffect(() => {
    const v = view.current
    if (v && v.state.doc.toString() !== value)
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } })
  }, [value])

  useEffect(() => {
    view.current?.dispatch({
      effects: editable.current.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
    })
  }, [readOnly])

  useEffect(() => {
    const v = view.current
    if (!v) return
    const max = v.state.doc.length
    const diagnostics: Diagnostic[] = (errors ?? []).map((e) => {
      const from = clamp(e.start, max)
      const to = clamp(Math.max(e.end, e.start + 1), max)
      return { from: to > from ? from : clamp(from - 1, max), to, severity: "error", message: e.message }
    })
    v.dispatch(setDiagnostics(v.state, diagnostics))
  }, [errors])

  useEffect(() => {
    const v = view.current
    if (!v) return
    const max = v.state.doc.length
    const span = highlight ? { start: clamp(highlight.start, max), end: clamp(highlight.end, max) } : null
    v.dispatch({
      effects: [setSpan.of(span), ...(span ? [EditorView.scrollIntoView(span.start, { y: "center" })] : [])],
      ...(span ? { selection: { anchor: span.start, head: span.end } } : {}),
    })
  }, [highlight])

  return <div ref={host} className={`min-h-0 overflow-hidden ${className}`} />
}
