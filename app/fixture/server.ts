// An isolated fixture: the built page under /hangout/ and a scripted
// stand-in for WFE's conversation API under /wfe/api/conversations
// (docs/conversations.md, challenge p2), on one origin, as the agdev origin
// serves them. Nothing here touches a real WFE.
// `npm run fixture` (PORT, default 5190), after `npm run build`.
//
// One kind of conversation, as WFE has it: members, response requests, an
// optional default addressee and an optional facilitation. Routing follows
// WFE: the participants named, else the run whose open question a reply
// names (the answer goes to it), else ponderer while it leads, else the
// default addressee, else 409 choose-recipient.
//
// Scripted partners: one-to-one, front and forge answer every message after
// a short delay (forge adds a progress line and a result with a linked run);
// a message containing "?ask" gets a question back, and the reply naming it
// is answered by the same run; "?slow" keeps the turn working; archsage is
// listed but unavailable (its request fails, and is retried there only).
// Led by ponderer: ponderer answers and asks every project member, each
// answers after a delay, then ponderer posts a synthesis. With several
// projects and nobody leading, those addressed answer themselves. `sage` can
// join but its requests fail (the fixture's unavailable participant). The
// archive is "behind" until a moment after each message.
//
// Reading (argue p4 ex2): the list filters by category, state, member and
// mode, pages, and counts every view; each conversation has a category,
// maybe a display title, an overview or a brief, and a status derived from
// its requests and questions. Synthetic conversations `fx-*` (marked
// "(fixture)") cover long Japanese titles, mixed languages, similar titles,
// missing and stale overviews, waiting for the person or for an agent, a
// failed request, a closed room with work still owed, a held continuation,
// operational checks and 25 older rows.
// Workflows (argue p4 ex3): `fx-workflows` carries workflow records of every
// kind the page must show (fixture/workflows.ts); POST /fixture/workflow-later
// changes the definitions afterwards, POST /fixture/embed {off} hides WFE's
// renderer (served from AGHANGOUT_WFE_EMBED when given).
// Character dialogue (argue p5; WFE docs/dialogue.md): every agent message
// gets a short line DIALOGUE_DELAY ms after it is first read (pending until
// then), the person's stay original; a message containing "[dialogue-fail]"
// fails until retried once; `fx-dialogue` holds a mapped speaker with a
// portrait, the conductor without one, an unmapped participant, a long
// original and a failing line. POST /fixture/dialogue {off} makes dialogue
// unavailable; GET /fixture/dialogue-reads?id= counts the page's reads.
// Challenges (challenge p1, p3; WFE docs/challenges.md): /wfe/api/challenges
// is fixture/challenges.ts (seeded directories with files and trials, a
// revision from before p3, custom and unspecified states, conflicts per file,
// the journal); a message's `challenges` are pinned and shown with the latest
// revision beside each; POST /fixture/challenges {unsynced: n | later: id |
// laterTrial: [id, trial]}.
// Message files (workflow_editor p19): fixture/files.ts (POST /fixture/files,
// GET /fixture/file-posts).
// Control routes for drivers: POST /fixture/fail {count} makes the next posts
// fail (500), POST /fixture/down {down} makes every API call fail as
// unreachable, GET /fixture/writes?prefix= counts what the page wrote,
// GET /fixture/creates lists the rooms it created (a create needs a title, as
// in WFE).

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fixtureControl, workflowRecords, workflowRoute } from './workflows.ts'
import * as msgfiles from './files.ts'
import { attachmentViews, challengeControl, challengeRoute, pinAttachments } from './challenges.ts'
import { manifestControl, manifestRoute } from './manifests.ts'

const here = dirname(fileURLToPath(import.meta.url))
const DIST = join(here, '..', 'dist')
const PORT = Number(process.env.PORT ?? 5190)
const DELAY = Number(process.env.FIXTURE_DELAY_MS ?? 1200)
const DIALOGUE_DELAY = Number(process.env.FIXTURE_DIALOGUE_MS ?? 1500)

type Kind = 'message' | 'reply' | 'question' | 'progress' | 'result' | 'synthesis' | 'announce'
type Pinned = ReturnType<typeof pinAttachments>
type Mode = 'direct' | 'group' | 'facilitated'
interface Cite { kind: 'braindump'; id: string; commit: string; title: string; sha256: string; changed: null; removed: boolean }
interface Msg { cites?: Cite[]; id: number; role: 'person' | 'agent'; author: string; participant: string | null; text: string; at: string; via: string | null; re: number[]; kind: Kind; run: string | null; runUrl: string | null; attempt: string | null; question: string | null; invitation: number | null; addressed: string[]; requests?: number[]; attachments?: Pinned }
interface Run { key: string; workspace: string; workflow: string; run: string; relation: string; done: boolean; title: string }
interface Req { id: number; participant: string; target: string; question: string; source: number[]; by: string; byRun: string | null; awaitedBy: string | null; horizon: number; state: string; late: boolean; run: string | null; runUrl: string | null; error: string | null; tries: number; created: string; updated: string; answeredBy: number | null; deliveredTo: number | null; instruct: boolean; role: string; receipt: string; held: string | null }
interface Ov { id: number; author: string; run: string | null; purpose: string; outcome: string | null; unresolved: string[]; through: number; sources: number[]; note: string; at: string }
interface Await { message: number; question: string | null; from: string; receiver: { kind: 'person' | 'run'; id: string; agent: string | null }; you: boolean }
interface Fac { id: number; workspace: string; workflow: string; state: 'active' | 'ended'; brief: number | null; horizon: number; by: string; by_run: string | null; at: string; ended_at: string | null; ended_by: string | null; end_note: string | null; note: string }
interface Conv {
  id: string; title: string; created: string; updated: string; state: 'open' | 'closed'; by: string; origin: 'conversation' | 'discussion'; category: 'conversation' | 'check'; displayTitle: string | null
  defaultTo: string | null; facilitations: Fac[]; overviews: Ov[]; meta: { id: number; field: string; value: string | null; by: string; run: string | null; at: string; note: string }[]
  awaiting: Await[]; owedWork: number; held: string | null
  members: { participant: string; kind: string; workspace: string | null; workflow: string | null; since: string; by: string }[]
  membership: { id: number; participant: string; kind: string; action: 'join' | 'leave'; by: string; at: string; note: string }[]
  messages: Msg[]; requests: Req[]; tokens: Map<string, number>; runs: Run[]; archived: number; asking: number[]
  progression?: unknown // workflow_editor p18: a synthetic room's conductor graph, as WFE reads it
  reviews?: Record<string, unknown>[] // the human review rounds of the runs serving the room (p17)
  obligations?: Record<string, unknown>[] // and what WFE then reads as owed (its conductor and delegations)
}
const P = (participant: string, o: { projectName: string | null; converse: string | null; discuss: string | null; state?: string; problem?: string | null; kind?: 'project' | 'facilitator'; workflow?: string }) => ({
  target: `${participant}/${o.workflow ?? o.converse ?? o.discuss}`, workspace: participant, workflow: o.workflow ?? o.converse ?? o.discuss, project: participant, projectName: o.projectName, workflowName: 'Converse', intent: 'Serve one message', agent: `${participant}-agent`,
  state: o.state ?? 'available', problem: o.problem ?? null, participant, kind: o.kind ?? 'project', converse: o.converse, discuss: o.discuss,
})
const participants = [
  P('front', { projectName: 'Front (conversational entrance)', converse: 'converse', discuss: 'discuss' }),
  P('forge', { projectName: 'Forge (media assets)', converse: 'converse', discuss: 'discuss' }),
  P('archsage', { projectName: 'archsage (knowledge)', converse: 'converse', discuss: 'discuss', state: 'unavailable', problem: 'workspace "archsage" is not available: the fixture says so' }),
  P('sage', { projectName: null, converse: null, discuss: 'discuss', state: 'unavailable', problem: 'workspace "sage" is not registered (the fixture says so)' }),
  P('ponderer', { projectName: 'ponderer (discussions)', converse: 'converse', discuss: null }),
  P('ponderer', { projectName: 'ponderer (discussions)', converse: null, discuss: null, kind: 'facilitator', workflow: 'conduct' }),
]
// The catalog's braindumps (refactor_aghangout p3): GET /wfe/api/catalog; a message's `cites` are pinned to this commit.
const CATALOG: { id: string; title: string; excerpt: string; updated: { at: string } | null; tags: string[] }[] = [
  { id: 'episodes/agdev', title: 'agdev の基幹ワークフロー（fixture）', excerpt: '人間の願望や好み、思考を braindump という自由形式で記述し、workflow で実現する。', updated: { at: '2026-11-20T22:33:42+09:00' }, tags: ['public'] },
  { id: 'episodes/hangout', title: '会話から記録へ、そして戻る（fixture）', excerpt: '会話で読んだ記録の版を添付し、元の発言に戻れるようにしたい。', updated: { at: '2026-12-02T10:00:00+09:00' }, tags: ['public', 'todo'] },
  ...Array.from({ length: 12 }, (_, i) => ({ id: `episodes/fx-${String(i + 1).padStart(2, '0')}`, title: `fixture の覚え書き ${i + 1}`, excerpt: i === 4 ? '夜ふかしと朝の光についての長めの考え。pineapple のことも少し。' : `fixture の本文の抜粋 ${i + 1}。`, updated: { at: `2026-12-${String(i + 3).padStart(2, '0')}T09:00:00+09:00` }, tags: i % 3 === 0 ? ['style'] : [] })),
]
const drafts = new Map<string, { id: string; revision: number; text: string; tags: string[]; path?: string | undefined; state: 'draft' | 'registered' }>()
const draftLog: { op: string; id: string; author: string }[] = []
let draftFail = 0
const CATALOG_COMMIT = 'c47a1b0e5d9f00112233445566778899aabbccdd'
const project = (p: string) => participants.find(x => x.participant === p && x.kind === 'project')
const convs = new Map<string, Conv>()
// fix p2: every close/reopen the page sent, and rooms whose next closes fail.
const roomWrites: { id: string; op: string; reason: string | null }[] = []
const failClose = new Map<string, number>()
const wfRecords = new Map<string, ReturnType<typeof workflowRecords>>()
let nextId = 1
let runCounter = 0
let failPosts = 0
// every room the page created, in order (GET /fixture/creates)
const creates: { id: string; title: string }[] = []
let metaWrites = 0
const reviewStarts: string[] = []
let down = false
let membershipId = 1
let reqId = 1
let facId = 1

const now = () => new Date().toISOString()
const origin = (req: IncomingMessage) => `http://${req.headers.host}`
const runUrl = (req: IncomingMessage, key: string) => { const [ws, wf, run] = key.split('/'); return `${origin(req)}/wfe/#/ws/${ws}/run/${wf}/${run}` }
const facOf = (c: Conv) => c.facilitations.find(f => f.state === 'active') ?? null
const projectsOf = (c: Conv) => c.members.filter(m => m.kind !== 'person').map(m => m.participant)
const modeOf = (c: Conv): Mode => facOf(c) ? 'facilitated' : projectsOf(c).length > 1 ? 'group' : 'direct'

