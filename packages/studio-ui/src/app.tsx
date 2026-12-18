import { Bot as BotIcon, LoaderCircle, Moon, RefreshCw, Search, Sun, TriangleAlert, WifiOff } from "lucide-react"
import {
  Activity,
  Component,
  type ComponentType,
  type ErrorInfo,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useState,
} from "react"
import { CommandPalette } from "./components/command-palette"
import { ShortcutHelp } from "./components/shortcuts"
import { Button, cx, hasLayers, isEditable, Kbd } from "./components/ui"
import { startBotStore, useBotState } from "./lib/bot"
import { useDirty } from "./lib/dirty"
import { retryProject, startProject, useProject } from "./lib/project"
import { lastFile, openTab, TABS, type Tab, useRoute } from "./lib/route"
import { useStore } from "./lib/store"
import { toggleTheme, useTheme } from "./lib/theme"
import { connection, reconnectNow } from "./lib/ws"

type View = ComponentType<{ file?: string }>

const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
const LABELS: Record<Tab, string> = {
  designer: "Designer",
  flows: "Flows",
  playground: "Playground",
  bot: "Bot",
  files: "Files",
}

const LOADERS: Record<Tab, () => Promise<{ default: View }>> = {
  designer: () => import("./designer").then((m) => ({ default: m.Designer })),
  flows: () => import("./flows").then((m) => ({ default: m.Flows })),
  playground: () => import("./playground").then((m) => ({ default: m.Playground })),
  bot: () => import("./bot").then((m) => ({ default: m.Bot })),
  files: () => import("./files").then((m) => ({ default: m.Files })),
}

const VIEWS: Record<Tab, View> = {
  designer: lazy(LOADERS.designer),
  flows: lazy(LOADERS.flows),
  playground: lazy(LOADERS.playground),
  bot: lazy(LOADERS.bot),
  files: lazy(LOADERS.files),
}

startProject()
startBotStore()

function Mark() {
  return (
    <svg viewBox="0 0 25 25" width="25" height="25" className="shrink-0" aria-hidden="true">
      <defs>
        <linearGradient id="studio-mark-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe27a" />
          <stop offset="0.24" stopColor="#ffc629" />
          <stop offset="0.52" stopColor="#f5a300" />
          <stop offset="0.76" stopColor="#e08600" />
          <stop offset="1" stopColor="#a35400" />
        </linearGradient>
      </defs>
      <path
        transform="scale(0.0477099)"
        fill="url(#studio-mark-sky)"
        d="M147 0H377C426 0 451 5 473 20C486 29 495 38 504 51C519 73 524 98 524 147V377C524 426 519 451 504 473C495 486 486 495 473 504C451 519 426 524 377 524H147C98 524 73 519 51 504C38 495 29 486 20 473C5 451 0 426 0 377V147C0 98 5 73 20 51C29 38 38 29 51 20C73 5 98 0 147 0Z"
      />
      <path
        transform="translate(6 5)"
        fill="#fff"
        shapeRendering="crispEdges"
        d="M2 0h9v2h-9zM1 3h11v1h-11zM0 4h13v2h-13zM0 6h5v2h-5zM8 6h5v2h-5zM0 8h6v1h-6zM7 8h6v1h-6zM1 9h5v2h-5zM7 9h5v2h-5zM2 11h4v1h-4zM7 11h4v1h-4zM3 12h3v1h-3zM7 12h3v1h-3zM4 13h2v1h-2zM7 13h2v1h-2zM5 14h1v1h-1zM7 14h1v1h-1z"
      />
    </svg>
  )
}

