// Challenges (WFE docs/challenges.md, challenge p1, p3) as one React feature for both hosts
// (refactor_aghangout p3): the standalone page (`?challenges`, `?challenge=<id>&trial=<name>&at=<commit>`)
// and the room's 課題 panel. The host owns where the feature is (`mode`, `go`) — the page keeps it in its
// address, the room in its own state — and supplies what only it has: the conversation a record starts
// from, the attach action and the way back to the composer, the way to a source message.
//
// - a list across projects with text, project and state filters (the standard states, custom ones as
//   written, and unspecified, each findable); the filters stay while rows are redrawn;
// - a challenge's view: its summary rendered (relative links and images resolved against the summary's
//   directory at the viewed revision), its source files, its trials, history and where it came from — at
//   the current revision or at the one a message carried, never mixed, with an explicit 最新版を見る;
// - a trial's view at the viewed revision: its summary when it has one, else its files;
// - recording a trial (name, optional summary, files and folders) and editing the summary's fields (only
//   what changed is sent), creating a record from a message, changing the state.
//
// WFE is the authority: a save answers with its publication, and only "published" means it is in the
// repository. Drafts, their base commit and the request identity are kept in this browser until then
// (local.ts): a failed save is retried with the same request, a conflicting one is redone on the newer
// revision by the person's choice, and nothing typed is lost. Reading and attaching start nothing.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ApiError, LIMITS, newToken, type Challenge, type ChallengeFile, type ChallengeListing, type ChallengeOperation, type ChallengeRead, type ChallengeRevision, type ChallengeWrite, type DraftAttachment, type Trial } from '../../api.ts'
import * as local from '../../local.ts'
import { dirOf, joinPath, mediaOf, type Target } from '../../markdown.ts'
import { agoJa } from '../../reading.ts'
import { services } from '../../shell/services.ts'
import { FileView, Markdown } from '../../ui/Markdown.tsx'
import { JUNK, KIND_JA, OP_JA, badPath, fromDrop, fromFolder, kb, kindOf, short, stateText, titleOf, toBase64, type Chosen, type FromMessage } from './model.ts'

export type ChallengeMode =
  | { kind: 'list' }
  | { kind: 'detail'; id: string; at?: string; trial?: string }
  | { kind: 'edit'; key: string; base: Challenge | null; from?: FromMessage }
  | { kind: 'record'; id: string; trial?: string }

export interface ChallengeHost {
  scope: string // where the list's filters and the files chosen for a trial are kept: 'page' or the room's id
  mode: ChallengeMode
  go: (m: ChallengeMode) => void
  person: string | null
  attach?: (a: DraftAttachment) => void
  attachedIds?: string[]
  toComposer?: () => void // after attaching: back to the words being written
  discuss?: (c: { id: string; commit: string; title: string }) => void
  projects?: string[] // what a new record names by default (the partner's, in a room)
  source: (conv: string, message: number) => ReactNode // the way to a source message
}

type Said = { tone: 'ok' | 'bad' | 'note'; text: string; composer?: boolean }
type Query = { text: string; project: string; state: string }
// Kept for the tab's life, per host: the list's filters, the files chosen for a trial (a browser cannot keep files).
const queries = new Map<string, Query>()
const picks = new Map<string, { chosen: Chosen[]; clashes: Chosen[]; skipped: string[] }>()

const StateBadge = ({ s }: { s: string | null }) => <span className={`ch-badge s-${kindOf(s)}`} title={s === null ? '状態は記録されていません' : undefined}>{stateText(s)}</span>

function publication(w: ChallengeWrite): Said {
  const p = w.publication
  const id = w.operation.challenge
  const done = w.operation.kind === 'create' ? `${id} を記録しました` : w.operation.trial ? `${id} に取り組み ${w.operation.trial} を記録しました` : `${id} を保存しました`
  if (p.state === 'published') return { tone: 'ok', text: `${done}（版 ${short(p.commit)}${w.duplicate ? '・同じ保存は一度だけ' : ''}）。` }
  if (p.state === 'unsynced') return { tone: 'bad', text: `${id}：WFEは受け付けましたが、まだリポジトリに公開されていません（未同期：${p.error ?? '理由不明'}）。WFEが再試行します。下書きは残っています。` }
  if (p.state === 'conflict') return { tone: 'bad', text: `${id}：先に別の保存がありました。下書きは残っています。` }
  return { tone: 'bad', text: `${id}：${OP_JA[p.state] ?? p.state}${p.error ? `（${p.error}）` : ''}` }
}
function failure(e: unknown): string {
  const err = e as ApiError
  if (err instanceof ApiError && err.code === 'pending-edit') return 'この課題の同じファイルには、まだ公開されていない保存があります。一覧の「まだ公開されていない保存」から再試行するか破棄してください。'
  if (err instanceof ApiError && err.uncertain) return `WFEに届いたか分かりません（${err.message}）。もう一度保存すると、同じ保存として扱われます。`
  return `保存できませんでした（入力は残してあります）：${err.message}`
}

