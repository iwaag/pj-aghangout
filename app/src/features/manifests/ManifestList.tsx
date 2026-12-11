// `?manifests=<room>` (big_long_task p4, refactor_aghangout p3): every manifest linked to the room, each
// with its editor address and its accepted version, and the two ways to add one — a new manifest, or an
// existing one opened here too. Looking, creating and opening start no work. On a phone this is the
// room's one マニフェスト entry; Back returns to the room's reading place.
import { useEffect, useState } from 'react'
import type { ManifestSummary } from '../../api.ts'
import { SKELETON } from '../../clauses.ts'
import { agoJa, titleOf } from '../../reading.ts'
import * as nav from '../../shell/nav.ts'
import { href } from '../../shell/route.ts'
import { services, useStore } from '../../shell/services.ts'
import { Feedback, TopBar, useFocusHeading, useTitle } from '../../ui/ui.tsx'
import { stateWords, useRoomManifests } from './useManifest.ts'

export function ManifestList({ conv }: { conv: string }) {
  const api = services.api
  const { listing } = useStore(services.listing)
  const row = listing?.conversations?.find?.(c => c.id === conv)
  const mine = useRoomManifests(api, conv)
  const [all, setAll] = useState<ManifestSummary[] | null>(null)
  const [title, setTitle] = useState('')
  const [pick, setPick] = useState('')
  const [said, setSaid] = useState<{ phase: 'pending' | 'bad'; text: string; retry?: () => void } | null>(null)
  useTitle('マニフェスト一覧')
  useFocusHeading(mine.rows !== null || !!mine.error)
  useEffect(() => { void api.manifests().then(setAll).catch(() => setAll([])) }, [api])
  const others = (all ?? []).filter(m => !(mine.rows ?? []).some(x => x.id === m.id))
  const chosen = pick || others[0]?.id || ''

  const create = async () => {
    const t = title.trim()
    if (!t) { document.querySelector<HTMLElement>('.mf-new-title')?.focus(); return }
    setSaid({ phase: 'pending', text: '記録しています…' })
    try { const m = await api.newManifest({ title: t, conversation: conv, text: SKELETON }); nav.go(href({ manifest: m.id, conv })) }
    catch (e) { setSaid({ phase: 'bad', text: `作れませんでした（入力は残してあります）：${(e as Error).message}`, retry: () => void create() }) }
  }
  const open = async () => {
    if (!chosen) return
    setSaid({ phase: 'pending', text: '記録しています…' })
    try { await api.linkManifest(chosen, conv); nav.go(href({ manifest: chosen, conv })) }
    catch (e) { setSaid({ phase: 'bad', text: `開けませんでした：${(e as Error).message}`, retry: () => void open() }) }
  }
  return (
    <main className="ag-manifest mf-alone mf-list">
      <TopBar back={{ label: '会話', go: () => nav.back(href({ conv })) }} title="マニフェスト" sub={<span className="st-word">{row ? titleOf(row) : conv}</span>} />
      <div className="ag-mf-body">
        <section className="mf-pane" aria-label="この会話のマニフェスト">
          {mine.error ? <Feedback phase="stale" retry={() => void mine.read()}>読めませんでした（{mine.error}）</Feedback> : null}
          {mine.rows === null ? <p className="ag-loading" role="status">読み込み中…</p>
            : mine.rows.length ? <ul className="mf-items">{mine.rows.map(m => <li key={m.id} className="mf-item" data-manifest={m.id}>
              <a className="mf-item-title" href={href({ manifest: m.id, conv })}>{m.title}</a>
              <span className="mf-item-id"> {m.id}</span>
              <span className={`mf-state ${m.state}`}>{stateWords(m)}</span>
              {m.pendingProposals ? <span className="mf-item-flag">提案 {m.pendingProposals}件</span> : null}
              <span className="small"> 最終更新 {m.draft.by}・{agoJa(m.draft.at)}</span>
              {m.accepted ? <a className="ag-btn ag-btn-secondary ag-btn-small" href={href({ manifest: m.id, conv, v: m.accepted.version })} title={`sha256 ${m.accepted.sha256}`}>承認版 v{m.accepted.version}</a> : null}
            </li>)}</ul>
              : <p>この会話にはまだマニフェストがありません。</p>}
          {said ? <Feedback phase={said.phase} retry={said.retry}>{said.text}</Feedback> : null}
          <section className="mf-add">
            <h3>新しいマニフェスト</h3>
            <p className="small">別の長期タスクの合意を、ここで新しく書き始めます。既存のマニフェストは変わりません。</p>
            <div className="mf-row">
              <input className="mf-new-title" type="text" placeholder="例: your-project の実験サイクル" aria-label="新しいマニフェストの題名" maxLength={120} value={title}
                onChange={e => setTitle(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) void create() }} />
              <button type="button" className="ag-btn ag-btn-primary ag-btn-small" disabled={said?.phase === 'pending'} onClick={() => void create()}>新しいマニフェスト</button>
            </div>
          </section>
          {others.length ? <section className="mf-add">
            <h3>既存のマニフェストを開く</h3>
            <p className="small">他の会話で作ったマニフェストを、この会話でも編集できるようにします。</p>
            <div className="mf-row">
              <select aria-label="開くマニフェスト" value={chosen} onChange={e => setPick(e.target.value)}>{others.map(m => <option key={m.id} value={m.id}>{m.title}（{m.id}・{stateWords(m)}）</option>)}</select>
              <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" disabled={said?.phase === 'pending'} onClick={() => void open()}>この会話で開く</button>
            </div>
          </section> : null}
        </section>
      </div>
    </main>
  )
}
