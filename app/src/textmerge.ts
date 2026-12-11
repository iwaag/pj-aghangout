// Line changes for the manifest page (big_long_task p3): what a proposal
// changes, shown against the text on screen, and its change carried onto a
// newer draft without losing the newer edit. Pure functions; no DOM.

export type DiffOp = { op: 'eq' | 'del' | 'add'; line: string }

const lines = (t: string) => t.split('\n')

// The longest common subsequence of lines, as edit operations from a to b.
export function diffLines(a: string, b: string): DiffOp[] {
  const x = lines(a), y = lines(b)
  const n = x.length, m = y.length
  const L: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i]![j] = x[i] === y[j] ? L[i + 1]![j + 1]! + 1 : Math.max(L[i + 1]![j]!, L[i]![j + 1]!)
  const out: DiffOp[] = []
  let i = 0, j = 0
  while (i < n && j < m) {
    if (x[i] === y[j]) { out.push({ op: 'eq', line: x[i]! }); i++; j++ }
    else if (L[i + 1]![j]! >= L[i]![j + 1]!) out.push({ op: 'del', line: x[i++]! })
    else out.push({ op: 'add', line: y[j++]! })
  }
  while (i < n) out.push({ op: 'del', line: x[i++]! })
  while (j < m) out.push({ op: 'add', line: y[j++]! })
  return out
}

// A change from base to theirs: base lines [start, end) replaced by `with`.
interface Hunk { start: number; end: number; with: string[] }
function hunks(base: string, theirs: string): Hunk[] {
  const out: Hunk[] = []
  let bi = 0
  let cur: Hunk | null = null
  for (const d of diffLines(base, theirs)) {
    if (d.op === 'eq') { if (cur) { out.push(cur); cur = null } bi++; continue }
    if (!cur) cur = { start: bi, end: bi, with: [] }
    if (d.op === 'del') { cur.end = ++bi } else cur.with.push(d.line)
  }
  if (cur) out.push(cur)
  return out
}

// Which line of `ours` each unchanged base line became (-1: changed or gone).
function mapping(base: string, ours: string): number[] {
  const map: number[] = []
  let oi = 0
  for (const d of diffLines(base, ours)) {
    if (d.op === 'eq') { map.push(oi++) } else if (d.op === 'del') map.push(-1); else oi++
  }
  return map
}

// The change base → theirs carried onto ours. A change whose base lines ours
// also changed is not applied: it is returned as a conflict, and ours stays.
export function merge3(base: string, ours: string, theirs: string): { text: string; applied: number; conflicts: { base: string[]; theirs: string[] }[] } {
  if (base === ours) return { text: theirs, applied: theirs === base ? 0 : 1, conflicts: [] }
  if (base === theirs || ours === theirs) return { text: ours, applied: 0, conflicts: [] }
  const b = lines(base)
  const o = lines(ours)
  const map = mapping(base, ours)
  const edits: { at: number; remove: number; with: string[] }[] = []
  const conflicts: { base: string[]; theirs: string[] }[] = []
  for (const hk of hunks(base, theirs)) {
    const region = map.slice(hk.start, hk.end)
    const intact = region.every((v, k) => v >= 0 && (k === 0 || v === region[k - 1]! + 1))
    // Where the change lands in ours, and that ours did not change around it.
    const before = hk.start > 0 ? map[hk.start - 1]! : -1
    const after = hk.end < b.length ? map[hk.end]! : o.length
    const at = hk.end > hk.start ? region[0]! : before + 1
    const tight = (hk.start === 0 || before >= 0) && (hk.end >= b.length || after >= 0) && (hk.end > hk.start ? region[0] === before + 1 && region.at(-1)! + 1 === after : after === before + 1)
    if (!intact || !tight || at < 0) { conflicts.push({ base: b.slice(hk.start, hk.end), theirs: hk.with }); continue }
    edits.push({ at, remove: hk.end - hk.start, with: hk.with })
  }
  for (const e of edits.sort((x, y) => y.at - x.at)) o.splice(e.at, e.remove, ...e.with)
  return { text: o.join('\n'), applied: edits.length, conflicts }
}
