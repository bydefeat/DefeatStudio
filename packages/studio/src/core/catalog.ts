import data from "./catalog.json"
import { type Catalog, setCatalog } from "./registry"

export type { ArgKind, Catalog, CatalogArg, CatalogEvent, CatalogFunction } from "./registry"
export { findFunction, getCatalog, setCatalog } from "./registry"

export const catalog = data as Catalog
setCatalog(catalog)
