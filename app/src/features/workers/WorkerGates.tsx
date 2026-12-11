// Accepting new runs, per worker PC (worker_gate p1; WFE docs/workers.md *Accepting new runs*), as one
// React row shared by the lobby and the dashboard (refactor_aghangout p2). Each host supplies its own
// workers feed (`workers`) and a way to read it again (`reread`). A switch posts
// `POST api/workers/<id>/gate`, then the host's feed is read again: the switch shows WFE's answer, never
// the click. While a change is on its way the worker says so; a failure stays beside that worker with
// 再試行. The coordinator's host (`local`) has no gate and no chip.
import { useState } from 'react'
import { agoJa } from '../../reading.ts'
import { isAccepting, waitingForGate, type GateWorker } from '../../workerGate.ts'
import { Feedback } from '../../ui/ui.tsx'

const CONTACT: Record<string, string> = { available: '接続中', unavailable: '応答なし', unknown: '未接続' }
type Said = { phase: 'pending' | 'ok' | 'bad'; text: string; want: boolean; at: number }

export async function postGate(wfe: string, worker: string, accepting: boolean, by: string | null) {
  const r = await fetch(new URL(`api/workers/${encodeURIComponent(worker)}/gate`, wfe).toString(), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accepting, by: by ?? undefined, reason: 'aghangout switch' }),
  })
  const d = await r.json().catch(() => ({})) as { error?: string }
  if (!r.ok) throw new Error(d.error ?? `${r.status} ${r.statusText}`)
}

export function WorkerGates({ workers, wfe, person, reread }: { workers: GateWorker[] | null; wfe: string; person: string | null; reread: () => Promise<GateWorker[] | null> }) {
  const [said, setSaid] = useState<Record<string, Said>>({})
  const remote = (workers ?? []).filter(w => !w.local)
  if (!workers || !remote.length) return null
  const toggle = async (w: GateWorker, want: boolean) => {
    if (said[w.id]?.phase === 'pending') return
    setSaid(s => ({ ...s, [w.id]: { phase: 'pending', text: want ? '受付の再開を記録しています…' : '受付の停止を記録しています…', want, at: Date.now() } }))
    try {
      await postGate(wfe, w.id, want, person)
      const fresh = await reread()
      const now = fresh?.find(x => x.id === w.id)
      const on = now ? isAccepting(now) : want
      setSaid(s => ({ ...s, [w.id]: on === want
        ? { phase: 'ok', text: `${want ? '受付中' : '受付停止'}になりました（WFE の記録）。`, want, at: Date.now() }
        : { phase: 'bad', text: `WFE の記録は ${on ? '受付中' : '受付停止'} のままです。`, want, at: Date.now() } }))
    } catch (e) {
      await reread().catch(() => null)
      setSaid(s => ({ ...s, [w.id]: { phase: 'bad', text: `切り替えられませんでした：${(e as Error).message}`, want, at: Date.now() } }))
    }
  }
  return (
    <section className="wg" aria-label="ワーカーPCの新規run受付">
      <h2 className="wg-head">ワーカーPC<span className="wg-sub">新しいrunの受付</span></h2>
      <ul className="wg-list">
        {remote.map(w => {
          const on = isAccepting(w)
          const s = said[w.id] && (said[w.id]!.phase !== 'ok' || Date.now() - said[w.id]!.at < 60_000) ? said[w.id]! : null
          const busy = s?.phase === 'pending'
          const waiting = waitingForGate(w)
          const label = w.label?.replace(/\s*\(.*\)\s*$/, '') || w.id
          const g = w.gate
          const since = !on && g ? `${g.by} が停止 · ${agoJa(g.since)}${g.reason ? ` · ${g.reason}` : ''}` : null
          return (
            <li key={w.id} className={`wg-chip${on ? '' : ' wg-closed'}`} data-worker={w.id} title={w.label ?? w.id}>
              <span className="wg-name"><i className={`wg-lamp wg-${w.state}`} aria-hidden="true" />{label}<span className="wg-contact">{CONTACT[w.state] ?? w.state}</span></span>
              <button type="button" role="switch" className="wg-switch" aria-checked={on} aria-busy={busy} disabled={busy} data-worker={w.id}
                aria-label={`${label} の新規run受付: ${on ? '受付中' : '受付停止'}`}
                title={on ? '押すと新しいrunの受付を止めます（実行中のrunと、このPCで始まったrunの続きは止まりません）' : '押すと新しいrunの受付を再開します'}
                onClick={() => void toggle(w, !on)}>
                <span className="wg-track" aria-hidden="true"><i className="wg-knob" /></span>
                <span className="wg-word">{busy ? '…' : on ? '受付中' : '受付停止'}</span>
              </button>
              {since || waiting ? <span className="wg-note">{[since, waiting ? `待機 ${waiting}件` : null].filter(Boolean).join(' · ')}</span> : null}
              {s ? <Feedback phase={s.phase} retry={s.phase === 'bad' ? () => void toggle(w, s.want) : undefined}>{s.text}</Feedback> : null}
            </li>)
        })}
      </ul>
    </section>
  )
}
