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

export const KIND_JA: Record<string, string> = { review: 'レビュー', question: '質問', decision: '判断', handoff: '引き継ぎ', manual: '依頼', catalog: 'カタログ', acceptance: '承認', action: '作業' }
export const kindJa = (k: string) => KIND_JA[k] ?? '対応'
export const ORIGIN_STATE_JA: Record<string, string> = { never: 'まだ読めていません', unreachable: '接続できません', incompatible: '対応していない版です', invalid: '内容を確認できませんでした', refused: '共有が止められています', revoked: '共有をやめました' }
const SOURCE_JA: Record<string, string> = { runs: 'WFEのrun', conversations: '会話', signaller: '長期タスク（signaller）', manual: '手動で登録された依頼', manifests: 'マニフェスト', 'catalog.nodes': 'カタログ（ノード提案）', 'catalog.workflows': 'カタログ（共有ワークフロー提案）', 'catalog.tags': 'カタログ（タグ提案）', 'catalog.guidance': 'カタログ（ガイダンス）', 'catalog.links': 'カタログ（リンク・公開・ライセンス）', 'catalog.asks': 'カタログ（summonerの提案）', workers: 'ワーカーのログイン' }
// ensure_notification p3: a managed service's scope (service.<project>.<service>) in words
export const sourceJa = (k: string) => SOURCE_JA[k] ?? (k.startsWith('service.') ? `${k.split('.').slice(1).join('/')}（サービス）` : k)
// ensure_notification p1: why the person (not an agent) is asked, in words
const BASIS_JA: Record<string, string> = { reserved: 'あなたが確認を指定', workflow: 'ワークフローが人のレビューを必須にしている', policy: '長期タスクの合意で人のレビュー', delegation: '依頼元があなたのレビューを指定', 'person-only': 'あなたにしかできない操作・判断', manual: '手動で登録' }

export interface Row {
  id: string
  kind: string
  text: string
  where: { label: string; url: string | null }[]
  waited: string | null
  work: string
  reserved: string | null
  why: string | null
  action: { kind: 'review'; label: string; url: string | null; start: boolean } | { kind: 'answer'; choices: { value: string; label: string }[]; room: boolean } | { kind: 'decision'; label: string; url: string | null; hint: string }
    | { kind: 'link'; label: string; url: string | null; hint: string | null }
    | { kind: 'manual'; url: string | null; api: string; doneWhen: string | null }
    // ensure_notification p4: another installation's request: only its own page acts (never this installation's routes)
    | { kind: 'remote'; label: string; url: string | null; hint: string }
  // ensure_notification p3: a managed service's own page for the same request, beside the ordinary action
  also: { label: string; url: string } | null
  origin: string | null
}