function newConv(id: string, o: { title: string; by?: string; members?: string[]; facilitate?: boolean; category?: 'conversation' | 'check'; at?: string; state?: 'open' | 'closed'; origin?: 'conversation' | 'discussion'; displayTitle?: string | null; defaultTo?: string | null }): Conv {
  const at = o.at ?? now()
  const c: Conv = { id, title: o.title, created: at, updated: at, state: o.state ?? 'open', by: o.by ?? 'iwaag', origin: o.origin ?? 'conversation', category: o.category ?? 'conversation', displayTitle: o.displayTitle ?? null, defaultTo: null, facilitations: [], overviews: [], meta: [], awaiting: [], owedWork: 0, held: null, members: [], membership: [], messages: [], requests: [], tokens: new Map(), runs: [], archived: 0, asking: [] }
  convs.set(id, c)
  joinMember(c, c.by, c.by, 'created the conversation')
  for (const m of o.members ?? []) joinMember(c, m, c.by, 'a member from its creation')
  if (o.facilitate) startFac(c, c.by, null)
  c.defaultTo = o.defaultTo !== undefined ? o.defaultTo : !o.facilitate && (o.members ?? []).length === 1 ? o.members![0]! : null
  return c
}
function startFac(c: Conv, by: string, brief: number | null) {
  joinMember(c, 'ponderer', by, 'leads it')
  c.facilitations.push({ id: facId++, workspace: 'ponderer', workflow: 'conduct', state: 'active', brief, horizon: c.messages.at(-1)?.id ?? 0, by, by_run: null, at: now(), ended_at: null, ended_by: null, end_note: null, note: '' })
}
function joinMember(c: Conv, participant: string, by: string, note: string) {
  if (c.members.some(m => m.participant === participant)) return
  const kind = project(participant) ? 'project' : 'person'
  const at = now()
  c.members.push({ participant, kind, workspace: kind === 'project' ? participant : null, workflow: null, since: at, by })
  c.membership.push({ id: membershipId++, participant, kind, action: 'join', by, at, note })
}
function say(c: Conv, participant: string, o: { text: string; kind?: Kind; re: number[]; run: string; invitation: number | null; question?: string }) {
  const m: Msg = { id: nextId++, role: 'agent', author: `${participant}-agent`, participant, text: o.text, at: now(), via: null, re: o.re, kind: o.kind ?? 'reply', run: o.run, runUrl: null, attempt: 'att-fixture', question: o.question ?? null, invitation: o.invitation, addressed: [] }
  c.messages.push(m); c.updated = m.at
  if (m.kind === 'question') { c.asking.push(m.id); c.awaiting.push({ message: m.id, question: m.question, from: participant, receiver: { kind: 'person', id: 'iwaag', agent: null }, you: true }) }
  return m
}
// A request, started at once (or failed with the reason); never sent elsewhere.
function request(c: Conv, participant: string, o: { question: string; source: number[]; by: string; byRun: string | null; role?: string; deliver?: string }): Req {
  joinMember(c, participant, o.by, `asked by ${o.by}`)
  const p = project(participant)!
  const role = o.role ?? (o.deliver ? 'deliver' : facOf(c) || projectsOf(c).length > 1 ? (p.discuss ? 'discuss' : 'converse') : (p.converse ? 'converse' : 'discuss'))
  const wf = role === 'conduct' ? 'conduct' : role === 'discuss' ? p.discuss ?? p.converse! : p.converse ?? p.discuss!
  const i: Req = { id: reqId++, participant, target: `${participant}/${wf}`, question: o.question, source: o.source, by: o.by, byRun: o.byRun, awaitedBy: o.byRun, horizon: c.messages.at(-1)?.id ?? 0, state: 'pending', late: false, run: null, runUrl: null, error: null, tries: 0, created: now(), updated: now(), answeredBy: null, deliveredTo: null, instruct: false, role, receipt: '', held: null }
  i.receipt = `conversation:${c.id}:request:${i.id}`
  c.requests.push(i)
  if (o.deliver) { i.state = 'started'; i.run = o.deliver; i.tries = 1; return i }
  if (p.state !== 'available') { i.state = 'failed'; i.error = p.problem; i.tries = 1; return i }
  const key = `${participant}/${wf}/run-${String(++runCounter).padStart(3, '0')}`
  c.runs.push({ key, workspace: participant, workflow: wf, run: key.split('/')[2]!, relation: `request ${i.id}`, done: false, title: wf })
  i.state = 'started'; i.run = key; i.tries = 1
  return i
}
function answer(c: Conv, i: Req, m: Msg) { i.state = 'answered'; i.answeredBy = m.id; i.updated = now(); const r = c.runs.find(x => x.key === i.run); if (r && i.role !== 'deliver') r.done = true }

// What each request's run does, after a short delay.
function serve(c: Conv, m: Msg, reqs: Req[]) {
  for (const i of reqs) {
    if (i.state !== 'started' || m.text.includes('?slow')) continue
    setTimeout(() => {
      if (i.role === 'deliver') {
        // The run that asked takes the answer and finishes.
        answer(c, i, say(c, i.participant, { text: `Thanks — with “${m.text.slice(0, 60)}” I can go on. (the run that asked, #${m.id})`, re: [m.id], run: i.run!, invitation: i.id, kind: 'result' }))
        const r = c.runs.find(x => x.key === i.run); if (r) r.done = true
        return
      }
      if (i.role === 'conduct') {
        const r = say(c, 'ponderer', { text: `I will ask the others about #${m.id} and keep their views apart.`, re: [m.id], run: i.run!, invitation: i.id })
        answer(c, i, r)
        const asked = projectsOf(c).filter(x => x !== 'ponderer').map(x => request(c, x, { question: `What is ${x}'s view on #${m.id}?`, source: [m.id], by: 'ponderer-agent', byRun: i.run, role: 'discuss' }))
        for (const a of asked.filter(a => a.state === 'started')) {
          setTimeout(() => {
            const long = m.text.includes('?long') ? `\n\n${'A participant that has a lot to say about this, at length. '.repeat(40)}` : ''
            answer(c, a, say(c, a.participant, { text: `From ${a.participant}'s side: a view on #${m.id}, in its own words.${long}`, re: [m.id], run: a.run!, invitation: a.id }))
            if (asked.every(x => x.state !== 'started')) setTimeout(() => say(c, 'ponderer', { text: `Synthesis: ${asked.map(x => `${x.participant} ${x.state}`).join(', ')}. Disagreements kept; nothing decided.`, kind: 'synthesis', re: asked.map(x => x.answeredBy).filter((n): n is number => !!n), run: i.run!, invitation: i.id }), DELAY / 2)
          }, DELAY)
        }
        return
      }
      const ws = i.participant
      const [, wf, run] = i.run!.split('/') as [string, string, string]
      if (m.text.includes('?ask')) { say(c, ws, { text: `Before I start: which size do you want, small or large? (fixture question for #${m.id})`, kind: 'question', run: i.run!, re: [m.id], question: 'q1', invitation: i.id }); return }
      if (ws === 'forge' && i.role === 'converse') {
        say(c, ws, { text: 'Working on it — a provide run makes the asset.', kind: 'progress', run: i.run!, re: [m.id], invitation: i.id })
        const child = `forge/provide/run-${String(++runCounter).padStart(3, '0')}`
        c.runs.push({ key: child, workspace: 'forge', workflow: 'provide', run: child.split('/')[2]!, relation: 'new', done: false, title: 'Provide an asset' })
        setTimeout(() => {
          c.runs.find(r => r.key === child)!.done = true
          answer(c, i, say(c, ws, { text: `Here it is: the asset you asked for.\nPNG: http://fixture.invalid/raw?path=asset.png\nMade by ${child}.`, kind: 'result', run: i.run!, re: [m.id], invitation: i.id }))
        }, DELAY * 2)
        return
      }
      const long = m.text.includes('?long') ? `\n\n${'This is a long reply that keeps going so the dialogue box has to scroll. '.repeat(40)}` : ''
      const text = i.role === 'converse' ? `You said: “${m.text.slice(0, 200)}”. 😊 Run view: http://fixture.invalid/wfe/#/ws/${ws}/run/${wf}/${run}${long}` : `${ws} answers you directly about #${m.id}.${long}`
      answer(c, i, say(c, ws, { text, re: [m.id], run: i.run!, invitation: i.id }))
    }, DELAY)
  }
}

