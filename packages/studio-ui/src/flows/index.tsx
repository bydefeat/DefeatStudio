import type { FlowDoc, Trigger } from "@bydefeat/defeat.studio/core"
import { CircleAlert, LayoutTemplate, X } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { IconButton } from "../components/ui"
import { api } from "../lib/api"
import { go } from "../lib/route"
import { useServer } from "../lib/ws"
import { Editor } from "./editor"
import { FLOW_NAME, flowPath, nameOf } from "./graph"
import { type Entry, Sidebar, TemplateGallery, uniqueName } from "./sidebar"
import { BLANK_TRIGGERS, blankFlow, type Template } from "./templates"

const readFlow = async (name: string) => {
  const doc = JSON.parse(await api.read(flowPath(name))) as FlowDoc
  if (!doc || !Array.isArray(doc.nodes) || !Array.isArray(doc.edges) || !doc.trigger)
    throw new Error("Not a flow document")
  return doc
}

export function Flows({ file }: { file?: string }) {
  const name = file && FLOW_NAME.test(file) ? file : undefined
  const [entries, setEntries] = useState<Entry[]>()
  const [loaded, setLoaded] = useState<{ name: string; doc?: FlowDoc; error?: string }>()
  const [gallery, setGallery] = useState(false)
  const [busy, setBusy] = useState<string>()
  const current = useRef<{ doc?: FlowDoc }>({})
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const refresh = useCallback(async () => {
    const files = (await api.files("flows").catch(() => [])).filter((f) => /^flows\/[\w-]+\.flow\.json$/.test(f.path))
    const list = await Promise.all(
      files.map(async (f): Promise<Entry> => {
        const n = nameOf(f.path)
        try {
          return { name: n, trigger: (await readFlow(n)).trigger }
        } catch {
          return { name: n, broken: true }
        }
      }),
    )
    setEntries(list)
    return list
  }, [])

  useEffect(() => {
    refresh().then((list) => {
      if (!file && list[0]) go("flows", list[0].name)
    })
  }, [refresh, file])

  useServer((m) => {
    if (m.type !== "file" || !m.path.startsWith("flows/")) return
    clearTimeout(timer.current)
    timer.current = setTimeout(refresh, 150)
  })

  useEffect(() => {
    if (!name) return setLoaded(undefined)
    let stale = false
    readFlow(name)
      .then((doc) => !stale && setLoaded({ name, doc }))
      .catch((e: Error) => !stale && setLoaded({ name, error: e.message }))
    return () => {
      stale = true
    }
  }, [name])

  const taken = () => new Set((entries ?? []).map((e) => e.name))

  const create = async (docs: FlowDoc[]) => {
    for (const d of docs) await api.saveFlow(d)
    await refresh()
    if (docs[0]) go("flows", docs[0].name)
  }

  const rename = async (doc: FlowDoc, from: string, to: string) => {
    if (from === to) return undefined
    if (taken().has(to)) return "A flow with this name already exists"
    try {
      await api.saveFlow({ ...doc, name: to })
      await api.deleteFlow(from)
    } catch (e) {
      return (e as Error).message
    }
    await refresh()
    if (name === from) go("flows", to)
    return undefined
  }

  const addTemplate = async (t: Template) => {
    setBusy(t.id)
    const names = taken()
    const docs = t.flows.map((f) => {
      const n = uniqueName(f.name, names)
      names.add(n)
      return { ...f, name: n }
    })
    try {
      await create(docs)
      setGallery(false)
    } finally {
      setBusy(undefined)
    }
  }

  const doc = loaded?.name === name ? loaded?.doc : undefined

  return (
    <div className="flex min-w-0 flex-1">
      <Sidebar
        entries={entries}
        active={name}
        onOpen={(n) => go("flows", n)}
        onTemplates={() => setGallery(true)}
        onCreate={async (kind: Trigger["kind"], n) => {
          try {
            await create([blankFlow(n, BLANK_TRIGGERS[kind])])
            return undefined
          } catch (e) {
            return (e as Error).message
          }
        }}
        onRename={async (from, to) => {
          try {
            const source = from === name && current.current.doc ? current.current.doc : await readFlow(from)
            return rename(source, from, to)
          } catch (e) {
            return (e as Error).message
          }
        }}
        onDuplicate={async (n) => {
          const source =
            n === name && current.current.doc ? current.current.doc : await readFlow(n).catch(() => undefined)
          if (source) await create([{ ...source, name: uniqueName(`${n}-copy`, taken()) }])
        }}
        onDelete={async (n) => {
          await api.deleteFlow(n)
          const list = await refresh()
          if (n === name) go("flows", list[0]?.name)
        }}
      />
      {name && doc ? (
        <Editor key={name} name={name} doc={doc} current={current.current} onRename={(d, to) => rename(d, name, to)} />
      ) : name && loaded?.error ? (
        <div className="grid flex-1 place-items-center p-8">
          <div className="grid max-w-md justify-items-center gap-2 text-center">
            <CircleAlert className="size-5 text-danger" />
            <p className="font-medium">Could not open {flowPath(name)}</p>
            <p className="text-muted-foreground">{loaded.error}</p>
          </div>
        </div>
      ) : name ? (
        <div className="flex-1" />
      ) : (
        <div className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto grid max-w-4xl gap-6 px-8 py-12">
            <div className="grid gap-2">
              <h1 className="text-[22px] font-semibold tracking-tight">Build a bot with Flows</h1>
              <p className="max-w-[60ch] text-[13.5px] leading-6 text-muted-foreground">
                Wire a trigger to messages, conditions and any DefeatScript function. Saving writes a plain command file
                your bot loads on its own. Start from one of these bots, or create an empty flow from the sidebar.
              </p>
            </div>
            <TemplateGallery onPick={addTemplate} busy={busy} />
          </div>
        </div>
      )}
      {gallery && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/30 p-6 backdrop-blur-[2px]"
          data-flow-dialog
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Flow templates"
            className="flex max-h-full w-[min(920px,100%)] flex-col overflow-hidden rounded-xl border bg-background shadow-[0_24px_64px_-16px_rgb(0_0_0/0.4)]"
          >
            <div className="flex h-12 shrink-0 items-center gap-2 border-b bg-panel pr-2 pl-4">
              <LayoutTemplate className="size-4 text-muted-foreground" />
              <h2 className="text-[14px] font-semibold">Templates</h2>
              <span className="text-[12px] text-muted-foreground">
                Each one adds ready-to-run flows to this project
              </span>
              <IconButton icon={X} label="Close" className="ml-auto" onClick={() => setGallery(false)} />
            </div>
            <div className="min-h-0 overflow-y-auto p-4">
              <TemplateGallery onPick={addTemplate} busy={busy} />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
