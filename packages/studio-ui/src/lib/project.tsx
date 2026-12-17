import type { Catalog } from "@bydefeat/defeat.studio/core"
import { createContext, type ReactNode, use, useEffect, useState } from "react"
import { api, type Project } from "./api"

interface ProjectState {
  project?: Project
  catalog?: Catalog
  error?: string
}

const Context = createContext<ProjectState>({})

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ProjectState>({})
  useEffect(() => {
    Promise.all([api.project(), api.catalog()])
      .then(([project, catalog]) => setState({ project, catalog }))
      .catch((e: Error) => setState({ error: e.message }))
  }, [])
  return <Context value={state}>{children}</Context>
}

export const useProject = () => use(Context)
