// The fixture's stand-in for WFE's manifest routes (WFE docs/manifests.md,
// big_long_task p4): each manifest is its own record with a draft (revision),
// the person's edits saved on a base revision (409 `draft-moved` with the
// current text and the base's text when the draft moved meanwhile), an
// agent's proposals made on an older draft, and accepted versions (fake
// catalog commits, never changed). Seeded with two manifests of the room
// `fx-workflows`:
//
// - fx-plan: accepted v1, then edited (drafting r3), with a review policy;
// - fx-rules: a draft never accepted, with one pending proposal.
//
// Control: POST /fixture/manifests {revise: id, text?, by?} saves a newer
// draft as another writer (ponderer), {propose: id} adds a proposal on an
// older revision, {failSaves: n} makes the next n draft saves fail (503);
// GET /fixture/manifests lists every write the page sent.
import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

type Send = (res: ServerResponse, status: number, data: unknown) => void
const sha = (t: string) => createHash('sha256').update(t).digest('hex')
const now = () => new Date().toISOString()
const ago = (h: number) => new Date(Date.now() - h * 3600e3).toISOString()
let commits = 0
const commit = () => createHash('sha1').update(`mf:${++commits}`).digest('hex')

interface Rec {
  id: string; title: string; rooms: string[]; opened: { at: string; by: string }
  revisions: { revision: number; text: string; at: string; by: string; note?: string; clause?: string; proposal?: string }[]
  proposals: { id: string; base: number; text: string; by: string; note: string; at: string; state: 'pending' | 'applied' | 'dismissed' }[]
  versions: { version: number; text: string; sha256: string; at: string; by: string; revision: number; commit: string; reviewPolicy?: unknown }[]
  policy: { policy: unknown; sha256: string; by: string; at: string; revision: number } | null
}
const recs = new Map<string, Rec>()
const writes: Record<string, unknown>[] = []
let failSaves = 0

const PLAN_V1 = `# Manifest\n\n## Outcome\n\n- A weekly review of the image workflow, with one improvement tried per cycle.\n\n## Decide on the spot\n\n- Decide reversible details yourselves (the worker, or ponderer for the plan) and keep going; record the choice and the reason where the result is reported instead of asking me.\n\n## Bring back to me\n\n## Stop for me\n\n- Stop and ask me before any irreversible deletion, especially of cluster nodes, volumes, repositories or data that has no copy.\n`
const PLAN_NOW = PLAN_V1.replace('one improvement tried per cycle.', 'one improvement tried per cycle.\n- Keep the palette warm unless a cycle reports why not.')
const POLICY = { ordinaryCycle: 'delegated', clause: 'Decide reversible details yourselves', points: [{ id: 'deletion', kind: 'reserved', clause: 'Stop and ask me before any irreversible deletion', needs: 'the person decides' }] }

function seed() {
  recs.set('fx-plan', {
    id: 'fx-plan', title: '画像ワークフローの週次見直し（fixture）', rooms: ['fx-workflows'], opened: { at: ago(30), by: 'iwaag' },
    revisions: [{ revision: 1, text: PLAN_V1, at: ago(30), by: 'ponderer', note: 'first draft' }, { revision: 2, text: PLAN_V1, at: ago(28), by: 'iwaag' }, { revision: 3, text: PLAN_NOW, at: ago(3), by: 'iwaag', note: 'palette' }],
    proposals: [], versions: [{ version: 1, text: PLAN_V1, sha256: sha(PLAN_V1), at: ago(27), by: 'iwaag', revision: 2, commit: commit(), reviewPolicy: POLICY }],
    policy: { policy: POLICY, sha256: sha(JSON.stringify(POLICY)), by: 'ponderer', at: ago(4), revision: 3 },
  })
  const rules = `# Manifest\n\n## Outcome\n\n- Rules for the long cycles of the fixture room.\n\n## Decide on the spot\n\n## Bring back to me\n\n## Stop for me\n`
  recs.set('fx-rules', {
    id: 'fx-rules', title: 'サイクルの決まりごと（fixture）', rooms: ['fx-workflows'], opened: { at: ago(10), by: 'iwaag' },
    revisions: [{ revision: 1, text: rules, at: ago(10), by: 'ponderer' }, { revision: 2, text: rules.replace('Rules for', 'Short rules for'), at: ago(2), by: 'iwaag' }],
    proposals: [{ id: 'p1', base: 1, text: rules.replace('## Bring back to me\n', '## Bring back to me\n\n- Collect questions for me at a natural review point instead of one at a time.\n'), by: 'ponderer', note: 'questions in batches, as you said in #3', at: ago(1), state: 'pending' }],
    versions: [], policy: null,
  })
}
seed()

