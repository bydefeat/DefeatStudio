import { type Catalog, setCatalog } from "@bydefeat/defeat.studio/core"
import { api, type Project } from "./api"
import { createStore, useStore } from "./store"
import { listen } from "./ws"

interface ProjectState {
  project?: Project
  catalog?: Catalog
  error?: string
}

const store = createStore<ProjectState>({})
let started = false
let timer = 0
let attempt = 0

const signature = (p?: Project) => (p ? `${p.defeatscript}|${p.extensions.map((e) => `${e.name}@${e.version}`)}` : "")

const load = async () => {
  clearTimeout(timer)
  try {
    const project = await api.project()
    const before = store.get()
    const catalog =
      before.catalog && signature(before.project) === signature(project) ? before.catalog : await api.catalog()
    if (catalog !== before.catalog) setCatalog(catalog)
    attempt = 0
    store.set({ project, catalog })
  } catch (e) {
    store.set((s) => (s.catalog ? s : { error: (e as Error).message }))
    timer = window.setTimeout(load, Math.min(1000 * 2 ** attempt++, 8000))
  }
}

export const startProject = () => {
  if (started) return
  started = true
  void load()
  listen((m) => {
    if (m.type === "reconnect") void load()
  })
}

export const retryProject = () => void load()

export const useProject = () => useStore(store)