// Where a summary's link or image points: a file of this challenge at the viewed revision (resolved against
// the summary's directory in the repository, whatever its layout), a page elsewhere, or nothing.
function fileTarget(c: Challenge, name: string, missing = false): Extract<Target, { kind: 'file' }> {
  const api = services.api
  return { kind: 'file', name, url: api.fileUrl(c.id, name, c.commit), download: api.fileUrl(c.id, name, c.commit, true), media: mediaOf(name), missing }
}
function resolver(c: Challenge, summaryPath: string): (t: string) => Target | null {
  const all: ChallengeFile[] = [...(c.summary ? [{ name: 'summary.md', path: c.path, size: 0 }] : []), ...c.files, ...c.trials.flatMap(t => t.files)]
  return target => {
    if (/^https?:\/\//i.test(target)) return { kind: 'external', href: target }
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || /^[#/]/.test(target)) return null
    const cut = target.search(/[?#]/)
    const raw = cut < 0 ? target : target.slice(0, cut)
    if (!raw) return null
    let rel = raw
    try { rel = decodeURI(raw) } catch { /* as written */ }
    const repo = joinPath(dirOf(summaryPath), rel)
    if (repo === null) return null
    const f = all.find(x => x.path === repo)
    const name = f?.name ?? (repo.startsWith(`${c.dir}/`) ? repo.slice(c.dir.length + 1) : null)
    return name ? fileTarget(c, name, !f) : null
  }
}
const Files = ({ c, files, strip = '' }: { c: Challenge; files: ChallengeFile[]; strip?: string }) =>
  <ul className="ch-files">{files.map(f => <li key={f.name} className="ch-file" data-name={f.name}><FileView t={fileTarget(c, f.name)} label={`${f.name.slice(strip.length)}（${kb(f.size)}）`} /></li>)}</ul>

export function Challenges(host: ChallengeHost) {
  const api = services.api
  const { mode } = host
  const [said, setSaid] = useState<Said | null>(null)
  const to = useCallback((m: ChallengeMode, keep = false) => { if (!keep) setSaid(null); host.go(m) }, [host])
  const sayNode = said ? <p className={`ch-said tone-${said.tone}`} role="status">{said.text}
    {said.composer && host.toComposer ? <> <button type="button" className="ag-btn ag-btn-secondary ag-btn-small ch-to-composer" onClick={host.toComposer}>送信欄へ戻る</button></> : null}</p> : null
  const attach = (c: { id: string; commit: string; title: string }) => {
    host.attach?.({ id: c.id, commit: c.commit, title: c.title })
    setSaid({ tone: 'ok', text: `${c.id}（版 ${short(c.commit)}）を次の発言に添付しました。送信するまで何も起きません。`, composer: true })
  }
  const common = { host, to, say: setSaid, said: sayNode, attach }
  return <section className="challenges" aria-label="課題"><div className="ch-body">
    {mode.kind === 'list' ? <ListView {...common} />
      : mode.kind === 'detail' ? <DetailView key={`${mode.id}@${mode.at ?? ''}`} {...common} mode={mode} />
        : mode.kind === 'record' ? <Recorder key={mode.id} {...common} mode={mode} />
          : <Editor key={`${mode.key}@${mode.base?.commit ?? ''}`} {...common} mode={mode} />}
  </div></section>
}

interface Common { host: ChallengeHost; to: (m: ChallengeMode, keep?: boolean) => void; say: (s: Said | null) => void; said: ReactNode; attach: (c: { id: string; commit: string; title: string }) => void }

// ---- the list --------------------------------------------------------------------------------------
function ListView({ host, to, say, said, attach }: Common) {
  const api = services.api
  const [q, setQ] = useState<Query>(() => queries.get(host.scope) ?? { text: '', project: '', state: 'open' })
  const [l, setL] = useState<ChallengeListing | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reads = useRef(0)
  // Only the newest read is shown: an earlier one answering late never replaces it.
  const load = useCallback(async (query: Query) => {
    const n = ++reads.current
    try {
      const r = await api.challenges({ text: query.text || undefined, project: query.project || undefined, state: query.state, limit: 100 })
      if (n === reads.current) { setL(r); setError(null) }
    } catch (e) { if (n === reads.current) setError((e as Error).message) }
  }, [api])
  useEffect(() => {
    queries.set(host.scope, q)
    const t = window.setTimeout(() => void load(q), q.text ? 300 : 0)
    return () => clearTimeout(t)
  }, [q, load, host.scope])
  const ops = (l?.operations ?? []).filter(o => o.state !== 'published')
  const attached = new Set(host.attachedIds ?? [])
  const stateBtn = (value: string, label: string, count: number | null, extra = '') =>
    <button key={value} type="button" className={`ch-state-btn${extra}`} aria-pressed={q.state === value} data-state={value} onClick={() => setQ({ ...q, state: value })}>{label}{count !== null ? <span className="badge">{count}</span> : null}</button>
  return <div className="ch-list">
    <div className="ch-head"><h2>課題</h2><button type="button" className="ag-btn ag-btn-secondary ag-btn-small ch-new" onClick={() => to({ kind: 'edit', key: 'new', base: null })}>＋ 課題を記録</button></div>
    <p className="small">どのプロジェクトの課題も、ここで探して読めます。今すぐ直さなくてよい問題を残し、取り組んだことを記録し、あとで会話や議論に持ち込めます。</p>
    <div className="ch-filters">
      <input className="ch-search" type="search" placeholder="言葉で探す（タイトル・本文・ID・取り組みの要約）" aria-label="課題を探す" value={q.text} onChange={e => setQ({ ...q, text: e.target.value })} />
      <select className="ch-project" aria-label="プロジェクト" value={q.project} onChange={e => setQ({ ...q, project: e.target.value })}>
        <option value="">すべてのプロジェクト</option>
        {(l?.projects ?? []).map(p => <option key={p.project} value={p.project}>{p.project}（{p.count}）</option>)}
        {q.project && !(l?.projects ?? []).some(p => p.project === q.project) ? <option value={q.project}>{q.project}</option> : null}
      </select>
      <div className="ch-states" role="group" aria-label="状態">
        {(['open', 'resolved', 'withdrawn', 'custom', 'unspecified', 'all'] as const).map(s => stateBtn(s, KIND_JA[s], l && s !== 'all' ? l.counts[s] ?? 0 : null))}
        {(l?.custom ?? []).map(c => stateBtn(c.state, c.state, c.count, ' ch-custom'))}
      </div>
    </div>
    <div className="ch-rest">
      {l?.disabled ? <p className="notice">課題はこのWFEで設定されていません：{l.disabled}</p> : null}
      {error ? <p className="ag-fb ag-fb-stale" role="alert">課題を更新できていません：{error} <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" onClick={() => void load(q)}>再試行</button></p> : null}
      {l?.status.problem ? <p className="small tone-warn">リポジトリを読み直せていません（{l.status.problem}）。最後に読んだ内容を表示しています。</p> : null}
      {said}
      {ops.length ? <div className="ch-ops"><h3>まだ公開されていない保存</h3>{ops.map(o => <OpRow key={o.id} o={o} say={say} done={() => void load(q)} />)}</div> : null}
      {!l ? <p className="empty">読み込み中…</p>
        : l.challenges.length ? <ul className="ch-rows">{l.challenges.map(c => <li key={c.id} className="ch-row" data-id={c.id}>
          <button type="button" className="ch-open" onClick={() => to({ kind: 'detail', id: c.id })}>
            <span className="ch-title">{titleOf(c)}</span>
            <span className="ch-meta"><StateBadge s={c.state} /> {c.id}{c.projects.length ? ` · ${c.projects.join('、')}` : ''}{c.trials.length ? ` · 取り組み ${c.trials.length}` : ''} · {c.updated.by}・{agoJa(c.updated.at)}</span>
            {(c.matches ?? []).map(x => <span key={x.trial} className="ch-match" data-trial={x.trial}>取り組み {x.trial} に一致{x.excerpt ? `：${x.excerpt}` : ''}</span>)}
          </button>
          {host.attach ? <button type="button" className="ag-btn ag-btn-secondary ag-btn-small ch-attach" disabled={attached.has(c.id)} title="次に送る発言に添付します（送るまで何も起きません）" onClick={() => attach(c)}>{attached.has(c.id) ? '添付済み' : '添付'}</button> : null}
        </li>)}</ul>
          : <p className="empty">{q.text || q.project ? '条件に合う課題はありません。' : q.state === 'open' ? '未解決の課題はまだありません。' : '該当する課題はありません。'}</p>}
    </div>
  </div>
}

function OpRow({ o, say, done }: { o: ChallengeOperation; say: (s: Said | null) => void; done: () => void }) {
  const api = services.api
  const [busy, setBusy] = useState(false)
  const act = async (f: () => Promise<ChallengeOperation>) => {
    setBusy(true)
    try { const r = await f(); say({ tone: r.state === 'published' ? 'ok' : 'bad', text: `${r.challenge}：${OP_JA[r.state] ?? r.state}${r.state === 'published' && r.commit ? `（版 ${short(r.commit)}）` : r.error ? `（${r.error}）` : ''}` }) }
    catch (e) { say({ tone: 'bad', text: (e as Error).message }) }
    setBusy(false)
    done()
  }
  const what = o.kind === 'create' ? `新規 ${o.challenge}「${o.fields.title ?? ''}」` : o.trial ? `${o.challenge} の取り組み ${o.trial}` : `編集 ${o.challenge}${o.fields.title ? `「${o.fields.title}」` : ''}`
  return <div className="ch-op" data-op={o.id} data-state={o.state}>
    <span>{what}（{o.actor}）：<strong>{OP_JA[o.state] ?? o.state}</strong>{o.error ? ` — ${o.error}` : ''}</span>
    {o.state === 'unsynced' || o.state === 'pending' ? <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" disabled={busy} aria-busy={busy} onClick={() => void act(() => api.retryChallengeOp(o.id))}>{busy ? '記録しています…' : '再試行'}</button> : null}
    <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" disabled={busy} onClick={() => void act(() => api.discardChallengeOp(o.id, 'discarded from aghangout'))}>破棄</button>
  </div>
}

// ---- one challenge, one trial -------------------------------------------------------------------------
function useRead(id: string, at?: string) {
  const api = services.api
  const [r, setR] = useState<ChallengeRead | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    try { const x = await api.challenge(id, at); setR(x); setError(x ? null : `${id} はありません`) } catch (e) { setError((e as Error).message); setR(null) }
  }, [api, id, at])
  useEffect(() => { void load() }, [load])
  return { r, error, load }
}

function SourceLink({ host, source }: { host: ChallengeHost; source: string }) {
  const m = /^conversation ([a-z0-9][a-z0-9-]*)#(\d+)$/.exec(source)
  return m ? <>{host.source(m[1]!, Number(m[2]))}</> : <span>{source}</span>
}

function PinnedNote({ r, c, trial, to }: { r: ChallengeRead; c: Challenge; trial?: string; to: Common['to'] }) {
  if (!r.pinned) return null
  const moved = r.latest && r.latest.commit !== c.commit
  const newer = (r.latest?.trials ?? []).filter(t => !c.trials.some(x => x.name === t.name)).map(t => t.name)
  const latest = () => to({ kind: 'detail', id: c.id, ...(trial && (r.latest?.trials ?? []).some(t => t.name === trial) ? { trial } : {}) })
  return <p className="ch-pinned" role="note">これは版 {short(c.commit)} の内容です（発言に添付された時点など）。ファイルも取り組みもこの版のものです。
    {moved ? <span> 最新版 {short(r.latest!.commit)} があります{newer.length ? `（この版にない取り組み：${newer.join('、')}）` : ''}。 <button type="button" className="ag-btn ag-btn-secondary ag-btn-small ch-latest" onClick={latest}>最新版を見る</button></span> : ' これが最新版です。'}</p>
}

function HistoryBox({ c, trial, host, to, say }: { c: Challenge; trial?: string; host: ChallengeHost; to: Common['to']; say: Common['say'] }) {
  const [h, setH] = useState<ChallengeRevision[] | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open || h) return
    void services.api.challengeHistory(c.id, trial).then(setH).catch(e => say({ tone: 'bad', text: (e as Error).message }))
  }, [open, h, c.id, trial, say])
  return <details className="ch-history" open={open} onToggle={e => setOpen((e.target as HTMLDetailsElement).open)}>
    <summary>{trial ? 'この取り組みの履歴' : '履歴'}</summary>
    {h ? <ol className="small">{h.map(x => <li key={x.commit}>
      <button type="button" className="cite" title="この版を開く" onClick={() => to({ kind: 'detail', id: c.id, at: x.commit, ...(trial ? { trial } : {}) })}>{short(x.commit)}</button>
      {` ${agoJa(x.at)}・${x.actor}${x.onBehalfOf ? `（${x.onBehalfOf}のため）` : ''}：${x.subject}`}{x.run ? ` · run ${x.run}` : ''}
      {x.source ? <span> · <SourceLink host={host} source={x.source} /></span> : null}
    </li>)}</ol> : <p className="small">{open ? '読み込み中…' : '開くと読み込みます。'}</p>}
  </details>
}

function DetailView({ host, to, say, said, attach, mode }: Common & { mode: Extract<ChallengeMode, { kind: 'detail' }> }) {
  const api = services.api
  const { r, error, load } = useRead(mode.id, mode.at)
  const [sources, setSources] = useState<string[]>([])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { void api.challengeHistory(mode.id).then(h => setSources(h.filter(x => x.source).map(x => x.source!))).catch(() => setSources([])) }, [api, mode.id])
  const back = <button type="button" className="ch-back" onClick={() => mode.trial ? to({ kind: 'detail', id: mode.id, ...(mode.at ? { at: mode.at } : {}) }) : to({ kind: 'list' })}>{mode.trial ? '‹ 課題に戻る' : '‹ 課題一覧'}</button>
  if (!r || !r.challenge) {
    return <div className="ch-detail">{back}{error ? <p className="ag-fb ag-fb-stale" role="alert">{error} <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" onClick={() => void load()}>再試行</button></p>
      : r === undefined ? <p className="empty">読み込み中…</p>
        : <div><p className="notice">{mode.id} はまだ公開されていません。</p>{(r?.operations ?? []).map(o => <OpRow key={o.id} o={o} say={say} done={() => void load()} />)}</div>}</div>
  }
  const c = r.challenge
  if (mode.trial) return <TrialView host={host} to={to} say={say} said={said} r={r} c={c} mode={mode} />
  const moved = r.pinned && r.latest && r.latest.commit !== c.commit
  const current = !r.pinned || !moved
  const attached = new Set(host.attachedIds ?? [])
  const setState = async (state: string) => {
    if (!r.latest) return
    setBusy(true)
    try {
      const w = await api.editChallenge(c.id, { request: newToken(), base: r.latest.commit, state, ...(note.trim() ? { note: note.trim() } : {}) })
      say(publication(w)); setNote('')
      if (mode.at) to({ kind: 'detail', id: c.id }, true); else await load()
    } catch (e) { say({ tone: 'bad', text: failure(e) }) }
    setBusy(false)
  }
  return <div className="ch-detail" data-id={c.id} data-commit={c.commit} data-layout={c.layout}>
    {back}
    <h2 className="ch-detail-title">{titleOf(c)}</h2>
    <p className="ch-meta"><StateBadge s={c.state} /> {c.id} · {c.projects.join('、') || 'プロジェクト指定なし'}</p>
    <PinnedNote r={r} c={c} to={to} />
    <p className="small">記録：{c.created.by}・{agoJa(c.created.at)} ／ 最終更新：{c.updated.by}・{agoJa(c.updated.at)} ／ 版 {short(c.commit)}</p>
    {sources.length ? <p className="small">出どころ：{sources.map((s, i) => <span key={i}>{i ? '、' : ''}<SourceLink host={host} source={s} /></span>)}</p> : null}
    {c.problem ? <p className="small tone-warn">ファイルについての注意：{c.problem}</p> : null}
    {said}
    <div className="ch-actions">
      {host.attach ? <button type="button" className="ag-btn ag-btn-primary ag-btn-small ch-attach-this" disabled={attached.has(c.id)} onClick={() => attach(c)}>{attached.has(c.id) ? '添付済み' : `この版（${short(c.commit)}）を発言に添付`}</button> : null}
      {host.discuss ? <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" onClick={() => host.discuss!(c)}>この課題で議論を始める</button> : null}
      {current ? <button type="button" className="ag-btn ag-btn-secondary ag-btn-small ch-record" onClick={() => to({ kind: 'record', id: c.id })}>＋ 取り組みを記録</button> : null}
      {current ? <button type="button" className="ag-btn ag-btn-secondary ag-btn-small ch-edit" onClick={() => to({ kind: 'edit', key: c.id, base: c })}>{c.summary ? '編集' : '要約を書く'}</button> : null}
    </div>
    <section className="ch-summary"><h3>概要</h3>
      {c.summary ? <div className="ch-text">{c.body ? <Markdown text={c.body} resolve={resolver(c, c.path)} /> : '（本文なし）'}</div>
        : <p className="small">この課題には要約（summary.md）がありません。ファイルと取り組みをそのまま示します。</p>}
    </section>
    {c.files.length ? <section className="ch-material"><h3>資料（{c.files.length}）</h3><Files c={c} files={c.files} /></section> : null}
    <section className="ch-trials"><h3>取り組み（{c.trials.length}）</h3>
      <p className="small">アイディア・うまくいかなかった試み・途中まで・もっと良い方法など、何でも残せます。記録しても課題の状態は変わりません。</p>
      {c.trials.length ? <ul className="ch-trial-rows">{c.trials.map(t => <li key={t.name} className="ch-trial-row" data-trial={t.name}>
        <button type="button" className="ch-trial-open" onClick={() => to({ kind: 'detail', id: c.id, ...(mode.at ? { at: mode.at } : {}), trial: t.name })}>
          <span className="ch-title">{t.name}</span>
          <span className="ch-meta">{t.summary ? (t.summary.title ?? '要約あり') : '要約なし'} · {t.files.length} ファイル · {t.updated.by}・{agoJa(t.updated.at)}</span>
        </button></li>)}</ul> : <p className="empty">まだ取り組みはありません。</p>}
    </section>
    {current ? <div className="ch-statebox">
      <span className="small">管理上の状態：</span><StateBadge s={c.state} />
      <input className="ch-note" type="text" placeholder="理由やいきさつ（任意・記録に残ります）" aria-label="状態を変える理由" maxLength={300} value={note} onChange={e => setNote(e.target.value)} />
      {(c.state === 'open' ? [['resolved', '解決済みにする'], ['withdrawn', '取り下げる']] : c.state === 'resolved' || c.state === 'withdrawn' ? [['open', '未解決に戻す']] : [['open', '未解決にする'], ['resolved', '解決済みにする']])
        .map(([s, label]) => <button key={s} type="button" className="ag-btn ag-btn-secondary ag-btn-small" disabled={busy} aria-busy={busy} onClick={() => void setState(s!)}>{busy ? '記録しています…' : label}</button>)}
    </div> : null}
    <HistoryBox c={c} host={host} to={to} say={say} />
    {r.operations.filter(o => ['pending', 'unsynced', 'conflict', 'refused'].includes(o.state)).map(o => <OpRow key={o.id} o={o} say={say} done={() => void load()} />)}
  </div>
}

function TrialView({ host, to, say, said, r, c, mode }: Omit<Common, 'attach'> & { r: ChallengeRead; c: Challenge; mode: Extract<ChallengeMode, { kind: 'detail' }> }) {
  const back = <button type="button" className="ch-back" onClick={() => to({ kind: 'detail', id: mode.id, ...(mode.at ? { at: mode.at } : {}) })}>‹ {c.id}「{titleOf(c)}」に戻る</button>
  const t: Trial | undefined = c.trials.find(x => x.name === mode.trial)
  const moved = r.pinned && r.latest && r.latest.commit !== c.commit
  if (!t) return <div className="ch-detail ch-trial">{back}<PinnedNote r={r} c={c} trial={mode.trial} to={to} /><p className="notice">この版（{short(c.commit)}）には取り組み {mode.trial} はありません。</p></div>
  return <div className="ch-detail ch-trial" data-id={c.id} data-trial={t.name} data-commit={c.commit}>
    {back}
    <h2 className="ch-detail-title">取り組み {t.name}</h2>
    <p className="ch-meta">{c.id} の取り組み · {t.files.length} ファイル</p>
    <PinnedNote r={r} c={c} trial={t.name} to={to} />
    <p className="small">最初：{t.created.by}・{agoJa(t.created.at)} ／ 最終更新：{t.updated.by}・{agoJa(t.updated.at)} ／ 版 {short(t.commit)}</p>
    {t.summary?.problem ? <p className="small tone-warn">要約についての注意：{t.summary.problem}</p> : null}
    {said}
    {!r.pinned || !moved ? <div className="ch-actions"><button type="button" className="ag-btn ag-btn-secondary ag-btn-small ch-record" onClick={() => to({ kind: 'record', id: c.id, trial: t.name })}>この取り組みに追記</button></div> : null}
    {t.summary ? <section className="ch-summary"><h3>要約</h3><div className="ch-text"><Markdown text={t.summary.body} resolve={resolver(c, t.summary.path)} /></div></section>
      : <p className="small ch-nosummary">この取り組みには要約（summary.md）がありません。ファイルを見てください。</p>}
    <section className="ch-material"><h3>ファイル（{t.files.length}）</h3><Files c={c} files={t.files} strip={`${t.dir}/`} /></section>
    <HistoryBox c={c} trial={t.name} host={host} to={to} say={say} />
  </div>
}

// ---- recording a trial -------------------------------------------------------------------------------
function Recorder({ host, to, say, said, mode }: Common & { mode: Extract<ChallengeMode, { kind: 'record' }> }) {
  const api = services.api
  // Recording works on the latest revision, whatever was on screen.
  const { r, error, load } = useRead(mode.id)
  const c = r?.challenge && !r.pinned ? r.challenge : null
  const pickKey = `${host.scope}:${mode.id}`
  const [pick, setPick] = useState(() => picks.get(pickKey) ?? { chosen: [], clashes: [], skipped: [] })
  const setPicked = (p: typeof pick) => { picks.set(pickKey, p); setPick(p) }
  const [restored] = useState(() => !!local.trialDraft(mode.id))
  const [draft, setDraftState] = useState<local.TrialDraft>(() => {
    let d = local.trialDraft(mode.id)
    if (mode.trial && (!d || (!d.summary.trim() && d.name !== mode.trial))) d = { challenge: mode.id, request: newToken(), name: mode.trial, summary: d?.summary ?? '', saved: new Date().toISOString() }
    d ??= { challenge: mode.id, request: newToken(), name: `try-${new Date().toISOString().slice(0, 10)}`, summary: '', saved: new Date().toISOString() }
    local.setTrialDraft(d)
    return d
  })
  const setDraft = (d: local.TrialDraft) => { const x = { ...d, saved: new Date().toISOString() }; local.setTrialDraft(x); setDraftState(x) }
  const [busy, setBusy] = useState(false)
  const [over, setOver] = useState(false)
  const back = <button type="button" className="ch-back" onClick={() => to({ kind: 'detail', id: mode.id, ...(mode.trial ? { trial: mode.trial } : {}) })}>‹ {mode.id} に戻る（下書きは残ります）</button>
  if (!c) return <div className="ch-recorder">{back}{error ? <p className="notice">{error}</p> : <p className="empty">読み込み中…</p>}</div>

  const same = (a: File, b: File) => a.size === b.size && a.lastModified === b.lastModified
  const add = (items: Chosen[], folder?: string) => {
    const p = { chosen: [...pick.chosen], clashes: [...pick.clashes], skipped: [...pick.skipped] }
    for (const x of items) {
      if (x.name.split('/').some(seg => JUNK.has(seg))) continue
      const why = badPath(x.name)
      if (why) { if (!p.skipped.some(y => y.startsWith(`${x.name}（`))) p.skipped.push(`${x.name}（${why}）`); continue }
      const was = p.chosen.find(y => y.name === x.name)
      if (!was) p.chosen.push(x)
      else if (!same(was.file, x.file) && !p.clashes.some(y => y.name === x.name && same(y.file, x.file))) p.clashes.push(x)
    }
    setPicked(p)
    // A folder chosen for a trial still named by default names it.
    if (folder && /^try-\d{4}-\d{2}-\d{2}$/.test(draft.name.trim()) && !badPath(folder) && !folder.includes('/')) setDraft({ ...draft, name: folder })
  }
  const exists = c.trials.some(t => t.name === draft.name.trim())
  const bad = (text: string) => say({ tone: 'bad', text })
  const publish = async () => {
    const name = draft.name.trim()
    if (!name || name.includes('/') || name === '.' || name === '..' || /[\u0000-\u001f"\\]/.test(name)) return bad('取り組みの名前は、フォルダ名ひとつ（/ を含まない）で書いてください。')
    if (pick.clashes.length) return bad(`同じパスに別のファイルが選ばれています（${pick.clashes.map(x => x.name).join('、')}）：どちらを記録するか選んでください。`)
    if (!draft.summary.trim() && !pick.chosen.length) return bad('要約かファイルのどちらかを入れてください。')
    if (pick.chosen.some(x => x.name === 'summary.md') && draft.summary.trim()) return bad('summary.md というファイルと要約の両方があります：どちらか一方にしてください。')
    const big = pick.chosen.find(x => x.file.size > LIMITS.file)
    if (big) return bad(`${big.name} は ${kb(big.file.size)} で、1ファイル ${kb(LIMITS.file)} を超えます。大きなファイルは保存先へのリンクを要約に書いてください。`)
    const total = pick.chosen.reduce((n, x) => n + x.file.size, 0)
    if (total > LIMITS.write) return bad(`合計 ${kb(total)} で、1回 ${kb(LIMITS.write)} を超えます。何回かに分けて記録してください。`)
    setBusy(true)
    say({ tone: 'note', text: '記録しています…' })
    const conflict = async () => {
      // The trial changed first where this one writes: the draft stays, and saving again (a new request on
      // the newer revision) is the person's choice.
      setDraft({ ...draft, request: newToken() })
      await load()
      say({ tone: 'bad', text: '記録しませんでした：同じ取り組みの同じファイルに先に別の保存がありました。下書きは残っています。最新の内容を読み直しました（取り組みのページで確かめられます）。もう一度「記録する」を押すと、最新版の上に記録します。' })
    }
    try {
      // Adding to a trial names the revision the person was shown: a file someone changed since then is a
      // conflict, never silently replaced. A trial that did not exist then is sent without a base.
      const files = [
        ...(draft.summary.trim() ? [{ name: 'summary.md', base64: toBase64(new TextEncoder().encode(`${draft.summary.replace(/\s+$/, '')}\n`)) }] : []),
        ...await Promise.all(pick.chosen.map(async x => ({ name: x.name, base64: toBase64(new Uint8Array(await x.file.arrayBuffer())) }))),
      ]
      const w = await api.editChallenge(c.id, { request: draft.request, trial: name, files, ...(exists ? { base: c.commit } : {}) })
      say(publication(w))
      if (w.publication.state === 'published') {
        local.setTrialDraft(null, c.id); picks.delete(pickKey)
        to({ kind: 'detail', id: c.id, trial: name }, true)
        return
      }
      if (w.publication.state === 'conflict') await conflict()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'conflict') await conflict()
      else say({ tone: 'bad', text: failure(e) })
    }
    setBusy(false)
  }
  return <div className="ch-recorder" data-id={c.id}>
    {back}
    <h2>取り組みを記録</h2>
    <p className="small">{c.id}「{titleOf(c)}」に、試したこと・考えたこと・作ったものを残します。成功でも失敗でもアイディアだけでも構いません。記録しても課題の状態（<StateBadge s={c.state} />）は変わりません。</p>
    {restored ? <p className="small">前回の下書きを復元しました（{agoJa(draft.saved)}）。{pick.chosen.length ? '' : 'ファイルは残らないので、選び直してください。'}</p> : null}
    {said}
    <label className="ch-field"><span>取り組みの名前（wedo/ の下のフォルダ名）</span>
      <input className="ch-t-name" type="text" value={draft.name} maxLength={120} aria-label="取り組みの名前" placeholder="例: speech-stretch、sam-mask-idea" onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
    <p className="small ch-t-exists">{exists ? 'この名前の取り組みは既にあります：ファイルを追加します（同じ名前のファイルと要約は置き換えます）。' : '新しい取り組みとして記録します。'}</p>
    <label className="ch-field ch-field-body"><span>要約（summary.md・任意）</span>
      <textarea className="ch-t-summary" rows={10} aria-label="要約（summary.md・任意）" value={draft.summary} onChange={e => setDraft({ ...draft, summary: e.target.value })}
        placeholder="自由に（Markdown・任意）。たとえば：何を試したか／わかったこと／ファイル（![](out.png)、[音声](take.wav)、課題の資料は ../../voice.wav）／残る疑問。書かずにファイルだけでも構いません。" /></label>
    <div className="ch-field"><span>ファイル（任意）</span>
      <div className="ch-t-pick">
        <label className="ag-btn ag-btn-secondary ag-btn-small">ファイルを選ぶ<input className="ch-t-input visually-hidden" type="file" multiple aria-label="ファイルを選ぶ" onChange={e => { add([...e.target.files ?? []].map(f => ({ name: f.name, file: f }))); e.target.value = '' }} /></label>
        <label className="ag-btn ag-btn-secondary ag-btn-small">フォルダを選ぶ<input className="ch-t-folder visually-hidden" type="file" aria-label="フォルダを選ぶ" ref={el => el?.setAttribute('webkitdirectory', '')} onChange={e => { const fs = [...e.target.files ?? []]; add(fromFolder(fs), fs[0]?.webkitRelativePath.split('/')[0]); e.target.value = '' }} /></label>
      </div>
      <div className={`ch-t-drop${over ? ' over' : ''}`} tabIndex={-1} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); const top = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry()).filter(Boolean); void fromDrop(e.dataTransfer).then(items => add(items, top.length === 1 && top[0]!.isDirectory ? top[0]!.name : undefined)) }}>
        ここにファイルやフォルダをドロップ（フォルダは中の構造のまま記録します）</div>
      <ul className="ch-t-files">
        {pick.clashes.map(x => {
          const was = pick.chosen.find(y => y.name === x.name)!
          return <li key={`clash:${x.name}`} className="ch-t-clash" data-name={x.name}>
            <span>{x.name} は既に選ばれています（別のファイル：今 {kb(was.file.size)}、新しく {kb(x.file.size)}）。どちらを記録しますか？</span>
            <button type="button" className="ag-btn ag-btn-secondary ag-btn-small ch-t-take" onClick={() => setPicked({ ...pick, chosen: pick.chosen.map(y => y === was ? { ...y, file: x.file } : y), clashes: pick.clashes.filter(y => y !== x) })}>新しい方</button>
            <button type="button" className="ag-btn ag-btn-secondary ag-btn-small ch-t-keep" onClick={() => setPicked({ ...pick, clashes: pick.clashes.filter(y => y !== x) })}>今の方</button>
          </li>
        })}
        {[...pick.chosen].sort((a, b) => a.name.localeCompare(b.name)).map(x => <li key={x.name} data-name={x.name}><code>{x.name}</code>（{kb(x.file.size)}）
          <button type="button" className="x" aria-label={`${x.name} を外す`} onClick={() => setPicked({ ...pick, chosen: pick.chosen.filter(y => y !== x), clashes: pick.clashes.filter(y => y.name !== x.name) })}>✕</button></li>)}
        {pick.skipped.length ? <li className="small ch-t-skipped">記録しないもの：{pick.skipped.join('、')}</li> : null}
      </ul>
      <p className="small">フォルダは中のフォルダ構造のまま、取り組みのフォルダに入ります（.git やシステムのファイルは除きます）。選んだファイルは送るまでこのタブにだけあります（再読み込みすると選び直しです）。1ファイル {kb(LIMITS.file)}、1回 {kb(LIMITS.write)} まで。もっと大きいものは保存先へのリンクを要約に書いてください。</p>
    </div>
    <p className="small">記録者・日時・版は自動で残ります。</p>
    <div className="ch-actions">
      <button type="button" className="ag-btn ag-btn-primary ag-btn-small ch-save" disabled={busy} aria-busy={busy} onClick={() => void publish()}>{busy ? '記録しています…' : '記録する'}</button>
      <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" onClick={() => { local.setTrialDraft(null, c.id); picks.delete(pickKey); to({ kind: 'detail', id: c.id }) }}>下書きを捨てる</button>
    </div>
  </div>
}

