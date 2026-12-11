// What a room shows, derived from WFE's conversation view
// (docs/conversations.md, challenge p2): one kind of conversation — a person
// with one project, several, or a room ponderer leads. Pure functions, no
// DOM: features/room/ draws what these return, and test/ checks them. WFE is the
// authority: who spoke, which run and request a line came from, what came of
// every request and whom a message will reach are read here, never inferred
// from order or recency.

import type { Activity, ConversationView, LinkedRun, Member, Message, Participant, Progression, ProgressRecipient, ProgressStretch, Request, RunStatus } from './api.ts'

// A view kept current with `?since=`: new messages are appended, everything
// else (members, requests, runs, archive) is replaced: WFE sends it whole.
export function merge(prev: ConversationView | null, next: ConversationView): ConversationView {
  if (!prev || prev.conversation.id !== next.conversation.id) return next
  const known = new Set(prev.messages.map(m => m.id))
  const messages = [...prev.messages.map(m => next.messages.find(n => n.id === m.id) ?? m), ...next.messages.filter(m => !known.has(m.id))]
  return { ...next, messages: messages.sort((a, b) => a.id - b.id) }
}
export const lastMessageId = (v: ConversationView | null) => v?.messages.at(-1)?.id ?? 0

// Who said a line: the participant WFE recorded (a project's workspace or the
// person's name). The author (the agent) is kept beside it.
export const speakerOf = (m: Message) => m.participant ?? m.author

// Whom the person can address: project members WFE can still ask. A member
// that is no longer configured (argue, retired in argue p4 ex1) stays a
// member of the record but is not offered: WFE would refuse the request.
export const addressable = (v: ConversationView | null, configured?: { participant: string }[]): Member[] =>
  (v?.members ?? []).filter(m => m.kind !== 'person' && (!configured || configured.some(p => p.participant === m.participant)))

// review (WFE p17): the run's work is done and waits for the person's human
// review; the room says so on its own line, not as work under way.
// idle (WFE p18): the request reached the conductor, whose turn has ended:
// it rests until the room's next words; nothing is under way for it.
export type RequestPhase = 'waiting' | 'working' | 'review' | 'idle' | 'answered' | 'unanswered' | 'failed' | 'withdrawn'
export interface RequestLine { invitation: Request; phase: RequestPhase; run: LinkedRun | null; answer: Message | null }

// Every request with where it stands: waiting for a slot (pending, or its
// run queued), working (its run executing or waiting on someone), and the
// outcomes. A failed one carries WFE's reason; nothing stands in for it.
export function invitationLines(v: ConversationView | null): RequestLine[] {
  if (!v) return []
  return v.requests.map(i => {
    const run = i.run ? v.runs.find(r => r.key === i.run) ?? null : null
    const answer = i.answeredBy ? v.messages.find(m => m.id === i.answeredBy) ?? null : null
    const phase: RequestPhase = i.state === 'pending' ? 'waiting'
      : i.state === 'started' ? (run && (run.situation === 'not-started' || run.status?.state === 'Queued') ? 'waiting' : run?.situation === 'awaiting-review' ? 'review' : run && isResting(run) ? 'idle' : 'working')
        : i.state
    return { invitation: i, phase, run, answer }
  })
}
export const openRequests = (v: ConversationView | null) => invitationLines(v).filter(l => l.phase === 'waiting' || l.phase === 'working')
export const failedRequests = (v: ConversationView | null) => invitationLines(v).filter(l => l.phase === 'failed' || l.phase === 'unanswered')

// Syntheses are the conductor's interpretation, shown apart from original speech.
export const syntheses = (v: ConversationView | null): Message[] => (v?.messages ?? []).filter(m => m.kind === 'synthesis')

// Work an outcome was handed to (relation `handoff`), newest link per run.
export function handoffs(v: ConversationView | null): { run: string; note: string; message: number; url: string | null }[] {
  if (!v) return []
  const out = new Map<string, { run: string; note: string; message: number; url: string | null }>()
  for (const l of v.links) if (l.relation === 'handoff') out.set(l.run, { run: l.run, note: l.note, message: l.message, url: v.runs.find(r => r.key === l.run)?.url ?? null })
  return [...out.values()]
}

