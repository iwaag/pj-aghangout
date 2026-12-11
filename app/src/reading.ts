// How a conversation reads (argue p4 ex2, challenge p2): the words the list and the top of a
// room use for its title, purpose, outcome, what it needs now and
// where the list stands. Pure functions, no DOM: discussionList.ts and
// meeting.ts draw what these return, and test/ checks them.
//
// Everything here is read from WFE: the title the person sees is a display
// title only when one was recorded (never cut from the original by rules);
// the purpose and outcome are an overview's, which cites its sources, or —
// without one — a labelled excerpt of the brief, never a conclusion made up
// here; whose answer is awaited is WFE's receiver, so "あなたの返答待ち" is
// said only when that receiver is the person.

import type { Category, ConversationRow, ConversationStatus, Overview } from './api.ts'

// ---- the list's own state ------------------------------------------------------------

export type Filter = 'all' | 'open' | 'closed'
export interface ListState { view: Category; filter: Filter; n: number }
export const PAGE = 20
export const DEFAULT_LIST: ListState = { view: 'conversation', filter: 'all', n: PAGE }

// The list's place, from the address (?list=check&state=open&n=40).
export function listState(q: URLSearchParams): ListState {
  const view = q.get('list') === 'check' ? 'check' : 'conversation'
  const f = q.get('state')
  const filter: Filter = f === 'open' || f === 'closed' ? f : 'all'
  const n = Number(q.get('n'))
  return { view, filter, n: Number.isInteger(n) && n > PAGE ? Math.min(n, 1000) : PAGE }
}
// The address parameters for a list state; the default leaves the address bare.
export function listParams(s: ListState): [string, string][] {
  const out: [string, string][] = []
  if (s.view !== 'conversation') out.push(['list', s.view])
  if (s.filter !== 'all') out.push(['state', s.filter])
  if (s.n > PAGE) out.push(['n', String(s.n)])
  return out
}

export const VIEW_WORDS: Record<Category, string> = { conversation: '会話', check: '動作確認' }
// fix p2: an open room is 未終了 (nobody closed it), never 進行中: whether work is
// under way is said by the words that follow.
export const FILTER_WORDS: Record<Filter, string> = { all: 'すべて', open: '未終了', closed: '終了' }

// ---- titles and overview text -----------------------------------------------------------

export const titleOf = (d: { title: string; displayTitle: string | null }) => d.displayTitle ?? d.title

