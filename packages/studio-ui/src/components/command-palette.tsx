import {
  AppWindow,
  Bot,
  CornerDownLeft,
  FileCode2,
  FilePlus,
  FileSearch,
  Keyboard,
  LayoutTemplate,
  type LucideIcon,
  MessageSquare,
  Moon,
  Play,
  Search,
  Square,
  Sun,
  TerminalSquare,
  Workflow,
} from "lucide-react"
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react"
import { byName, docName, type Entry, readEntry } from "../designer/model"
import { isCode, isGenerated } from "../files/paths"
import { api, type SearchHit } from "../lib/api"
import { toggleBot, useBotState } from "../lib/bot"
import { request, reveal } from "../lib/intent"
import { type Ranked, rank } from "../lib/rank"
import { go, type Tab } from "../lib/route"
import { toggleTheme, useTheme } from "../lib/theme"
import { cx, Kbd, Portal, surface, useLayer } from "./ui"

export type Command = Ranked & {
  id: string
  group: string
  hint?: string
  icon: LucideIcon
  shortcut?: string
  run: () => void
}

const TAB_COMMANDS: { tab: Tab; label: string; icon: LucideIcon }[] = [
  { tab: "designer", label: "Designer", icon: MessageSquare },
  { tab: "flows", label: "Flows", icon: Workflow },
  { tab: "playground", label: "Playground", icon: TerminalSquare },
  { tab: "bot", label: "Bot", icon: Bot },
  { tab: "files", label: "Files", icon: FileCode2 },
]

type Files = { messages: Entry[]; flows: string[]; code: string[] }
let cachedFiles: Files | null = null

