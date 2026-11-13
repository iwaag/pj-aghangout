// The fixture's stand-in for WFE's challenge routes (WFE docs/challenges.md,
// challenge p1, p3): each challenge is a directory whose revisions are full
// snapshots (fake commits) — summary fields, source files and trials
// (wedo/<trial>/…). A pinned read is the snapshot of that commit; a write
// conflicts only where it writes (the summary, a file it replaces); the same
// request once; the journal's publication states. Seeded with:
//
// - ch-0001 (gimmickimg, open): first in the layout before p3
//   (challenges/ch-0001.md, evidence/ch-0001/edge-remnants.png), then moved,
//   then source input/voice.wav, then three trials — matting-failed (summary
//   with an image, a take and a link to ../../input/voice.wav), sam-idea
//   (summary only), raw-outputs (files only, added last);
// - ch-0002 (forge, open), ch-0003 (aghangout, resolved);
// - lab-parked (custom state "parked"), vague-idea (summary without state),
//   steam-game (no summary at all).
//
// Control: POST /fixture/challenges {unsynced: n} makes the next n writes
// accepted but unsynced (retry publishes them); {later: id} saves a newer
// summary of that challenge as another writer; {laterTrial: [id, trial]}
// writes that trial's summary as another writer. GET /fixture/challenges
// says how many writes happened.
import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname } from 'node:path'

interface Summary { title: string; state: string | null; projects: string[]; body: string }
interface Rev { commit: string; at: string; by: string; subject: string; source: string | null; legacy: boolean; summary: Summary | null; files: Map<string, Buffer>; changed: string[] }
interface Rec { id: string; revs: Rev[] }
interface Op { id: number; request: string; kind: 'create' | 'edit'; challenge: string; base: string | null; fields: Partial<Summary>; files: { name: string; bytes: Buffer }[]; trial: string | null; actor: string; state: string; commit: string | null; current: string | null; error: string | null; created: string; updated: string; source: string | null }

const recs = new Map<string, Rec>()
const ops: Op[] = []
let n = 0, opId = 0, writes = 0, unsyncedNext = 0
const now = () => new Date().toISOString()
const commitOf = (s: string) => createHash('sha1').update(`${s}:${++n}`).digest('hex')
const sha = (t: string) => createHash('sha256').update(t).digest('hex')
const textOf = (id: string, s: Summary) => `---\nid: ${id}\ntitle: ${s.title}\n${s.state !== null ? `state: ${s.state}\n` : ''}projects: [${s.projects.join(', ')}]\n---\n\n${s.body}\n`
// A 1×1 PNG and a tiny WAV, for images and players.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const WAV = (() => { const b = Buffer.alloc(44 + 800); b.write('RIFF', 0); b.writeUInt32LE(36 + 800, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(800, 40); b.fill(128, 44); return b })()