// What the archive says, in words. A summary is never presented as the
// original: the archive holds the original speech up to its horizon.
export function archiveWords(v: ConversationView | null): { tone: 'ok' | 'busy' | 'bad' | 'quiet'; text: string } {
  const a = v?.archive
  if (!a) return { tone: 'quiet', text: 'Archive: unknown.' }
  const p = a.published
  switch (a.state) {
    case 'current': return { tone: 'ok', text: `Archived through #${p!.horizon.message} (${p!.commit.slice(0, 7)}).` }
    case 'behind': return { tone: 'busy', text: `Archived through #${p!.horizon.message} (${p!.commit.slice(0, 7)}); #${a.live.message} is the newest — the next export follows within a minute or two.` }
    case 'unverified': return { tone: 'busy', text: `Archived through #${p!.horizon.message} (${p!.commit.slice(0, 7)}) in ${p!.destination ?? 'a repository not recorded'}; not yet checked in the current archive repository — the next export checks within a minute or two.` }
    case 'never': return { tone: 'busy', text: 'Not archived yet — the first export follows within a minute or two.' }
    case 'failed': return { tone: 'bad', text: `Archiving failed${a.tries ? ` (${a.tries} tries)` : ''}: ${a.error ?? 'unknown error'}. Nothing said here is lost; WFE retries.${p ? ` Last archived through #${p.horizon.message} (${p.commit.slice(0, 7)}).` : ''}` }
    default: return { tone: 'quiet', text: `No archive is configured${a.error ? `: ${a.error}` : ''}.` }
  }
}

// The person's messages and whom they reached: one entry per request that
// message made, so "sent to forge, archsage" is WFE's record.
export function reached(v: ConversationView | null, m: Message): Request[] {
  if (!v) return []
  return m.requests ? v.requests.filter(i => m.requests!.includes(i.id)) : v.requests.filter(i => i.source[0] === m.id && i.byRun === null)
}

// The pending questions an agent asked the person.
export const asking = (v: ConversationView | null): Message[] => (v?.messages ?? []).filter(m => v!.asking.includes(m.id))

// ---- progress (argue p4) ---------------------------------------------------------------

// The conductor's run as WFE lists it, and the requester it consults.
export function conductorOf(v: ConversationView | null): { run: string; linked: LinkedRun | null } | null {
  const run = v?.conversation.conductor
  return run ? { run, linked: v!.runs.find(r => r.key === run) ?? null } : null
}

// What the discussion is doing now: each activity still waiting, with the
// invitations it is about (asked, answered, open) or the question it put to
// the requester. Read from WFE's activities and invitations, never from the
// order of messages.
export interface Pending { activity: Activity; asked: { participant: string; state: string; answer: number | null }[]; answered: number; open: number }
export function pendingActivities(v: ConversationView | null): Pending[] {
  if (!v?.activities) return []
  return v.activities.filter(a => a.state === 'waiting').map(a => {
    const asked = a.invitations.map(id => v.requests.find(i => i.id === id)).filter((i): i is Request => !!i)
      .map(i => ({ participant: i.participant, state: i.state, answer: i.answeredBy }))
    return { activity: a, asked, answered: asked.filter(x => x.state === 'answered').length, open: asked.filter(x => x.state === 'pending' || x.state === 'started').length }
  })
}

// The conductor's decisions (ponder), newest first: what it decided, what it
// rested on and what it added next.
export const decisions = (v: ConversationView | null): Activity[] => [...(v?.activities ?? [])].filter(a => a.kind === 'ponder').reverse()

// One line about an activity, in the room's words.
export function activityWords(a: Activity, nameOf: (participant: string) => string, v: ConversationView | null): string {
  const inv = a.invitations.map(id => v?.requests.find(i => i.id === id)).filter((i): i is Request => !!i)
  switch (a.kind) {
    case 'announce': return a.text === 'conclusion' ? `concluded (#${a.message})` : `announced #${a.message}`
    case 'ponder': return `decided: ${a.text.split('\n')[0]!.slice(0, 160)}${a.decision?.next.length ? ` → next ${a.decision.next.map(x => `${x.activity} ${x.node}`).join(', ')}` : ''}`
    case 'talk': return `${a.state === 'waiting' ? 'asks' : 'asked'} the requester (${a.question ?? '?'}, #${a.message})${a.state === 'waiting' ? '' : ` — ${a.state}`}`
    case 'ask': {
      const who = a.awaits ? `the result of ${a.awaits}` : inv.map(i => `${nameOf(i.participant)} (${i.state}${i.answeredBy ? ` #${i.answeredBy}` : ''})`).join(', ')
      return `${a.state === 'waiting' ? 'asks' : a.state === 'settled' ? 'settled asking' : 'asked'} ${who}`
    }
  }
}

// ---- the room's shape and whom words reach (challenge p2) -------------------------------

// The projects at the table (members that are not people), in joining order.
export const projectMembers = (v: ConversationView | null): string[] => (v?.members ?? []).filter(m => m.kind !== 'person').map(m => m.participant)

// The one partner of a one-to-one room (its only project member), else null.
export function partnerOf(v: ConversationView | null): string | null {
  if (!v || v.conversation.mode !== 'direct') return null
  return projectMembers(v)[0] ?? v.conversation.defaultTo
}

// Whom the person's next words reach, as WFE will route them
// (docs/conversations.md *Routing*): the participants chosen; else the run
// whose open question they reply to; else the conductor while ponderer leads;
// else the default addressee; else nobody — the composer then asks whom.
// `lead` (a new room created as facilitated, or a start being asked) is the
// conductor too.
export type Recipients =
  | { kind: 'chosen'; to: string[] }
  | { kind: 'answer'; to: string; message: number }
  | { kind: 'conductor'; to: string }
  | { kind: 'default'; to: string }
  | { kind: 'none' }
export function recipients(v: ConversationView | null, o: { to: Set<string>; replying: number | null; facilitator: string | null; lead?: boolean; partner?: string | null }): Recipients {
  if (o.lead && o.facilitator) return { kind: 'conductor', to: o.facilitator }
  if (o.to.size) return { kind: 'chosen', to: [...o.to] }
  if (!v) return o.partner ? { kind: 'default', to: o.partner } : { kind: 'none' }
  if (o.replying) {
    const q = v.messages.find(m => m.id === o.replying)
    if (q?.role === 'agent' && q.kind === 'question' && v.asking.includes(q.id)) return { kind: 'answer', to: q.participant ?? q.author, message: q.id }
  }
  if (v.conversation.facilitation) return { kind: 'conductor', to: v.conversation.facilitation.workspace }
  if (v.conversation.defaultTo && projectMembers(v).includes(v.conversation.defaultTo)) return { kind: 'default', to: v.conversation.defaultTo }
  return { kind: 'none' }
}

// Projects that can still be invited into the room (configured, not members).
export const invitable = (v: ConversationView | null, participants: Participant[]): Participant[] =>
  participants.filter(p => p.kind === 'project' && !(v?.members ?? []).some(m => m.participant === p.participant))

// The person's messages still waiting for something to happen: a request not
// started yet (with the reason when it failed), or one whose run is working.
export interface Waiting { message: Message; request: Request; phase: RequestPhase; run: LinkedRun | null }
export function waiting(v: ConversationView | null): Waiting[] {
  if (!v) return []
  const lines = invitationLines(v)
  return v.messages.filter(m => m.role === 'person').flatMap(m => reached(v, m).map(r => lines.find(l => l.invitation.id === r.id)!).filter(l => l && (l.phase === 'waiting' || l.phase === 'working' || l.phase === 'failed'))
    .map(l => ({ message: m, request: l.invitation, phase: l.phase, run: l.run })))
}

// A conversation's standing conductor at rest (WFE p18): not work under way,
// not stalled — it waits for the room's next words (or, closed, its reopening).
export const isResting = (r: Pick<LinkedRun, 'situation' | 'status'>) => r.situation === 'awaiting-input' || r.situation === 'suspended' || ['listening', 'suspended', 'closed'].includes(r.status?.state ?? '')
// Work under way, as the room counts it: not finished, not at rest, not
// handed to the person's review (p17: the agent's work is done).
export const underWay = (r: LinkedRun) => !isDone(r) && !isCancelled(r) && !isResting(r) && r.situation !== 'awaiting-review' && r.status?.state !== 'done'
export const isDone = (r: LinkedRun) => r.situation === 'completed' || r.execution === 'completed' || r.status?.state === 'Done'
export const isCancelled = (r: LinkedRun) => r.situation === 'cancelled' || r.execution === 'cancelled'
// The work the conversation is linked to: unfinished first, then finished;
// each with where it opens.
export function work(v: ConversationView | null): LinkedRun[] {
  if (!v) return []
  return [...v.runs.filter(r => !isDone(r) && !isCancelled(r)), ...v.runs.filter(r => isDone(r) || isCancelled(r))]
}
// ---- progression (workflow_editor p18) ------------------------------------------------

// The conductor's state in the readers' words. At rest it is waiting for the
// room's next words: never "working", never stalled.
export function conductorWords(s: RunStatus | null): { text: string; tone: 'quiet' | 'busy' | 'ask' | 'owed' | 'bad' } {
  switch (s?.state) {
    case 'listening': return { text: '待機中（次の発言で続きます）', tone: 'quiet' }
    case 'suspended': return { text: '進行は休止中（進行役を終えています）', tone: 'quiet' }
    case 'closed': return { text: '終了（会話を再開すると同じ進行が続きます）', tone: 'quiet' }
    case 'working': return { text: '対応中', tone: 'busy' }
    case 'stopping': return { text: '停止しています', tone: 'busy' }
    case 'queued': case 'due': return { text: '開始待ち（実行枠の順番待ち）', tone: 'busy' }
    case 'not-started': return { text: '開始前', tone: 'busy' }
    case 'waiting': {
      const kinds = new Set((s as RunStatus & { waits?: { kind: string }[] }).waits?.map(w => w.kind) ?? [])
      return kinds.has('person') ? { text: 'あなたの返答待ち', tone: 'ask' } : kinds.has('delegation') ? { text: '依頼先の作業待ち', tone: 'busy' } : kinds.has('external') ? { text: '参加者の返答待ち', tone: 'busy' } : kinds.has('review') ? { text: 'Human review待ち', tone: 'owed' } : { text: '待っています', tone: 'busy' }
    }
    case 'paused': return { text: '一時停止中', tone: 'bad' }
    case 'interrupted': case 'unknown': return { text: '中断（確認が必要です）', tone: 'bad' }
    case 'stalled': return { text: '止まっています（続きが予約されていません）', tone: 'bad' }
    case 'failed': return { text: '失敗', tone: 'bad' }
    case 'cancelled': return { text: '取り消されました', tone: 'bad' }
    case 'done': return { text: '完了', tone: 'quiet' }
    default: return { text: s?.text ?? '不明', tone: 'quiet' }
  }
}
export const NODE_STATE_JA: Record<string, string> = { pending: '未着手', running: '実行中', waiting: '待機中', completed: '完了', failed: '失敗', cancelled: '取消' }
export const ACTIVITY_JA: Record<string, string> = { ponder: '判断', ask: '問いかけ', announce: 'アナウンス', talk: '相談', review: 'Human review', delegate: '依頼', do: '作業' }
const RECIPIENT_JA: Record<string, string> = {
  pending: '未送信', started: '対応中', answered: '回答あり', unanswered: '回答なし', failed: '届かず', withdrawn: '取り下げ',
  dispatching: '依頼を送付中', working: '作業中', attention: '結果か質問あり', correcting: '修正中', result: '結果あり', satisfied: '受け取り済み', rejected: '却下', abandoned: '打ち切り', orphaned: '依頼元が終了', stopped: '停止',
}
export const recipientWords = (r: ProgressRecipient) => `${RECIPIENT_JA[r.state] ?? r.state}${r.corrections ? `・同じ依頼先への修正 ${r.corrections}回` : ''}`
// Which stretches a reader sees unfolded: those with open work and the latest.
export function unfolded(p: Progression | undefined): Set<number> {
  const all = p?.stretches ?? []
  return new Set([...all.filter(s => s.open).map(s => s.n), ...(all.length ? [all.at(-1)!.n] : [])])
}
// One line for a folded stretch: its topic, how much it holds, where it began.
export function stretchLine(s: ProgressStretch): string {
  const head = s.n === 0 ? '始まり' : `第${s.n}段`
  const asked = s.nodes.flatMap(n => n.recipients).length
  return `${head}${s.topic ? `「${s.topic}」` : ''} · ${s.nodes.length}ステップ${asked ? `・依頼 ${asked}件` : ''}${s.wake?.messages.length ? ` · ${s.wake.messages.map(n => `#${n}`).join(' ')} から` : ''}`
}

// Review pages serving now, anywhere in the conversation.
export const reviews = (v: ConversationView | null) => (v?.runs ?? []).flatMap(r => r.presentations.map(p => ({ ...p, run: r.key })))

// The original title of a room the person's wish creates (challenge p4):
// nobody is asked to name a conversation before saying what they want. It is
// the wish's first nonempty line with its whitespace collapsed, shortened at a
// character boundary (graphemes: a kanji, an emoji or a combined character is
// never cut) to fit WFE's original title (80 UTF-16 units). The message itself
// is sent as written. ponderer may give the room a display title later.
export const TITLE_GRAPHEMES = 60
const TITLE_UNITS = 80
export function titleFrom(text: string): string {
  const line = text.split(/\r?\n/).map(l => l.replace(/\s+/gu, ' ').trim()).find(Boolean) ?? ''
  const chars = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(line)].map(s => s.segment)
  if (chars.length <= TITLE_GRAPHEMES && line.length <= TITLE_UNITS) return line
  let out = ''
  for (const c of chars.slice(0, TITLE_GRAPHEMES - 1)) { if (out.length + c.length > TITLE_UNITS - 1) break; out += c }
  return `${out.trimEnd()}…`
}