// ---- the editor ------------------------------------------------------------------------------------
function draftFrom(host: ChallengeHost, from?: FromMessage): local.ChallengeDraft {
  const firstLine = from ? from.text.trim().split('\n')[0]!.slice(0, 80) : ''
  const quote = from ? `${from.text.trim().split('\n').map(l => `> ${l}`).join('\n')}\n\n— ${from.author}, ${from.at.slice(0, 10)}（会話 ${from.conversation} の #${from.message}）\n\n` : ''
  return { key: 'new', request: newToken(), base: null, title: firstLine, body: quote, projects: from?.projects ?? host.projects ?? [], state: 'open', source: from ? { conversation: from.conversation, message: from.message } : null, saved: new Date().toISOString() }
}

function Editor({ host, to, say, said, mode }: Common & { mode: Extract<ChallengeMode, { kind: 'edit' }> }) {
  const api = services.api
  const base = mode.base
  const init = useMemo(() => {
    let d = local.challengeDraft(mode.key)
    // A new record from a message replaces an unsaved new draft only when that draft came from nowhere or from the same message.
    if (mode.key === 'new' && mode.from && (!d || !d.source || (d.source.conversation === mode.from.conversation && d.source.message === mode.from.message))) d = null
    const restored = !!d
    d ??= base ? { key: base.id, request: newToken(), base: base.commit, title: base.summary ? base.title : '', body: base.body, projects: base.projects, state: base.state, source: null, saved: new Date().toISOString() } : draftFrom(host, mode.from)
    local.setChallengeDraft(d)
    // A draft written on an older revision than the one now current is a conflict to settle, never silently replaced.
    return { d, restored, conflict: d && base && d.base !== base.commit ? base : null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [draft, setDraftState] = useState(init.d)
  const [conflict, setConflict] = useState<Challenge | null>(init.conflict)
  const [busy, setBusy] = useState(false)
  const [projectsText, setProjectsText] = useState(init.d.projects.join(', '))
  const setDraft = (d: local.ChallengeDraft) => { const x = { ...d, saved: new Date().toISOString() }; local.setChallengeDraft(x); setDraftState(x) }
  const offered = [...new Set([...(draft.state === null || base?.state === null ? [''] : []), 'open', 'resolved', 'withdrawn', ...[draft.state, base?.state].filter((s): s is string => !!s && !(s in { open: 1, resolved: 1, withdrawn: 1 }))])]

  const save = async (d: local.ChallengeDraft, on: Challenge | null) => {
    if (!d.title.trim()) { say({ tone: 'bad', text: 'タイトルを書いてください。' }); return }
    // An edit sends only what changed: WFE then leaves everything else of the summary as written.
    const changed = on ? {
      ...(d.title.trim() !== (on.summary ? on.title : '') ? { title: d.title.trim() } : {}),
      ...(d.body.replace(/\s+$/, '') !== on.body ? { body: d.body } : {}),
      ...(JSON.stringify(d.projects) !== JSON.stringify(on.projects) ? { projects: d.projects } : {}),
      ...(d.state !== null && d.state !== on.state ? { state: d.state } : {}),
    } : null
    if (changed && !Object.keys(changed).length) { say({ tone: 'note', text: '変更はありません。' }); return }
    setBusy(true)
    say({ tone: 'note', text: '記録しています…' })
    try {
      const w: ChallengeWrite = on
        ? await api.editChallenge(on.id, { ...changed, request: d.request, base: d.base ?? on.commit })
        : await api.createChallenge({ title: d.title.trim(), body: d.body, projects: d.projects, state: d.state ?? 'open', request: d.request, ...(d.source ? { source: d.source } : {}) })
      say(publication(w))
      if (w.publication.state === 'published') { local.setChallengeDraft(null, mode.key); to({ kind: 'detail', id: w.operation.challenge }, true); return }
      // Accepted but not durable yet, or conflicting: the draft stays.
      if (w.publication.state === 'conflict') setConflict((await api.challenge(w.operation.challenge).catch(() => null))?.challenge ?? null)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'conflict') {
        setConflict(on ? (await api.challenge(on.id).catch(() => null))?.challenge ?? null : null)
        say({ tone: 'bad', text: '保存しませんでした：先に別の保存がありました。下書きは残っています。' })
      } else say({ tone: 'bad', text: failure(e) })
    }
    setBusy(false)
  }
  const cancel = () => { local.setChallengeDraft(null, mode.key); if (base) to({ kind: 'detail', id: base.id }); else to({ kind: 'list' }) }
  return <div className="ch-editor">
    <button type="button" className="ch-back" onClick={() => base ? to({ kind: 'detail', id: base.id }) : to({ kind: 'list' })}>{base ? `‹ ${base.id} に戻る（下書きは残ります）` : '‹ 課題一覧（下書きは残ります）'}</button>
    <h2>{base ? `${base.id} を編集` : '課題を記録'}</h2>
    {base ? <p className="small">変えた項目だけが保存されます。手で書かれた他の項目や本文はそのまま残ります。版 {short(draft.base)} の上で編集しています。</p> : null}
    {draft.source ? <p className="small">出どころ：<SourceLink host={host} source={`conversation ${draft.source.conversation}#${draft.source.message}`} />（保存すると記録に残ります）</p> : null}
    {init.restored && !conflict ? <p className="small">前回の下書きを復元しました（{agoJa(draft.saved)}）。</p> : null}
    {said}
    {conflict ? <div className="ch-conflict" role="alert">
      <p>この課題は先に別の保存がありました（版 {short(conflict.commit)}、{conflict.updated.by}・{agoJa(conflict.updated.at)}）。あなたの下書き（版 {short(draft.base)} の上）はそのまま残っています。</p>
      <details><summary>最新の内容を見る</summary><p className="ch-meta">{conflict.title}（{stateText(conflict.state)} · {conflict.projects.join('、')}）</p><div className="ch-text"><Markdown text={conflict.body} resolve={resolver(conflict, conflict.path)} /></div></details>
      <button type="button" className="ag-btn ag-btn-primary ag-btn-small ch-redo" disabled={busy} onClick={() => { const d = { ...draft, base: conflict.commit, request: newToken() }; setDraft(d); setConflict(null); void save(d, conflict) }}>この下書きを最新版の上に保存する</button>
      <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" onClick={() => { local.setChallengeDraft(null, mode.key); to({ kind: 'edit', key: conflict.id, base: conflict }) }}>下書きを捨てて最新版から編集</button>
    </div> : null}
    <label className="ch-field"><span>タイトル</span><input className="ch-f-title" type="text" value={draft.title} maxLength={200} placeholder="短いタイトル（一行）" aria-label="タイトル" onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
    <label className="ch-field"><span>プロジェクト</span><input className="ch-f-projects" type="text" value={projectsText} placeholder="関係するプロジェクト（カンマ区切り。例: gimmickimg, forge）" aria-label="プロジェクト"
      onChange={e => { setProjectsText(e.target.value); setDraft({ ...draft, projects: e.target.value.split(/[,、\s]+/).map(x => x.trim()).filter(Boolean) }) }} /></label>
    <label className="ch-field"><span>状態</span><select className="ch-f-state" aria-label="状態" value={draft.state ?? ''} onChange={e => setDraft({ ...draft, state: e.target.value || null })}>
      {offered.map(s => <option key={s} value={s}>{s ? stateText(s) : '未指定（このまま）'}</option>)}</select></label>
    <label className="ch-field ch-field-body"><span>本文</span><textarea className="ch-f-body" rows={12} aria-label="本文" value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })}
      placeholder="自由に書いてください（Markdown）。問題、望む結果、経緯、出どころ、解決案…元の会話がなくなっても分かるように。試したことは「取り組み」として記録できます。" /></label>
    <p className="small">記録者・日時・版は自動で残ります。決まった書式はありません。</p>
    <div className="ch-actions">
      <button type="button" className="ag-btn ag-btn-primary ag-btn-small ch-save" disabled={busy || !!conflict} aria-busy={busy} onClick={() => void save(draft, base)}>{busy ? '記録しています…' : base ? '保存' : '記録する'}</button>
      <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" onClick={cancel}>下書きを捨てる</button>
    </div>
  </div>
}
