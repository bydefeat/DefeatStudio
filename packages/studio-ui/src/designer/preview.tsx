import {
  MessagePreview,
  ModalPreview,
  PALETTE,
  PreviewProvider,
  type Reply,
  type World,
} from "@bydefeat/defeat.preview"
import { type DesignerDoc, messageCode } from "@bydefeat/defeat.studio/core"
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleExclamationPoint,
  Copy,
  LoaderCircle,
  Monitor,
  Moon,
  Smartphone,
  Sun,
  Wand,
  X,
} from "lucide-react"
import { memo, type ReactNode, useEffect, useMemo, useState } from "react"
import { Button, cx, IconButton, Input, type MenuItem, Tabs, toast, useContextMenu } from "../components/ui"
import { ApiError, api, type CheckError } from "../lib/api"
import { loadChoice, save } from "../lib/storage"
import { mapStrings, SAMPLES, sample, substitute, usedVars } from "./model"

const vars = (dark: boolean) =>
  PALETTE.split(" ")
    .filter((c) => c.startsWith("dark:") === dark)
    .map((c) => `${c.replace(/^dark:/, "").slice(1, -1)} !important`)
    .join(";")

const FORCE = `.dc-light > * { ${vars(false)} } .dc-dark > * { ${vars(true)} }`

const world: World = {
  guild: { id: SAMPLES.$guildID ?? "1", name: "Defeat Lounge" },
  bot: { id: SAMPLES.$botID ?? "2", name: "Defeat Bot" },
  author: { id: SAMPLES.$authorID ?? "3", name: "wumpus", displayName: "Wumpus" },
  users: [{ id: "4", name: "nelly" }],
  roles: [
    { id: "5", name: "Member", color: 0x57f287 },
    { id: "6", name: "Staff", color: 0xeb459e },
  ],
  channels: [
    { id: SAMPLES.$channelID ?? "7", name: "general", type: 0 },
    { id: "8", name: "rules", type: 0 },
    { id: "9", name: "support", type: 0 },
  ],
  emojis: [],
}

export function useCopy() {
  const [copied, setCopied] = useState<string | null>(null)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(null), 1400)
    return () => clearTimeout(t)
  }, [copied])
  return [
    copied,
    (key: string, text: string) =>
      navigator.clipboard
        .writeText(text)
        .catch(() => {
          const area = Object.assign(document.createElement("textarea"), { value: text })
          document.body.append(area)
          area.select()
          document.execCommand("copy")
          area.remove()
        })
        .then(() => setCopied(key)),
  ] as const
}

type CheckState = {
  status: "checking" | "ok" | "errors" | "unavailable" | "failed"
  errors: CheckError[]
  message?: string
}

