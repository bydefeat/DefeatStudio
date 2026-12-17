import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import * as DS from "@bydefeat/defeatscript"
import type { DesignerDoc, MessagePayload, ModalPayload } from "../src/core/types"

export { DS }

export const registry = () => new DS.Registry(...DS.stdlib, ...DS.builtinModules)

export const errorsOf = (code: string) => {
  try {
    return DS.check(DS.parse(code), registry(), code, { allowUnsafe: true }).map((e) => e.message)
  } catch (e) {
    return [e instanceof Error ? e.message : String(e)]
  }
}

export const runText = async (code: string) => DS.run(DS.compile(code, registry()))

const guides =
  process.env.DEFEAT_DOCS_GUIDES ?? join(import.meta.dir, "../../../../../Web/React/defeat/apps/docs/reference/guides")

export const GUIDES = existsSync(guides) ? guides : undefined

export type GuideExample = {
  file: string
  input: string
  code: string
  reply?: unknown[]
  setup?: unknown[]
  after?: unknown[]
  options?: unknown
}

export function guideExamples(): GuideExample[] {
  const out: GuideExample[] = []
  const scan = (o: unknown, file: string) => {
    if (Array.isArray(o)) for (const x of o) scan(x, file)
    else if (o && typeof o === "object") {
      if ("code" in o && "input" in o) out.push({ ...(o as GuideExample), file })
      else for (const x of Object.values(o)) scan(x, file)
    }
  }
  const walk = (dir: string) => {
    for (const f of readdirSync(dir).sort()) {
      const p = join(dir, f)
      if (statSync(p).isDirectory()) walk(p)
      else scan(JSON.parse(readFileSync(p, "utf8")), p)
    }
  }
  if (GUIDES) walk(GUIDES)
  return out
}

export const docOf = (reply: Record<string, unknown>): DesignerDoc =>
  reply.modal
    ? { version: 1, kind: "modal", name: "x", modal: reply.modal as ModalPayload }
    : {
        version: 1,
        kind: "message",
        name: "x",
        message: reply as MessagePayload,
      }
