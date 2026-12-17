import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { Catalog, CatalogArg, CatalogEvent, CatalogFunction } from "../src/core/catalog"

const ref = process.argv[2] ?? "b:/Development/Web/React/defeat/apps/docs/src/generated/ref"
const out = join(import.meta.dir, "../src/core/catalog.json")

const npmName = (dir: string) => (dir === "defeatscript" ? "@bydefeat/defeatscript" : `@bydefeat/${dir.replace("-", ".")}`)
const read = (path: string) => JSON.parse(readFileSync(path, "utf8"))

type RawArg = CatalogArg & { enum?: string }
type RawFunction = {
  name: string
  module: string
  moduleTitle?: string
  tier: string
  summary: string
  usage: string
  optionalBrackets: boolean
  args: RawArg[]
  returns?: string
  output?: string
}

const functions: CatalogFunction[] = []
const events: CatalogEvent[] = []
for (const dir of readdirSync(ref).sort()) {
  const pkg = npmName(dir)
  const fnDir = join(ref, dir, "functions")
  for (const file of readdirSync(fnDir)) {
    if (file === "index.json") continue
    for (const f of Object.values(read(join(fnDir, file))) as RawFunction[])
      functions.push({
        name: f.name,
        package: pkg,
        module: f.module || dir,
        moduleTitle: f.moduleTitle || f.module || dir,
        description: f.summary,
        usage: f.usage,
        tier: f.tier,
        brackets: f.args.length === 0 ? "none" : f.optionalBrackets ? "optional" : "required",
        args: f.args.map((a) => ({
          name: a.name,
          description: a.description,
          kind: a.kind,
          optional: a.optional,
          rest: a.rest,
          ...(a.values ? { values: a.values } : {}),
        })),
        ...(f.returns ? { returns: f.returns } : {}),
        ...(f.output ? { output: f.output } : {}),
      })
  }
  try {
    for (const e of read(join(ref, dir, "events.json")) as { name: string; summary: string; intents?: string[] }[])
      events.push({ name: e.name, package: pkg, description: e.summary, intents: e.intents ?? [] })
  } catch {}
}
functions.sort((a, b) => a.name.localeCompare(b.name))
const catalog: Catalog = { functions, events }
writeFileSync(out, `${JSON.stringify(catalog)}\n`)
console.log(`${functions.length} functions, ${events.length} events -> ${out}`)
