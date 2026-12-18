import { commandKeys, type FlowDoc, freeTrigger, type Trigger } from "@bydefeat/defeat.studio/core"
import { CircleAlert, LoaderCircle, Workflow } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { confirm, Dialog, toast } from "../components/ui"
import { api } from "../lib/api"
import { setDirty } from "../lib/dirty"
import { consume, useIntent } from "../lib/intent"
import { go } from "../lib/route"
import { useServer } from "../lib/ws"
import { Editor, usePanel } from "./editor"
import { FLOW_NAME, flowPath, nameOf, triggerSummary } from "./graph"
import type { History } from "./history"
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
  const adding = useRef(false)
  const [dirty, setDirtySet] = useState<Set<string>>(() => new Set())
  const [newRequest, setNewRequest] = useState<number>()
  const current = useRef<{ doc?: FlowDoc }>({})
  const cache = useRef(new Map<string, History>())
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const triggers = useRef(new Map<string, { mtime: number; entry: Entry }>())
  const listing = useRef(0)
  const autoOpened = useRef(false)
  const intent = useIntent()
  const [listOpen, toggleList, setList] = usePanel("flows.list", 1100)

  const refresh = useCallback(async () => {
    const id = ++listing.current
    const files = (await api.files("flows").catch(() => [])).filter((f) => /^flows\/[\w-]+\.flow\.json$/.test(f.path))
    const list = await Promise.all(
      files.map(async (f): Promise<Entry> => {
        const cached = triggers.current.get(f.path)
        if (cached && cached.mtime === f.mtime) return cached.entry
        const n = nameOf(f.path)
        let entry: Entry
        try {
          entry = { name: n, trigger: (await readFlow(n)).trigger }
        } catch {
          entry = { name: n, broken: true }
        }
        triggers.current.set(f.path, { mtime: f.mtime, entry })
        return entry
      }),
    )
    list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }))
    if (id === listing.current) setEntries(list)
    return list
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (autoOpened.current || !entries) return
    autoOpened.current = true
    if (!file && entries[0]) go("flows", entries[0].name)
  }, [entries, file])

  useEffect(() => {
    if (!intent) return
    if (intent.type === "new-flow") {
      consume(intent.id)
      setList(true)
      setNewRequest(intent.id)
    } else if (intent.type === "flow-templates") {
      consume(intent.id)
      setGallery(true)
    }
  }, [intent, setList])

  useServer((m) => {
    if (m.type === "reconnect") return void refresh()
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

  const onDirty = useCallback((n: string, value: boolean) => {
    setDirtySet((s) => {
      if (s.has(n) === value) return s
      const next = new Set(s)
      if (value) next.add(n)
      else next.delete(n)
      return next
    })
  }, [])

  useEffect(() => {
    setDirty("flows", dirty.size > 0)
  }, [dirty])

  const forget = (n: string) => {
    cache.current.delete(n)
    onDirty(n, false)
  }

  const taken = () => new Set((entries ?? []).map((e) => e.name.toLowerCase()))
  const commands = () => new Set((entries ?? []).flatMap((e) => commandKeys(e.trigger)))

  const create = async (docs: FlowDoc[]) => {
    for (const d of docs) {
      await api.saveFlow(d)
      forget(d.name)
    }
    await refresh()
    if (docs[0]) go("flows", docs[0].name)
  }

  const rename = async (doc: FlowDoc, from: string, to: string) => {
    if (from === to) return undefined
    const caseOnly = from.toLowerCase() === to.toLowerCase()
    if (!caseOnly && taken().has(to.toLowerCase())) return "A flow with this name already exists"
    try {
      if (caseOnly) {
        await api.deleteFlow(from)
        await api.saveFlow({ ...doc, name: to }).catch(async (e) => {
          await api.saveFlow(doc).catch(() => {})
          throw e
        })
      } else {
        await api.saveFlow({ ...doc, name: to })
        await api.deleteFlow(from)
      }
    } catch (e) {
      return (e as Error).message
    }
    forget(from)
    forget(to)
    await refresh()
    if (name === from) go("flows", to)
    return undefined
  }

  const addTemplate = async (t: Template) => {
    if (adding.current) return
    adding.current = true
    const list = entries ?? []
    const present = t.flows.some((f) =>
      list.some((e) => e.name.toLowerCase() === f.name.toLowerCase() && e.trigger?.kind === f.trigger.kind),
    )
    const listens = t.flows.some((f) => f.trigger.kind === "event" || f.trigger.kind === "extension")
    if (
      present &&
      !(await confirm({
        title: `${t.title} is already in this project`,
        body: `Adding it again creates copies with new command names.${listens ? " Its event listeners would run twice, once for each copy." : ""}`,
        confirmLabel: "Add copies",
      }))
    ) {
      adding.current = false
      return
    }
    setBusy(t.id)
    const names = taken()
    const used = commands()
    const renamed: string[] = []
    const docs = t.flows.map((f) => {
      const n = uniqueName(f.name, names)
      names.add(n.toLowerCase())
      const trigger = freeTrigger(f.trigger, used)
      if (trigger !== f.trigger && triggerSummary(trigger) !== triggerSummary(f.trigger))
        renamed.push(`${triggerSummary(f.trigger)} is now ${triggerSummary(trigger)}`)
      return { ...f, name: n, trigger }
    })
    try {
      await create(docs)
      setGallery(false)
      if (renamed.length)
        toast(`Renamed ${renamed.length === 1 ? "a command" : "commands"} already in use`, {
          description: renamed.join(", "),
        })
    } catch (e) {
      toast.error("Could not add the template", { description: (e as Error).message })
    } finally {
      adding.current = false
      setBusy(undefined)
    }
  }

  const doc = loaded?.name === name ? loaded?.doc : undefined

  return (
    <div className="flex min-w-0 flex-1">
      <div className={listOpen || !(name && doc) ? "contents" : "hidden"}>
        <Sidebar
          entries={entries}
          active={name}
          dirty={dirty}
          request={newRequest}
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
            if (!source) return
            const used = commands()
            for (const k of commandKeys(source.trigger)) used.add(k)
            const copy = {
              ...source,
              name: uniqueName(`${n}-copy`, taken()),
              trigger: freeTrigger(source.trigger, used),
            }
            await create([copy]).catch(fail)
          }}
          onDelete={async (n) => {
            try {
              await api.deleteFlow(n)
            } catch (e) {
              fail(e as Error)
              return
            }
            forget(n)
            const list = await refresh()
            if (n === name) go("flows", list[0]?.name)
          }}
        />
      </div>
      {name && doc ? (
        <Editor
          key={name}
          name={name}
          doc={doc}
          current={current.current}
          cache={cache.current}
          onDirty={onDirty}
          others={entries}
          onRename={(d, to) => rename(d, name, to)}
          list={listOpen}
          onToggleList={toggleList}
        />
      ) : name && loaded?.error ? (
        <div className="grid flex-1 place-items-center p-8">
          <div className="grid max-w-md justify-items-center gap-2 text-center">
            <CircleAlert className="size-5 text-danger" />
            <p className="font-medium">Could not open {flowPath(name)}</p>
            <p className="text-muted-foreground">{loaded.error}</p>
          </div>
        </div>
      ) : name ? (
        <div className="grid flex-1 place-items-center text-muted-foreground" aria-busy="true">
          <LoaderCircle className="size-4 motion-safe:animate-spin" />
        </div>
      ) : (
        <div className="min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto grid max-w-4xl gap-6 px-8 py-12">
            <div className="grid gap-2">
              <div className="grid size-10 place-items-center rounded-lg bg-brand/10 text-brand">
                <Workflow className="size-5" />
              </div>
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
      <Dialog
        open={gallery}
        onClose={() => setGallery(false)}
        title="Flow templates"
        description="Each one adds ready-to-run flows to this project."
        className="max-w-[min(920px,92vw)]"
        bodyClassName="border-t bg-background p-4"
      >
        <div data-flow-dialog>
          <TemplateGallery onPick={addTemplate} busy={busy} />
        </div>
      </Dialog>
    </div>
  )
}

const fail = (e: Error) => toast.error(e.message)
