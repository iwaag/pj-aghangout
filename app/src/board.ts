// The top page's working list: the conversations that are still open, one
// compact row each — what is happening now, what comes next, and what the
// person has to do — with an inline reply and a one-button human review.
//
// Everything is read from WFE: the list row's status (awaiting, working,
// failed, held, continuations) and, for a row that has something going on, the
// conversation view read with `?since=<newest>` (no messages, so it is small):
// its linked runs, progression (the conductor's next nodes), asking questions
// and human review rounds. Nothing is invented: where WFE records no next
// action the row says so. Pure derivation is `briefOf` (test/board.test.ts);
// the DOM is features/lobby/Board.tsx.

import type { ConversationRow, ConversationView, Review } from './api.ts'
import { ACTIVITY_JA, asking, decisions, underWay } from './conversation.ts'
import { receiverName } from './reading.ts'

export type IconName = 'working' | 'waiting' | 'next' | 'answer' | 'review' | 'done' | 'alert' | 'idle'
export type Tone = 'busy' | 'wait' | 'you' | 'bad' | 'quiet' | 'ok'
export interface Said { icon: IconName; text: string; detail?: string; tone: Tone }
export type Human =
  | { kind: 'answer'; icon: 'answer'; text: string; message: number | null; question: string | null }
  | { kind: 'review'; icon: 'review'; text: string; review: Review }
  | { kind: 'none'; icon: 'done'; text: string }
// A question really awaited from the person (WFE's `awaiting` entry with you: true), whatever else they are asked.
export interface Ask { message: number; from: string; question: string | null }
export interface Brief { current: Said; next: Said; human: Human; wantsReply: boolean; ask: Ask | null }

const PENDING_REVIEW = ['awaiting', 'start-failed', 'reviewing']
// A review the person can start or continue now (WFE docs/reviews.md).
export const reviewsDue = (v: ConversationView | null): Review[] => (v?.reviews ?? []).filter(r => PENDING_REVIEW.includes(r.state))
// Does the row need its view read? Only a room with something going on has more to say.
export const hasWork = (d: ConversationRow) => d.status.owed > 0 || d.status.awaiting.length > 0 || d.status.held.length > 0 || d.status.failed.length > 0 || (d.status.continuations?.length ?? 0) > 0 || (d.status.undelivered?.length ?? 0) > 0

export function briefOf(d: ConversationRow, v: ConversationView | null, nameOf: (workspace: string) => string): Brief {
  const s = d.status
  const you = s.awaiting.find(a => a.you)
  const others = [...new Set(s.awaiting.filter(a => !a.you).map(a => receiverName(a.receiver, nameOf)))]
  const due = reviewsDue(v)
  const runs = v ? v.runs.filter(underWay) : []
  const runDetail = runs.length ? runs.slice(0, 2).map(r => `${r.title ?? r.key}${r.status ? `（${r.status.label}）` : ''}`).join('、') : undefined

  // what is happening now
  let current: Said
  // Work under way and a review due are independent facts: working is said first; the review stays in the あなた column.
  if (s.working > 0) current = { icon: 'working', text: `作業中 ${s.working}件`, ...(runDetail ? { detail: runDetail } : {}), tone: 'busy' }
  else if (s.failed.length) current = { icon: 'alert', text: `失敗 ${s.failed.length}件`, ...(s.failed[0]!.error ? { detail: s.failed[0]!.error } : {}), tone: 'bad' }
  else if (s.held.length || s.undelivered?.length) current = { icon: 'alert', text: s.held.some(x => x.recovery) && !s.undelivered?.length ? '復旧中の作業があります' : '止まっている作業があります', tone: 'bad' }
  else if (others.length) current = { icon: 'waiting', text: `${others.join('、')}の返答待ち`, tone: 'wait' }
  else if (you) current = { icon: 'waiting', text: 'あなたの返答待ち', tone: 'you' }
  else if (due.length) current = { icon: 'waiting', text: '結果ができました。Human review待ち', tone: 'you' }
  else if (s.continuations?.length) current = { icon: 'waiting', text: '保留中の続きがあります', tone: 'wait' }
  else current = { icon: 'idle', text: '待機中', tone: 'quiet' }
  if (s.failed.length && s.working > 0 && !current.detail) current = { ...current, detail: `失敗 ${s.failed.length}件あり` }

  // what comes next: the conductor's decided next steps, else its first step still ahead
  let next: Said = { icon: 'next', text: '—', tone: 'quiet' }
  const decided = decisions(v).find(a => a.decision?.next.length)
  const ahead = v?.progression?.stretches.at(-1)?.nodes.find(n => n.state === 'pending' || n.state === 'running' || n.state === 'waiting')
  const waitingNode = ahead?.state === 'waiting' ? ahead : undefined
  if (you || due.length) next = { icon: 'next', text: 'あなたの対応後に続行', tone: 'quiet' }
  else if (waitingNode) next = { icon: 'next', text: `${waitingNode.name}の完了を待って続行`, ...(waitingNode.wait ? { detail: waitingNode.wait } : {}), tone: 'quiet' }
  else if (ahead) next = { icon: 'next', text: `${ahead.name}${ahead.activity ? `（${ACTIVITY_JA[ahead.activity] ?? ahead.activity}）` : ''}`, tone: 'quiet' }
  else if (decided) next = { icon: 'next', text: decided.decision!.next.map(x => `${ACTIVITY_JA[x.activity] ?? x.activity} ${x.node}`).join('、'), tone: 'quiet' }
  else if (others.length) next = { icon: 'next', text: `${others.join('、')}の返答を受けて続行`, tone: 'quiet' }

  // what the person does: a review first (one button), then an answer
  let human: Human = { kind: 'none', icon: 'done', text: '対応不要' }
  const q = you ? asking(v).find(m => m.id === you.message) : undefined
  if (due.length) human = { kind: 'review', icon: 'review', text: due.length > 1 ? `Human review ${due.length}件` : 'Human reviewをお願いします', review: due[0]! }
  else if (you) human = { kind: 'answer', icon: 'answer', text: `${nameOf(you.from)}の質問に答える`, message: you.message, question: q?.text ?? d.last?.text ?? null }
  // The review round beside a question: the question stays answerable in the expanded row.
  const ask: Ask | null = you ? { message: you.message, from: nameOf(you.from), question: q?.text ?? d.last?.text ?? null } : null
  return { current, next, human, wantsReply: !!you, ask }
}

export const iconUrl = (name: IconName) => new URL(`icons/${name}.png`, document.baseURI).href
