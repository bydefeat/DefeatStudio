import type { FlowDoc } from "@bydefeat/defeat.studio/core"

export interface History {
  doc: FlowDoc
  past: FlowDoc[]
  future: FlowDoc[]
  saved: string
  clean: FlowDoc
  key?: string
  at: number
}

export type Action =
  | { type: "load"; doc: FlowDoc }
  | { type: "change"; doc: FlowDoc | ((doc: FlowDoc) => FlowDoc); key?: string; now: number }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "saved"; doc: FlowDoc }

const LIMIT = 200
const push = (past: FlowDoc[], doc: FlowDoc) => [...past.slice(1 - LIMIT), doc]

export const initial = (doc: FlowDoc): History => ({
  doc,
  past: [],
  future: [],
  saved: JSON.stringify(doc),
  clean: doc,
  at: 0,
})

export function reducer(s: History, a: Action): History {
  switch (a.type) {
    case "load":
      return initial(a.doc)
    case "change": {
      const doc = typeof a.doc === "function" ? a.doc(s.doc) : a.doc
      if (doc === s.doc) return s
      const merge = !!a.key && a.key === s.key && a.now - s.at < 800
      return { ...s, doc, past: merge ? s.past : push(s.past, s.doc), future: [], key: a.key, at: a.now }
    }
    case "undo": {
      const doc = s.past.at(-1)
      return doc ? { ...s, doc, past: s.past.slice(0, -1), future: [s.doc, ...s.future], key: undefined } : s
    }
    case "redo": {
      const [doc, ...future] = s.future
      return doc ? { ...s, doc, past: push(s.past, s.doc), future, key: undefined } : s
    }
    case "saved":
      return { ...s, saved: JSON.stringify(a.doc), clean: a.doc }
  }
}