// The conductor's activities (argue p4) as WFE would record them for the
// fixture's ponderer: one decision on the first message, then an ask of
// the projects it asked from its run.
function progressOf(c: Conv) {
  const first = c.messages[0]
  const conductor = c.requests.find(i => i.role === 'conduct')?.run ?? null
  if (!first) return { activities: [], obligations: [], conductor }
  const asked = c.requests.filter(i => i.byRun)
  const run = asked[0]?.byRun ?? conductor ?? 'ponderer/conduct/run-001'
  const base = { run, attempt: null, message: null, question: null, awaits: null, obligations: null, outcome: null, created: first.at, updated: now() }
  const activities = conductor || asked.length ? [{ ...base, id: 1, node: 'ponder', kind: 'ponder', state: 'completed', text: 'Hear the projects first: the brief names their areas.', sources: [first.id], invitations: [] as number[], decision: { next: [{ activity: 'ask', node: 'hear' }], revision: 'r2' } }] : []
  if (asked.length) activities.push({ ...base, id: 2, node: 'hear', kind: 'ask', state: asked.some(i => i.state === 'pending' || i.state === 'started') ? 'waiting' : 'completed', text: asked[0]!.question, sources: [first.id], invitations: asked.map(i => i.id), decision: null as never })
  const obligations = [...c.requests.filter(i => i.state === 'pending' || i.state === 'started').map(i => ({ kind: 'invitation', ref: `request ${i.id}`, owes: `a reply from ${i.participant}`, owner: i.run ?? i.participant, receiver: i.awaitedBy ?? 'nobody awaits it: recorded in the conversation', since: i.created })),
    ...(c.held ? [{ kind: 'continuation', ref: 'request 1', owes: 'the outcomes awaited by ponderer/conduct/run-900, told to nobody yet', owner: 'the person (wfe conversation resume)', receiver: `held: ${c.held}`, since: c.updated }] : [])]
  return { activities, obligations, conductor }
}
// The conductor's one run as the room's progression (workflow_editor p18),
// for the fixture's ponderer: one stretch per person message after the first.
const STATUS = {
  listening: { state: 'listening', label: 'Idle', reason: 'Ready for the conversation\'s next message', text: 'Idle · Ready for the conversation\'s next message', tone: 'muted' },
  working: { state: 'working', label: 'Working', reason: 'On ponder', text: 'Working · On ponder', tone: 'working' },
  done: { state: 'done', label: 'Done', reason: 'Every step completed', text: 'Done · Every step completed', tone: 'done' },
}
function progressionOf(c: Conv, req: IncomingMessage) {
  const prog = progressOf(c)
  if (!prog.conductor) return { conductor: null, stretches: [], earlier: [] }
  const busy = c.requests.some(i => (i.state === 'pending' || i.state === 'started') && (i.role === 'conduct' || i.role === 'deliver'))
  const people = c.messages.filter(m => m.role === 'person')
  const asked = c.requests.filter(i => i.byRun)
  const node = (id: string, o: Record<string, unknown> = {}) => ({ id, name: id, type: 'do', activity: 'ponder', state: 'completed', started: null, ended: null, outcome: null, wait: null, messages: [], topic: null, recipients: [], review: null, ...o })
  const stretches = people.map((m, n) => ({ n, at: m.at, topic: null, open: false, wake: n ? { node: `ponder-w${n}`, events: [`i${n}`], messages: [m.id] } : null,
    nodes: [node(n ? `ponder-w${n}` : 'ponder', { messages: [m.id], outcome: n ? `#${m.id} に答える` : 'Hear the projects first.' }),
      ...(n === 0 && asked.length ? [node('hear', { activity: 'ask', state: asked.some(i => i.state === 'pending' || i.state === 'started') ? 'waiting' : 'completed', recipients: asked.map(i => ({ kind: 'ask', participant: i.participant, workflow: i.target.split('/')[1] ?? null, run: i.run, url: i.run ? runUrl(req, i.run) : null, state: i.state, status: null, purpose: i.question, request: i.id, delegation: null, corrections: 0, answeredBy: i.answeredBy })) })] : [])] }))
  for (const s of stretches) s.open = s.nodes.some(x => x.state !== 'completed')
  return { conductor: { run: prog.conductor, url: runUrl(req, prog.conductor), status: busy ? STATUS.working : STATUS.listening, standing: { role: 'conductor', conversation: c.id, state: c.state === 'closed' ? 'closed' : 'open', since: c.created, reason: 'fixture', wakes: stretches.slice(1).map(s => ({ n: s.n, node: s.wake!.node, at: s.at, events: s.wake!.events })), held: [] } }, stretches, earlier: [] }
}
function statusOf(c: Conv) {
  const open = c.requests.filter(i => (i.state === 'pending' || i.state === 'started') && i.role !== 'deliver').length
  const working = open + c.owedWork + (c.obligations?.filter(b => b.kind !== 'question').length ?? 0)
  return { room: c.state, working, owed: working + c.awaiting.length, awaiting: c.awaiting, failed: c.requests.filter(i => i.state === 'failed').map(i => ({ invitation: i.id, participant: i.participant, error: i.error })), held: [], continuations: c.held ? [{ requests: [1], awaitedBy: 'ponderer/conduct/run-900', why: c.held }] : [] }
}
function overviewOf(c: Conv) {
  const o = c.overviews.at(-1)
  return o ? { ...o, after: c.messages.filter(m => m.id > o.through).length } : null
}
function briefOf(c: Conv) {
  const m = c.messages.find(x => x.role === 'person' || x.kind === 'announce')
  return m ? { message: m.id, author: m.author, participant: m.participant, text: m.text.slice(0, 400) } : null
}
let metaId = 1
function setMeta(c: Conv, o: { category?: unknown; displayTitle?: unknown; note?: unknown }) {
  const changed = []
  const cat = o.category === 'discussion' ? 'conversation' : o.category
  if (cat !== undefined && cat !== c.category) { c.category = cat as Conv['category']; changed.push({ id: metaId++, field: 'category', value: c.category, by: 'iwaag', run: null, at: now(), note: String(o.note ?? '') }) }
  if (o.displayTitle !== undefined && (o.displayTitle || null) !== c.displayTitle) { c.displayTitle = (o.displayTitle as string | null) || null; changed.push({ id: metaId++, field: 'displayTitle', value: c.displayTitle, by: 'iwaag', run: null, at: now(), note: String(o.note ?? '') }) }
  c.meta.push(...changed)
  return changed
}
const runView = (req: IncomingMessage) => (r: Run) => ({
  key: r.key, workspace: r.workspace, workflow: r.workflow, run: r.run, relation: r.relation, url: runUrl(req, r.key), files: `${origin(req)}/wfe/api/projects/${r.workspace}/runs/${r.workflow}/${r.run}/raw?path=`,
  situation: r.done ? 'completed' : 'executing', execution: r.done ? 'completed' : 'in-progress', title: r.title, waiting: [],
  status: r.done ? { state: 'Done', label: 'Done', reason: 'Every step completed', text: 'Done · Every step completed', tone: 'done' } : { state: 'Working', label: 'Working', reason: 'Between steps', text: 'Working · Between steps', tone: 'busy' },
  presentations: r.done && r.workflow === 'provide' ? [{ id: 'p1', title: 'the asset', url: 'http://fixture.invalid:8300/' }] : [],
})
const archivePath = (c: Conv) => `${c.origin === 'discussion' ? 'discussions' : 'conversations'}/${c.id}`
function view(req: IncomingMessage, c: Conv, since: number) {
  const live = c.messages.at(-1)?.id ?? 0
  const prog = progressOf(c)
  return {
    activities: prog.activities, obligations: c.obligations ?? prog.obligations, annotations: [], reviews: c.reviews ?? [],
    progression: c.progression ?? progressionOf(c, req),
    ...(msgfiles.info() ? { attachmentFiles: msgfiles.info() } : {}),
    person: 'iwaag',
    conversation: { id: c.id, title: c.title, created: c.created, updated: c.updated, state: c.state, by: c.by, origin: c.origin, category: c.category, displayTitle: c.displayTitle, defaultTo: c.defaultTo, mode: modeOf(c), conductor: prog.conductor, requester: { kind: 'person', id: c.by }, facilitation: facOf(c) },
    facilitations: c.facilitations,
    overview: overviewOf(c), overviews: c.overviews.map(o => ({ ...o, after: c.messages.filter(m => m.id > o.through).length })), brief: briefOf(c), status: statusOf(c), meta: c.meta,
    members: c.members, membership: c.membership,
    messages: c.messages.filter(m => m.id > since).map(m => ({ ...m, runUrl: m.run ? runUrl(req, m.run) : null, attachments: [...attachmentViews(m.attachments), ...(m.cites ?? []), ...msgfiles.views(c.id, m.id, `${origin(req)}/wfe/`)] })),
    requests: c.requests.map(i => ({ ...i, runUrl: i.run ? runUrl(req, i.run) : null })),
    links: [],
    runs: c.runs.map(runView(req)),
    asking: c.asking,
    horizon: { message: live, link: 0, membership: c.membership.length, event: 0, workflow: wfRecords.get(c.id)?.length ?? 0, workflowEvent: 0 },
    archive: c.archived ? { state: c.archived >= live ? 'current' : 'behind', live: { message: live, link: 0, membership: 0, event: 0 }, published: { commit: 'f1c7a9e0000000000000000000000000000000aa', horizon: { message: c.archived, link: 0, membership: 0, event: 0 }, at: now(), url: `http://fixture.invalid/developer/pj-ponderer/src/commit/f1c7a9e/${archivePath(c)}` }, error: null, tries: 0, attempted: now(), repository: 'http://fixture.invalid/developer/pj-ponderer', path: archivePath(c) }
      : { state: 'never', live: { message: live, link: 0, membership: 0, event: 0 }, published: null, error: null, tries: 0, attempted: null, repository: 'http://fixture.invalid/developer/pj-ponderer', path: archivePath(c) },
  }
}

// ---- character dialogue (argue p5) ----------------------------------------------------

const lines = new Map<string, { readyAt: number; failing: boolean; retried: boolean }>()
const dialogueReads = new Map<string, number>()
let dialogueOff = false
function dialogueOf(c: Conv, lang: string) {
  dialogueReads.set(c.id, (dialogueReads.get(c.id) ?? 0) + 1)
  if (dialogueOff) return { discussion: c.id, language: lang, available: false, problem: 'the renderer does not exist (the fixture says so)', renderer: null, queued: 0, items: c.messages.map(m => ({ message: m.id, participant: m.participant, state: m.role === 'person' ? 'original' : 'unrequested' })) }
  let queued = 0
  const items = c.messages.map(m => {
    if (m.role === 'person') return { message: m.id, participant: m.participant, state: 'original' }
    const k = `${c.id}:${m.id}:${lang}`
    let l = lines.get(k)
    if (!l) { l = { readyAt: Date.now() + DIALOGUE_DELAY, failing: m.text.includes('[dialogue-fail]'), retried: false }; lines.set(k, l); queued++ }
    if (Date.now() < l.readyAt) return { message: m.id, participant: m.participant, state: 'pending' }
    if (l.failing && !l.retried) return { message: m.id, participant: m.participant, state: 'failed', error: 'the model call failed: overloaded (fixture)', tries: 3 }
    const short = m.text.replace(/\s+/g, ' ').slice(0, 36)
    return { message: m.id, participant: m.participant, state: 'ready', text: lang === 'en' ? `(short) ${short}` : `短く：${short}`, character: ['front', 'forge', 'archsage', 'ponderer'].includes(m.participant ?? '') ? m.participant : null, created: now() }
  })
  return { discussion: c.id, language: lang, available: true, problem: null, renderer: { version: 'fixture-1', model: 'fixture', characters: 'c0ffee' }, queued, items }
}

function row(c: Conv) {
  const overview = overviewOf(c)
  const last = c.messages.at(-1)
  return { id: c.id, title: c.title, displayTitle: c.displayTitle, category: c.category, created: c.created, updated: c.updated, state: c.state, count: c.messages.length, newest: last?.id ?? 0, members: c.members.map(m => m.participant), participants: projectsOf(c), open: c.requests.filter(i => i.state === 'started' || i.state === 'pending').length,
    mode: modeOf(c), defaultTo: c.defaultTo, facilitation: facOf(c), conductor: progressOf(c).conductor, activity: null, overview, brief: overview ? null : briefOf(c), status: statusOf(c),
    last: last ? { id: last.id, at: last.at, role: last.role, author: last.author, participant: last.participant, kind: last.kind, text: last.text.slice(0, 300) } : null,
    archive: { state: c.archived ? 'current' : 'never', commit: null, through: c.archived || null, url: null, path: archivePath(c) } }
}

