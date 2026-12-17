import { createStore, useStore } from "./store"

const scopes = createStore<Record<string, boolean>>({})

export const setDirty = (scope: string, dirty: boolean) =>
  scopes.set((s) => (!!s[scope] === dirty ? s : { ...s, [scope]: dirty }))

export const isDirty = (scope?: string) => {
  const s = scopes.get()
  return scope ? !!s[scope] : Object.values(s).some(Boolean)
}

export const useDirty = () => useStore(scopes)

addEventListener("beforeunload", (e) => {
  if (isDirty()) e.preventDefault()
})
