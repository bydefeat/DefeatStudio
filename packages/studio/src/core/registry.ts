export type ArgKind = "string" | "number" | "bool" | "enum" | "any" | "lazy" | "lazyExpr" | "expr" | "source"

export interface CatalogArg {
  name: string
  description: string
  kind: ArgKind
  optional: boolean
  rest: boolean
  values?: string[]
}

export interface CatalogFunction {
  name: string
  package: string
  module: string
  moduleTitle: string
  description: string
  usage: string
  tier: string
  brackets: "none" | "optional" | "required"
  args: CatalogArg[]
  returns?: string
  output?: string
}

export interface CatalogEvent {
  name: string
  package: string
  description: string
  intents: string[]
}

export interface Catalog {
  functions: CatalogFunction[]
  events: CatalogEvent[]
}

let current: Catalog = { functions: [], events: [] }
let byName: Map<string, CatalogFunction> | undefined

export const setCatalog = (next: Catalog) => {
  current = next
  byName = undefined
}

export const getCatalog = (): Catalog => current

export const findFunction = (name: string): CatalogFunction | undefined => {
  byName ??= new Map(current.functions.map((f) => [f.name.toLowerCase(), f]))
  return byName.get((name.startsWith("$") ? name : `$${name}`).toLowerCase())
}