// The person's words, routed as WFE routes them.
async function post(req: IncomingMessage, res: ServerResponse, id: string, b: Record<string, unknown>, o: { lead?: boolean } = {}) {
  if (failPosts > 0) { failPosts--; if (Array.isArray(b.files) && b.files.length) msgfiles.receive(id, b); return send(res, 500, { error: 'fixture: the service failed this post' }) }
  const got = msgfiles.receive(id, b)
  if (msgfiles.isRefusal(got)) return send(res, got.status, got.body)
  if (!String(b.text ?? '').trim() && !got.files) return send(res, 400, { error: 'a message needs words or files', detail: { code: 'empty' } })
  let c = convs.get(id)
  const wth = typeof b.with === 'string' ? b.with : undefined
  let created = false
  if (!c) {
    if (!wth) return send(res, 404, { error: `conversation ${id} does not exist yet: its first message names whom it is with`, detail: { code: 'no-destination' } })
    if (!project(wth)) return send(res, 400, { error: `${wth} is not a project that can take part here`, detail: { code: 'unknown-target' } })
    c = newConv(id, { title: String(b.text ?? '').split('\n')[0]!.slice(0, 80) || got.files?.[0]?.name || '', members: [wth] })
    created = true
  } else if (wth && !c.members.some(m => m.participant === wth)) return send(res, 409, { error: `conversation ${id} is not with ${wth}`, detail: { code: 'other-destination' } })
  const seen = c.tokens.get(String(b.token))
  if (seen) { const m = c.messages.find(x => x.id === seen)!; return send(res, 200, { sent: true, duplicate: true, reopened: false, created: false, message: m, requests: c.requests.filter(i => m.requests?.includes(i.id)) }) }
  const to = Array.isArray(b.to) ? b.to as string[] : []
  const re = Array.isArray(b.re) ? b.re as number[] : []
  if (o.lead) { if (facOf(c)) return send(res, 409, { error: 'already led', detail: { code: 'facilitated' } }); startFac(c, 'iwaag', null) }
  const fac = facOf(c)
  // whom
  let targets: { p: string; deliver?: string; role?: string }[] = []
  const q = re.map(n => c!.messages.find(m => m.id === n)).find(m => m?.kind === 'question' && c!.asking.includes(m.id))
  if (to.length) targets = to.map(p => fac && p === 'ponderer' ? { p, role: 'conduct' } : { p, ...(q && q.participant === p ? { deliver: q.run! } : {}) })
  else if (q) targets = [{ p: q.participant!, deliver: q.run! }]
  else if (fac) { const cr = c.requests.find(i => i.role === 'conduct' && i.run && !c!.runs.find(r => r.key === i.run)?.done); targets = [cr ? { p: 'ponderer', deliver: cr.run!, role: 'deliver' } : { p: 'ponderer', role: 'conduct' }] }
  else if (c.defaultTo) targets = [{ p: c.defaultTo }]
  else return send(res, 409, { error: `whom is this for? ${id} has no default addressee`, detail: { code: 'choose-recipient', members: projectsOf(c) } })
  let attachments: Pinned
  try { attachments = pinAttachments(b.challenges) } catch (e) { return send(res, (e as { status?: number }).status ?? 400, { error: (e as Error).message }) }
  const unknownCite = (Array.isArray(b.cites) ? b.cites as string[] : []).find(x => !CATALOG.some(k => k.id === x))
  if (unknownCite) return send(res, 400, { error: `no braindump ${unknownCite} in the catalog`, detail: { code: 'unknown-braindump' } })
  const cites: Cite[] = (Array.isArray(b.cites) ? b.cites as string[] : []).map(x => ({ kind: 'braindump', id: x, commit: CATALOG_COMMIT, title: CATALOG.find(k => k.id === x)!.title, sha256: '0'.repeat(64), changed: null, removed: false }))
  const m: Msg = { id: nextId++, role: 'person', author: 'iwaag', participant: 'iwaag', text: String(b.text ?? ''), at: now(), via: null, re, kind: 'message', run: null, runUrl: null, attempt: null, question: null, invitation: null, addressed: targets.map(t => t.p), ...(attachments.length ? { attachments } : {}), ...(cites.length ? { cites } : {}) }
  c.messages.push(m); c.tokens.set(String(b.token), m.id); c.updated = m.at
  msgfiles.accept(id, String(b.token), m.id, got.digest, got.files)
  if (o.lead) facOf(c)!.brief = m.id
  const reopened = c.state === 'closed'; c.state = 'open'
  if (q) { c.asking = c.asking.filter(x => x !== q.id); c.awaiting = c.awaiting.filter(a => a.message !== q.id) }
  const reqs = targets.map(t => request(c!, t.p, { question: m.text, source: [m.id, ...re], by: 'iwaag', byRun: null, ...(t.role ? { role: t.role } : {}), ...(t.deliver ? { deliver: t.deliver } : {}) }))
  m.requests = reqs.map(r => r.id)
  serve(c, m, reqs)
  setTimeout(() => { c!.archived = c!.messages.at(-1)?.id ?? 0 }, DELAY * 4)
  return send(res, 200, { sent: true, duplicate: false, reopened, created, message: m, requests: reqs })
}

async function conversationRoute(req: IncomingMessage, res: ServerResponse, url: URL, method: string) {
  if (down) { req.socket.destroy(); return }
  if (method !== 'GET' && req.headers.origin && req.headers.origin !== origin(req)) return send(res, 403, { error: `origin "${req.headers.origin}" may not write` })
  const [, , , , id, sub, n, act] = url.pathname.split('/')
  if (!id && method === 'GET') {
    const q = url.searchParams
    const all = [...convs.values()].sort((a, b) => b.updated.localeCompare(a.updated))
    const counts = Object.fromEntries((['conversation', 'check'] as const).map(k => [k, { open: all.filter(c => c.category === k && c.state === 'open').length, closed: all.filter(c => c.category === k && c.state === 'closed').length }]))
    const cat = q.get('category') === 'discussion' ? 'conversation' : q.get('category'), st = q.get('state'), wth = q.get('with'), mode = q.get('mode')
    const rows = all.filter(c => (!cat || c.category === cat) && (!st || st === 'all' || c.state === st) && (!wth || c.members.some(m => m.participant === wth)) && (!mode || modeOf(c) === mode))
    const offset = Number(q.get('offset') ?? 0), limit = q.get('limit') ? Number(q.get('limit')) : undefined
    return send(res, 200, { ...(msgfiles.info() ? { attachmentFiles: msgfiles.info() } : {}), person: 'iwaag', disabled: null, participants, counts, total: rows.length, offset, conversations: rows.slice(offset, limit === undefined ? undefined : offset + limit).map(row) })
  }
  if (!id && method === 'POST') {
    const b = await body(req)
    const cid = String(b.id)
    if (convs.has(cid)) return send(res, 200, { created: false, ...view(req, convs.get(cid)!, 0) })
    if (!String(b.title ?? '').trim()) return send(res, 400, { error: 'a conversation needs a title' })
    creates.push({ id: cid, title: String(b.title) })
    const c = newConv(cid, { title: String(b.title), members: (b.members as string[] | undefined) ?? [], facilitate: b.facilitate === true, category: b.category === 'check' ? 'check' : 'conversation' })
    return send(res, 201, { created: true, ...view(req, c, 0) })
  }
  const c = id ? convs.get(id) : undefined
  if (sub === 'messages' && method === 'POST') return post(req, res, id!, await body(req))
  if (sub === 'messages' && (method === 'GET' || method === 'HEAD') && url.pathname.split('/')[7] === 'attachments') return msgfiles.route(res, id!, Number(n), url.pathname.split('/')[8], url.searchParams.get('download') === '1', method === 'HEAD')
  if (!c) return send(res, 404, { error: `no conversation ${id}` })
  if (!sub && method === 'GET') return send(res, 200, view(req, c, Number(url.searchParams.get('since') ?? 0)))
  if (sub === 'dialogue' && method === 'GET') return send(res, 200, dialogueOf(c, url.searchParams.get('lang') ?? 'ja'))
  if (sub === 'dialogue' && n === 'retry' && method === 'POST') {
    const b = await body(req)
    const l = lines.get(`${c.id}:${Number(b.message)}:${String(b.language ?? 'ja')}`)
    if (!l) return send(res, 404, { error: 'no such line' })
    l.retried = true; l.readyAt = Date.now() + DIALOGUE_DELAY
    return send(res, 200, { ok: true, state: 'queued', reason: 'retrying' })
  }
  if (sub === 'workflows' && method === 'GET') { const r = workflowRoute(req, wfRecords.get(c.id) ?? [], url.pathname.split('/').slice(6)); return send(res, r.status, r.body) }
  if (sub === 'facilitation' && method === 'POST') {
    const b = await body(req)
    if (b.action === 'start') return post(req, res, c.id, b, { lead: true })
    const f = facOf(c)
    if (f) { f.state = 'ended'; f.ended_at = now(); f.ended_by = 'iwaag'; f.end_note = String(b.note ?? '') }
    return send(res, 200, { ended: !!f })
  }
  if (sub === 'default' && method === 'POST') { const b = await body(req); c.defaultTo = (b.participant as string | null) ?? null; c.meta.push({ id: metaId++, field: 'defaultTo', value: c.defaultTo, by: 'iwaag', run: null, at: now(), note: String(b.note ?? '') }); return send(res, 200, { ok: true, defaultTo: c.defaultTo }) }
  if (sub === 'members' && method === 'POST') {
    const b = await body(req)
    const p = String(b.participant)
    if (b.action === 'join') joinMember(c, p, 'iwaag', String(b.note ?? 'joined'))
    else if (c.members.some(m => m.participant === p)) { c.members = c.members.filter(m => m.participant !== p); c.membership.push({ id: membershipId++, participant: p, kind: 'project', action: 'leave', by: 'iwaag', at: now(), note: 'left' }); if (c.defaultTo === p) c.defaultTo = null }
    c.updated = now()
    return send(res, 200, { ok: true })
  }
  if (sub === 'requests' && act === 'retry' && method === 'POST') {
    const i = c.requests.find(x => x.id === Number(n))
    if (!i) return send(res, 404, { error: `no request ${n}` })
    i.tries++
    return send(res, 200, { request: i })
  }
  if (sub === 'resume' && method === 'POST') { const was = c.held; c.held = null; if (was) request(c, 'ponderer', { question: 'Take up what was awaited (resumed).', source: [c.messages.at(-1)?.id ?? 0], by: 'discussion', byRun: null, role: 'conduct' }); return send(res, 200, { ok: true, resumed: was ? [1] : [], notes: [] }) }
  if (sub === 'meta' && method === 'POST') {
    const b = await body(req)
    if (b.category !== undefined && !['conversation', 'check', 'discussion'].includes(String(b.category))) return send(res, 400, { error: 'a conversation\'s category is conversation or check' })
    metaWrites++
    return send(res, 200, { ok: true, changed: setMeta(c, b) })
  }
  // fix p2: WFE's answer is the record (state, already, withdrawn, status);
  // a room the driver named fails its next close(s) (POST /fixture/fail-close).
  if ((sub === 'close' || sub === 'reopen') && method === 'POST') {
    const b = await body(req)
    roomWrites.push({ id: c.id, op: sub, reason: typeof b.reason === 'string' ? b.reason : null })
    const left = failClose.get(c.id) ?? 0
    if (sub === 'close' && left > 0) { failClose.set(c.id, left - 1); return send(res, 500, { error: 'the fixture refuses this close once' }) }
    const want = sub === 'close' ? 'closed' : 'open'
    const already = c.state === want
    if (!already) { c.state = want; c.updated = now() }
    const withdrawn = sub === 'close' && !already ? c.requests.filter(i => i.state === 'pending' || i.state === 'failed').map(i => { i.state = 'withdrawn'; i.error = `the conversation was closed by iwaag`; return i.id }) : []
    return send(res, 200, { ok: true, already, conversation: { id: c.id, state: c.state }, ...(sub === 'close' ? { withdrawn } : {}), status: statusOf(c) })
  }
  return send(res, 404, { error: 'not found' })
}

// ---- synthetic conversations for reading (argue p4 ex2) -------------------------------