function Header({ onPalette }: { onPalette: () => void }) {
  const { tab } = useRoute()
  const { project } = useProject()
  const theme = useTheme()
  const bot = useBotState()
  const dirty = useDirty()
  return (
    <header className="flex h-11 shrink-0 items-center gap-4 border-b bg-panel px-3">
      <div className="flex shrink-0 items-center gap-2 text-[13.5px] font-semibold tracking-tight whitespace-nowrap">
        <Mark />
        DefeatStudio
      </div>
      <nav className="flex h-full shrink-0 items-stretch" aria-label="Studio">
        {TABS.map((t, i) => (
          <button
            key={t}
            type="button"
            aria-current={tab === t ? "page" : undefined}
            data-tab={t}
            onClick={() => openTab(t)}
            data-tip={LABELS[t]}
            data-tip-kbd={`Alt+${i + 1}`}
            className={cx(
              "relative flex items-center gap-1.5 px-3 text-[13px] transition-colors outline-none focus-visible:bg-accent",
              tab === t ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {LABELS[t]}
            {dirty[t] && (
              <span className="size-1.5 rounded-full bg-brand" data-unsaved={t}>
                <span className="sr-only">, edited</span>
              </span>
            )}
            {tab === t && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-brand" />}
          </button>
        ))}
      </nav>
      <div className="ml-auto flex min-w-0 items-center gap-1 text-muted-foreground">
        {project && (
          <span className="mr-2 flex min-w-0 items-center gap-1.5 text-xs">
            <span className="truncate font-medium text-foreground/80">{project.name}</span>
            {project.defeatscript ? (
              <span className="hidden shrink-0 tabular-nums lg:inline">DefeatScript {project.defeatscript}</span>
            ) : (
              <span
                className="flex shrink-0 items-center gap-1 rounded-full bg-[oklch(0.75_0.15_75/0.15)] px-2 py-0.5 font-medium text-[oklch(0.5_0.12_65)] dark:text-[oklch(0.85_0.12_80)]"
                data-tip="Run npm i @bydefeat/defeatscript in the project, then reload"
              >
                <TriangleAlert className="size-3" />
                DefeatScript not installed
              </span>
            )}
          </span>
        )}
        <button
          type="button"
          onClick={onPalette}
          aria-label="Search"
          aria-keyshortcuts="Control+K Meta+K"
          className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border bg-background px-2 text-xs whitespace-nowrap transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50"
        >
          <Search className="size-3.5" />
          <span className="hidden lg:inline">Search</span>
          <Kbd className="ml-1 bg-panel leading-4">{MAC ? "⌘K" : "Ctrl K"}</Kbd>
        </button>
        <button
          type="button"
          onClick={() => openTab("bot")}
          className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50"
          aria-label={bot.running ? "Bot running" : "Bot stopped"}
          data-tip={bot.running ? "Bot running" : "Bot stopped"}
        >
          <BotIcon className="size-3.5" />
          <span className={cx("size-1.5 rounded-full", bot.running ? "bg-ok" : "bg-muted-foreground/40")} />
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          className="grid size-7 place-items-center rounded-md transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50"
          aria-label="Toggle theme"
          data-tip={theme === "dark" ? "Light theme" : "Dark theme"}
        >
          {theme === "dark" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
        </button>
      </div>
    </header>
  )
}

function ConnectionBanner() {
  const c = useStore(connection)
  if (c.state !== "closed" || !c.opened) return null
  return (
    <div
      role="status"
      data-connection="closed"
      className="flex h-8 shrink-0 items-center justify-center gap-2 border-b bg-[oklch(0.96_0.05_85)] text-[12.5px] text-[oklch(0.38_0.09_70)] dark:bg-[oklch(0.3_0.05_80)] dark:text-[oklch(0.92_0.06_85)]"
    >
      <WifiOff className="size-3.5" />
      Lost the connection to the Studio server. Reconnecting…
      <button
        type="button"
        onClick={reconnectNow}
        className="rounded px-1.5 font-medium underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-current/40"
      >
        Retry now
      </button>
    </div>
  )
}

function Skeleton({ sidebar }: { sidebar: boolean }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1" role="status" aria-label="Loading">
      {sidebar && (
        <div className="flex w-60 shrink-0 flex-col gap-2 border-r bg-panel p-3">
          <div className="h-4 w-24 rounded bg-accent motion-safe:animate-pulse" />
          {[70, 55, 80, 60, 45].map((w) => (
            <div key={w} className="h-6 rounded-md bg-accent/60 motion-safe:animate-pulse" style={{ width: `${w}%` }} />
          ))}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-11 shrink-0 items-center gap-2 border-b bg-panel px-3">
          <div className="h-4 w-32 rounded bg-accent motion-safe:animate-pulse" />
          <div className="ml-auto h-6 w-20 rounded-md bg-accent motion-safe:animate-pulse" />
        </div>
        <div className="flex-1" />
      </div>
    </div>
  )
}

class Boundary extends Component<{ name: string; children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="grid flex-1 place-items-center p-8" role="alert">
        <div className="grid max-w-md justify-items-start gap-3">
          <TriangleAlert className="size-5 text-danger" />
          <h2 className="text-[15px] font-semibold">{this.props.name} stopped working</h2>
          <p className="leading-5 break-words text-muted-foreground">{this.state.error.message}</p>
          <Button icon={RefreshCw} onClick={() => this.setState({ error: undefined })}>
            Reload {this.props.name}
          </Button>
        </div>
      </div>
    )
  }
}

function Unreachable({ error }: { error: string }) {
  return (
    <div className="grid flex-1 place-items-center p-8" role="alert">
      <div className="grid max-w-md justify-items-start gap-3">
        <div className="grid size-10 place-items-center rounded-lg bg-danger/10 text-danger">
          <WifiOff className="size-5" />
        </div>
        <h1 className="text-lg font-semibold tracking-tight">Cannot reach the Studio server</h1>
        <p className="leading-5 text-muted-foreground">
          Start it again with <span className="font-medium text-foreground">npx defeat studio</span> in your project.
          This page reconnects on its own.
        </p>
        <p className="text-[12px] break-words text-muted-foreground/80">{error}</p>
        <Button icon={RefreshCw} onClick={retryProject}>
          Try again
        </Button>
      </div>
    </div>
  )
}

const idle = (f: () => void) =>
  typeof requestIdleCallback === "function" ? requestIdleCallback(f, { timeout: 2000 }) : setTimeout(f, 300)

function Body() {
  const { tab } = useRoute()
  const { catalog, error } = useProject()
  const [visited, setVisited] = useState<Tab[]>([tab])
  if (!visited.includes(tab)) setVisited([...visited, tab])
  useEffect(() => {
    if (!catalog) return
    let cancelled = false
    idle(() => {
      if (!cancelled) for (const t of TABS) void LOADERS[t]()
    })
    return () => {
      cancelled = true
    }
  }, [catalog])
  if (!catalog)
    return error ? (
      <Unreachable error={error} />
    ) : (
      <div className="grid flex-1 place-items-center text-muted-foreground" role="status" aria-label="Loading">
        <LoaderCircle className="size-4 motion-safe:animate-spin" />
      </div>
    )
  return TABS.filter((t) => visited.includes(t)).map((t) => {
    const View = VIEWS[t]
    return (
      <Activity key={t} mode={t === tab ? "visible" : "hidden"} name={t}>
        <Boundary name={LABELS[t]}>
          <Suspense fallback={<Skeleton sidebar={t === "designer" || t === "flows" || t === "files"} />}>
            <View file={lastFile(t)} />
          </Suspense>
        </Boundary>
      </Activity>
    )
  })
}

export function App() {
  const [palette, setPalette] = useState(false)
  const [help, setHelp] = useState(false)
  const openHelp = useCallback(() => setHelp(true), [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      const mod = e.ctrlKey || e.metaKey
      if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setPalette((p) => !p)
        return
      }
      if (hasLayers() || document.querySelector('[aria-modal="true"]')) return
      if (e.altKey && !mod && !e.shiftKey && /^Digit[1-5]$/.test(e.code)) {
        e.preventDefault()
        openTab(TABS[Number(e.code.slice(5)) - 1] as Tab)
      } else if (e.key === "?" && !mod && !e.altKey && !isEditable(e.target)) {
        e.preventDefault()
        setHelp(true)
      }
    }
    addEventListener("keydown", key)
    return () => removeEventListener("keydown", key)
  }, [])
  return (
    <div className="flex h-full flex-col">
      <Header onPalette={() => setPalette(true)} />
      <ConnectionBanner />
      <main className="flex min-h-0 min-w-0 flex-1 *:min-w-0">
        <Body />
      </main>
      <CommandPalette open={palette} onClose={() => setPalette(false)} onHelp={openHelp} />
      <ShortcutHelp open={help} onClose={() => setHelp(false)} />
    </div>
  )
}
