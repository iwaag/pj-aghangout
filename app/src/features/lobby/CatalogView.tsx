// The カタログ view of the top page: the person's catalog of braindumps, the latest ten by default, a search
// word narrowing over the whole catalog. The view only reads; a new braindump is written on this application's
// own screen (features/catalog/NewBraindump.tsx, `?view=catalog-new`), which the button opens in a new tab.
import { useState } from 'react'
import { NewBraindump } from '../catalog/NewBraindump.tsx'
import { catalogRows, LATEST } from '../../catalog.ts'
import { services, useStore } from '../../shell/services.ts'
import { lobby, readCatalog, version } from './feeds.ts'

const when = (at: string | null | undefined) => { const t = at ? new Date(at) : null; return t && !Number.isNaN(t.getTime()) ? `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}` : '' }

export function CatalogView() {
  useStore(version)
  const [q, setQ] = useState('')
  const [writing, setWriting] = useState(false)
  const f = lobby.catalog
  const catalogPage = `${services.home}#/catalog`
  const list = f.data && f.data !== 'none' ? f.data : null
  const { rows, total, matched } = catalogRows(list ?? [], q)
  const searching = q.trim() !== ''
  if (writing) return <div className="cat-view"><NewBraindump embedded onClose={() => setWriting(false)} onRegistered={() => void readCatalog()} /></div>
  return <div className="cat-view">
    <div className="cat-tools">
      <input className="cite-filter" type="search" data-control="catalog-search" placeholder="検索（題名・本文の抜粋・タグ・パス）" aria-label="カタログを検索" value={q} onChange={e => setQ(e.target.value)} />
      <button type="button" className="ag-btn cat-new" data-control="catalog-new" onClick={() => setWriting(true)}>＋ 新しいブレインダンプ</button>
    </div>
    {f.error ? <p className="ag-fb ag-fb-stale" role="alert">カタログを読めませんでした：{f.error} <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" onClick={() => void readCatalog()}>再試行</button></p> : null}
    {f.at === null && !f.error ? <p className="empty">読み込んでいます…</p> : null}
    {f.data === 'none' ? <p className="empty">この WFE にはカタログがありません。</p> : null}
    {list ? <p className="small cat-count" data-count>{searching ? `${total}件中 ${matched}件が一致` : `最新 ${Math.min(LATEST, total)}件（全${total}件）· 検索すると全件から探します`}</p> : null}
    <ul className="cat-list">
      {rows.map(b => <li key={b.id} className="cat-item" data-id={b.id}>
        <div className="cite-head"><strong>{b.title}</strong><code>{b.id}</code>{when(b.updated) ? <time className="cat-when" dateTime={b.updated ?? undefined}>{when(b.updated)}</time> : null}</div>
        {b.excerpt ? <p className="cite-excerpt">{b.excerpt}</p> : null}
        {b.tags?.length ? <p className="cat-tags small">{b.tags.map(t => `#${t}`).join(' ')}</p> : null}
        <div className="cat-actions">
          <a href={catalogPage} target="_blank" rel="noopener" data-action="read">カタログで全文を読む ↗</a>
          {b.id.startsWith('cluster:') ? null : <a href={`?cite=${encodeURIComponent(b.id).replace(/%2F/g, '/')}`} data-action="cite">これを引用して会話する</a>}
        </div>
      </li>)}
    </ul>
    {list && !rows.length ? <p className="empty">{searching ? '一致するブレインダンプはありません。' : 'ブレインダンプはまだありません。'}</p> : null}
  </div>
}