function seed() {
  const hours = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
  const make = (id: string, o: { title: string; at: number; state?: 'open' | 'closed'; category?: 'conversation' | 'check'; displayTitle?: string; members?: string[] }) => {
    const c = newConv(id, { title: o.title, at: hours(o.at + 1), state: o.state ?? 'closed', category: o.category ?? 'conversation', displayTitle: o.displayTitle ?? null, origin: 'discussion', facilitate: true, members: (o.members ?? ['forge']).filter(m => project(m)) })
    c.updated = hours(o.at)
    return c
  }
  const person = (c: Conv, text: string) => { const m: Msg = { id: nextId++, role: 'person', author: 'iwaag', participant: 'iwaag', text, at: c.updated, via: null, re: [], kind: 'message', run: null, runUrl: null, attempt: null, question: null, invitation: null, addressed: [] }; c.messages.push(m); return m }
  const agent = (c: Conv, who: string, text: string, kind: Kind = 'reply', re: number[] = []) => { const m: Msg = { id: nextId++, role: 'agent', author: `${who}-agent`, participant: who, text, at: c.updated, via: null, re, kind, run: `${who}/discuss/run-900`, runUrl: null, attempt: null, question: kind === 'question' ? 'q1' : null, invitation: null, addressed: [] }; c.messages.push(m); return m }
  const overview = (c: Conv, o: Omit<Ov, 'id' | 'author' | 'run' | 'note' | 'at' | 'sources'>) => c.overviews.push({ id: c.overviews.length + 1, author: 'ponderer-agent', run: 'ponderer/conduct/run-900', note: 'fixture', at: c.updated, sources: [], ...o })

  for (let i = 1; i <= 25; i++) {
    const c = make(`fx-old-${String(i).padStart(2, '0')}`, { title: `古い議論 ${i}（fixture）: 過去の記録を後から探せること`, at: 100 + i })
    person(c, `古い議論 ${i} の依頼文です。（fixture）`)
  }
  for (let i = 1; i <= 3; i++) {
    const c = make(`fx-check-${i}`, { title: `[Check] fixture check ${i}: the conductor answers once`, at: 50 + i, category: 'check' })
    person(c, `[Fixture] check ${i} — a check of the system, not a discussion.`)
  }
  let c = make('fx-similar-1', { title: 'RTSにJevを取り入れたAI同士の対戦実験についての振り返りと次の進め方（fixture・1回目）', at: 30 })
  let b = person(c, '1回目の対戦実験です。（fixture）')
  overview(c, { purpose: `1回目の実験の結果を確認する [#${b.id}]`, outcome: `1試合が成立した [#${b.id}]`, unresolved: [], through: b.id })
  c = make('fx-similar-2', { title: 'RTSにJevを取り入れたAI同士の対戦実験についての振り返りと次の進め方（fixture・2回目）', at: 29 })
  b = person(c, '2回目の対戦実験です。（fixture）')
  overview(c, { purpose: `2回目の実験の結果を確認する [#${b.id}]`, outcome: `6試合が成立したが、強さへの影響は示されていない [#${b.id}]`, unresolved: [], through: b.id })
  c = make('fx-mixed', { title: 'Where should the provenance of forge-made assets live? (fixture)', at: 28, members: ['forge', 'sage'] })
  b = person(c, 'Where should the provenance of a forge-made asset live: the delivery record, the shipping repository, or both? (fixture)')
  let r = agent(c, 'forge', 'Both, but canonical per fact: making facts are forge\'s while the sha256 matches; shipping facts are the repository\'s. (fixture)', 'reply', [b.id])
  overview(c, { purpose: `forgeが作った素材の来歴をどこに置くか決める [#${b.id}]`, outcome: `事実の種類ごとに正を分ける。作り方はforgeの記録、配布の事実は配布側が正 [#${r.id}]`, unresolved: [`保持期間は未確認 [#${r.id}]`], through: r.id })
  c = make('fx-no-overview', { title: '概要がまだない議論（fixture）', at: 27 })
  person(c, 'この議論にはまだ概要がありません。一覧には依頼文の抜粋が「依頼文の抜粋」として表示されるはずです。（fixture）')
  make('fx-empty', { title: '発言も概要もない議論（fixture）', at: 26, state: 'open' })
  c = make('fx-stale', { title: '要約のあとに発言が続いた議論（fixture）', at: 25, state: 'open' })
  b = person(c, '要約のあとも議論が続く例です。（fixture）')
  overview(c, { purpose: `要約の範囲を示す [#${b.id}]`, outcome: null, unresolved: [], through: b.id })
  for (const t of ['追加の意見1', '追加の意見2', '追加の意見3']) agent(c, 'forge', `${t}（fixture）`)
  c = make('fx-await-you', { title: 'あなたの返答を待っている議論（fixture）', at: 24, state: 'open' })
  b = person(c, '進め方を相談したい。（fixture）')
  r = agent(c, 'ponderer', '1試合で十分ですか、それとも複数試合が必要ですか？（fixture）', 'question', [b.id])
  c.awaiting = [{ message: r.id, question: 'q1', from: 'ponderer', receiver: { kind: 'person', id: 'iwaag', agent: null }, you: true }]
  overview(c, { purpose: `進め方を決める [#${b.id}]`, outcome: null, unresolved: [`試合数が未定 [#${r.id}]`], through: r.id })
  c = make('fx-await-agent', { title: 'Frontの返答を待っている議論（fixture）', at: 23, state: 'open' })
  r = agent(c, 'ponderer', 'Front（依頼者）に確認：1行で足りますか？（fixture）', 'question')
  c.awaiting = [{ message: r.id, question: 'q1', from: 'ponderer', receiver: { kind: 'run', id: 'front/converse/run-043', agent: 'front-agent' }, you: false }]
  c = make('fx-failed', { title: '招待に失敗した参加者がいる議論（fixture）', at: 22, state: 'open', members: ['forge'] })
  b = person(c, 'sage にも聞きたい。（fixture）')
  request(c, 'sage', { question: b.text, source: [b.id], by: 'iwaag', byRun: null })
  c = make('fx-closed-owed', { title: '終了したが作業が残っている議論（fixture）', at: 21 })
  b = person(c, '作業を依頼して終了した例です。（fixture）')
  c.owedWork = 1
  overview(c, { purpose: `作業の結果を待つ [#${b.id}]`, outcome: `作業はforgeに委ねられ、議論は閉じられた [#${b.id}]`, unresolved: [], through: b.id })
  // fix p2: rooms to close from the header and from the list; one of them refuses once.
  for (const [id, title, at] of [['fx-close-a', '終了ボタンの確認（fixture・見出しから終了）', 95.5], ['fx-close-b', 'まとめて終了の確認 1（fixture）', 95.4], ['fx-close-c', 'まとめて終了の確認 2（fixture）', 95.3], ['fx-close-fail', 'まとめて終了の確認・一度失敗する（fixture）', 95.2]] as const) {
    c = make(id, { title, at, state: 'open' })
    person(c, `${title} の依頼文です。`)
  }
  c = convs.get('fx-close-b')!
  request(c, 'sage', { question: 'pending until closed (fixture)', source: [c.messages[0]!.id], by: 'iwaag', byRun: null })
  // A continuation held while nobody leads (challenge p2).
  c = make('fx-held', { title: '進行を終えたあとに結果が届いた会話（fixture）', at: 20.5, state: 'open' })
  b = person(c, '結果を待ってから進行を終えた例です。（fixture）')
  c.facilitations[0]!.state = 'ended'; c.facilitations[0]!.ended_at = hours(20.4); c.defaultTo = 'forge'
  c.held = 'ponderer/conduct/run-900 has completed and nobody facilitates now (resume to start a conductor turn)'
  // Top page (this run): an open room whose run's work waits for the person's human review.
  c = make('fx-review-due', { title: '短い3Dデモの結果レビューをお願いします（fixture・Human review待ち）', at: 200, state: 'open', members: ['forge'] })
  b = person(c, '3Dデモを作ってほしい。できたらレビューする。（fixture）')
  agent(c, 'forge', 'デモができました。結果をレビューしてください。（fixture）', 'result', [b.id])
  c.owedWork = 1
  c.reviews = [{ id: 'rv1', runKey: 'forge/provide/run-077', state: 'awaiting', text: 'Awaiting review', summary: '短い3Dデモ', reviewer: null, prepared: { at: hours(0.4), by: 'forge-agent' }, subjects: [{ title: '短い3Dデモ', presentation: 'p1', run: 'forge/provide/run-077' }], decision: null, page: 'http://fixture.invalid:8300/review/rv1', api: 'api/projects/forge/runs/provide/run-077/reviews/rv1' }]
  // A review waiting in a room whose status shows nothing (no owed work, no run under way, no question).
  c = make('fx-review-resting', { title: '静かな会話に残ったレビュー待ち（fixture・状態には何も出ない）', at: 300, state: 'open', members: ['forge'] })
  b = person(c, '結果を見せてほしい。（fixture）')
  agent(c, 'forge', '結果を用意しました。レビューをお願いします。（fixture）', 'result', [b.id])
  c.reviews = [{ id: 'rv2', runKey: 'forge/provide/run-078', state: 'awaiting', text: 'Awaiting review', summary: '静かな結果', reviewer: null, prepared: { at: hours(0.4), by: 'forge-agent' }, subjects: [{ title: '静かな結果', presentation: 'p1', run: 'forge/provide/run-078' }], decision: null, page: 'http://fixture.invalid:8300/review/rv2', api: 'api/projects/forge/runs/provide/run-078/reviews/rv2' }]
  // Work under way beside a review that is being reviewed; the person's own message is the newest (run-008).
  c = make('fx-working-review', { title: '作業中で、レビューも進行中の会話（fixture）', at: 5000, state: 'open', members: ['forge'] })
  b = person(c, '最初の3Dデモを作ってほしい。（fixture）')
  agent(c, 'forge', '最初のデモができました。レビューをお願いします。（fixture）', 'result', [b.id])
  person(c, '続きでもう一つ、色違いも作ってください。（fixture）')
  c.owedWork = 1
  c.reviews = [{ id: 'rv3', runKey: 'forge/provide/run-079', state: 'reviewing', text: 'Reviewing', summary: '最初のデモ', reviewer: null, prepared: { at: hours(0.4), by: 'forge-agent' }, subjects: [{ title: '最初のデモ', presentation: 'p1', run: 'forge/provide/run-079' }], decision: null, page: 'http://fixture.invalid:8300/review/rv3', api: 'api/projects/forge/runs/provide/run-079/reviews/rv3' }]
  // Workflows beside the speech (argue p4 ex3).
  c = make('fx-workflows', { title: '画像の手配の手順を見直す（fixture・ワークフロー）', at: 2.8, state: 'open', members: ['forge'] })
  const wmsg = (who: string, text: string, h: number, attempt: string | null, kind: Kind = 'reply') => { const m: Msg = { id: nextId++, role: who === 'iwaag' ? 'person' : 'agent', author: who === 'iwaag' ? 'iwaag' : `${who}-agent`, participant: who, text, at: hours(h), via: null, re: [], kind, run: who === 'iwaag' ? null : who === 'ponderer' ? 'ponderer/conduct/run-020' : 'forge/discuss/run-012', runUrl: null, attempt, question: null, invitation: null, addressed: [] }; c.messages.push(m); return m }
  wmsg('iwaag', '画像の手配の手順を見直したい。レビューの工程はありますか？（fixture）', 4.3, null, 'message')
  const ann = wmsg('ponderer', 'forgeに今の手順と、レビューを加えた案を聞きます。（fixture）', 4.0, 'att-p1', 'announce')
  const wf1 = wmsg('forge', '今の手順は provide です。最初のノードで参考資料を集めています。（fixture）', 3.9, 'att-f1')
  const wf2 = wmsg('forge', 'レビューつきの写しを作ります。（fixture）', 3.75, 'att-f2', 'progress')
  const wf3 = wmsg('forge', '写しに「結果レビュー」を追加し、作る工程の説明を直しました。依頼を1件、この手順で流しています。（fixture）', 3.55, 'att-f3', 'result')
  const wf5 = wmsg('forge', '大きな手順の工程21と22も参考にしました。古い下書きもありましたが、その版は残っていません。配置も整えました。（fixture）', 3.0, 'att-f5')
  wmsg('iwaag', 'ありがとう。レビューの工程はこれで良さそうです。（fixture）', 2.9, null, 'message')
  c.updated = hours(2.8)
  wfRecords.set('fx-workflows', workflowRecords({ forge: wf1.id, created: wf2.id, edit: wf3.id, announce: ann.id, many: wf5.id }, hours))
  overview(c, { purpose: `画像の手配にレビューの工程を加えるか決める [#${wf1.id - 2}]`, outcome: `forgeが写しにレビューを加えた [#${wf3.id}]`, unresolved: [], through: wf5.id + 1 })
  c = make('fx-dialogue', { title: 'キャラクターの短い表示（fixture）', at: 2.5, state: 'open', members: ['forge', 'sage'] })
  const dq = person(c, 'The meeting room: what should it show, and who keeps the provenance of its art? (fixture)')
  const dl1 = agent(c, 'forge', `First, what forge does not have: no record of the lobby's generation inputs. I would not composite markers into the picture; I propose seats drawn by the app.\n\n${'Details and reasons forge gives at length, with paths and runs. '.repeat(30)}`, 'reply', [dq.id])
  agent(c, 'ponderer', 'I asked forge and sage separately; their views are kept apart and nothing is decided yet.', 'reply', [dq.id])
  agent(c, 'sage', 'An unmapped participant speaks: I can read the settings repository, but I have not read it yet.', 'reply', [dq.id])
  agent(c, 'forge', 'This line cannot be rendered by the stand-in renderer. [dialogue-fail]', 'progress')
  overview(c, { purpose: `会議室の見せ方と素材の来歴の置き場所を決める [#${dq.id}]`, outcome: `forgeはアプリが席を描く案を出した [#${dl1.id}]`, unresolved: [], through: c.messages.at(-1)!.id })
  // workflow_editor p18: one conductor run, several stretches, open commissions,
  // a correction of the same child, a human review, an earlier conductor run.
  c = make('fx-progression', { title: '短い3Dデモを作って音もつけたい（fixture・進行のグラフ）', at: 1.5, state: 'open', members: ['forge'] })
  const g1 = person(c, '短い3Dデモを作ってほしい。（fixture）')
  const g2 = agent(c, 'ponderer', 'forgeにデモを依頼しました。できたらレビューをお願いします。（fixture）', 'reply', [g1.id])
  const g3 = person(c, '音もつけられる？ 別の作業として。（fixture）')
  const g4 = agent(c, 'ponderer', '音はforgeに別の依頼として出しました。デモの方はそのまま進んでいます。（fixture）', 'reply', [g3.id])
  const g5 = person(c, 'デモの色をもう少し明るく。（fixture）')
  const g6 = agent(c, 'ponderer', 'デモの依頼先に修正として戻しました（新しい依頼ではありません）。（fixture）', 'reply', [g5.id])
  const pn = (id: string, o: Record<string, unknown>) => ({ id, name: id, type: 'do', activity: 'ponder', state: 'completed', started: null, ended: null, outcome: null, wait: null, messages: [], topic: null, recipients: [], review: null, ...o })
  const rcp = (o: Record<string, unknown>) => ({ kind: 'delegation', participant: 'forge', workflow: 'provide', run: null, url: null, state: 'working', status: null, purpose: '', request: null, delegation: 'd1', corrections: 0, answeredBy: null, ...o })
  c.progression = {
    conductor: { run: 'ponderer/conduct/run-050', url: 'http://fixture.invalid/wfe/#/ws/ponderer/run/conduct/run-050', status: { state: 'waiting', label: 'Waiting', reason: 'Delegated result from forge/provide/run-031 (+1 more)', text: 'Waiting · Delegated result from forge/provide/run-031 (+1 more)', tone: 'waiting', waits: [{ kind: 'delegation' }, { kind: 'delegation' }] },
      standing: { role: 'conductor', conversation: 'fx-progression', state: 'open', since: hours(2), reason: 'created as the conversation\'s conductor', wakes: [{ n: 1, node: 'ponder-w1', at: hours(1.8), events: ['i1'] }, { n: 2, node: 'ponder-w2', at: hours(1.6), events: ['i2'] }], held: [] } },
    stretches: [
      { n: 0, at: hours(2), topic: '3Dデモ', open: true, wake: null, nodes: [
        pn('ponder', { name: 'Ponder', messages: [g1.id], topic: '3Dデモ', outcome: 'forgeに3Dデモを依頼し、できたらレビューに回す。' }),
        pn('work-demo', { name: 'デモを依頼', type: 'delegate', activity: null, state: 'waiting', wait: 'forge provide の作業待ち (forge/provide)', messages: [g2.id], recipients: [rcp({ run: 'forge/provide/run-031', url: 'http://fixture.invalid/wfe/#/ws/forge/run/provide/run-031', state: 'correcting', purpose: '短い3Dデモ（回転するオブジェクト、10秒）を作り、presentで見せる。', corrections: 1, status: { state: 'working', label: 'Working', reason: 'On build', text: 'Working · On build', tone: 'working' } })] }),
        pn('review-demo', { name: 'Human review', type: 'review', activity: null, state: 'pending' }),
      ] },
      { n: 1, at: hours(1.8), topic: '音', open: true, wake: { node: 'ponder-w1', events: ['i1'], messages: [g3.id] }, nodes: [
        pn('ponder-w1', { name: `Ponder #${g3.id}`, messages: [g3.id, g4.id], topic: '音', outcome: '音は別の成果物として、デモとは別に依頼する。' }),
        pn('work-sound', { name: '音を依頼', type: 'delegate', activity: null, state: 'waiting', wait: 'forge provide の作業待ち', recipients: [rcp({ delegation: 'd2', run: 'forge/provide/run-032', url: 'http://fixture.invalid/wfe/#/ws/forge/run/provide/run-032', purpose: 'デモに合う短い効果音を作る（別の依頼）。', status: { state: 'queued', label: 'Queued', reason: 'Waiting for an execution slot', text: 'Queued · Waiting for an execution slot', tone: 'queued' } })] }),
      ] },
      { n: 2, at: hours(1.6), topic: null, open: false, wake: { node: 'ponder-w2', events: ['i2'], messages: [g5.id] }, nodes: [
        pn('ponder-w2', { name: `Ponder #${g5.id}`, messages: [g5.id, g6.id], outcome: '色の修正は同じ依頼先へ修正として戻す（delegate revise）。' }),
      ] },
    ],
    earlier: [{ run: 'ponderer/conduct/run-040', url: 'http://fixture.invalid/wfe/#/ws/ponderer/run/conduct/run-040', status: { state: 'done', label: 'Done', reason: '', text: 'Done', tone: 'done' }, relation: 'earlier' }],
  }
  // As WFE reads it: the conductor waits on its delegations (not at rest);
  // the delegations owed to it are the work, not the conductor itself.
  c.obligations = [
    { kind: 'delegation', ref: 'forge/provide/run-031', owes: 'its result to ponderer/conduct/run-050 (delegation d1)', owner: 'forge/provide/run-031', receiver: 'ponderer/conduct/run-050', since: hours(1.9) },
    { kind: 'delegation', ref: 'forge/provide/run-032', owes: 'its result to ponderer/conduct/run-050 (delegation d2)', owner: 'forge/provide/run-032', receiver: 'ponderer/conduct/run-050', since: hours(1.7) },
  ]
  // The same conductor once everything it commissioned came back: it rests,
  // holds nothing, and its finished stretches fold to one line each.
  c = make('fx-progression-idle', { title: 'デモを受け取った会話（fixture・待機中の進行役）', at: 40, state: 'open', members: ['forge'] })
  const k1 = person(c, '短い3Dデモを作ってほしい。（fixture）')
  const k2 = agent(c, 'ponderer', 'forgeにデモを依頼しました。（fixture）', 'reply', [k1.id])
  const k3 = agent(c, 'ponderer', 'デモが届きました。確認して受け取りました。（fixture）', 'reply', [k1.id])
  const k4 = person(c, 'ありがとう。次は音を考えたい。（fixture）')
  const k5 = agent(c, 'ponderer', '音は次に何を作るか決まってから依頼します。どんな音がよいですか？（fixture）', 'reply', [k4.id])
  c.progression = {
    conductor: { run: 'ponderer/conduct/run-051', url: 'http://fixture.invalid/wfe/#/ws/ponderer/run/conduct/run-051', status: { state: 'listening', label: 'Idle', reason: 'Ready for the conversation\'s next message', text: 'Idle · Ready for the conversation\'s next message', tone: 'muted' },
      standing: { role: 'conductor', conversation: 'fx-progression-idle', state: 'open', since: hours(40), reason: 'created as the conversation\'s conductor', wakes: [{ n: 1, node: 'ponder-w1', at: hours(39.8), events: ['i1'] }], held: [] } },
    stretches: [
      { n: 0, at: hours(40), topic: '3Dデモ', open: false, wake: null, nodes: [
        pn('ponder', { name: 'Ponder', messages: [k1.id], topic: '3Dデモ', outcome: 'forgeに3Dデモを依頼する。' }),
        pn('work-demo', { name: 'デモを依頼', type: 'delegate', activity: null, messages: [k2.id, k3.id], outcome: '結果を確認して受け取った', recipients: [rcp({ run: 'forge/provide/run-033', url: 'http://fixture.invalid/wfe/#/ws/forge/run/provide/run-033', state: 'satisfied', purpose: '短い3Dデモを作り、presentで見せる。', status: { state: 'done', label: 'Done', reason: 'Every step completed', text: 'Done · Every step completed', tone: 'done' } })] }),
      ] },
      { n: 1, at: hours(39.8), topic: '音', open: false, wake: { node: 'ponder-w1', events: ['i1'], messages: [k4.id] }, nodes: [
        pn('ponder-w1', { name: `Ponder #${k4.id}`, messages: [k4.id, k5.id], topic: '音', outcome: '音の中身を聞いてから依頼する。' }),
      ] },
    ],
    earlier: [],
  }
  c = make('fx-long-ja', { title: '議論の一覧で長い日本語のタイトルが途中で切られずに折り返して全部読めることを確かめるための非常に長いタイトルの議論（fixture）', at: 20 })
  b = person(c, '長いタイトルの表示を確かめます。（fixture）')
  overview(c, { purpose: `長いタイトルと長い要約が折り返して読めることを確かめる。要約は一覧では2行程度に収まり、全文は議論の中で読める [#${b.id}]`, outcome: `タイトルは省略されずに折り返し、要約の全文は議論の冒頭にある [#${b.id}]`, unresolved: [], through: b.id })
}
seed()

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const ch of req) chunks.push(ch as Buffer)
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { return {} }
}
let heldNotices: { id: string; to: string; title: string; link: string; from: string; posted: string; updated: string; by: string }[] = []
let noticesDown = false
const fxCycle = (n: number) => ({ n, state: 'ended', run: null, claimed_at: new Date(Date.now() - (5 - n) * 86400e3).toISOString(), ended_at: new Date(Date.now() - (5 - n) * 86400e3 + 3600e3).toISOString(), run_state: 'completed', outcome: `cycle ${n} done`, artifact: null, open_question: null, proposed: null })
const fxTask = (id: string, state: string, run: boolean) => ({
  id, url: `https://example.test/task/${id}`, title: id, name: id, objective: 'A fixture task', person: 'iwaag', label: null, state,
  manifest: null, next: state === 'ended' ? null : { kind: 'time', at: new Date(Date.now() + 6 * 3600e3).toISOString(), cycle: 4 }, owner: 'iwaag', phase: 'between', phase_text: 'between cycles', open_cycle: null,
  live: null, work: [], delay: null, last_outcome: fxCycle(3), cycles: [fxCycle(1), fxCycle(2), fxCycle(3)], ended: state === 'ended' ? { by: 'iwaag', at: new Date().toISOString(), reason: 'done' } : null,
  run: { on: run, settable: state !== 'ended', in_flight: null, then: '', finish_proposed: null },
  profiles: null as { support?: string; projects?: Record<string, string> } | null,
  words: [] as { id: number; words: string; by: string; source: string; receipt: string; given: string; applied_from: number | null }[],
})
const fxTasks = [fxTask('fx-art-cycles', 'active', true), fxTask('fx-idle-cycles', 'paused', false), fxTask('fx-old-cycles', 'ended', false)]
// AGHANGOUT_FX_MANY=<n>: n more recurring tasks in mixed states with long titles, for the dashboard's many-task layout.
for (let i = 0; i < Number(process.env.AGHANGOUT_FX_MANY ?? 0); i++) {
  const st = i % 5 === 4 ? 'idle' : i % 3 === 0 ? 'paused' : 'active'
  const t = fxTask(`fx-many-${i + 1}-cycles`, st, st === 'active')
  t.name = ['ミニゲームの遊び心地を毎週見直して改善案を出し続ける長期タスク', 'cluster-health-and-capacity-review-for-every-host', 'ドキュメント整備', 'weekly release notes digest', '画像生成ワークフローの品質確認'][i % 5]! + ` ${i + 1}`
  t.title = t.name
  const m = t as Record<string, unknown>
  m.label = i % 4 === 0 ? 'experiment' : null
  if (st === 'active' && i % 2 === 0) { m.open_cycle = 4; m.next = null }
  fxTasks.push(t)
}
// the manifest page says which task uses which accepted version (refactor_aghangout p3)
;(fxTasks[0] as Record<string, unknown>).manifest = { manifest: 'fx-plan', version: 1, pending: null }
fxTasks[0]!.words.push({ id: 1, words: 'Earlier: keep the palette warm', by: 'iwaag', source: 'expo', receipt: 'r0', given: new Date(Date.now() - 86400e3).toISOString(), applied_from: 3 })
fxTasks[2]!.words.push({ id: 1, words: 'Last words before the end', by: 'iwaag', source: 'expo', receipt: 'r1', given: new Date(Date.now() - 2 * 86400e3).toISOString(), applied_from: 2 })
const wordPosts: Record<string, unknown>[] = []
let wordsFail = false
const FX_PROFILES = ['local', 'sonnet', 'opus', 'stub']
const profilePosts: Record<string, unknown>[] = []
const fxGates: Record<string, { accepting: boolean; since: string; by: string; reason: string | null }> = {}
let gateFail = 0
const rqResolved = new Set<string>()
let rqDown: string | null = null
const rqAnswers: unknown[] = []
const noticeReads: string[] = []
function send(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(data))
}
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8', '.svg': 'image/svg+xml' }

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x')
  const method = req.method ?? 'GET'
  if (url.pathname === '/fixture/fail' && method === 'POST') { failPosts = Number((await body(req)).count ?? 1); return send(res, 200, { failPosts }) }
  // What the page wrote, for drivers checking that reading and metadata send nothing.
  if (url.pathname === '/fixture/creates' && method === 'GET') return send(res, 200, { creates })
  if (url.pathname === '/fixture/writes' && method === 'GET') {
    const cs = [...convs.values()].filter(c => c.id.startsWith(url.searchParams.get('prefix') ?? ''))
    return send(res, 200, { posts: cs.reduce((n, c) => n + c.messages.filter(m => m.role === 'person').length, 0), invitations: cs.reduce((n, c) => n + c.requests.length, 0), meta: metaWrites, rooms: roomWrites.filter(w => w.id.startsWith(url.searchParams.get('prefix') ?? '')) })
  }
  if (url.pathname === '/fixture/fail-close' && method === 'POST') { const b = await body(req); failClose.set(String(b.id), Number(b.count ?? 1)); return send(res, 200, { id: b.id, count: failClose.get(String(b.id)) }) }
  if (url.pathname === '/fixture/workflow-later' && method === 'POST') { fixtureControl.later(); return send(res, 200, { later: true }) }
  if (url.pathname === '/fixture/embed' && method === 'POST') { fixtureControl.embed(!!(await body(req)).off); return send(res, 200, { off: fixtureControl.embedOff() }) }
  // WFE's embeddable renderer, as the agdev origin serves it (/wfe/embed/graph.js).
  if (url.pathname === '/wfe/embed/graph.js') {
    const file = process.env.AGHANGOUT_WFE_EMBED
    const js = file && !fixtureControl.embedOff() ? await readFile(file).catch(() => null) : null
    if (!js) { res.writeHead(404, { 'content-type': 'text/plain' }); res.end('no embeddable graph here'); return }
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' }); res.end(js); return
  }
  if (url.pathname === '/fixture/dialogue' && method === 'POST') { dialogueOff = !!(await body(req)).off; return send(res, 200, { off: dialogueOff }) }
  if (url.pathname === '/fixture/dialogue-reads' && method === 'GET') return send(res, 200, { reads: dialogueReads.get(url.searchParams.get('id') ?? '') ?? 0 })
  if (url.pathname === '/fixture/files' && method === 'POST') return send(res, 200, msgfiles.control(await body(req)))
  if (url.pathname === '/fixture/file-posts' && method === 'GET') return send(res, 200, { posts: msgfiles.posts() })
  if (url.pathname === '/fixture/review-starts' && method === 'GET') return send(res, 200, { starts: reviewStarts })
  if (/^\/wfe\/api\/projects\/.+\/reviews\/[^/]+\/start$/.test(url.pathname) && method === 'POST') {
    reviewStarts.push(url.pathname)
    for (const c of convs.values()) for (const r of c.reviews ?? []) if (url.pathname.endsWith(`/wfe/${r.api}/start`)) r.state = 'reviewing'
    return send(res, 200, { ok: true })
  }
  // signaller stand-in (お知らせ): WFE's service directory names a schedule service; it answers api/notices (all, each for the person).
  // /fixture/notices sets what it holds (POST {notices}, or {down:true} to make it unreadable) and says how often it was read.
  if (url.pathname === '/wfe/api/services' && method === 'GET') return send(res, 200, { services: [{ project: 'signaller', service: 'schedule', url: `${origin(req)}/fixture/signaller/`, status: 'running' }] })
  // signaller stand-in for the long-task dashboard: three recurring tasks and `words` (receipt-idempotent; 409 for an ended task).
  // /fixture/words {fail:true} makes the next sends fail; GET answers what was received.
  if (url.pathname.startsWith('/fixture/signaller/api/overview') || url.pathname.startsWith('/fixture/signaller/api/recurring')) {
    res.setHeader('access-control-allow-origin', '*')
    const m = /\/api\/recurring\/([^/]+)(?:\/(words|run|profiles))?$/.exec(url.pathname)
    const task = m ? fxTasks.find(t => t.id === decodeURIComponent(m[1]!)) : undefined
    if (url.pathname.endsWith('/api/overview')) return send(res, 200, { at: new Date().toISOString(), tasks: fxTasks.map(t => ({ ...t, words: undefined, words_count: t.words.length })) })
    if (!task) return send(res, 404, { error: 'unknown task' })
    if (m![2] === 'profiles' && method === 'POST') {
      const b = await body(req)
      profilePosts.push({ task: task.id, ...b })
      if (task.state === 'ended') return send(res, 409, { error: 'the task has ended' })
      const pr = b.profiles as { support?: string; projects?: Record<string, string> } | null
      const names = [pr?.support, ...Object.values(pr?.projects ?? {})].filter(Boolean) as string[]
      const bad = names.find(n => !FX_PROFILES.includes(n))
      if (bad) return send(res, 400, { error: `unknown profile "${bad}" (known: ${FX_PROFILES.join(', ')})` })
      task.profiles = pr
      return send(res, 200, { profiles: pr, applies_from: 4 })
    }
    if (m![2] === 'words' && method === 'POST') {
      const b = await body(req)
      wordPosts.push({ task: task.id, ...b })
      if (task.state === 'ended') return send(res, 409, { error: 'the task has ended' })
      if (wordsFail) return send(res, 503, { error: 'signaller is busy' })
      let e = task.words.find(w => w.receipt === b.receipt)
      if (!e) { e = { id: task.words.length + 1, words: String(b.words), by: String(b.by), source: String(b.source), receipt: String(b.receipt), given: new Date().toISOString(), applied_from: null }; task.words.push(e) }
      return send(res, 200, { ...e, applies_from: 4 })
    }
    return send(res, 200, task)
  }
  // Worker gates (refactor_aghangout p2): two remote PCs; POST /fixture/gate {fail:n} makes the next gate changes fail.
  if (url.pathname === '/wfe/api/workers' && method === 'GET') return send(res, 200, { workers: [
    { id: 'fx-pc', label: 'Fixture PC', state: 'available', profiles: FX_PROFILES, gate: fxGates['fx-pc'] ?? null, accepting: fxGates['fx-pc']?.accepting ?? true },
    { id: 'fx-pc2', label: 'Fixture PC 2', state: 'unavailable', profiles: FX_PROFILES, gate: fxGates['fx-pc2'] ?? null, accepting: fxGates['fx-pc2']?.accepting ?? true, queued: fxGates['fx-pc2']?.accepting === false ? [{ id: 9, note: 'closed to new runs' }] : [] }] })
  const gm = /^\/wfe\/api\/workers\/([^/]+)\/gate$/.exec(url.pathname)
  if (gm && method === 'POST') {
    const b = await body(req)
    await new Promise(r => setTimeout(r, 400))
    if (gateFail > 0) { gateFail--; return send(res, 503, { error: 'coordinator is busy (fixture)' }) }
    fxGates[gm[1]!] = { accepting: !!b.accepting, since: new Date().toISOString(), by: String(b.by ?? 'person'), reason: b.reason ? String(b.reason) : null }
    return send(res, 200, { worker: gm[1], gate: fxGates[gm[1]!] })
  }
  if (url.pathname === '/fixture/gate' && method === 'POST') { gateFail = Number((await body(req)).fail ?? 1); return send(res, 200, { gateFail }) }
  // あなたの対応待ち (WFE docs/person-requests.md): a review (fx-review-due's round), a question asked in an open
  // room, a run-only question and a signaller decision. POST /fixture/requests {resolve: id} resolves one
  // elsewhere; {down: 'signaller'|null} makes a source unreadable; GET lists the answers received.
  if (url.pathname === '/wfe/api/person/requests' && method === 'GET') {
    const now = new Date().toISOString()
    const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
    const review = convs.get('fx-review-due')?.reviews?.[0] as { state?: string } | undefined
    const asking = [...convs.values()].find(c => c.state === 'open' && c.messages.some(m => m.kind === 'question'))
    const q0 = asking?.messages.filter(m => m.kind === 'question').at(-1)
    const q = q0 && !asking!.messages.some(m => m.role === 'person' && m.re.includes(q0.id)) ? q0 : undefined
    const items: Record<string, unknown>[] = [
      { id: 'wfe-review/forge/provide/run-077/rv1', kind: 'review', source: 'wfe-review', text: '短い3Dデモの結果をレビューしてください（fixture）', addressee: 'iwaag', from: 'forge', since: ago(0.5), project: 'forge',
        run: { workspace: 'forge', project: 'forge', workflow: 'provide', run: 'run-077', uid: 'u77', seq: 1, url: 'http://fixture.invalid/run-077' }, task: null,
        work: { node: 'review', name: '結果のレビュー', waits: 'Human review' }, state: review?.state ?? 'awaiting',
        action: { kind: 'review-page', url: 'http://fixture.invalid:8300/review/rv1', api: 'api/projects/forge/runs/provide/run-077/reviews/rv1' } },
      { id: 'wfe-question/forge/provide/run-090/q1', kind: 'question', source: 'wfe-question', text: '出力形式はPNGとSVGのどちらにしますか？（fixture・runだけの質問）', addressee: 'iwaag', from: 'forge', since: ago(2), project: 'forge',
        run: { workspace: 'forge', project: 'forge', workflow: 'provide', run: 'run-090', uid: 'u90', seq: 1, url: 'http://fixture.invalid/run-090' }, task: null,
        work: { node: 'format', name: '出力形式を決める', waits: 'answer' }, action: { kind: 'answer', url: null, api: 'api/projects/forge/runs/provide/run-090/questions', question: 'q1' } },
      ...(asking && q ? [{ id: `conversation/${asking.id}/${q.id}`, kind: 'question', source: 'conversation', text: q.text, addressee: 'iwaag', from: q.participant ?? q.author, since: q.at, project: null, run: null, task: null,
        work: { node: null, name: null, waits: 'the person’s reply' }, action: { kind: 'answer', url: null, room: { conversation: asking.id, message: q.id, open: true } } }] : []),
      { id: 'signaller/fx-cycles/3', kind: 'decision', source: 'signaller', text: '次のサイクルを始めるか、タスクを終えるか決めてください（fixture）', addressee: 'iwaag', from: 'ponderer', since: ago(5), project: null, run: null,
        task: { id: 'fx-cycles', cycle: 3, url: 'http://fixture.invalid/task/fx-cycles', state: 'paused' }, work: { node: null, name: null, waits: 'decision' }, action: { kind: 'task-page', url: 'http://fixture.invalid/task/fx-cycles' } },
    ].filter(i => !rqResolved.has(String(i.id)) && !(i.kind === 'review' && !['awaiting', 'start-failed', 'reviewing', 'starting'].includes(String(i.state))) && !(rqDown && String(i.source).startsWith(rqDown)))
    const src = (k: string) => rqDown && k.startsWith(rqDown === 'wfe' ? 'runs' : rqDown) ? { state: 'failed', at: null, ageSeconds: null, error: `${k} unreadable (fixture)`, items: 0 } : { state: 'ok', at: now, ageSeconds: 0, error: null, items: 1 }
    return send(res, 200, { person: 'iwaag', at: now, complete: !rqDown, items, sources: { runs: src('runs'), conversations: src('conversations'), signaller: src('signaller') }, excluded: [] })
  }
  if (/^\/wfe\/api\/projects\/forge\/runs\/provide\/run-090\/questions$/.test(url.pathname) && method === 'POST') {
    const b = await body(req)
    if (rqResolved.has('wfe-question/forge/provide/run-090/q1')) return send(res, 409, { error: 'the question was answered meanwhile', detail: { code: 'question-answered' } })
    rqAnswers.push(b); rqResolved.add('wfe-question/forge/provide/run-090/q1')
    return send(res, 200, { duplicate: false })
  }
  if (url.pathname === '/fixture/requests') {
    if (method === 'POST') { const b = await body(req); if (b.resolve) rqResolved.add(String(b.resolve)); if ('down' in b) rqDown = b.down ? String(b.down) : null; if (b.reset) { rqResolved.clear(); rqDown = null } }
    return send(res, 200, { answers: rqAnswers, resolved: [...rqResolved], down: rqDown })
  }
  if (url.pathname === '/fixture/profiles') return send(res, 200, { posts: profilePosts })
  if (url.pathname === '/fixture/words') {
    if (method === 'POST') wordsFail = !!(await body(req)).fail
    return send(res, 200, { posts: wordPosts, fail: wordsFail })
  }
  if (url.pathname === '/fixture/signaller/api/notices' && method === 'GET') {
    noticeReads.push(url.searchParams.get('to') ?? '')
    if (noticesDown) { res.writeHead(503); return res.end() }
    res.setHeader('access-control-allow-origin', '*')
    return send(res, 200, { notices: heldNotices })
  }
  if (url.pathname === '/fixture/notices') {
    if (method === 'POST') { const b = await body(req); if (Array.isArray(b.notices)) heldNotices = b.notices as typeof heldNotices; if ('down' in b) noticesDown = !!b.down }
    return send(res, 200, { reads: noticeReads.length, to: noticeReads.at(-1) ?? null })
  }
  if (url.pathname === '/fixture/down' && method === 'POST') { down = !!(await body(req)).down; return send(res, 200, { down }) }
  if (url.pathname === '/fixture/challenges') return challengeControl(req, res, method === 'POST' ? await body(req) : {}, send)
  if (url.pathname.startsWith('/wfe/api/challenges')) {
    if (down) { req.socket.destroy(); return }
    if (method !== 'GET' && req.headers.origin && req.headers.origin !== origin(req)) return send(res, 403, { error: `origin "${req.headers.origin}" may not write` })
    return challengeRoute(req, res, url, () => body(req), send)
  }
  // Writing a braindump (catalog drafts): the person's name, a draft with revisions, registration into CATALOG (newest first by `updated`).
  if (url.pathname === '/wfe/api/person' && method === 'GET') return send(res, 200, { person: 'iwaag' })
  if (url.pathname.startsWith('/wfe/api/catalog/drafts')) {
    const [, , , , , did, sub] = url.pathname.split('/')
    if (method !== 'GET' && req.headers.origin && req.headers.origin !== origin(req)) return send(res, 403, { error: `origin "${req.headers.origin}" may not write` })
    const b = method === 'GET' ? {} : await body(req)
    if (!b.author && method !== 'GET') return send(res, 400, { error: 'a draft needs its writer (author)' })
    const tagsOf = (t: unknown) => Array.isArray(t) ? [...new Set(t.map(String))] : []
    const okPath = (p: unknown) => p === undefined || p === '' || /^[a-z0-9][a-z0-9_.-]*(\/[a-z0-9][a-z0-9_.-]*)*$/.test(String(p))
    if (!did && method === 'POST') {
      if (!okPath(b.path)) return send(res, 400, { error: `"${b.path}" is not a braindump path: folder names of lower-case letters, digits, "-", "_" and "."` })
      if (draftFail > 0) { draftFail--; return send(res, 503, { error: 'drafts are unavailable: the share is not mounted (fixture)' }) }
      const d = { id: `d-fx-${drafts.size + 1}`, revision: 1, text: String(b.text ?? ''), tags: tagsOf(b.tags), path: b.path ? String(b.path) : undefined, state: 'draft' as const }
      drafts.set(d.id, d); draftLog.push({ op: 'create', id: d.id, author: String(b.author) })
      return send(res, 201, { ok: true, draft: d })
    }
    const d = drafts.get(String(did))
    if (!d) return send(res, 404, { error: `no draft ${did}` })
    if (!sub && method === 'PUT') {
      if (b.base !== d.revision) return send(res, 409, { error: `draft ${d.id} was saved by someone after revision ${b.base}; it is at ${d.revision}`, detail: { code: 'stale', revision: d.revision } })
      if (!okPath(b.path)) return send(res, 400, { error: `"${b.path}" is not a braindump path` })
      Object.assign(d, { text: String(b.text ?? ''), tags: tagsOf(b.tags), path: b.path ? String(b.path) : undefined, revision: d.revision + 1 })
      draftLog.push({ op: 'save', id: d.id, author: String(b.author) })
      return send(res, 200, { ok: true, draft: d, changed: true })
    }
    if (sub === 'register' && method === 'POST') {
      const title = (d.text.split('\n').find(l => l.trim()) ?? 'untitled').replace(/^#+\s*/, '').trim()
      const path = String(b.path || d.path || `episodes/${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'note'}-${CATALOG.length + 1}`)
      if (CATALOG.some(x => x.id === path)) return send(res, 409, { error: `the path ${path} is taken by a braindump of the catalog`, detail: { code: 'taken' } })
      const commit = `fx${String(CATALOG.length + 1).padStart(38, '0')}`
      CATALOG.push({ id: path, title, excerpt: d.text.slice(0, 160), updated: { at: new Date().toISOString() }, tags: d.tags })
      d.state = 'registered'; draftLog.push({ op: 'register', id: d.id, author: String(b.author) })
      return send(res, 200, { ok: true, path, commit, message: `Registered braindump ${path}` })
    }
    return send(res, 404, { error: 'not in the fixture' })
  }
  if (url.pathname === '/fixture/drafts') { if (method === 'POST') draftFail = Number((await body(req)).fail ?? 0); return send(res, 200, { drafts: [...drafts.values()], log: draftLog }) }
  if (url.pathname === '/wfe/api/catalog' && method === 'GET') return send(res, 200, { configured: true, braindumps: CATALOG, rules: [{ id: 'private-never-publish', kind: 'tag', follows: 'never-publish', tag: 'private' }, { id: 'public-suggest-publish', kind: 'tag', follows: 'suggest-publish', tag: 'public' }] })
  // Manifests (refactor_aghangout p3): fixture/manifests.ts; POST /fixture/manifests controls it.
  if (url.pathname === '/fixture/manifests') return send(res, 200, manifestControl(method === 'POST' ? await body(req) : {}))
  if (url.pathname.startsWith('/wfe/api/manifests') || /^\/wfe\/api\/conversations\/[^/]+\/manifests$/.test(url.pathname)) {
    if (down) { req.socket.destroy(); return }
    return manifestRoute(req, res, url, () => body(req), send, `${origin(req)}/wfe/`)
  }
  // An older client's discussion routes are gone (challenge p2): one tree for every conversation.
  if (url.pathname.startsWith('/wfe/api/discussions')) return send(res, 404, { error: 'not found' })
  if (url.pathname.startsWith('/wfe/api/conversations')) return conversationRoute(req, res, url, method)
  if (url.pathname === '/' ) { res.writeHead(302, { location: '/hangout/' }); return res.end() }
  if (url.pathname.startsWith('/hangout/')) {
    const rel = normalize(decodeURIComponent(url.pathname.slice('/hangout/'.length))).replace(/^(\.\.[/\\])+/, '')
    let file = join(DIST, rel || 'index.html')
    if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, 'index.html')
    const data = await readFile(file).catch(() => null)
    if (!data) return send(res, 404, { error: 'not found' })
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' })
    return res.end(data)
  }
  send(res, 404, { error: 'not found' })
}).listen(PORT, '0.0.0.0', () => console.log(`aghangout fixture on http://localhost:${PORT}/hangout/`))
