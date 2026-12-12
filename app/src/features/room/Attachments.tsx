// What a message carries, before and after sending (refactor_aghangout p3; challenge p1, user_catalog p4,
// workflow_editor p19). Three kinds keep their own identity end to end:
//   - a challenge at a commit (the revision read when it was attached; a newer one is said, never swapped in),
//   - a catalog citation (a braindump by path; WFE pins it to the catalog's head when the message is accepted),
//   - an uploaded file (its bytes wait in the browser under the outbox token until WFE stores them).
// The composer's trays and pending files come from local.ts and filestore.ts, keyed by conversation; a sent
// message's attachments come from WFE, with WFE's URLs (never built from a name).
import { useEffect, useMemo } from 'react'
import type { BraindumpAttachment, ChallengeAttachment, FileAttachment, MessageAttachment } from '../../api.ts'
import { filesOf, sizeWords } from '../../files.ts'
import type * as local from '../../local.ts'

const short = (c: string) => c.slice(0, 7)
export const citeLabel = (a: BraindumpAttachment) => `引用 ${a.id}「${a.title}」`
export const citeNote = (a: BraindumpAttachment) => a.removed ? '・その後カタログから削除' : a.changed ? `・その後変更あり（${a.changed.author} ${a.changed.at.slice(0, 10)}）` : ''

// ---- the composer --------------------------------------------------------------------------------------
export function ChallengeTray({ items, remove, open }: { items: local.Attached[]; remove: (id: string) => void; open: (a: local.Attached) => void }) {
  if (!items.length) return null
  return <div className="attach-tray" aria-label="添付する課題"><span className="to-label">添付:</span>
    {items.map(a => <span key={a.id} className="attach-chip" data-id={a.id} data-commit={a.commit}>
      <button type="button" className="attach-open" title={`版 ${short(a.commit)} を開く`} onClick={() => open(a)}>課題 {a.id}「{a.title}」<span className="attach-ver"> 版 {short(a.commit)}</span></button>
      <button type="button" className="x" aria-label={`${a.id} を外す`} onClick={() => remove(a.id)}>✕</button>
    </span>)}</div>
}

export function CiteTray({ items, remove }: { items: local.Cited[]; remove: (id: string) => void }) {
  if (!items.length) return null
  return <div className="attach-tray cite-tray" aria-label="引用するブレインダンプ"><span className="to-label">引用:</span>
    {items.map(a => <span key={a.id} className="attach-chip cite-chip" data-id={a.id}>
      <span className="attach-open" title="送信時点のカタログの版で引用されます">ブレインダンプ {a.id}{a.title && a.title !== a.id ? `「${a.title}」` : ''}</span>
      <button type="button" className="x" aria-label={`${a.id} の引用を外す`} onClick={() => remove(a.id)}>✕</button>
    </span>)}</div>
}

// Guild requests cited with the next message (agguild p5): each at the revision chosen, frozen at Send.
export function GuildTray({ items, remove }: { items: local.GuildCited[]; remove: (id: string) => void }) {
  if (!items.length) return null
  return <div className="attach-tray cite-tray guild-tray" aria-label="引用するギルド依頼"><span className="to-label">引用:</span>
    {items.map(a => <span key={a.id} className="attach-chip cite-chip guild-chip" data-id={a.id} data-revision={a.revision}>
      <span className="attach-open" title="送信時にこの版を読み、発言に引用として固定します。引用しても引き受けにはなりません">ギルド依頼「{a.title}」<span className="attach-ver"> r{a.revision}</span></span>
      <button type="button" className="x" aria-label={`ギルド依頼 ${a.title} の引用を外す`} onClick={() => remove(a.id)}>✕</button>
    </span>)}</div>
}

function Thumb({ file }: { file: File }) {
  const url = useMemo(() => URL.createObjectURL(file), [file])
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  return <img className="pf-thumb" src={url} alt="" />
}

export function PendingFiles({ files, remove }: { files: File[]; remove: (i: number) => void }) {
  if (!files.length) return null
  return <ul className="pending-files" aria-label="送信前のファイル">{files.map((f, i) => <li key={`${i}:${f.name}`} className="pending-file" data-name={f.name}>
    {/^image\/(png|jpeg|gif|webp)$/.test(f.type) ? <Thumb file={f} /> : <span className="pf-icon" aria-hidden="true">📄</span>}
    <span className="pf-name" title={f.name}>{f.name}</span><span className="pf-size">{sizeWords(f.size)}</span>
    <button type="button" className="x" aria-label={`${f.name} を外す`} onClick={() => remove(i)}>✕</button>
  </li>)}</ul>
}

// ---- a sent message ------------------------------------------------------------------------------------
// The challenges, citations and files a message carried, each to its original: the challenge at the revision
// sent (opened in the room's 課題 panel), the catalog, the file as WFE stored it.
export function SentAttachments({ list, home, fileUrl, openChallenge }: { list: MessageAttachment[] | undefined; home: string; fileUrl: (a: FileAttachment, download: boolean) => string; openChallenge: (id: string, commit: string) => void }) {
  const challenges = (list ?? []).filter((a): a is ChallengeAttachment => a.kind === 'challenge')
  const cites = (list ?? []).filter((a): a is BraindumpAttachment => a.kind === 'braindump')
  const files = filesOf(list)
  return <>
    {challenges.length ? <div className="m-attach">{challenges.map(a => <button key={`${a.id}@${a.commit}`} type="button" className="attach-sent" data-id={a.id} data-commit={a.commit} title="添付された時点の版を開きます" onClick={() => openChallenge(a.id, a.commit)}>
      課題 {a.id}「{a.title}」<span className="attach-ver"> 送信時の版 {short(a.commit)}{a.latest && a.latest.commit !== a.commit ? '・最新版あり' : ''}</span></button>)}</div> : null}
    {cites.length ? <div className="m-attach m-cites">{cites.map(a => <a key={`${a.id}@${a.commit}`} className="attach-sent cite-sent" href={`${home}#/catalog`} target="_blank" rel="noopener" data-id={a.id} data-commit={a.commit} title="引用されたのは送信時点の版です。カタログで現在の本文を開きます">
      {citeLabel(a)}<span className="attach-ver"> 送信時の版 {short(a.commit)}{citeNote(a)}</span></a>)}</div> : null}
    {files.length ? <SentFiles files={files} url={fileUrl} /> : null}
  </>
}

// Each file: an image WFE says may be previewed inline, anything else as a name with its size and the original.
export function SentFiles({ files, url, compact }: { files: FileAttachment[]; url: (a: FileAttachment, download: boolean) => string; compact?: boolean }) {
  return <ul className={`m-files${compact ? ' compact' : ''}`} aria-label="添付ファイル">{files.map(a => <li key={a.id} className="m-file" data-id={a.id} data-name={a.name}>
    {a.preview === 'image' && !compact ? <a className="mf-image" href={url(a, false)} target="_blank" rel="noopener" title={a.name}><img src={url(a, false)} alt={a.name} loading="lazy"
      onError={e => { const n = (e.target as HTMLElement).closest('li')?.querySelector('.mf-problem'); if (n) n.textContent = '画像を読み込めませんでした（保存先に無い、または内容が記録と違う可能性があります）' }} /></a> : null}
    <span className="mf-line"><a className="mf-name" href={url(a, false)} target="_blank" rel="noopener">{a.name}</a><span className="mf-size">{sizeWords(a.bytes)}</span>
      <a className="mf-download" href={url(a, true)} download={a.name} title="元のファイルをダウンロード">ダウンロード</a></span>
    <span className="mf-problem" role="status" />
  </li>)}</ul>
}
