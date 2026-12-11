// The room's own actions, grouped under one control in the top bar (refactor_aghangout p2, an owner
// question left open in P1, started with this reversible choice): membership (invite, leave, the
// default addressee), facilitation (ask ponderer to lead with the next words, or stop leading) and
// close / reopen. What is offered follows WFE's record: an open room's membership and facilitation,
// participants WFE lists as available, the facilitator WFE names. Each action says its phase beside
// itself; the record is then read again, never assumed.
import { useEffect, useRef, useState } from 'react'
import type { ConversationView, Participant } from '../../api.ts'
import { invitable, projectMembers } from '../../conversation.ts'
import { services } from '../../shell/services.ts'
import { Feedback } from '../../ui/ui.tsx'

type Said = { phase: 'pending' | 'ok' | 'bad'; text: string; retry?: () => void }

export function RoomActions({ v, participants, nameOf, refresh, lead, setLead }: {
  v: ConversationView; participants: Participant[]; nameOf: (p: string) => string; refresh: () => Promise<void>
  lead: boolean; setLead: (on: boolean) => void
}) {
  const api = services.api
  const conv = v.conversation.id
  const menu = useRef<HTMLDetailsElement>(null)
  const [said, setSaid] = useState<Record<string, Said>>({})
  const open = v.conversation.state === 'open'
  const fac = participants.find(p => p.kind === 'facilitator')?.participant ?? null
  const led = v.conversation.facilitation
  const outside = invitable(v, participants)
  const members = v.members.filter(m => m.kind !== 'person')
  const several = projectMembers(v).length > 1

  // Escape closes the menu and returns focus to its button.
  useEffect(() => {
    const d = menu.current
    if (!d) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && d.open) { d.open = false; d.querySelector<HTMLElement>('summary')?.focus() } }
    d.addEventListener('keydown', onKey)
    return () => d.removeEventListener('keydown', onKey)
  }, [])

  const run = async (key: string, pending: string, f: () => Promise<string>) => {
    setSaid(s => ({ ...s, [key]: { phase: 'pending', text: pending } }))
    try {
      const ok = await f()
      setSaid(s => ({ ...s, [key]: { phase: 'ok', text: ok } }))
      await refresh()
    } catch (e) {
      setSaid(s => ({ ...s, [key]: { phase: 'bad', text: `記録できませんでした：${(e as Error).message}`, retry: () => void run(key, pending, f) } }))
    }
  }
  const fb = (key: string) => said[key] ? <Feedback phase={said[key].phase} retry={said[key].retry}>{said[key].text}</Feedback> : null
  const busy = (key: string) => said[key]?.phase === 'pending'

  const closeOrReopen = () => run('state', open ? '終了を記録しています…' : '再開を記録しています…', async () => {
    const r = await api.setOpen(conv, !open, `aghangout: 会話の操作の「${open ? '会話を終了' : '会話を再開'}」`)
    const want = open ? 'closed' : 'open'
    if (r.conversation?.state !== want) throw new Error(`WFE の記録は ${r.conversation?.state ?? '不明'} のままです`)
    return open
      ? (r.already ? 'この会話はすでに終了していました（WFE の記録）。' : `会話を終了しました（WFE の記録）。${r.withdrawn?.length ? `未着手の依頼 ${r.withdrawn.length}件を取り下げました。` : ''}始まっている作業は止まっていません。`)
      : (r.already ? 'この会話はすでに未終了でした（WFE の記録）。' : '会話を再開しました（WFE の記録）。同じ進行役で続きます。')
  })

  return (
    <details className="ag-menu ag-room-actions" ref={menu}>
      <summary className="ag-btn ag-btn-secondary ag-btn-small" aria-label="会話の操作（メンバー・進行・終了）">会話の操作{lead ? '（進行を依頼中）' : ''} ▾</summary>
      <div className="ag-menu-body" role="group" aria-label="会話の操作">
        <section aria-label="メンバー">
          <h2>メンバー</h2>
          <ul className="ag-menu-list">
            {members.map(m => <li key={m.participant}>
              <span>{nameOf(m.participant)}{led?.workspace === m.participant ? '（進行役）' : ''}{v.conversation.defaultTo === m.participant ? '（既定の宛先）' : ''}</span>
              {open && several && !led && v.conversation.defaultTo !== m.participant ? <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" disabled={busy(`default:${m.participant}`)}
                onClick={() => void run(`default:${m.participant}`, '記録しています…', async () => { await api.setDefault(conv, m.participant, 'aghangout から'); return `${nameOf(m.participant)}を既定の宛先にしました。` })}>既定の宛先にする</button> : null}
              {open ? <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" disabled={busy(`leave:${m.participant}`)}
                onClick={() => void run(`leave:${m.participant}`, '記録しています…', async () => { await api.member(conv, { participant: m.participant, action: 'leave' }); return `${nameOf(m.participant)}が退出しました。` })}>退出</button> : null}
              {fb(`default:${m.participant}`)}{fb(`leave:${m.participant}`)}
            </li>)}
          </ul>
          {open && outside.length ? <div className="ag-menu-row">
            <span className="ag-muted">招待（参加するだけで、作業は始まりません）:</span>
            {outside.map(p => <span key={p.participant} className="ag-menu-item">
              <button type="button" className="ag-btn ag-btn-secondary ag-btn-small ag-join" data-participant={p.participant} disabled={p.state !== 'available' || busy(`join:${p.participant}`)} title={p.problem ?? ''}
                onClick={() => void run(`join:${p.participant}`, '記録しています…', async () => { await api.member(conv, { participant: p.participant, action: 'join', note: 'invited in aghangout' }); return `${nameOf(p.participant)}が参加しました。` })}>＋ {nameOf(p.participant)}{p.state !== 'available' ? '（利用不可）' : ''}</button>
              {fb(`join:${p.participant}`)}
            </span>)}
          </div> : null}
          {open && several && v.conversation.defaultTo && !led ? <div className="ag-menu-row">
            <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" disabled={busy('nodefault')} onClick={() => void run('nodefault', '記録しています…', async () => { await api.setDefault(conv, null, 'aghangout から'); return '既定の宛先をなくしました（毎回選びます）。' })}>既定の宛先をなくす（毎回選ぶ）</button>{fb('nodefault')}
          </div> : null}
        </section>
        {open && fac ? <section aria-label="進行">
          <h2>進行</h2>
          {led ? <div className="ag-menu-row">
            <button type="button" className="ag-btn ag-btn-secondary ag-btn-small ag-lead-end" disabled={busy('lead-end')} title="進行を終えます。止まる作業はありません"
              onClick={() => { if (confirm(`${nameOf(led.workspace)}の進行を終えますか？ 以後の発言は既定の宛先へ届きます。進行中の作業は止まりません。`)) void run('lead-end', '記録しています…', async () => { await api.facilitation(conv, { action: 'end', note: 'aghangout から' }); return '進行を終えました。進行中の作業は止まっていません。' }) }}>
              {nameOf(led.workspace)}の進行を終える</button>
            <span className="ag-muted">作業は止まりません</span>{fb('lead-end')}
          </div> : <div className="ag-menu-row">
            <button type="button" className="ag-btn ag-btn-secondary ag-btn-small ag-lead" aria-pressed={lead}
              onClick={() => { setLead(!lead); if (menu.current) menu.current.open = false; if (!lead) document.querySelector<HTMLElement>('.ag-input')?.focus() }}>
              {lead ? '進行の依頼をやめる' : `${nameOf(fac)}に進行を頼む`}</button>
            <span className="ag-muted">次の発言が依頼文になります</span>
          </div>}
        </section> : null}
        <section aria-label="会話の状態">
          <h2>会話の状態</h2>
          <div className="ag-menu-row">
            <button type="button" className="ag-btn ag-btn-secondary ag-btn-small ag-closeconv" data-act={open ? 'close' : 'reopen'} disabled={busy('state')}
              title={open ? '終了を記録します。始まっている作業は止まらず、結果は記録されます。未着手の依頼は取り下げられます。発言すると再開します。' : '同じ進行役で続きます。取り下げた依頼や保留中の続きは自動では再送されません。'}
              onClick={() => void closeOrReopen()}>{open ? '会話を終了' : '会話を再開'}</button>
            <span className="ag-muted">{open ? '作業は止まりません' : '発言しても再開します'}</span>
          </div>
          {fb('state')}
        </section>
      </div>
    </details>
  )
}
