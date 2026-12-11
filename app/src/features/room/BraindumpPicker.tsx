// The room's ブレインダンプ panel (WFE docs/mycatalog.md *Citing a braindump*, agdev user_catalog p4;
// refactor_aghangout p3): the catalog's braindumps, each with its title and excerpt, to cite with the next
// message or not. A citation gives whoever the message reaches the braindump's text as it is when WFE accepts
// the message, its review and the projects grounded on it. Braindumps are read from WFE's api/catalog and
// written on WFE's Catalog page; the composer's tray (local.ts, by conversation) is all that is kept here.
import { useCallback, useEffect, useState } from 'react'
import type { CatalogBraindump } from '../../api.ts'
import * as local from '../../local.ts'
import { services } from '../../shell/services.ts'
import { bumpTrays, useTrays } from './trays.ts'

// Read once per tab: the catalog changes on WFE's Catalog page, not here.
let cache: CatalogBraindump[] | null = null

export function BraindumpPicker({ conv, toComposer }: { conv: string; toComposer: () => void }) {
  useTrays()
  const [list, setList] = useState<CatalogBraindump[] | null>(cache)
  const [problem, setProblem] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const load = useCallback(async () => {
    setProblem(null)
    try { const l = await services.api.braindumps(); cache = l; setList(l ?? []); if (!l) setProblem('この WFE にはカタログがありません') } catch (e) { setProblem((e as Error).message) }
  }, [])
  useEffect(() => { if (!cache) void load() }, [load])
  const cited = local.cited(conv)
  const toggle = (b: CatalogBraindump, on: boolean) => { local.setCited(conv, on ? cited.filter(c => c.id !== b.id) : [...cited, { id: b.id, title: b.title }]); bumpTrays() }
  const needle = q.trim().toLowerCase()
  const rows = (list ?? []).filter(b => !needle || `${b.id} ${b.title} ${b.excerpt}`.toLowerCase().includes(needle))
  return <div className="cite-panel">
    <p className="cite-help">カタログのブレインダンプ（やりたいこととその理由）を、この発言の拠り所として引用できます。届いた相手には、送信時点の本文・レビュー・それを根拠にするプロジェクト名が渡ります。全部を実行せよという指示ではありません。引用は任意です。</p>
    <div className="cite-tools">
      <input className="cite-filter" type="search" placeholder="絞り込み" aria-label="ブレインダンプを絞り込む" value={q} onChange={e => setQ(e.target.value)} />
      <a href={`${services.home}#/catalog`} target="_blank" rel="noopener">カタログを開く ↗</a>
      {cited.length ? <button type="button" className="ag-btn ag-btn-secondary ag-btn-small cite-to-composer" onClick={toComposer}>送信欄へ戻る（引用 {cited.length}件）</button> : null}
    </div>
    {problem ? <p className="ag-fb ag-fb-stale" role="alert">カタログを読めませんでした：{problem} <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" onClick={() => void load()}>再試行</button></p> : null}
    {!problem && list === null ? <p className="cite-help">読み込み中…</p> : null}
    {rows.map(b => {
      const on = cited.some(c => c.id === b.id)
      return <article key={b.id} className="cite-item" data-id={b.id}>
        <div className="cite-head"><strong>{b.title}</strong><code>{b.id}</code></div>
        <p className="cite-excerpt">{b.excerpt}</p>
        <button type="button" className="cite-toggle" aria-pressed={on} onClick={() => toggle(b, on)}>{on ? '引用を外す' : '引用する'}</button>
      </article>
    })}
    {list && !rows.length ? <p className="cite-help">{needle ? '該当するブレインダンプはありません' : 'ブレインダンプはまだありません'}</p> : null}
  </div>
}