// An overview's text with its citations: [#12] and [#12 #14] become links to
// the cited messages (`cite`), the rest stays as written.
export type Part = { kind: 'text'; text: string } | { kind: 'cite'; ids: number[]; text: string }
const CITATION = /\[#\d+(?:[ ,]+#\d+)*\]/g
export function citedParts(text: string): Part[] {
  const out: Part[] = []
  let last = 0
  for (const m of text.matchAll(CITATION)) {
    if (m.index! > last) out.push({ kind: 'text', text: text.slice(last, m.index) })
    out.push({ kind: 'cite', ids: [...m[0].matchAll(/#(\d+)/g)].map(x => Number(x[1])), text: m[0] })
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) })
  return out
}
// The same text without its citations, for the list (the room links them).
export const plain = (text: string) => text.replace(CITATION, '').replace(/[ \t]+([、。，．,.)）])/g, '$1').replace(/[ \t]{2,}/g, ' ').trim()

// The line under a title in the list: the outcome when the overview states
// one, else its purpose; without an overview the brief, labelled as the
// request; without either an honest "nothing yet".
export interface Summary { label: '結論' | '目的' | '依頼文の抜粋' | null; text: string; coverage: string | null }
export function summaryOf(d: Pick<ConversationRow, 'overview' | 'brief'>): Summary {
  const o = d.overview
  if (o) return { label: o.outcome ? '結論' : '目的', text: plain(o.outcome ?? o.purpose), coverage: o.after ? coverageAfter(o) : null }
  if (d.brief) return { label: '依頼文の抜粋', text: d.brief.text.replace(/\s+/g, ' ').trim(), coverage: null }
  return { label: null, text: '概要はまだありません。', coverage: null }
}
export const coverageAfter = (o: Pick<Overview, 'after'>) => `ここまでの要約・以降に発言${o.after}件`
// Where an overview stands, for the room: its author, how far it covers.
export function coverageOf(o: Overview): string {
  return `#${o.through}までを要約${o.after ? `・以降に発言${o.after}件（この要約には含まれていません）` : '（最新の発言まで）'}`
}

// ---- where it stands ------------------------------------------------------------------

export type Tone = 'open' | 'closed' | 'you' | 'other' | 'busy' | 'bad' | 'owed' | 'quiet' | 'ok'
export interface Word { text: string; tone: Tone }

// The receiver of an awaited answer, as the person reads it.
export function receiverName(r: ConversationStatus['awaiting'][number]['receiver'], nameOf: (workspace: string) => string): string {
  if (r.kind === 'run') return nameOf(r.id.split('/')[0]!)
  return r.id
}

// The status line: the room's state first, then what it needs, each in
// words (colour only repeats what the words say).
export function statusWords(s: ConversationStatus, nameOf: (workspace: string) => string): Word[] {
  const out: Word[] = [s.room === 'open' ? { text: '未終了', tone: 'open' } : { text: '終了', tone: 'closed' }]
  if (s.awaiting.some(a => a.you)) out.push({ text: 'あなたの返答待ち', tone: 'you' })
  for (const who of [...new Set(s.awaiting.filter(a => !a.you).map(a => receiverName(a.receiver, nameOf)))]) out.push({ text: `${who}の返答待ち`, tone: 'other' })
  const work = s.owed - s.awaiting.length
  if (s.room === 'open' && s.working) out.push({ text: `作業中 ${s.working}件`, tone: 'busy' })
  if (s.room === 'closed' && work > 0) out.push({ text: `未完了の作業 ${work}件`, tone: 'owed' })
  if (s.failed.length) out.push({ text: `失敗 ${s.failed.length}件`, tone: 'bad' })
  // agdev fixes/run-status-gaps: a held run a recovery is on is being looked
  // after (busy), not stopped with nobody on it; saved work that has not
  // reached its branch is a problem even in a closed room.
  const recovering = s.held.filter(h => h.recovery).length
  if (recovering) out.push({ text: `復旧中の作業 ${recovering}件`, tone: 'busy' })
  if (s.held.length - recovering) out.push({ text: `停止中の作業 ${s.held.length - recovering}件`, tone: 'bad' })
  if (s.undelivered?.length) out.push({ text: `未反映の作業 ${s.undelivered.length}件`, tone: 'bad' })
  if (s.continuations?.length) out.push({ text: `保留中の続き ${s.continuations.length}件`, tone: 'owed' })
  // fix p2: an open room with nothing recorded as under way, awaited, failed,
  // stopped or held rests; 待機中 is said only then (never beside such a word).
  if (s.room === 'open' && out.length === 1) out.push({ text: '待機中', tone: 'quiet' })
  return out
}

// ---- closing several at once (fix p2) --------------------------------------------------

// One conversation's result of a close the list asked for: WFE's answer, or
// the failure as the client saw it. Success is the record saying `closed`.
export interface CloseResult { id: string; title: string; ok: boolean; already: boolean; withdrawn: number; error: string | null }
export interface CloseReport { lines: Word[]; failed: string[]; closed: number; already: number }
export function closeReport(results: CloseResult[]): CloseReport {
  const done = results.filter(r => r.ok)
  const failed = results.filter(r => !r.ok)
  const already = done.filter(r => r.already).length
  const withdrawn = done.reduce((n, r) => n + r.withdrawn, 0)
  const lines: Word[] = []
  if (done.length) lines.push({ text: `終了を記録しました：${done.length}件${already ? `（うち${already}件はすでに終了していました）` : ''}${withdrawn ? `・未着手の依頼 ${withdrawn}件を取り下げました` : ''}。始まっている作業は止まっていません。`, tone: 'ok' })
  for (const r of failed) lines.push({ text: `終了できませんでした：「${r.title}」— ${r.error ?? '理由不明'}`, tone: 'bad' })
  if (failed.length) lines.push({ text: `${failed.length}件は選択されたままです。再試行できます。`, tone: 'bad' })
  return { lines, failed: failed.map(r => r.id), closed: done.length - already, already }
}

// What the room needs next, from the same records: whose answer, which
// work, what failed. Empty means WFE records nothing awaited or owed.
export interface Need { text: string; tone: Tone; message: number | null; you: boolean }
export function needs(s: ConversationStatus, nameOf: (workspace: string) => string): Need[] {
  const out: Need[] = []
  for (const a of s.awaiting) {
    const from = nameOf(a.from)
    out.push(a.you
      ? { text: `あなたの返答待ち：${from}の質問（#${a.message}）`, tone: 'you', message: a.message, you: true }
      : { text: `${receiverName(a.receiver, nameOf)}の返答待ち：${from}の質問（#${a.message}）`, tone: 'other', message: a.message, you: false })
  }
  const work = s.owed - s.awaiting.length
  if (work > 0) out.push(s.room === 'open' ? { text: `作業中 ${s.working}件（詳しくは「進行」）`, tone: 'busy', message: null, you: false } : { text: `会話は終了していますが、記録上の未完了の作業が${work}件あります（詳しくは「進行」）`, tone: 'owed', message: null, you: false })
  for (const f of s.failed) out.push({ text: `${nameOf(f.participant)}に届けられませんでした：${f.error ?? '理由不明'}`, tone: 'bad', message: null, you: false })
  for (const r of s.held) out.push(r.recovery
    ? { text: `${r.run} は中断し、復旧担当（${r.recovery}）が対応中です`, tone: 'busy', message: null, you: false }
    : { text: `${r.run} が止まっています（${r.situation}）`, tone: 'bad', message: null, you: false })
  for (const u of s.undelivered ?? []) out.push({ text: `${u.run} の成果がまだ main に入っていません：${u.problem}`, tone: 'bad', message: null, you: false })
  for (const c of s.continuations ?? []) out.push({ text: `保留中：${c.awaitedBy ? nameOf(c.awaitedBy.split('/')[0]!) : '進行役'}が待っていた結果が届いています（${c.why}）。「再開」で引き継げます`, tone: 'owed', message: null, you: false })
  return out
}

// What the row's action says: answer when the person is awaited, continue
// when there is something this browser has not shown, else read.
export function actionWord(d: Pick<ConversationRow, 'status' | 'newest'>, seen: number): string {
  if (d.status.awaiting.some(a => a.you)) return '返答する'
  if (seen > 0 && d.newest > seen) return '続きを読む'
  return '開く'
}

// Relative time, in the readers' words.
export function agoJa(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000))
  if (s < 45) return 'たった今'
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}分前`
  if (s < 86400) return `${Math.round(s / 3600)}時間前`
  return `${Math.round(s / 86400)}日前`
}