const stripFlow = (p: string) => p.replace(/^flows\//, "").replace(/\.flow\.json$/, "")

export function CommandPalette({ open, onClose, onHelp }: { open: boolean; onClose: () => void; onHelp: () => void }) {
  if (!open) return null
  return <Panel onClose={onClose} onHelp={onHelp} />
}

function Panel({ onClose, onHelp }: { onClose: () => void; onHelp: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const [files, setFiles] = useState<Files | null>(cachedFiles)
  const theme = useTheme()
  const bot = useBotState()
  useLayer(true, panel, onClose, { modal: true })

  useEffect(() => {
    input.current?.focus()
    let live = true
    Promise.all([
      api.files("messages").catch(() => []),
      api.files("flows").catch(() => []),
      api.files("commands").catch(() => []),
      api.files("slash").catch(() => []),
    ]).then(async ([messages, flows, commands, slash]) => {
      cachedFiles = {
        messages: (
          await Promise.all(messages.filter((f) => /^messages\/.+\.message\.json$/.test(f.path)).map(readEntry))
        ).sort(byName),
        flows: flows.map((f) => f.path).filter((p) => /^flows\/[\w-]+\.flow\.json$/.test(p)),
        code: [...commands, ...slash].map((f) => f.path).filter((p) => isCode(p) && !isGenerated(p)),
      }
      if (live) setFiles(cachedFiles)
    })
    return () => {
      live = false
    }
  }, [])

  const commands = useMemo<Command[]>(() => {
    const out: Command[] = TAB_COMMANDS.map((t, i) => ({
      id: `tab:${t.tab}`,
      group: "Go to",
      label: t.label,
      icon: t.icon,
      keywords: `tab open switch ${t.tab}`,
      shortcut: `Alt+${i + 1}`,
      run: () => go(t.tab),
    }))
    for (const { path: p, kind } of files?.messages ?? [])
      out.push({
        id: `file:${p}`,
        group: "Messages",
        label: docName(p),
        hint: p,
        keywords: p,
        icon: kind === "modal" ? AppWindow : MessageSquare,
        run: () => go("designer", p),
      })
    for (const p of files?.flows ?? [])
      out.push({
        id: `file:${p}`,
        group: "Flows",
        label: stripFlow(p),
        hint: p,
        keywords: p,
        icon: Workflow,
        run: () => go("flows", stripFlow(p)),
      })
    for (const p of files?.code ?? [])
      out.push({
        id: `file:${p}`,
        group: "Command files",
        label: p.slice(p.lastIndexOf("/") + 1),
        hint: p,
        keywords: p,
        icon: FileCode2,
        run: () => go("files", p),
      })
    const act = (cmd: Omit<Command, "group">) => out.push({ ...cmd, group: "Actions" })
    act({
      id: "new-message",
      label: "New message",
      icon: FilePlus,
      keywords: "create add designer",
      run: () => {
        go("designer")
        request("new-message")
      },
    })
    act({
      id: "new-modal",
      label: "New modal",
      icon: AppWindow,
      keywords: "create add designer form",
      run: () => {
        go("designer")
        request("new-modal")
      },
    })
    act({
      id: "message-templates",
      label: "Message templates",
      icon: LayoutTemplate,
      keywords: "designer gallery",
      run: () => {
        go("designer")
        request("message-templates")
      },
    })
    act({
      id: "new-flow",
      label: "New flow",
      icon: Workflow,
      keywords: "create add command",
      run: () => {
        go("flows")
        request("new-flow")
      },
    })
    act({
      id: "flow-templates",
      label: "Flow templates",
      icon: LayoutTemplate,
      keywords: "flows gallery bot",
      run: () => {
        go("flows")
        request("flow-templates")
      },
    })
    act({
      id: "theme",
      label: theme === "dark" ? "Switch to light theme" : "Switch to dark theme",
      icon: theme === "dark" ? Sun : Moon,
      keywords: "toggle theme dark light appearance",
      run: toggleTheme,
    })
    act({
      id: "bot",
      label: bot.running ? "Stop the bot" : "Start the bot",
      icon: bot.running ? Square : Play,
      keywords: "run bot npm start",
      run: () => void toggleBot(),
    })
    act({ id: "help", label: "Keyboard shortcuts", icon: Keyboard, keywords: "help keys", shortcut: "?", run: onHelp })
    return out
  }, [files, theme, bot.running, onHelp])

  const needle = query.trim()
  const [hits, setHits] = useState<{ query: string; list: SearchHit[]; truncated: boolean }>()
  useEffect(() => {
    if (needle.length < 2) return
    let live = true
    const t = setTimeout(() => {
      api
        .search(needle)
        .then((r) => live && setHits({ query: needle, list: r.results, truncated: r.truncated }))
        .catch(() => live && setHits({ query: needle, list: [], truncated: false }))
    }, 120)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [needle])
  const searching = needle.length >= 2 && hits?.query !== needle
  const found = useMemo<Command[]>(
    () =>
      needle.length >= 2 && hits?.query === needle
        ? hits.list.map((h) => ({
            id: `hit:${h.path}:${h.line}:${h.col}`,
            group: "In files",
            label: h.text,
            hint: `${h.path}:${h.line}`,
            icon: FileSearch,
            run: () => {
              if (h.path.startsWith("messages/")) go("designer", h.path)
              else if (/^flows\/[\w-]+\.flow\.json$/.test(h.path)) go("flows", stripFlow(h.path))
              else {
                go("files", h.path)
                reveal(h.path, h.line, h.col, needle.length)
              }
            },
          }))
        : [],
    [hits, needle],
  )
  const shown = useMemo(() => [...rank(commands, query), ...found], [commands, query, found])
  const current = Math.min(active, Math.max(0, shown.length - 1))

  useEffect(() => {
    list.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" })
  }, [current])

  const pick = (c?: Command) => {
    if (!c) return
    onClose()
    c.run()
  }

  const key = (e: KeyboardEvent) => {
    const move = (to: number) => {
      e.preventDefault()
      setActive(Math.max(0, Math.min(shown.length - 1, to)))
    }
    if (e.key === "ArrowDown") move(current + 1 >= shown.length ? 0 : current + 1)
    else if (e.key === "ArrowUp") move(current - 1 < 0 ? shown.length - 1 : current - 1)
    else if (e.key === "PageDown") move(current + 8)
    else if (e.key === "PageUp") move(current - 8)
    else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault()
      pick(shown[current])
    }
  }

  let lastGroup = ""
  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex justify-center px-4 pt-[12vh]">
        <div data-backdrop className="ui-fade absolute inset-0 bg-black/35" />
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          data-command-palette
          className={cx(
            "ui-rise relative flex h-fit max-h-[min(520px,72vh)] w-full max-w-[580px] flex-col overflow-hidden rounded-xl",
            surface,
          )}
        >
          <div className="flex h-12 shrink-0 items-center gap-2.5 border-b px-4">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              ref={input}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setActive(0)
              }}
              onKeyDown={key}
              placeholder="Search files, tabs, actions and text in the project"
              aria-label="Search commands"
              role="combobox"
              aria-expanded="true"
              aria-controls={id}
              aria-activedescendant={shown[current] ? `${id}-${current}` : undefined}
              className="h-full min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-muted-foreground/60"
            />
            <Kbd>Esc</Kbd>
          </div>
          <div ref={list} id={id} role="listbox" aria-label="Commands" className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {shown.map((c, i) => {
              const header = c.group !== lastGroup && !query
              lastGroup = c.group
              return (
                <div key={c.id}>
                  {header && (
                    <div className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-muted-foreground">{c.group}</div>
                  )}
                  <div
                    id={`${id}-${i}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={i === current}
                    data-index={i}
                    onPointerMove={() => i !== current && setActive(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(c)}
                    onKeyDown={() => {}}
                    className={cx(
                      "flex h-9 cursor-default items-center gap-2.5 rounded-lg px-2.5 text-[13px] select-none",
                      i === current && "bg-accent",
                    )}
                  >
                    <c.icon className={cx("size-4 shrink-0", i === current ? "text-brand" : "text-muted-foreground")} />
                    <span className="truncate">{c.label}</span>
                    {query && (
                      <span
                        className={cx(
                          "text-[11.5px] text-muted-foreground",
                          c.group === "In files" ? "ml-auto min-w-0 max-w-[45%] truncate" : "shrink-0",
                        )}
                        data-hit-path={c.group === "In files" ? c.hint : undefined}
                      >
                        {c.group === "In files" ? c.hint : c.group}
                      </span>
                    )}
                    {c.hint && !query && (
                      <span className="min-w-0 truncate text-[11.5px] text-muted-foreground">{c.hint}</span>
                    )}
                    <span className="ml-auto flex shrink-0 items-center gap-1.5">
                      {c.shortcut && <Kbd>{c.shortcut}</Kbd>}
                      {i === current && <CornerDownLeft className="size-3.5 text-muted-foreground" />}
                    </span>
                  </div>
                </div>
              )
            })}
            {!shown.length && !searching && (
              <p className="px-3 py-10 text-center text-[12.5px] text-muted-foreground">Nothing matches “{query}”</p>
            )}
          </div>
          <div className="flex h-8 shrink-0 items-center gap-3 border-t bg-background/60 px-3 text-[11.5px] text-muted-foreground">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              to move
            </span>
            <span className="flex items-center gap-1">
              <Kbd>Enter</Kbd>
              to run
            </span>
            {(!files || searching) && <span className="ml-auto">{searching ? "Searching…" : "Loading files…"}</span>}
            {!searching && needle.length >= 2 && hits?.truncated && (
              <span className="ml-auto">Showing the first {hits.list.length} matches</span>
            )}
          </div>
        </div>
      </div>
    </Portal>
  )
}
