// `?view=catalog-new`: aghangout's own screen for writing a new braindump (also shown inside the カタログ view's frame of the top page, `embedded`).
// It goes the way WFE's Catalog page goes: the text is a draft of WFE's catalog (api/catalog/drafts, kept outside Git,
// a revision per save), and 「登録する」 registers that revision as a braindump in the person's catalog, in their name
// (`GET api/person`). Nothing is stored here but what this browser keeps so a reload or a failed save loses no text.
import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../api.ts'
import * as local from '../../local.ts'
import { services } from '../../shell/services.ts'
import { Markdown } from '../../ui/Markdown.tsx'
import { tagChoices, tagList, type TagChoice } from './tagChoices.ts'
import { Feedback, useFocusHeading, useTitle, type Phase } from '../../ui/ui.tsx'

const noLinks = () => null
// Standalone (`?view=catalog-new`) the page is its own scroll container (the body does not scroll); embedded it sits in the lobby's.
const Shell = ({ embedded, children }: { embedded?: boolean; children: React.ReactNode }) => embedded
  ? <div className="bd-new bd-embedded" data-screen="catalog-new">{children}</div>
  : <main className="ag-page bd-new bd-standalone" data-screen="catalog-new">{children}</main>
const Title = ({ embedded, children }: { embedded?: boolean; children: React.ReactNode }) => embedded ? <h3 className="bd-title">{children}</h3> : <h1 tabIndex={-1}>{children}</h1>

