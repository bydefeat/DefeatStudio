import { useSyncExternalStore } from "react"

export type Tab = "designer" | "flows" | "playground" | "bot"
export const TABS: Tab[] = ["designer", "flows", "playground", "bot"]

const read = () => {
  const [tab, ...rest] = location.hash.replace(/^#\/?/, "").split("/")
  return { tab: (TABS.includes(tab as Tab) ? tab : "designer") as Tab, file: rest.join("/") || undefined }
}

let current = read()
const listeners = new Set<() => void>()
addEventListener("hashchange", () => {
  current = read()
  for (const l of listeners) l()
})

export const go = (tab: Tab, file?: string) => {
  location.hash = `/${tab}${file ? `/${file}` : ""}`
}

export const useRoute = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