function add(id: string, o: { by: string; hoursAgo: number; subject: string; legacy?: boolean; summary?: Summary | null; set?: Record<string, Buffer | string>; source?: string | null }) {
  const r = recs.get(id) ?? { id, revs: [] }
  const prev = r.revs.at(-1)
  const files = new Map(prev?.files ?? [])
  const changed: string[] = []
  for (const [k, v] of Object.entries(o.set ?? {})) { files.set(k, Buffer.isBuffer(v) ? v : Buffer.from(v)); changed.push(k) }
  const summary = o.summary === undefined ? prev?.summary ?? null : o.summary
  if (o.summary !== undefined) changed.push('summary.md')
  r.revs.push({ commit: commitOf(id), at: new Date(Date.now() - o.hoursAgo * 3600_000).toISOString(), by: o.by, subject: o.subject, source: o.source ?? null, legacy: !!o.legacy, summary, files, changed })
  recs.set(id, r)
}
const first = { title: '画像から切り出したオブジェクトの縁に周辺画像が残る', state: 'open', projects: ['gimmickimg'] }
add('ch-0001', { by: 'front-agent', hoursAgo: 26, subject: 'Record ch-0001', legacy: true, summary: { ...first, body: '切り出したキノコの周辺の画像が少し残っていて、合成・アニメーションで違和感が出る。\n\n- 出どころ: 会話の #310\n- 案: SAMによる精密マスク\n\n![縁の残り](../evidence/ch-0001/edge-remnants.png)' }, set: { 'evidence/edge-remnants.png': PNG } })
add('ch-0001', { by: 'Omni Agent (challenge p3 migration)', hoursAgo: 25, subject: 'Move every challenge into its own directory (challenge p3)', summary: { ...first, body: '切り出したキノコの周辺の画像が少し残っていて、合成・アニメーションで違和感が出る。\n\n- 出どころ: 会話の #310\n- 案: SAMによる精密マスク\n\n![縁の残り](evidence/edge-remnants.png)\n\n入力の音声: [voice.wav](input/voice.wav)' } })
add('ch-0001', { by: 'iwaag', hoursAgo: 24, subject: 'Update files of ch-0001: input/voice.wav', set: { 'input/voice.wav': WAV } })
add('ch-0001', { by: 'forge-agent', hoursAgo: 23, subject: 'Record work in ch-0001: wedo/matting-failed', set: {
  'wedo/matting-failed/summary.md': '# rembg でのマット抽出（うまくいかなかった）\n\n**試したこと**: rembg で切り抜き、縁を1px削った。\n\n![結果](out/result.png)\n\n- 音の比較: [take1](out/take1.wav) と [元の入力](../../input/voice.wav)\n- [実行ログ](run.log)\n\n<script>alert(1)</script> と [危ないリンク](javascript:alert(1)) はそのまま文字。\n',
  'wedo/matting-failed/out/result.png': PNG, 'wedo/matting-failed/out/take1.wav': WAV, 'wedo/matting-failed/run.log': 'rembg 2.0.57\nedges: still 3px halo\n' } })
add('ch-0001', { by: 'archsage-agent', hoursAgo: 22, subject: 'Record work in ch-0001: wedo/sam-idea', set: { 'wedo/sam-idea/summary.md': '# SAMで精密マスク（アイディア）\n\nまだ試していない。楕円ではなく SAM のマスクを使えば背景が残らないはず。\n' } })
add('ch-0001', { by: 'gimmickimg-agent', hoursAgo: 21, subject: 'Record work in ch-0001: wedo/raw-outputs', set: { 'wedo/raw-outputs/frames/f001.png': PNG, 'wedo/raw-outputs/notes.txt': 'frames only, no summary yet\n' } })
add('ch-0002', { by: 'forge-agent', hoursAgo: 30, subject: 'Record ch-0002', summary: { title: 'Reference images cannot be passed to video-minimax', state: 'open', projects: ['forge', 'gimmickimg'], body: 'image-to-video needs another route.' } })
add('ch-0003', { by: 'iwaag', hoursAgo: 70, subject: 'Record ch-0003', summary: { title: '(fixture) resolved: slow first render', state: 'resolved', projects: ['aghangout'], body: 'Resolved by caching.' } })
add('lab-parked', { by: 'Someone By Hand', hoursAgo: 80, subject: 'Add by hand', summary: { title: '(fixture) parked by the lab', state: 'parked', projects: ['aghangout'], body: 'A state of the lab\'s own.' } })
add('vague-idea', { by: 'Someone By Hand', hoursAgo: 81, subject: 'Add by hand', summary: { title: '(fixture) a summary without a state', state: null, projects: [], body: 'No state was written.' } })
add('steam-game', { by: 'Someone By Hand', hoursAgo: 82, subject: 'Add by hand', summary: null, set: { 'notes.md': 'スチームパンクのすごく面白いゲーム' } })

const latestOf = (r: Rec) => r.revs.at(-1)!
const kindOf = (s: string | null) => s === null ? 'unspecified' : ['open', 'resolved', 'withdrawn'].includes(s) ? s : 'custom'
// Who created and last changed the paths matching, up to a revision.
function people(r: Rev[], match: (p: string) => boolean) {
  const mine = r.filter(v => v.changed.some(match))
  const p = (v: Rev | undefined) => v ? { at: v.at, by: v.by, commit: v.commit } : { at: '', by: '', commit: '' }
  return { commit: mine.at(-1)?.commit ?? '', created: p(mine[0]), updated: p(mine.at(-1)) }
}
const titleOf = (md: string) => /^#\s+(.+)$/m.exec(md)?.[1]?.trim() ?? null