// `embedded`: shown inside the catalog view's frame (lobby); `onClose` goes back to the list, `onRegistered` tells the list to reread.
export function NewBraindump({ embedded, onClose, onRegistered }: { embedded?: boolean; onClose?: () => void; onRegistered?: () => void } = {}) {
  const api = services.api
  const kept = useRef(local.newBraindump()).current
  const [text, setText] = useState(kept?.text ?? '')
  const [tags, setTags] = useState(kept?.tags ?? '')
  const [path, setPath] = useState(kept?.path ?? '')
  const [draft, setDraft] = useState(kept?.draft ?? null)
  const [saved, setSaved] = useState<string | null>(kept?.draft ? `版 ${kept.draft.revision}` : null)
  const [person, setPerson] = useState<string | null | undefined>(undefined)
  const [say, setSay] = useState<{ phase: Phase; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ path: string; commit: string } | null>(null)
  const [archived, setArchived] = useState(false)
  const [choices, setChoices] = useState<TagChoice[]>(() => tagChoices(null))
  useTitle(embedded ? null : '新しいブレインダンプ')
  useFocusHeading(!embedded)
  useEffect(() => { void api.person().then(setPerson).catch(() => setPerson(null)) }, [api])
  useEffect(() => { void api.catalogTags().then(c => setChoices(tagChoices(c))).catch(() => { /* the fixed examples stay */ }) }, [api])
  useEffect(() => { if (!done) local.setNewBraindump(text.trim() || draft ? { text, tags, path, draft } : null) }, [text, tags, path, draft, done])

  // Saves the screen as the draft (a new draft, or the next revision of this one); the text stays on failure.
  const save = async (): Promise<{ id: string; revision: number } | null> => {
    if (!person) { setSay({ phase: 'bad', text: '名前を WFE から読めていないので、保存しません（api/person）。' }); return null }
    const b = { text, tags: tagList(tags), path: path.trim() }
    try {
      const d = draft ? await api.draftSave(draft.id, { ...b, base: draft.revision, author: person }) : await api.draftCreate({ ...b, author: person })
      const next = { id: d.id, revision: d.revision }
      setDraft(next); setSaved(`版 ${d.revision}`)
      return next
    } catch (e) {
      const err = e as ApiError
      setSay({ phase: 'bad', text: err.status === 409 ? `保存できませんでした（${err.message}）。書いた内容は画面に残してあります。` : `保存できませんでした：${err.message}（書いた内容は画面に残してあります）` })
      return null
    }
  }
  const saveOnly = async () => {
    if (busy) return
    setBusy(true); setSay({ phase: 'pending', text: '下書きを保存しています…' })
    const d = await save()
    if (d) setSay({ phase: 'ok', text: `下書きを保存しました（版 ${d.revision}）。まだカタログには入っていません。` })
    setBusy(false)
  }
  const register = async (reuseArchived = false) => {
    if (busy || !text.trim()) return
    setBusy(true); setSay({ phase: 'pending', text: '保存して、ブレインダンプとして登録しています…' })
    try {
      const d = await save()
      if (!d) return
      const r = await api.draftRegister(d.id, { ...(path.trim() ? { path: path.trim() } : {}), base: d.revision, author: person!, ...(reuseArchived ? { reuseArchived: true } : {}) })
      local.setNewBraindump(null)
      setDone({ path: r.path, commit: r.commit }); setSay(null); onRegistered?.()
    } catch (e) {
      const err = e as ApiError
      setArchived(err.code === 'archived-path')
      setSay({ phase: 'bad', text: err.code === 'taken' || /taken/.test(err.message) ? `登録できませんでした：${err.message}。別のパスにするか、空欄にして任せてください。` : `登録できませんでした：${err.message}${err.code === 'unknown' ? '' : '（下書きは残っています）'}` })
    } finally { setBusy(false) }
  }
  // A recommended tag is added to the input (nothing is preselected); it leaves the list while it is on the braindump.
  const addTag = (t: string) => setTags(cur => [...tagList(cur), t].join(' '))
  const onIt = new Set(tagList(tags).map(t => t.toLowerCase()))
  const offered = choices.filter(c => !onIt.has(c.tag.toLowerCase()))
  const again = () => { setText(''); setTags(''); setPath(''); setDraft(null); setSaved(null); setDone(null); setSay(null); setArchived(false) }

  if (done) return <Shell embedded={embedded}>
    <Title embedded={embedded}>登録しました</Title>
    <p className="ag-fb ag-fb-ok" role="status" data-registered={done.path}>ブレインダンプ <code>{done.path}</code> をカタログに登録しました（{done.commit.slice(0, 7)}）。作者は {person ?? 'あなた'} です。</p>
    <p className="bd-actions">
      {embedded ? <button type="button" className="ag-btn" data-control="to-catalog" onClick={onClose}>カタログに戻る</button> : <a className="ag-btn" href={`${location.pathname}?view=catalog`} data-control="to-catalog">カタログを見る</a>}
      <button type="button" className="ag-btn ag-btn-secondary" onClick={again}>続けてもう一つ書く</button>
      <a className="ag-btn ag-btn-quiet" href={`${location.pathname}?cite=${encodeURIComponent(done.path).replace(/%2F/g, '/')}`}>これを引用して会話する</a>
    </p>
  </Shell>

  return <Shell embedded={embedded}>
    {embedded ? <p><button type="button" className="ag-btn ag-btn-secondary ag-btn-small" data-control="bd-back" onClick={onClose}>← カタログに戻る</button></p> : null}
    <Title embedded={embedded}>新しいブレインダンプ</Title>
    <p className="small">思ったことを自由に書いてください（Markdown）。登録するとあなたのカタログの先頭に載ります。{person ? `作者：${person}` : person === null ? '（作者名を読めません）' : ''}</p>
    <div className="bd-cols">
      <label className="bd-field">本文
        <textarea data-control="bd-text" value={text} rows={16} placeholder="# 題名&#10;&#10;本文…" onChange={e => setText(e.target.value)} />
      </label>
      <section className="bd-preview" aria-label="プレビュー" data-control="bd-preview">
        <h2 className="small">プレビュー</h2>
        {text.trim() ? <Markdown text={text} resolve={noLinks} /> : <p className="empty">書くとここに表示されます。</p>}
      </section>
    </div>
    <div className="bd-meta">
      <div className="bd-field"><label className="bd-field">タグ（空白かカンマ区切り・任意）<input data-control="bd-tags" value={tags} onChange={e => setTags(e.target.value)} placeholder="style public" /></label>
        <span className="bd-tagchips" data-control="bd-tag-choices" aria-label="おすすめのタグ">
          {offered.map(c => <button type="button" key={c.tag} className="chip bd-tagchip" data-tag={c.tag} title={c.meaning} onClick={() => addTag(c.tag)}>+{c.tag}{c.recommended ? '（おすすめ）' : ''}</button>)}
        </span>
        <ul className="small bd-tagmeanings">{offered.map(c => <li key={c.tag}><code>{c.tag}</code>：{c.meaning}</li>)}</ul></div>
      <label className="bd-field">パス（任意。空欄なら WFE が本文から付けます）<input data-control="bd-path" value={path} onChange={e => setPath(e.target.value)} placeholder="例: calm-mornings" /></label>
    </div>
    <p className="bd-actions">
      <button type="button" className="ag-btn" data-control="bd-register" disabled={busy || !text.trim()} onClick={() => void register()}>登録する</button>
      <button type="button" className="ag-btn ag-btn-secondary" data-control="bd-save" disabled={busy || (!text.trim() && !draft)} onClick={() => void saveOnly()}>下書きとして保存</button>
      {archived ? <button type="button" className="ag-btn ag-btn-secondary" onClick={() => void register(true)}>以前の同じブレインダンプとして使う</button> : null}
      <span className="small" data-saved>{saved ? `下書き：${saved}` : '下書きはまだ保存していません'}</span>
    </p>
    {say ? <Feedback phase={say.phase}>{say.text}</Feedback> : null}
    <p className="small">添付ファイルとサマライザへの相談（Ask）は、まだこの画面にはありません。WFE のカタログページで使えます。</p>
  </Shell>
}
