// あなたの対応待ち: everything that waits for the person, across projects, at the top of the home page
// (situation_aware_workflow p2). Read from WFE's `GET api/person/requests` (docs/person-requests.md),
// independently of the open-conversation board: a long task's child run has no open room, and its
// review or question is listed here all the same.
//
// Each row: the request's own words first, then where it comes from, how long it has waited, the work
// that waits on it, and one action — the review page for the exact round (started as the room's button
// does), an answer box for a question (the room's reply when its room is open, else the run's answer
// route with a receipt and `ifOpen`), or signaller's task page for a decision. The owners act; this
// page only reads and forwards. A source that could not be read is said; the all-clear is shown only
// after a complete read. Pure derivation: `rowOf`, `headOf`; the DOM is features/lobby/Requests.tsx.
import type { PersonRequest, PersonRequests } from './api.ts'
import { agoJa } from './reading.ts'

export const KIND_JA: Record<PersonRequest['kind'], string> = { review: 'レビュー', question: '質問', decision: '判断' }
const SOURCE_JA: Record<string, string> = { runs: 'WFEのrun', conversations: '会話', signaller: '長期タスク（signaller）' }

export interface Row {
  id: string
  kind: PersonRequest['kind']
  text: string
  where: { label: string; url: string | null }[]
  waited: string | null
  work: string
  reserved: string | null
  action: { kind: 'review'; label: string; url: string | null; start: boolean } | { kind: 'answer'; choices: { value: string; label: string }[]; room: boolean } | { kind: 'decision'; label: string; url: string | null; hint: string }
}

export function rowOf(r: PersonRequest, now = Date.now()): Row {
  const where: Row['where'] = []
  if (r.run) where.push({ label: `${r.run.project}/${r.run.workflow}/${r.run.run}`, url: r.run.url })
  if (r.task) where.push({ label: `長期タスク ${r.task.id}${r.task.cycle !== null ? ` サイクル${r.task.cycle}` : ''}`, url: r.task.url })
  if (!r.run && !r.task && r.action.room) where.push({ label: `会話 ${r.action.room.conversation}`, url: `?conv=${encodeURIComponent(r.action.room.conversation)}` })
  if (r.from) where.push({ label: `${r.from} から`, url: null })
  const work = r.work.name && r.work.node && r.work.name !== r.work.node ? `${r.work.name}（${r.work.node}）` : r.work.node ?? (r.kind === 'question' && r.action.question ? `${r.action.question}（ノードの外で聞かれた質問：runが待っています）` : r.work.waits)
  const res = r.work.reserved
  const reserved = res ? `留保 ${res.id}${res.point ? `（${res.point}）` : ''}${res.clause ? `：「${res.clause}」` : ''}${res.needs ? ` — ${res.needs}` : ''}` : null
  let action: Row['action']
  if (r.kind === 'review') {
    const s = r.state ?? 'awaiting'
    action = { kind: 'review', url: r.action.url, start: s === 'awaiting' || s === 'start-failed', label: s === 'reviewing' || s === 'starting' ? 'レビューを続ける' : s === 'start-failed' ? 'レビューを開始し直す' : 'レビューへ' }
  } else if (r.kind === 'question') {
    action = { kind: 'answer', choices: r.action.choices ?? [], room: !!r.action.room?.open }
  } else {
    const paused = r.task?.state === 'paused'
    action = { kind: 'decision', url: r.action.url, label: 'タスクの画面で決める', hint: paused ? '一時停止中のタスクです。画面の「Start next cycle」で次のサイクルを始めるか、「End」で終えます。' : '画面の「Start next cycle」か「End」で決めます。' }
  }
  return { id: r.id, kind: r.kind, text: r.text, where, waited: r.since ? agoJa(r.since, now) : null, work, reserved, action }
}

// The heading's count (distinct source IDs) and the read's state in words.
export function headOf(v: PersonRequests | null, error: string | null): { count: number; status: string | null; allClear: boolean } {
  if (!v) return { count: 0, status: error ? `読み込めませんでした（${error}）。再試行します。` : null, allClear: false }
  const count = new Set(v.items.map(i => i.id)).size
  const failed = Object.entries(v.sources).filter(([, s]) => s.state !== 'ok').map(([k, s]) => `${SOURCE_JA[k] ?? k}: ${s.error ?? s.state}`)
  const status = error ? `最新の読み込みに失敗しました（${error}）。前回の一覧を表示しています。`
    : !v.complete ? `一部の情報源を読めませんでした（${failed.join('、')}）。一覧は不完全な可能性があります。` : null
  return { count, status, allClear: !error && v.complete && count === 0 }
}