const draftOf = (r: Rec) => r.revisions.at(-1)!
function summary(r: Rec) {
  const d = draftOf(r)
  const v = r.versions.at(-1)
  const accepted = !!v && v.text === d.text
  return {
    id: r.id, title: r.title, state: accepted ? 'accepted' : 'drafting', rooms: r.rooms, wish: null,
    draft: { revision: d.revision, at: d.at, by: d.by, sha256: sha(d.text), accepted },
    pendingProposals: r.proposals.filter(p => p.state === 'pending').length,
    accepted: v ? { version: v.version, ref: `${r.id}@v${v.version}`, sha256: v.sha256, at: v.at, by: v.by, commit: v.commit, page: null } : null,
    page: null,
  }
}
function full(r: Rec, base: string) {
  const d = draftOf(r)
  return {
    ...summary(r), opened: r.opened,
    draft: { ...summary(r).draft, text: d.text },
    edits: r.revisions.map(x => ({ revision: x.revision, at: x.at, by: x.by, sha256: sha(x.text), ...(x.note ? { note: x.note } : {}), ...(x.clause ? { clause: x.clause } : {}), ...(x.proposal ? { proposal: x.proposal } : {}) })),
    proposals: r.proposals.map(p => ({ ...p, baseText: r.revisions.find(x => x.revision === p.base)?.text ?? null })),
    versions: r.versions.map(v => ({ version: v.version, sha256: v.sha256, bytes: Buffer.byteLength(v.text), at: v.at, by: v.by, revision: v.revision, api: `api/manifests/${r.id}/versions/${v.version}`, raw: `${base}api/manifests/${r.id}/versions/${v.version}`, page: null, ref: `${r.id}@v${v.version}`, catalog: { commit: v.commit, path: `manifests/${r.id}/manifest.md` }, web: null, ...(v.reviewPolicy ? { reviewPolicy: v.reviewPolicy } : {}) })),
    closed: null,
    policy: r.policy,
  }
}
function revise(r: Rec, text: string, by: string, extra: { note?: string; clause?: string; proposal?: string } = {}) {
  r.revisions.push({ revision: draftOf(r).revision + 1, text, at: now(), by, ...extra })
}

export function manifestControl(b: Record<string, unknown>): unknown {
  if (b.revise) {
    const r = recs.get(String(b.revise))
    if (!r) return { error: 'no such manifest' }
    const text = typeof b.text === 'string' ? b.text : draftOf(r).text.replace('## Outcome\n\n', '## Outcome\n\n- (ponderer) A sentence added by another writer.\n')
    revise(r, text, String(b.by ?? 'ponderer'), { note: 'revised by the fixture' })
    return { revision: draftOf(r).revision }
  }
  if (b.propose) {
    const r = recs.get(String(b.propose))
    if (!r) return { error: 'no such manifest' }
    const base = Math.max(1, draftOf(r).revision - 1)
    const text = r.revisions.find(x => x.revision === base)!.text.replace(/\n*$/, '\n\n- (proposal) One more line from ponderer.\n')
    r.proposals.push({ id: `p${r.proposals.length + 1}`, base, text, by: 'ponderer', note: 'a proposal made on an older draft (fixture)', at: now(), state: 'pending' })
    return { proposals: r.proposals.length }
  }
  if ('failSaves' in b) failSaves = Number(b.failSaves ?? 1)
  return { writes, failSaves }
}

