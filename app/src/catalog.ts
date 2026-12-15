// The カタログ view's list (catalog view): the latest braindumps first, or those matching a search word.
// "Latest" is the time of a braindump's last commit in the catalog (`updated`), as WFE's api/catalog gives it;
// a braindump without one is listed after those with one, in the order WFE gave. Search covers the whole
// catalog (path, title, tags, and the excerpt WFE sends — which can be shorter than the full text).
import type { CatalogBraindump } from './api.ts'

export const LATEST = 10
const time = (b: CatalogBraindump) => { const t = b.updated ? Date.parse(b.updated) : NaN; return Number.isNaN(t) ? null : t }

export function sortLatest(list: CatalogBraindump[]): CatalogBraindump[] {
  return list.map((b, i) => ({ b, i, t: time(b) })).sort((x, y) => (x.t === null ? 1 : 0) - (y.t === null ? 1 : 0) || (y.t ?? 0) - (x.t ?? 0) || x.i - y.i).map(x => x.b)
}
export function matches(b: CatalogBraindump, needle: string): boolean {
  const words = needle.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hay = `${b.id} ${b.title} ${(b.tags ?? []).join(' ')} ${b.excerpt}`.toLowerCase()
  return words.every(w => hay.includes(w))
}
// What the view shows: with no search word the latest `LATEST`; with one, every match (latest first).
export function catalogRows(list: CatalogBraindump[], needle: string): { rows: CatalogBraindump[]; total: number; matched: number } {
  const sorted = sortLatest(list)
  if (!needle.trim()) return { rows: sorted.slice(0, LATEST), total: list.length, matched: list.length }
  const m = sorted.filter(b => matches(b, needle))
  return { rows: m, total: list.length, matched: m.length }
}
