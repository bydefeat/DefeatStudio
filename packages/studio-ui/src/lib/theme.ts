import { load, save } from "./storage"
import { createStore, useStore } from "./store"

export type Theme = "light" | "dark"

const stored = load("theme")
const store = createStore<Theme>(
  stored === "dark" || stored === "light"
    ? stored
    : matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light",
)

const apply = (theme: Theme) => {
  const root = document.documentElement
  root.classList.add("theme-switching")
  root.classList.toggle("dark", theme === "dark")
  root.style.colorScheme = theme
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("theme-switching")))
}

apply(store.get())
store.subscribe(() => {
  apply(store.get())
  save("theme", store.get())
})

export const toggleTheme = () => store.set((t) => (t === "dark" ? "light" : "dark"))

export const useTheme = () => useStore(store)