// GET/POST /wfe/api/manifests…, and GET /wfe/api/conversations/<c>/manifests (the caller routes that one here).
export async function manifestRoute(req: IncomingMessage, res: ServerResponse, url: URL, read: () => Promise<Record<string, unknown>>, send: Send, base: string): Promise<void> {
  const method = req.method ?? 'GET'
  const cm = /^\/wfe\/api\/conversations\/([^/]+)\/manifests$/.exec(url.pathname)
  if (cm) return send(res, 200, { manifests: [...recs.values()].filter(r => r.rooms.includes(decodeURIComponent(cm[1]!))).map(summary) })
  const parts = url.pathname.replace(/^\/wfe\/api\/manifests\/?/, '').split('/').filter(Boolean).map(decodeURIComponent)
  if (!parts.length && method === 'GET') {
    const c = url.searchParams.get('conversation')
    return send(res, 200, { manifests: [...recs.values()].filter(r => !c || r.rooms.includes(c)).map(summary) })
  }
  if (!parts.length && method === 'POST') {
    const b = await read()
    writes.push({ op: 'new', ...b })
    const title = String(b.title ?? '').trim()
    if (!title) return send(res, 400, { error: 'a manifest needs a title' })
    const id = String(b.id ?? title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)) || `mf-${recs.size + 1}`
    const uid = recs.has(id) ? `${id}-${recs.size + 1}` : id
    const r: Rec = { id: uid, title, rooms: b.conversation ? [String(b.conversation)] : [], opened: { at: now(), by: 'iwaag' }, revisions: [{ revision: 1, text: String(b.text ?? ''), at: now(), by: 'iwaag' }], proposals: [], versions: [], policy: null }
    recs.set(uid, r)
    return send(res, 201, { manifest: full(r, base) })
  }
  if (parts[0] === 'resolve') {
    const name = url.searchParams.get('name') ?? ''
    if (recs.has(name)) return send(res, 200, { manifest: name, ...(url.searchParams.get('v') ? { version: Number(url.searchParams.get('v')) } : {}) })
    const of = [...recs.values()].filter(r => r.rooms.includes(name))
    if (of.length === 1) return send(res, 200, { manifest: of[0]!.id })
    if (of.length > 1) return send(res, 200, { conversation: name, manifests: of.map(r => r.id) })
    return send(res, 404, { error: 'nothing by that name' })
  }
  const r = recs.get(parts[0]!)
  if (!r) return send(res, 404, { error: 'no such manifest' })
  const act = parts[1]
  if (!act && method === 'GET') return send(res, 200, { manifest: full(r, base) })
  if (act === 'versions' && method === 'GET') {
    const v = r.versions.find(x => x.version === Number(parts[2]))
    if (!v) return send(res, 404, { error: 'no such version' })
    if (url.searchParams.get('format') === 'json') return send(res, 200, { text: v.text, sha256: v.sha256, version: v.version, at: v.at, by: v.by, catalog: { commit: v.commit, path: `manifests/${r.id}/manifest.md` } })
    res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8', 'x-manifest-sha256': v.sha256, 'x-manifest-commit': v.commit }); res.end(v.text); return
  }
  if (method !== 'POST') return send(res, 404, { error: 'not found' })
  const b = await read()
  writes.push({ op: act, manifest: r.id, ...b })
  await new Promise(ok => setTimeout(ok, 300))
  if (act === 'draft') {
    if (failSaves > 0) { failSaves--; return send(res, 503, { error: 'WFE is busy (fixture)' }) }
    const d = draftOf(r)
    if (Number(b.base) !== d.revision) {
      const baseText = r.revisions.find(x => x.revision === Number(b.base))?.text ?? null
      return send(res, 409, { error: 'the draft moved meanwhile', detail: { code: 'draft-moved', manifest: r.id, text: d.text, revision: d.revision, base: baseText } })
    }
    revise(r, String(b.text ?? ''), 'iwaag', { ...(b.note ? { note: String(b.note) } : {}), ...(b.clause ? { clause: String(b.clause) } : {}), ...(b.resolves ? { proposal: String(b.resolves) } : {}) })
    if (b.resolves) { const p = r.proposals.find(x => x.id === b.resolves); if (p) p.state = 'applied' }
    return send(res, 200, { manifest: full(r, base) })
  }
  if (act === 'dismiss') { const p = r.proposals.find(x => x.id === b.proposal); if (p) p.state = 'dismissed'; return send(res, 200, { manifest: full(r, base) }) }
  if (act === 'title') { r.title = String(b.title ?? r.title); return send(res, 200, { manifest: full(r, base) }) }
  if (act === 'link') { const c = String(b.conversation); if (!r.rooms.includes(c)) r.rooms.push(c); return send(res, 200, { manifest: full(r, base) }) }
  if (act === 'accept') {
    const d = draftOf(r)
    if (Number(b.base) !== d.revision) return send(res, 409, { error: 'the draft moved meanwhile', detail: { code: 'draft-moved', manifest: r.id, text: d.text, revision: d.revision } })
    if (b.sha256 !== sha(d.text)) return send(res, 409, { error: 'the text differs from the draft', detail: { code: 'sha256-mismatch' } })
    if (r.policy && b.policySha256 !== r.policy.sha256) return send(res, 409, { error: 'the review policy was not seen', detail: { code: 'policy-unseen' } })
    const last = r.versions.at(-1)
    if (last && last.text === d.text) return send(res, 200, { version: { version: last.version }, duplicate: true })
    const v = { version: (last?.version ?? 0) + 1, text: d.text, sha256: sha(d.text), at: now(), by: 'iwaag', revision: d.revision, commit: commit(), ...(r.policy ? { reviewPolicy: r.policy.policy } : {}) }
    r.versions.push(v)
    return send(res, 200, { version: full(r, base).versions.at(-1), duplicate: false })
  }
  return send(res, 404, { error: 'not found' })
}
