// One human review round's action (WFE docs/reviews.md), shared by the room, the lobby's board and
// あなたの対応待ち (refactor_aghangout p2): the exact round's page opens from the click itself (so a popup
// blocker lets it through); a round not started yet (awaiting, start-failed) is started as WFE's own
// page would; the outcome stays beside the control. The round's state is WFE's: after a start the host
// reads its record again (`done`).
import { useState } from 'react'
import type { Review } from '../../api.ts'
import { services, Store, useStore } from '../../shell/services.ts'
import { Feedback } from '../../ui/ui.tsx'

export interface Round { runKey: string; id: string; state: string; page: string | null; api: string | null }
export const REVIEW_STATE_JA: Record<string, string> = { awaiting: 'レビュー待ち', starting: '起動中', reviewing: 'レビュー中', 'start-failed': '起動失敗・再試行できます', approved: '承認済み・後片付け中', complete: '承認済み・完了', 'changes-requested': '修正依頼済み', cancelled: 'キャンセル済み' }
export const PENDING_REVIEW = new Set(['awaiting', 'start-failed', 'reviewing', 'starting', 'approved'])
const STARTABLE = new Set(['awaiting', 'start-failed'])

type Outcome = { phase: 'pending' | 'ok' | 'bad'; text: string; at: number }
// Keyed by round, so the same round shows the same outcome wherever its control is (room, board, requests).
const outcomes = new Store<Record<string, Outcome>>({})
const keyOf = (r: Round) => `${r.runKey}/${r.id}`
const setOutcome = (k: string, o: Outcome | null) => { const { [k]: _, ...rest } = outcomes.get(); outcomes.set(o ? { ...rest, [k]: o } : rest) }

export function reviewLabel(state: string): string {
  return state === 'reviewing' ? 'レビューを続ける' : state === 'start-failed' ? 'もう一度開始' : state === 'awaiting' ? 'レビューを開始' : state === 'starting' ? '起動状況を見る ↗' : '結果を見る ↗'
}

export function ReviewAction({ round, by, done, label }: { round: Round; by: string | null; done?: () => void; label?: string }) {
  const all = useStore(outcomes)
  const [, force] = useState(0)
  const k = keyOf(round)
  const o = all[k] && Date.now() - all[k].at < 120_000 ? all[k] : null
  const startable = STARTABLE.has(round.state) && !!round.api
  const busy = o?.phase === 'pending'
  const act = async () => {
    if (round.page) window.open(round.page, '_blank', 'noopener')
    if (!startable || busy) return
    setOutcome(k, { phase: 'pending', text: 'レビューの開始を記録しています…', at: Date.now() })
    try {
      await services.api.startReview({ api: round.api!, runKey: round.runKey, id: round.id } as Review, by ?? 'person')
      setOutcome(k, { phase: 'ok', text: round.page ? 'レビューを開始しました。レビューのページを別のタブで開いています。' : 'レビューを開始しました。', at: Date.now() })
    } catch (e) {
      setOutcome(k, { phase: 'bad', text: `レビューを開始できませんでした：${(e as Error).message}`, at: Date.now() })
    }
    force(n => n + 1)
    done?.()
  }
  if (!startable && !round.page) return <span className="ag-muted">{REVIEW_STATE_JA[round.state] ?? round.state}</span>
  return (
    <span className="ag-review">
      <button type="button" className="ag-btn ag-btn-secondary ag-btn-small ag-review-btn" data-review={k} aria-busy={busy} disabled={busy} onClick={() => void act()}>{label ?? reviewLabel(round.state)}</button>
      {o ? <Feedback phase={o.phase} retry={o.phase === 'bad' ? () => void act() : undefined}>{o.text}</Feedback> : null}
    </span>
  )
}

export const roundOf = (r: Review): Round => ({ runKey: r.runKey, id: r.id, state: r.state, page: r.page, api: r.api ?? null })