export function rowOf(r: PersonRequest, now = Date.now()): Row {
  const where: Row['where'] = []
  if (r.run) where.push({ label: `${r.run.project}/${r.run.workflow}/${r.run.run}`, url: r.run.url })
  if (r.task) where.push({ label: `長期タスク ${r.task.id}${r.task.cycle !== null ? ` サイクル${r.task.cycle}` : ''}`, url: r.task.url })
  if (!r.run && !r.task && r.action.room) where.push({ label: `会話 ${r.action.room.conversation}`, url: `?conv=${encodeURIComponent(r.action.room.conversation)}` })
  if (r.remote) where.push({ label: `${r.remote.label}（別の環境 ${r.remote.instance}）`, url: null })
  if (r.remote?.relays) where.push({ label: `この環境からの依頼 ${r.remote.relays.parent} の子`, url: null })
  if (r.via) where.push({ label: `依頼元 ${r.via.parent}`, url: null })
  if (r.from) where.push({ label: `${r.from} から`, url: null })
  const work = r.work.name && r.work.node && r.work.name !== r.work.node ? `${r.work.name}（${r.work.node}）` : r.work.node ?? (r.kind === 'question' && r.action.question ? `${r.action.question}（ノードの外で聞かれた質問：runが待っています）` : r.work.waits)
  const res = r.work.reserved
  const reserved = res ? `留保 ${res.id}${res.point ? `（${res.point}）` : ''}${res.clause ? `：「${res.clause}」` : ''}${res.needs ? ` — ${res.needs}` : ''}` : null
  const a = r.assignment
  const why = a ? `${BASIS_JA[a.basis] ?? a.basis}：${a.reason}${a.represented ? `（${a.represented} 経由の依頼）` : ''}` : null
  let action: Row['action']
  // ensure_notification p4: a remote request first: its source's page decides, whatever its kind (no answer box, no
  // review start, no manual close here: their routes are this installation's, the request is not)
  if (r.remote || r.source === 'peer') {
    const where = r.remote?.label ?? '元の環境'
    action = { kind: 'remote', url: r.action.url, label: r.action.url ? `${where} で対応する` : '', hint: r.action.url ? `${where} の画面で、表示された版（開始 ${r.remote?.opening ?? '?'}）に対して操作します。そこで決まると、ここからも消えます。` : `${where} に対応する画面がありません。${where} の対応待ちで行ってください。` }
  } else if (r.action.kind === 'manual-close' && r.action.api) {
    action = { kind: 'manual', url: r.action.url, api: r.action.api, doneWhen: r.action.label ?? null }
  } else if (r.action.kind === 'service-page') {
    action = { kind: 'link', url: r.action.url, label: r.action.label ? `${r.action.label}` : `${r.from ?? 'サービス'} の画面で対応する`, hint: 'サービス自身の画面で、表示された版に対して操作します。内容が変わっていたら、その画面が新しい内容を示し、古い操作は受け付けません。' }
  } else if (r.kind === 'handoff' && r.id.startsWith('login:')) {
    action = { kind: 'link', url: null, label: '', hint: `${r.work.affects?.length ? `止まっているrun: ${r.work.affects.join('、')}。` : ''}そのノードで実行ユーザーとしてログインしてください。ログイン確認が通ると、WFEがrunを続け、この依頼は閉じます。` }
  } else if (r.action.kind === 'scope-answer') {
    action = { kind: 'link', url: r.action.url, label: 'カタログで公開範囲に答える', hint: `公開範囲の提案（版 ${r.action.native?.revision ?? '?'}）への質問です。項目ごとの選択はカタログの画面で答えます。ここでの文章回答では決まりません。` }
  } else if (r.action.kind === 'catalog-item') {
    action = { kind: 'link', url: r.action.url, label: 'カタログで決める', hint: '表示されている提案そのものに答えます。提案が差し替わっていたら、画面は新しい提案を示し、古い回答は受け付けません。' }
  } else if (r.action.kind === 'manifest-page') {
    action = { kind: 'link', url: r.action.url, label: 'マニフェストを読んで承認する', hint: '依頼された版の草稿です。その後に編集や取り決めの変更があれば、この依頼は無効になります。承認しても作業は始まりません。' }
  } else if (r.kind === 'handoff' && !r.id.startsWith('login:')) {
    action = { kind: 'link', url: r.action.url, label: 'runの画面を開く', hint: 'runは止まっています。書かれた作業をしたら、runを再開します。' }
  } else if (r.kind === 'manual' || !['review', 'question', 'decision'].includes(r.kind)) {
    // a manual request, or a kind this page does not know yet: a link when there is one, never an action it cannot check
    action = { kind: 'link', url: r.action.url, label: r.action.url ? '対応する画面を開く' : '', hint: r.action.url ? null : 'この画面からは操作できません。書かれた内容を行ってください。' }
  } else if (r.kind === 'review') {
    const s = r.state ?? 'awaiting'
    action = { kind: 'review', url: r.action.url, start: s === 'awaiting' || s === 'start-failed', label: s === 'reviewing' || s === 'starting' ? 'レビューを続ける' : s === 'start-failed' ? 'レビューを開始し直す' : 'レビューへ' }
  } else if (r.kind === 'question') {
    // a question handed over when its room closed is answered in that room (the reply reopens it)
    action = { kind: 'answer', choices: r.action.choices ?? [], room: !!r.action.room?.open || (r.source === 'conversation' && !!r.action.room) }
  } else {
    const paused = r.task?.state === 'paused'
    action = { kind: 'decision', url: r.action.url, label: 'タスクの画面で決める', hint: paused ? '一時停止中のタスクです。画面の「Start next cycle」で次のサイクルを始めるか、「End」で終えます。' : '画面の「Start next cycle」か「End」で決めます。' }
  }
  const sp = r.action.specialized
  return { id: r.id, kind: r.kind, text: r.text, where, waited: r.since ? agoJa(r.since, now) : null, work, reserved, why, action, also: sp ? { label: sp.label ?? `${sp.by} の画面`, url: sp.url } : null, origin: r.origin ?? null }
}

// The heading's count (distinct source IDs) and the read's state in words.
// A routing fault (ensure_notification p1) is not an all-clear: something may be the person's and not reach them.
export function headOf(v: PersonRequests | null, error: string | null): { count: number; status: string | null; allClear: boolean; faults: number } {
  if (!v) return { count: 0, status: error ? `読み込めませんでした（${error}）。再試行します。` : null, allClear: false, faults: 0 }
  const count = new Set(v.items.map(i => i.id)).size
  const faults = v.faults?.length ?? 0
  const failed = Object.entries(v.sources).filter(([, s]) => s.state !== 'ok' && s.state !== 'unconfigured').map(([k, s]) => `${sourceJa(k)}: ${s.error ?? s.state}`)
  // ensure_notification p4: a followed installation that is not read, stale or incomplete at its source
  for (const o of Object.values(v.origins ?? {})) {
    if (o.state !== 'ok') failed.push(`${o.label}: ${ORIGIN_STATE_JA[o.state] ?? o.state}${o.error ? `（${o.error}）` : ''}`)
    else if (o.stale) failed.push(`${o.label}: 最後に読めたのは ${o.lastOk ?? '不明'}`)
    else if (o.health && !o.health.complete) failed.push(`${o.label}: その環境の一部の情報源（${o.health.failed.join('、')}）`)
  }
  const status = error ? `最新の読み込みに失敗しました（${error}）。前回の一覧を表示しています。`
    : !v.complete ? `一部の情報源を読めませんでした（${failed.join('、')}）。一覧は不完全な可能性があります。` : null
  return { count, status, allClear: !error && v.complete && count === 0 && faults === 0, faults }
}
