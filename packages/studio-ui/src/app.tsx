import { Bot as BotIcon, Moon, Sun } from "lucide-react"
import { useEffect, useState } from "react"
import { Bot } from "./bot"
import { Designer } from "./designer"
import { Flows } from "./flows"
import { api } from "./lib/api"
import { ProjectProvider, useProject } from "./lib/project"
import { go, TABS, type Tab, useRoute } from "./lib/route"
import { useTheme } from "./lib/theme"
import { useServer } from "./lib/ws"
import { Playground } from "./playground"

const LABELS: Record<Tab, string> = { designer: "Designer", flows: "Flows", playground: "Playground", bot: "Bot" }

function Mark() {
  return (
    <svg viewBox="0 0 24 24" className="size-5 text-brand" fill="none" stroke="currentColor" strokeWidth="2">
      <title>DefeatStudio</title>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
      <path d="M10 6.5h4a2.5 2.5 0 0 1 2.5 2.5v5" />
    </svg>
  )
}

function Header() {
  const { tab } = useRoute()
  const { project } = useProject()
  const [theme, toggle] = useTheme()
  const [running, setRunning] = useState(false)
  useEffect(() => {
    api.bot
      .status()
      .then((s) => setRunning(s.running))
      .catch(() => {})
  }, [])
  useServer((m) => {
    if (m.type === "bot") setRunning(m.running)
  })
  return (
    <header className="flex h-11 shrink-0 items-center gap-4 border-b bg-panel px-3">
      <div className="flex items-center gap-2 font-semibold tracking-tight">
        <Mark />
        DefeatStudio
      </div>
      <nav className="flex h-full items-stretch">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => go(t)}
            className={`relative px-3 text-[13px] transition-colors ${
              tab === t ? "text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {LABELS[t]}
            {tab === t && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-brand" />}
          </button>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-3 text-muted-foreground">
        {project && (
          <span className="truncate text-xs">
            {project.name}
            {project.defeatscript ? ` · DefeatScript ${project.defeatscript}` : " · DefeatScript not installed"}
          </span>
        )}
        <button
          type="button"
          onClick={() => go("bot")}
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs hover:bg-accent"
          aria-label={running ? "Bot running" : "Bot stopped"}
          data-tip={running ? "Bot running" : "Bot stopped"}
        >
          <BotIcon className="size-3.5" />
          <span className={`size-1.5 rounded-full ${running ? "bg-ok" : "bg-muted-foreground/40"}`} />
        </button>
        <button
          type="button"
          onClick={toggle}
          className="rounded-md p-1.5 hover:bg-accent"
          aria-label="Toggle theme"
          data-tip={theme === "dark" ? "Light theme" : "Dark theme"}
        >
          {theme === "dark" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
        </button>
      </div>
    </header>
  )
}

function Body() {
  const { tab, file } = useRoute()
  const { error } = useProject()
  if (error)
    return (
      <div className="grid flex-1 place-items-center text-muted-foreground">
        Could not reach the Studio server: {error}
      </div>
    )
  if (tab === "designer") return <Designer file={file} />
  if (tab === "flows") return <Flows file={file} />
  if (tab === "playground") return <Playground />
  return <Bot />
}

export function App() {
  return (
    <ProjectProvider>
      <div className="flex h-full flex-col">
        <Header />
        <main className="flex min-h-0 flex-1">
          <Body />
        </main>
      </div>
    </ProjectProvider>
  )
}
