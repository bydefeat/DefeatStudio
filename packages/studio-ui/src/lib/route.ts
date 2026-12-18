import { useSyncExternalStore } from "react"

export type Tab = "designer" | "flows" | "playground" | "bot" | "files"
export const TABS: Tab[] = ["designer", "flows", "playground", "bot", "files"]

export interface Route {
  tab: Tab
  file?: string
}

const decode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

export const parse = (hash: string): Route => {
  const [head = "", ...rest] = hash.replace(/^#\/?/, "").split("/")
  const tab = (TABS.includes(head as Tab) ? head : "designer") as Tab
  let file = decode(rest.join("/")) || undefined
  if (file && tab === "flows") file = /^flows\/([\w-]+)\.flow\.json$/.exec(file)?.[1] ?? file
  if (file && tab === "designer" && !file.includes("/")) file = `messages/${file}.message.json`
  if (tab === "playground" || tab === "bot") file = undefined
  return file ? { tab, file } : { tab }
}

export const href = (tab: Tab, file?: string) => `#/${tab}${file ? `/${file}` : ""}`

const hash = () => (typeof location === "undefined" ? "" : location.hash)

let current = parse(hash())
const last: Partial<Record<Tab, string>> = { [current.tab]: current.file }
const listeners = new Set<() => void>()

const update = () => {
  const next = parse(hash())
  last[next.tab] = next.file
  if (next.tab === current.tab && next.file === current.file) return
  current = next
  for (const l of [...listeners]) l()
}

if (typeof window !== "undefined") window.addEventListener("hashchange", update)

export const lastFile = (tab: Tab) => last[tab]

export const go = (tab: Tab, file?: string) => {
  const target = href(tab, file)
  if (decode(location.hash) !== target) location.hash = target.slice(1)
}

export const openTab = (tab: Tab) => go(tab, last[tab])

export const getRoute = () => current

export const useRoute = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