export function useCheck(code: string) {
  const [state, setState] = useState<CheckState>({ status: "checking", errors: [] })
  useEffect(() => {
    setState((s) => ({ ...s, status: "checking" }))
    let live = true
    const t = setTimeout(() => {
      api
        .check(code)
        .then((errors) => live && setState({ status: errors.length ? "errors" : "ok", errors }))
        .catch(
          (e: Error) =>
            live &&
            setState({
              status: e instanceof ApiError && e.status === 409 ? "unavailable" : "failed",
              errors: [],
              message: e.message,
            }),
        )
    }, 450)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [code])
  return state
}

const TOKEN = /(\$[A-Za-z_]\w*)|([[\];])|(\\.)/g

function Highlight({ line }: { line: string }) {
  const out: ReactNode[] = []
  let at = 0
  for (const m of line.matchAll(TOKEN)) {
    if (m.index > at) out.push(line.slice(at, m.index))
    out.push(
      <span key={m.index} className={m[1] ? "text-brand" : m[2] ? "text-muted-foreground" : "text-ok"}>
        {m[0]}
      </span>,
    )
    at = m.index + m[0].length
  }
  out.push(line.slice(at))
  return out
}

export function CodeView({ code, errors = [] }: { code: string; errors?: CheckError[] }) {
  const lines = code.split("\n").map((text, n) => ({ n: n + 1, text }))
  const bad = new Set(errors.map((e) => e.line))
  return (
    <pre className="overflow-auto py-3 font-sans text-[12.5px] leading-5 tabular-nums">
      {lines.map((l) => (
        <div key={l.n} className={cx("flex pr-4", bad.has(l.n) && "bg-danger/10")}>
          <span className="w-10 shrink-0 pr-3 text-right text-muted-foreground/50 select-none">{l.n}</span>
          <code className="font-sans whitespace-pre-wrap break-all">
            <Highlight line={l.text} />
          </code>
        </div>
      ))}
    </pre>
  )
}

function CheckStatus({ check }: { check: CheckState }) {
  if (check.status === "checking")
    return (
      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
        <LoaderCircle className="size-3.5 animate-spin" />
        Checking with DefeatScript
      </span>
    )
  if (check.status === "ok")
    return (
      <span className="inline-flex items-center gap-1.5 text-ok">
        <CircleCheck className="size-3.5" />
        DefeatScript compiles this code
      </span>
    )
  if (check.status === "unavailable")
    return <span className="text-muted-foreground">Install DefeatScript in this project to check the code.</span>
  if (check.status === "failed") return <span className="text-danger">Could not check the code: {check.message}</span>
  return (
    <span className="inline-flex items-center gap-1.5 text-danger">
      <CircleExclamationPoint className="size-3.5" />
      {check.errors.length} DefeatScript error{check.errors.length === 1 ? "" : "s"}
    </span>
  )
}

export type Vars = Record<string, string>
export type VarsUpdate = (vars: Vars) => Vars | undefined

function SampleValues({ doc, onVars }: { doc: DesignerDoc; onVars: (update: VarsUpdate) => void }) {
  const [open, setOpen] = useState(() => loadChoice("designer.samples", ["open", "closed"], "open") === "open")
  useEffect(() => save("designer.samples", open ? "open" : "closed"), [open])
  const used = usedVars(doc)
  const values = doc.vars ?? {}
  const names = [...new Set([...used, ...Object.keys(values)])]
  const set = (name: string, value: string | undefined) =>
    onVars((vars) => {
      const next = { ...vars }
      if (value === undefined) delete next[name]
      else next[name] = value
      return Object.keys(next).length ? next : undefined
    })
  const fillable = names.filter((n) => !values[n] && sample(n))
  return (
    <div className="shrink-0 border-t bg-panel">
      <div className="flex h-9 items-center gap-2 px-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex items-center gap-1.5 text-[12px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
        >
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          Sample values
          <span className="font-normal text-muted-foreground tabular-nums">{names.length}</span>
        </button>
        {open && fillable.length > 0 && (
          <Button
            variant="ghost"
            icon={Wand}
            className="ml-auto h-6 px-2 text-[11.5px]"
            onClick={() =>
              onVars((vars) => {
                const next = { ...vars }
                for (const n of fillable) next[n] ||= sample(n) ?? ""
                return next
              })
            }
          >
            Fill with samples
          </Button>
        )}
      </div>
      {open && (
        <div className="grid max-h-[min(12rem,24cqh)] grid-cols-1 gap-1.5 overflow-y-auto px-3 pb-3">
          {!names.length && (
            <p className="text-[12px] text-muted-foreground">
              Functions such as $username in your text show up here. Give them a value to see it in the preview.
            </p>
          )}
          {names.map((n) => (
            <div key={n} className="flex items-center gap-2">
              <label
                htmlFor={`var-${n}`}
                className={cx(
                  "w-[42%] min-w-0 truncate text-[12px]",
                  used.includes(n) ? "text-brand" : "text-muted-foreground line-through",
                )}
                data-tip={used.includes(n) ? undefined : `${n} is not used anymore`}
              >
                {n}
              </label>
              <Input
                id={`var-${n}`}
                value={values[n] ?? ""}
                placeholder={sample(n) ? `e.g. ${sample(n)}` : "Shown as written"}
                onChange={(e) => set(n, e.target.value)}
                className="h-6 text-[12px]"
              />
              {n in values ? (
                <IconButton icon={X} label={`Clear ${n}`} className="size-6" onClick={() => set(n, undefined)} />
              ) : (
                <span aria-hidden className="size-6 shrink-0" />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

type Part = {
  type: number
  default?: boolean
  options?: { default?: boolean }[]
  default_values?: unknown[]
  components?: Part[]
  component?: Part
  accessory?: Part
}

const defaults = (list: Part[] = []): string =>
  list
    .map(
      (c) =>
        `${c.type}${c.default ? "!" : ""}${(c.options ?? []).map((o) => (o.default ? 1 : 0)).join("")}${JSON.stringify(c.default_values ?? "")}(${defaults([...(c.components ?? []), ...(c.component ? [c.component] : []), ...(c.accessory ? [c.accessory] : [])])})`,
    )
    .join(",")

export function Preview({ doc, dark, className }: { doc: DesignerDoc; dark?: boolean; className?: string }) {
  const shown = useMemo(() => {
    const values = doc.vars ?? {}
    const f = (s: string) => substitute(s, values)
    return doc.kind === "modal" ? mapStrings(doc.modal, f) : mapStrings(doc.message, f)
  }, [doc])
  const key = useMemo(() => defaults((shown as { components?: Part[] }).components), [shown])
  return (
    <div className={cx(dark === undefined ? undefined : dark ? "dark dc-dark" : "dc-light", className)}>
      <style href="designer-preview" precedence="default">
        {FORCE}
      </style>
      <PreviewProvider world={world}>
        {doc.kind === "modal" ? (
          <ModalPreview key={key} modal={shown as Parameters<typeof ModalPreview>[0]["modal"]} className="min-h-full" />
        ) : (
          <MessagePreview key={key} message={shown as Reply} className="min-h-full" />
        )}
      </PreviewProvider>
    </div>
  )
}

export const PreviewPane = memo(function PreviewPane({
  doc,
  onVars,
  copyCode = true,
}: {
  doc: DesignerDoc
  onVars: (update: VarsUpdate) => void
  copyCode?: boolean
}) {
  const [tab, setTab] = useState<"preview" | "code" | "json">("preview")
  const [theme, setTheme] = useState(() => loadChoice("designer.preview.theme", ["dark", "light"], "dark"))
  const [width, setWidth] = useState(() => loadChoice("designer.preview.width", ["desktop", "mobile"], "desktop"))
  useEffect(() => save("designer.preview.theme", theme), [theme])
  useEffect(() => save("designer.preview.width", width), [width])
  const code = useMemo(() => messageCode(doc), [doc])
  const json = useMemo(() => JSON.stringify(doc.kind === "modal" ? doc.modal : doc.message, null, 2), [doc])
  const check = useCheck(code)
  const [copied, copy] = useCopy()
  const dark = theme === "dark"
  const menu = useContextMenu((): MenuItem[] => {
    const selection = getSelection()?.toString() ?? ""
    return [
      ...(selection
        ? [
            {
              key: "selection",
              label: "Copy selection",
              icon: Copy,
              hint: "Ctrl+C",
              onSelect: () => navigator.clipboard.writeText(selection).catch(() => {}),
            },
            { type: "separator" as const },
          ]
        : []),
      {
        key: "code",
        label: "Copy code",
        icon: Copy,
        onSelect: () => {
          copy("code", code)
          toast.success("Code copied")
        },
      },
      {
        key: "json",
        label: "Copy JSON",
        icon: Copy,
        onSelect: () => {
          copy("json", json)
          toast.success("JSON copied")
        },
      },
      ...(tab === "preview"
        ? [
            { type: "separator" as const },
            {
              key: "theme",
              label: dark ? "Preview in light theme" : "Preview in dark theme",
              icon: dark ? Sun : Moon,
              onSelect: () => setTheme(dark ? "light" : "dark"),
            },
            {
              key: "width",
              label: width === "mobile" ? "Desktop width" : "Mobile width",
              icon: width === "mobile" ? Monitor : Smartphone,
              onSelect: () => setWidth(width === "mobile" ? "desktop" : "mobile"),
            },
          ]
        : []),
    ]
  })
  return (
    <aside
      aria-label="Preview and output"
      onContextMenu={menu}
      className="flex min-h-0 flex-1 flex-col bg-background [container-type:size]"
    >
      <div className="flex h-10 shrink-0 items-stretch gap-2 border-b px-2">
        <Tabs
          label="Output"
          value={tab}
          onChange={setTab}
          items={[
            { value: "preview", label: "Preview" },
            {
              value: "code",
              label: (
                <span className="inline-flex items-center gap-1.5">
                  Code
                  {check.status === "errors" && <span className="size-1.5 rounded-full bg-danger" />}
                </span>
              ),
            },
            { value: "json", label: "JSON" },
          ]}
        />
        <div className="ml-auto flex items-center gap-0.5">
          {tab === "preview" ? (
            <>
              <IconButton
                icon={dark ? Moon : Sun}
                label={dark ? "Preview in light theme" : "Preview in dark theme"}
                onClick={() => setTheme(dark ? "light" : "dark")}
              />
              <IconButton
                icon={Monitor}
                label="Desktop width"
                active={width === "desktop"}
                onClick={() => setWidth("desktop")}
              />
              <IconButton
                icon={Smartphone}
                label="Mobile width"
                active={width === "mobile"}
                onClick={() => setWidth("mobile")}
              />
            </>
          ) : tab === "code" && !copyCode ? null : (
            <Button
              icon={copied === tab ? Check : Copy}
              onClick={() => copy(tab, tab === "code" ? code : json)}
              className="h-6"
            >
              {copied === tab ? "Copied" : tab === "code" ? "Copy code" : "Copy JSON"}
            </Button>
          )}
        </div>
      </div>
      {tab === "preview" ? (
        <>
          <div
            className={cx(
              "min-h-0 flex-1 overflow-auto",
              width === "mobile" &&
                "bg-[radial-gradient(var(--color-border)_1px,transparent_1px)] bg-[length:14px_14px] px-4 py-6",
            )}
          >
            <Preview
              doc={doc}
              dark={dark}
              className={cx(
                dark ? "bg-[#313338]" : "bg-white",
                width === "mobile"
                  ? "mx-auto min-h-[560px] w-[390px] overflow-hidden rounded-[22px] border-[6px] border-foreground/85 shadow-xl"
                  : "min-h-full",
              )}
            />
          </div>
          <SampleValues doc={doc} onVars={onVars} />
        </>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 overflow-auto bg-panel">
            {tab === "code" ? <CodeView code={code} errors={check.errors} /> : <CodeView code={json} />}
          </div>
          {tab === "code" && (
            <div className="grid max-h-48 shrink-0 gap-1 overflow-y-auto border-t bg-panel px-3 py-2 text-[12px]">
              <CheckStatus check={check} />
              {check.errors.map((e) => (
                <p key={`${e.start}-${e.message}`} className="text-danger">
                  <span className="text-muted-foreground tabular-nums">
                    {e.line}:{e.col}
                  </span>{" "}
                  {e.message}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  )
})