const view = (r: Rec, rev: Rev = latestOf(r)) => {
  const upTo = r.revs.slice(0, r.revs.indexOf(rev) + 1)
  const pathOf = (name: string) => rev.legacy ? `evidence/${r.id}/${name.replace(/^evidence\//, '')}` : `challenges/${r.id}/${name}`
  const all = [...rev.files].map(([name, b]) => ({ name, path: pathOf(name), size: b.length }))
  const trials = [...new Set(all.filter(f => /^wedo\/[^/]+\//.test(f.name)).map(f => f.name.split('/')[1]!))].sort().map(t => {
    const files = all.filter(f => f.name.startsWith(`wedo/${t}/`))
    const s = rev.files.get(`wedo/${t}/summary.md`)
    return { name: t, dir: `wedo/${t}`, files, summary: s ? { name: `wedo/${t}/summary.md`, path: pathOf(`wedo/${t}/summary.md`), title: titleOf(s.toString()), body: s.toString().trim(), extra: {} } : null, ...people(upTo, p => p.startsWith(`wedo/${t}/`)) }
  })
  const s = rev.summary
  const who = people(upTo, () => true)
  return {
    id: r.id, layout: rev.legacy ? 'legacy' : 'directory', dir: `challenges/${r.id}`, path: rev.legacy ? `challenges/${r.id}.md` : `challenges/${r.id}/summary.md`, summary: !!s,
    title: s?.title ?? r.id, state: s?.state ?? null, stateKind: kindOf(s?.state ?? null), projects: s?.projects ?? [], body: s?.body ?? '', extra: {},
    commit: rev.commit, sha256: sha(s ? textOf(r.id, s) : r.id), created: who.created, updated: who.updated,
    files: all.filter(f => !/^wedo\/[^/]+\//.test(f.name)), trials,
  }
}
const opView = (o: Op) => ({ ...o, files: o.files.map(f => ({ name: f.name, sha256: sha(f.bytes.toString('base64')), size: f.bytes.length })), paths: [...(Object.keys(o.fields).length ? ['summary.md'] : []), ...o.files.map(f => f.name)] })

// What a message carries: each named challenge pinned (the commit named, or
// the current one). Throws a refusal the route answers with.
export function pinAttachments(list: unknown): { kind: 'challenge'; id: string; commit: string; title: string; sha256: string }[] {
  if (!Array.isArray(list)) return []
  return list.map(x => {
    const [id, at] = String(x).split('@')
    const r = recs.get(id!)
    if (!r) throw Object.assign(new Error(`no challenge ${id}`), { status: 404 })
    const rev = at ? r.revs.find(v => v.commit.startsWith(at)) : latestOf(r)
    if (!rev) throw Object.assign(new Error(`no commit ${at} in the challenge repository`), { status: 404 })
    const v = view(r, rev)
    return { kind: 'challenge' as const, id: r.id, commit: rev.commit, title: v.title, sha256: v.sha256 }
  })
}
// The view of a message's attachments: the latest revision beside each.
export function attachmentViews(list: { id: string; commit: string; title: string; sha256: string }[] | undefined) {
  return (list ?? []).map(a => { const r = recs.get(a.id); const cur = r && view(r); return { kind: 'challenge', ...a, latest: cur ? { commit: cur.commit, title: cur.title, state: cur.state } : null } })
}

function write(o: Omit<Op, 'id' | 'state' | 'commit' | 'current' | 'error' | 'created' | 'updated'>) {
  writes++
  const op: Op = { ...o, id: ++opId, state: 'pending', commit: null, current: null, error: null, created: now(), updated: now() }
  ops.push(op)
  if (unsyncedNext > 0) { unsyncedNext--; op.state = 'unsynced'; op.error = 'push failed: the fixture says the repository is unreachable'; return op }
  publish(op)
  return op
}
// The names a write changes, and whether any changed after its base.
const writesTo = (o: { fields: Partial<Summary>; files: { name: string }[] }) => [...(Object.keys(o.fields).length ? ['summary.md'] : []), ...o.files.map(f => f.name)]
function changedSince(r: Rec, base: string | null, names: string[]): string[] {
  const i = base ? r.revs.findIndex(v => v.commit === base) : -1
  return [...new Set(r.revs.slice(i + 1).flatMap(v => v.changed).filter(c => names.includes(c)))]
}
function publish(op: Op) {
  const r = recs.get(op.challenge)
  if (op.kind === 'edit' && r && op.base && changedSince(r, op.base, writesTo(op)).length) { op.state = 'conflict'; op.current = latestOf(r).commit; op.error = `${op.challenge} changed on the remote where this write writes`; return }
  const prev = r ? latestOf(r) : null
  const summary = op.kind === 'create' ? { title: op.fields.title!, state: op.fields.state ?? 'open', projects: op.fields.projects ?? [], body: op.fields.body ?? '' } : Object.keys(op.fields).length ? { ...(prev?.summary ?? { title: op.challenge, state: null, projects: [], body: '' }), ...op.fields } : undefined
  const verb = op.kind === 'create' ? 'Record' : op.fields.state !== undefined && prev?.summary?.state !== op.fields.state ? ({ open: 'Reopen', resolved: 'Resolve', withdrawn: 'Withdraw' } as Record<string, string>)[op.fields.state ?? ''] ?? 'Set state of' : Object.keys(op.fields).length ? 'Edit' : 'Record work in'
  add(op.challenge, { by: op.actor, hoursAgo: 0, subject: `${verb} ${op.challenge}: ${op.trial ? `wedo/${op.trial}` : summary?.title ?? ''}`, source: op.source, ...(summary ? { summary } : {}), set: Object.fromEntries(op.files.map(f => [f.name, f.bytes])) })
  op.state = 'published'; op.commit = latestOf(recs.get(op.challenge)!).commit; op.updated = now()
}
const result = (op: Op, duplicate: boolean) => ({ operation: opView(op), duplicate, record: op.state === 'published' ? view(recs.get(op.challenge)!) : null, publication: { state: op.state, commit: op.commit, error: op.error, repository: 'fixture' } })

export async function challengeControl(req: IncomingMessage, res: ServerResponse, b: Record<string, unknown>, send: (res: ServerResponse, status: number, data: unknown) => void) {
  if (req.method === 'GET') return send(res, 200, { writes, open: ops.filter(o => o.state !== 'published').length })
  if (typeof b.unsynced === 'number') unsyncedNext = b.unsynced
  if (typeof b.later === 'string' && recs.has(b.later)) {
    const p = latestOf(recs.get(b.later)!).summary!
    add(b.later, { by: 'forge-agent', hoursAgo: 0, subject: `Edit ${b.later}: ${p.title}`, summary: { ...p, body: `${p.body}\n\n(another writer's addition)` } })
  }
  if (Array.isArray(b.laterTrial) && recs.has(String(b.laterTrial[0]))) add(String(b.laterTrial[0]), { by: 'forge-agent', hoursAgo: 0, subject: `Record work in ${b.laterTrial[0]}: wedo/${b.laterTrial[1]}`, set: { [`wedo/${b.laterTrial[1]}/summary.md`]: '# written first by another writer\n' } })
  return send(res, 200, { unsynced: unsyncedNext, writes })
}

const MIME: Record<string, string> = { '.png': 'image/png', '.wav': 'audio/wav', '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8' }
const files = (b: Record<string, unknown>, prefix: string) => Array.isArray(b.files) ? (b.files as { name: string; base64: string }[]).map(f => ({ name: prefix + f.name, bytes: Buffer.from(f.base64, 'base64') })) : []

export async function challengeRoute(req: IncomingMessage, res: ServerResponse, url: URL, body: () => Promise<Record<string, unknown>>, send: (res: ServerResponse, status: number, data: unknown) => void) {
  const method = req.method ?? 'GET'
  const parts = url.pathname.split('/').map(decodeURIComponent)
  const [, , , , id, sub, name] = parts
  const q = url.searchParams
  if (!id && method === 'GET') {
    const words = (q.get('text') ?? '').toLowerCase().split(/\s+/).filter(Boolean), project = q.get('project'), state = q.get('state') ?? 'all'
    const views = [...recs.values()].map(r => view(r))
    const trialText = (t: ReturnType<typeof view>['trials'][number]) => `${t.name} ${t.summary?.body ?? ''}`.toLowerCase()
    const match = (v: ReturnType<typeof view>) => words.every(w => `${v.id} ${v.title} ${v.body} ${v.projects.join(' ')}`.toLowerCase().includes(w) || v.trials.some(t => trialText(t).includes(w))) && (!project || v.projects.includes(project))
    const all = views.filter(match)
    const counts: Record<string, number> = { open: 0, resolved: 0, withdrawn: 0, custom: 0, unspecified: 0 }
    const custom = new Map<string, number>()
    for (const v of all) { counts[v.stateKind]!++; if (v.stateKind === 'custom') custom.set(v.state!, (custom.get(v.state!) ?? 0) + 1) }
    const rows = all.filter(v => state === 'all' || (state in counts ? v.stateKind === state : v.state === state)).sort((a, b) => b.updated.at.localeCompare(a.updated.at))
    const projects = new Map<string, number>()
    for (const v of views) for (const p of v.projects) projects.set(p, (projects.get(p) ?? 0) + 1)
    return send(res, 200, { person: 'iwaag', disabled: null, status: { repository: { url: 'fixture', web: null, branch: 'main' }, head: 'f1x7ure', fetched: now(), problem: null }, counts, custom: [...custom].map(([s, count]) => ({ state: s, count })), total: rows.length, offset: 0,
      projects: [...projects].sort().map(([project, count]) => ({ project, count })),
      challenges: rows.map(v => words.length ? { ...v, matches: v.trials.filter(t => words.some(w => trialText(t).includes(w))).map(t => ({ trial: t.name, title: t.summary?.title ?? null, excerpt: t.summary ? t.summary.body.slice(0, 120) : null })) } : v),
      operations: ops.filter(o => ['pending', 'unsynced', 'conflict', 'refused'].includes(o.state)).map(opView) })
  }
  if (!id && method === 'POST') {
    const b = await body()
    const seen = ops.find(o => o.request === b.request)
    if (seen) return send(res, 200, result(seen, true))
    if (typeof b.title !== 'string' || !b.title.trim()) return send(res, 400, { error: 'a challenge needs a title' })
    const nid = `ch-${String(Math.max(0, ...[...recs.keys(), ...ops.map(o => o.challenge)].map(x => /^ch-(\d+)$/.exec(x)?.[1]).filter(Boolean).map(Number)) + 1).padStart(4, '0')}`
    const s = b.source as { conversation?: string; message?: number } | undefined
    const op = write({ request: String(b.request), kind: 'create', challenge: nid, base: null, fields: { title: b.title.trim(), state: (b.state as string) ?? 'open', projects: (b.projects as string[]) ?? [], body: String(b.body ?? '') }, files: files(b, ''), trial: null, actor: typeof b.author === 'string' ? b.author : 'iwaag', source: s?.conversation ? `conversation ${s.conversation}#${s.message}` : null })
    return send(res, 200, result(op, false))
  }
  if (id === 'operations') {
    const op = ops.find(o => o.id === Number(sub))
    if (!op) return send(res, 404, { error: `no operation ${sub}` })
    if (name === 'retry' && method === 'POST') { if (op.state === 'unsynced' || op.state === 'pending') publish(op); return send(res, 200, { operation: opView(op) }) }
    if (name === 'discard' && method === 'POST') { op.state = 'discarded'; return send(res, 200, { operation: opView(op) }) }
    return send(res, 200, { operation: opView(op) })
  }
  const r = id ? recs.get(id) : undefined
  if (id && !sub && method === 'GET') {
    if (!r) { const mine = ops.filter(o => o.challenge === id); return mine.length ? send(res, 200, { challenge: null, latest: null, pinned: false, operations: mine.map(opView) }) : send(res, 404, { error: `no challenge ${id}` }) }
    const at = q.get('at')
    const rev = at ? r.revs.find(v => v.commit.startsWith(at)) : latestOf(r)
    if (!rev) return send(res, 404, { error: `no commit ${at}` })
    const l = view(r)
    return send(res, 200, { challenge: view(r, rev), latest: { commit: l.commit, title: l.title, state: l.state, updated: l.updated, trials: l.trials.map(t => ({ name: t.name, commit: t.commit })) }, pinned: !!at, operations: ops.filter(o => o.challenge === id).map(opView) })
  }
  if (!r) return send(res, 404, { error: `no challenge ${id}` })
  if (!sub && method === 'POST') {
    const b = await body()
    const seen = ops.find(o => o.request === b.request)
    if (seen) return send(res, 200, result(seen, true))
    const trial = typeof b.trial === 'string' ? b.trial : null
    const fields: Partial<Summary> = Object.fromEntries((['title', 'state', 'projects', 'body'] as const).filter(k => b[k] !== undefined).map(k => [k, b[k]]))
    const w = { fields, files: files(b, trial ? `wedo/${trial}/` : '') }
    const names = writesTo(w)
    const cur = latestOf(r)
    if (!names.length) return send(res, 400, { error: 'the edit changes nothing', detail: { code: 'unchanged' } })
    const base = typeof b.base === 'string' ? b.base : null
    if (base) {
      const changed = changedSince(r, base, names)
      if (changed.length) return send(res, 409, { error: `${r.id} changed since ${base.slice(0, 12)} where this write writes (${changed.join(', ')})`, detail: { code: 'conflict', current: view(r), changed } })
    } else {
      if (Object.keys(fields).length) return send(res, 400, { error: 'an edit of the summary names its base' })
      const there = w.files.filter(f => cur.files.has(f.name)).map(f => f.name)
      if (there.length) return send(res, 409, { error: `${there.join(', ')} already exist in ${r.id}`, detail: { code: 'conflict', current: view(r), changed: there } })
    }
    const open = ops.find(o => o.challenge === r.id && ['pending', 'unsynced', 'conflict'].includes(o.state) && writesTo(o).some(x => names.includes(x)))
    if (open) return send(res, 409, { error: `${r.id}: an earlier write of the same files is not published yet`, detail: { code: 'pending-edit', operation: opView(open) } })
    const op = write({ request: String(b.request), kind: 'edit', challenge: r.id, base, fields, files: w.files, trial, actor: typeof b.author === 'string' ? b.author : 'iwaag', source: null })
    return send(res, 200, result(op, false))
  }
  if (sub === 'history' && method === 'GET') {
    const trial = q.get('trial')
    const revs = [...r.revs].reverse().filter(v => !trial || v.changed.some(c => c.startsWith(`wedo/${trial}/`)))
    return send(res, 200, { id: r.id, trial, history: revs.map(v => ({ commit: v.commit, at: v.at, actor: v.by, subject: v.subject, onBehalfOf: null, run: null, source: v.source, via: 'page', trial, title: v.summary?.title ?? null, state: v.summary?.state ?? null, paths: v.changed })) })
  }
  if (sub === 'files' && (method === 'GET' || method === 'HEAD')) {
    const file = parts.slice(6).join('/')
    const at = q.get('at')
    const rev = at ? r.revs.find(v => v.commit.startsWith(at)) : latestOf(r)
    const bytes = file === 'summary.md' && rev?.summary ? Buffer.from(textOf(r.id, rev.summary)) : rev?.files.get(file)
    if (!bytes) return send(res, 404, { error: `${r.id} has no file ${file} at ${at ?? 'the latest'}` })
    const base = file.split('/').pop()!
    res.writeHead(200, { 'content-type': MIME[extname(base)] ?? 'application/octet-stream', 'content-length': bytes.length, 'content-disposition': `${q.get('download') === '1' ? 'attachment' : 'inline'}; filename="${base}"`, 'x-content-type-options': 'nosniff', 'content-security-policy': 'sandbox' })
    res.end(method === 'HEAD' ? undefined : bytes); return
  }
  return send(res, 404, { error: 'not found' })
}
