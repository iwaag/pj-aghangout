// `?manifest=<id>[&conv=<room>][&v=<n>]` (refactor_aghangout p3): a manifest's draft beside its room, or an
// accepted version as it was accepted. The destination owns the page title, the heading, Back and the first
// focus. Beside it, the room is the same React room as `?conv=` (features/room/), mounted in its column: it
// owns its reader, recipients, draft and outbox by conversation id. The editor (ManifestEditor) is keyed by
// manifest id and owns its text, base revision and save state. The shell keeps this destination mounted
// while the room stays the same (route.ts keyOf), so opening the room's other manifest keeps the
// conversation and its unsent words where they were.
//
// An address naming a room (a link from before big_long_task p4) resolves to the manifest it became, or
// to the room's list when it holds several. A manifest opened without a room shows its only room, else
// the editor on its own.
import { useCallback, useEffect, useState } from 'react'
import type { Manifest } from '../../api.ts'
import { agoJa } from '../../reading.ts'
import * as nav from '../../shell/nav.ts'
import { href } from '../../shell/route.ts'
import { services } from '../../shell/services.ts'
import { Feedback, TopBar, useFocusHeading, useTitle } from '../../ui/ui.tsx'
import { RoomPage } from '../room/RoomPage.tsx'
import { ManifestEditor } from './ManifestEditor.tsx'
import { stateWords, useRoomManifests } from './useManifest.ts'

export function ManifestPage({ id, conv, v }: { id: string; conv: string | null; v: number | null }) {
  // What the address names: a manifest, or — a link from before p4 that named the room — the version it
  // became. The first address is resolved before anything is shown; a later one (the room's other
  // manifest, opened from here) is resolved while the room stays mounted.
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let gone = false
    void services.api.resolveManifest(id, v ?? undefined).catch(() => null).then(t => {
      if (gone) return
      if (t && 'conversation' in t) { nav.go(href({ manifests: t.conversation }), true); return }
      if (t && t.manifest !== id) { nav.go(href({ manifest: t.manifest, conv: conv ?? id, ...(t.version ?? v ? { v: (t.version ?? v)! } : {}) }), true); return }
      setReady(true)
    })
    return () => { gone = true }
  }, [id, v, conv])
  if (!ready) return <p className="ag-loading" role="status">開いています…</p>
  return v ? <ManifestVersionView id={id} conv={conv} v={v} /> : <ManifestBeside id={id} conv={conv} />
}

function ManifestBeside({ id, conv }: { id: string; conv: string | null }) {
  const [m, setM] = useState<Manifest | null>(null)
  const [pane, setPane] = useState<'doc' | 'room'>('doc')
  const siblings = useRoomManifests(services.api, conv, 30_000)
  const onRead = useCallback((x: Manifest | null) => {
    setM(x)
    // Opened without a room: the manifest's only room joins it.
    if (x && !conv && x.rooms.length === 1) nav.replaceUrl(href({ manifest: x.id, conv: x.rooms[0]! }))
  }, [conv])
  useTitle(m ? `${m.title} · マニフェスト` : 'マニフェスト')
  useFocusHeading(!!m)
  const others = (siblings.rows ?? []).filter(x => x.id !== id)
  return (
    <main className={`ag-manifest show-${pane}${conv ? '' : ' mf-alone'}`}>
      <TopBar back={{ label: conv ? '会話' : 'aghangout', go: () => nav.back(href(conv ? { conv } : { lobby: true })) }}
        title={m?.title ?? 'マニフェスト'}
        sub={m ? <><span className="st-word">{stateWords(m)}</span><span className="st-word ag-muted">最終更新 {m.draft.by}・{agoJa(m.draft.at)}</span></> : null}>
        {conv ? <div className="ag-seg mf-pane-switch" role="group" aria-label="表示する列">
          <button type="button" className="ag-chip" aria-pressed={pane === 'room'} onClick={() => setPane('room')}>会話</button>
          <button type="button" className="ag-chip" aria-pressed={pane === 'doc'} onClick={() => setPane('doc')}>マニフェスト</button>
        </div> : null}
        {others.map(x => <a key={x.id} className="ag-btn ag-btn-secondary ag-btn-small ag-wide-only mf-sibling" href={href({ manifest: x.id, ...(conv ? { conv } : {}) })} title={`${x.id}・${stateWords(x)}`}>{x.title.length > 24 ? `${x.title.slice(0, 23)}…` : x.title}</a>)}
        {conv ? <a className="ag-btn ag-btn-secondary ag-btn-small" href={href({ manifests: conv })}>マニフェスト一覧</a> : null}
      </TopBar>
      <div className="ag-mf-body">
        {conv ? <section className="ag-mf-room" aria-label="会話"><RoomPage key={conv} conv={conv} initial={null} partner={null} play={false} embedded /></section> : null}
        <ManifestEditor key={id} id={id} conv={conv} onRead={onRead} />
      </div>
    </main>
  )
}

// An accepted version, as it was accepted (a catalog commit): the same text even after a newer version exists.
function ManifestVersionView({ id, conv, v }: { id: string; conv: string | null; v: number }) {
  const api = services.api
  const [read, setRead] = useState<{ text: string; sha256: string; version: number; at: string; by: string; catalog: { commit: string; path: string } } | null | undefined>(undefined)
  const [title, setTitle] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    setError(null)
    void api.manifestVersion(id, v).then(setRead).catch(e => setError((e as Error).message))
    void api.manifest(id).then(m => setTitle(m?.title ?? null)).catch(() => { /* the id stands in */ })
  }, [api, id, v])
  useEffect(load, [load])
  useTitle(`${title ?? id} v${v} · マニフェスト`)
  useFocusHeading(read !== undefined || !!error)
  const draft = href({ manifest: id, ...(conv ? { conv } : {}) })
  return (
    <main className="ag-manifest mf-alone mf-readonly">
      <TopBar back={{ label: 'マニフェスト', go: () => nav.back(draft) }} title={<>{title ?? id} <span className="ag-title-conv">承認版 v{v}</span></>}
        sub={<span className="st-word">{id}@v{v}</span>}>
        <a className="ag-btn ag-btn-secondary ag-btn-small" href={draft}>草稿{conv ? 'と会話' : ''}</a>
        {conv ? <a className="ag-btn ag-btn-secondary ag-btn-small" href={href({ conv })}>会話へ</a> : null}
      </TopBar>
      <div className="ag-mf-body">
        <section className="mf-pane" aria-label={`承認版 v${v}`}>
          {error ? <Feedback phase="stale" retry={load}>承認版を読めませんでした（{error}）</Feedback>
            : read === undefined ? <p className="ag-loading" role="status">読み込み中…</p>
              : read === null ? <p>v{v} はありません。 <a href={draft}>草稿を開く</a></p>
                : <>
                  <div className="mf-head">
                    <div className="mf-title"><code className="mf-id">{id}@v{read.version}</code><span className="mf-lang">English</span><span className="mf-state accepted">承認版 v{read.version}</span></div>
                    <div className="mf-sub">{read.by} が {new Date(read.at).toLocaleString('ja-JP')} に承認 · sha256 {read.sha256} · カタログ {read.catalog.commit.slice(0, 12)} · <a href={api.manifestRawUrl(id, v)} target="_blank" rel="noopener">manifest.md</a></div>
                  </div>
                  <pre className="mf-frozen" lang="en">{read.text}</pre>
                </>}
        </section>
      </div>
    </main>
  )
}
