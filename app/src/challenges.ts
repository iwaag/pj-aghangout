// Challenges (WFE docs/challenges.md, challenge p1, p3): durable shared
// problems found during work, any project's, kept in one Git repository by
// WFE — one directory each, with its source material and the work done on it
// (trials, wedo/<trial>/). This is the one component the chat room, the
// meeting room and the lobby's page all use:
//
// - a list across projects with text, project and state filters (the
//   standard states, custom ones as written, and unspecified, each findable);
// - a challenge's view: its summary rendered (relative links and images
//   resolved against the summary's directory at the viewed revision), its
//   source files, its trials (取り組み), history and where it came from — at
//   the current revision or at the one a message carried, never mixed;
// - a trial's view: its summary when it has one, else its files, both at the
//   viewed revision; nothing is read from a trial as an outcome;
// - a small flow to record a trial (name, optional summary, files) and a
//   simple editor of the summary's fields (only what changed is sent);
// - attaching a challenge to the composer, and starting a discussion with it.
//
// WFE is the authority: a save answers with its publication, and only
// "published" means it is in the repository. Drafts are kept in this browser
// until then (local.ts): a failed save is retried with the same request, a
// conflicting one is redone on the newer revision, and nothing typed is lost.
// Opening, listing, reading and attaching start nothing anywhere; recording a
// trial changes no state.

import { ApiError, LIMITS, newToken, type Api, type Challenge, type ChallengeFile, type ChallengeListing, type ChallengeOperation, type ChallengeRead, type ChallengeRevision, type ChallengeWrite, type ChallengeAttachment, type DraftAttachment, type StateKind, type Trial } from './api.ts'
import { clear, h } from './dom.ts'
import * as local from './local.ts'
import { dirOf, fileView, joinPath, mediaOf, renderMarkdown, type Target } from './markdown.ts'
import { agoJa } from './reading.ts'

export const STATE_JA: Record<string, string> = { open: '未解決', resolved: '解決済み', withdrawn: '取り下げ' }
const KIND_JA: Record<StateKind | 'all', string> = { open: '未解決', resolved: '解決済み', withdrawn: '取り下げ', custom: '独自', unspecified: '未指定', all: 'すべて' }
const OP_JA: Record<string, string> = { pending: '公開待ち', unsynced: '未同期', conflict: '競合', refused: '書き込めません', discarded: '破棄', published: '公開済み' }
const short = (c: string | null | undefined) => c ? c.slice(0, 7) : '—'
const kb = (n: number) => n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
// A state as it is: the standard ones in words, any other as written, none as unspecified.
export const stateText = (s: string | null) => s === null ? '未指定' : STATE_JA[s] ?? `${s}（独自）`
const kindOf = (s: string | null): StateKind => s === null ? 'unspecified' : s in STATE_JA ? s as StateKind : 'custom'
export const stateBadge = (s: string | null) => h(`span.ch-badge.s-${kindOf(s)}` as 'span', { title: s === null ? '状態は記録されていません' : undefined }, stateText(s))

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

// ---- files for a trial ----------------------------------------------------------------
//
// A file keeps its place in what was chosen: a folder (picked or dropped)
// brings its tree, with paths relative to it — its contents land in the
// trial's directory as they are in the folder, as `wfe challenge publish
// <dir>` puts them. A single file is its name. Nothing is renamed.
export interface Chosen { name: string; file: File }
// What WFE accepts as a path inside a trial (docs/challenges.md): relative,
// no empty, ".", ".." or ".git" segment, no control characters, quotes or
// backslashes.
export function badPath(name: string): string | null {
  if (!name || name.length > 1024) return 'パスが空か長すぎます'
  if (/[\u0000-\u001f\u007f"\\]/.test(name)) return '制御文字・引用符・バックスラッシュは使えません'
  for (const seg of name.split('/')) {
    if (!seg || seg === '.' || seg === '..') return '空・「.」・「..」のフォルダ名は使えません'
    if (seg.toLowerCase() === '.git') return '.git は記録しません'
  }
  return null
}
// Files a system leaves behind, never part of the work.
const JUNK = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini'])
// A picked folder: each file's path below the folder itself.
export const fromFolder = (files: File[]): Chosen[] => files.map(f => ({ name: (f.webkitRelativePath || f.name).split('/').slice(1).join('/') || f.name, file: f }))
// A drop: files by name, folders by their tree (below the folder itself).
async function fromDrop(dt: DataTransfer): Promise<Chosen[]> {
  const out: Chosen[] = []
  const file = (e: FileSystemFileEntry) => new Promise<File>((ok, ko) => e.file(ok, ko))
  const children = async (d: FileSystemDirectoryEntry) => {
    const r = d.createReader(), all: FileSystemEntry[] = []
    for (;;) { const batch = await new Promise<FileSystemEntry[]>((ok, ko) => r.readEntries(ok, ko)); if (!batch.length) return all; all.push(...batch) }
  }
  const walk = async (e: FileSystemEntry, rel: string): Promise<void> => {
    if (e.isFile) out.push({ name: rel, file: await file(e as FileSystemFileEntry) })
    else if (e.isDirectory) for (const c of await children(e as FileSystemDirectoryEntry)) await walk(c, rel ? `${rel}/${c.name}` : c.name)
  }
  const entries = [...dt.items].map(i => i.kind === 'file' ? i.webkitGetAsEntry() : null).filter((e): e is FileSystemEntry => !!e)
  if (entries.length) for (const e of entries) await walk(e, e.isFile ? e.name : '')
  else for (const f of dt.files) out.push({ name: f.name, file: f })
  return out
}

// A message to start a record from: its words and where they were said.
export interface FromMessage { conversation: string; message: number; author: string; at: string; text: string; projects: string[] }

export interface ChallengeHost {
  api: Api
  person: string | null
  // The composer this panel attaches to (absent on the lobby's page).
  attach?: (a: DraftAttachment) => void
  attachedIds?: () => string[]
  // Starts a discussion with the record attached.
  discuss?: (c: Challenge) => void
  // Projects a new record names by default (the partner's, in a room).
  projects?: string[]
  // Where a conversation or discussion opens (a source link).
  conversationUrl?: (conv: string) => string
  // What is on screen, for a page that keeps it in its address.
  onPlace?: (p: { id: string | null; at?: string; trial?: string }) => void
}

type Mode = { kind: 'list' } | { kind: 'detail'; id: string; at?: string; trial?: string } | { kind: 'edit'; key: string; base: Challenge | null; from?: FromMessage } | { kind: 'record'; id: string; trial?: string }

export class ChallengePanel {
  readonly el = h('section.challenges', { 'aria-label': '課題' })
  private o: ChallengeHost
  private mode: Mode = { kind: 'list' }
  private q = { text: '', project: '', state: 'open' }
  private listing: ChallengeListing | null = null
  private read: ChallengeRead | null = null
  private history: ChallengeRevision[] | null = null
  private error: string | null = null
  private said: { tone: 'ok' | 'bad' | 'note'; text: string } | null = null
  private conflict: Challenge | null = null
  private searchTimer: number | undefined
  private body = h('div.ch-body')
  // Files chosen for a trial, by their path in it: only in this page until
  // sent. A path chosen twice with other bytes waits in `clashes` until the
  // person says which one to keep; nothing is dropped or renamed silently.
  private chosen: Chosen[] = []
  private clashes: Chosen[] = []
  private skipped: string[] = []

  constructor(o: ChallengeHost) {
    this.o = o
    this.el.append(this.body)
  }

  // ---- navigation ------------------------------------------------------------------------

  showList() { this.mode = { kind: 'list' }; this.said = null; this.o.onPlace?.({ id: null }); void this.loadList() }
  showDetail(id: string, at?: string, trial?: string) {
    const same = this.mode.kind === 'detail' && this.mode.id === id && this.mode.at === at
    this.mode = { kind: 'detail', id, ...(at ? { at } : {}), ...(trial ? { trial } : {}) }
    this.history = null
    if (!same) this.said = null
    this.o.onPlace?.({ id, ...(at ? { at } : {}), ...(trial ? { trial } : {}) })
    if (same && this.read?.challenge) { this.render(); this.body.scrollIntoView?.({ block: 'start' }); return }
    void this.loadDetail()
  }
  showNew(from?: FromMessage) {
    this.mode = { kind: 'edit', key: 'new', base: null, ...(from ? { from } : {}) }
    this.conflict = null; this.said = null
    if (from) {
      // A new record from a message replaces an unsaved new draft only when
      // that draft came from nowhere or from the same message.
      const d = local.challengeDraft('new')
      if (!d || !d.source || (d.source.conversation === from.conversation && d.source.message === from.message)) local.setChallengeDraft(this.draftFrom(from))
    }
    this.render()
  }
  showEdit(c: Challenge) { this.mode = { kind: 'edit', key: c.id, base: c }; this.conflict = null; this.said = null; this.render() }
  // Recording works on the latest revision, whatever was on screen.
  showRecord(id: string, trial?: string) {
    this.mode = { kind: 'record', id, ...(trial ? { trial } : {}) }
    this.said = null; this.chosen = []; this.clashes = []; this.skipped = []
    const d = local.trialDraft(id)
    if (trial && (!d || (!d.summary.trim() && d.name !== trial))) local.setTrialDraft({ challenge: id, request: newToken(), name: trial, summary: d?.summary ?? '', saved: new Date().toISOString() })
    if (this.read?.challenge?.id === id && !this.read.pinned) this.render()
    else void this.o.api.challenge(id).then(r => { this.read = r; this.render() }).catch(e => { this.error = (e as Error).message; this.render() })
    this.render()
  }
  refresh() { if (this.mode.kind === 'list') void this.loadList(); else if (this.mode.kind === 'detail') void this.loadDetail() }

  // ---- data ----------------------------------------------------------------------------

  // Only the newest read is shown: an earlier one answering late (a search
  // typed before a filter changed) never replaces it.
  private reads = 0
  private async loadList() {
    clearTimeout(this.searchTimer)
    const n = ++this.reads
    try {
      const l = await this.o.api.challenges({ text: this.q.text || undefined, project: this.q.project || undefined, state: this.q.state, limit: 100 })
      if (n !== this.reads) return
      this.listing = l; this.error = null
    } catch (e) { if (n !== this.reads) return; this.error = (e as Error).message }
    if (this.mode.kind === 'list') this.render()
  }
  private async loadDetail() {
    if (this.mode.kind !== 'detail') return
    const { id, at } = this.mode
    try { this.read = await this.o.api.challenge(id, at); this.error = this.read ? null : `${id} はありません` } catch (e) { this.error = (e as Error).message; this.read = null }
    if (this.mode.kind === 'detail' && this.mode.id === id) this.render()
  }

  // ---- drawing ---------------------------------------------------------------------------

  private render() {
    const m = this.mode
    if (m.kind === 'list' && this.frame && this.frame.el.parentNode === this.body) { this.list(); return }
    clear(this.body)
    this.body.append(m.kind === 'list' ? this.list() : m.kind === 'detail' ? (m.trial ? this.trialView(m) : this.detail()) : m.kind === 'record' ? this.recorder(m) : this.editor(m))
  }

  private notice(): HTMLElement | null {
    return this.said ? h(`p.ch-said.tone-${this.said.tone}` as 'p', { role: 'status' }, this.said.text) : null
  }

  // The list keeps its filters on the page while its rows are redrawn, so
  // typing in the search box never loses focus or composition.
  private frame: { el: HTMLElement; search: HTMLInputElement; project: HTMLSelectElement; states: HTMLElement; rest: HTMLElement } | null = null
  private list(): HTMLElement {
    if (!this.frame) {
      const search = h('input.ch-search', { type: 'search', placeholder: '言葉で探す（タイトル・本文・ID・取り組みの要約）', value: this.q.text, 'aria-label': '課題を探す' })
      search.addEventListener('input', () => { this.q.text = search.value; clearTimeout(this.searchTimer); this.searchTimer = window.setTimeout(() => void this.loadList(), 300) })
      const project = h('select.ch-project', { 'aria-label': 'プロジェクト', onchange: () => { this.q.project = project.value; void this.loadList() } })
      const states = h('div.ch-states', { role: 'group', 'aria-label': '状態' })
      const rest = h('div.ch-rest')
      const el = h('div.ch-list', null,
        h('div.ch-head', null, h('h2', null, '課題'), h('button.ch-new', { type: 'button', onclick: () => this.showNew() }, '＋ 課題を記録')),
        h('p.small', null, 'どのプロジェクトの課題も、ここで探して読めます。今すぐ直さなくてよい問題を残し、取り組んだことを記録し、あとで会話や議論に持ち込めます。'),
        h('div.ch-filters', null, search, project, states), rest)
      this.frame = { el, search, project, states, rest }
    }
    const f = this.frame
    const l = this.listing
    clear(f.project)
    f.project.append(h('option', { value: '', selected: !this.q.project }, 'すべてのプロジェクト'),
      ...(l?.projects ?? []).map(p => h('option', { value: p.project, selected: this.q.project === p.project }, `${p.project}（${p.count}）`)))
    if (this.q.project && !(l?.projects ?? []).some(p => p.project === this.q.project)) f.project.append(h('option', { value: this.q.project, selected: true }, this.q.project))
    clear(f.states)
    const stateBtn = (value: string, label: string, count: number | null, extra = '') => h(`button.ch-state-btn${extra}` as 'button', { type: 'button', 'aria-pressed': String(this.q.state === value), dataset: { state: value }, onclick: () => { this.q.state = value; void this.loadList() } },
      label, count !== null ? h('span.badge', null, String(count)) : null)
    f.states.append(...(['open', 'resolved', 'withdrawn', 'custom', 'unspecified', 'all'] as const).map(s => stateBtn(s, KIND_JA[s], l && s !== 'all' ? l.counts[s] ?? 0 : null)),
      ...(l?.custom ?? []).map(c => stateBtn(c.state, c.state, c.count, '.ch-custom')))
    const ops = (l?.operations ?? []).filter(o => o.state !== 'published')
    const attached = new Set(this.o.attachedIds?.() ?? [])
    clear(f.rest)
    f.rest.append(...[
      l?.disabled ? h('p.notice', null, `課題はこのWFEで設定されていません：${l.disabled}`) : null,
      this.error ? h('p.notice', null, `読み込めませんでした：${this.error}`) : null,
      l?.status.problem ? h('p.small.tone-warn', null, `リポジトリを読み直せていません（${l.status.problem}）。最後に読んだ内容を表示しています。`) : null,
      this.notice(),
      ops.length ? h('div.ch-ops', null, h('h3', null, 'まだ公開されていない保存'), ...ops.map(o => this.opRow(o))) : null,
      !l ? h('p.empty', null, '読み込み中…')
        : l.challenges.length ? h('ul.ch-rows', null, l.challenges.map(c => h('li.ch-row', { dataset: { id: c.id } },
          h('button.ch-open', { type: 'button', onclick: () => this.showDetail(c.id) },
            h('span.ch-title', null, c.summary ? c.title : `${c.id}（要約なし）`),
            h('span.ch-meta', null, stateBadge(c.state), ` ${c.id}`, c.projects.length ? ` · ${c.projects.join('、')}` : '', c.trials.length ? ` · 取り組み ${c.trials.length}` : '', ` · ${c.updated.by}・${agoJa(c.updated.at)}`),
            ...(c.matches ?? []).map(x => h('span.ch-match', { dataset: { trial: x.trial } }, `取り組み ${x.trial} に一致`, x.excerpt ? `：${x.excerpt}` : ''))),
          this.o.attach ? h('button.small-btn.ch-attach', { type: 'button', disabled: attached.has(c.id), title: '次に送る発言に添付します（送るまで何も起きません）', onclick: () => this.attach(c) }, attached.has(c.id) ? '添付済み' : '添付') : null)))
          : h('p.empty', null, this.q.text || this.q.project ? '条件に合う課題はありません。' : this.q.state === 'open' ? '未解決の課題はまだありません。' : '該当する課題はありません。'),
    ].filter((x): x is HTMLElement => !!x))
    return f.el
  }

  private opRow(o: ChallengeOperation): HTMLElement {
    const act = async (f: () => Promise<ChallengeOperation>) => { try { const r = await f(); this.said = { tone: r.state === 'published' ? 'ok' : 'bad', text: `${r.challenge}：${OP_JA[r.state] ?? r.state}${r.error ? `（${r.error}）` : ''}` } } catch (e) { this.said = { tone: 'bad', text: (e as Error).message } } this.refresh() }
    const what = o.kind === 'create' ? `新規 ${o.challenge}「${o.fields.title ?? ''}」` : o.trial ? `${o.challenge} の取り組み ${o.trial}` : `編集 ${o.challenge}${o.fields.title ? `「${o.fields.title}」` : ''}`
    return h('div.ch-op', { dataset: { op: String(o.id), state: o.state } },
      h('span', null, `${what}（${o.actor}）：`, h('strong', null, OP_JA[o.state] ?? o.state), o.error ? ` — ${o.error}` : ''),
      o.state === 'unsynced' || o.state === 'pending' ? h('button.small-btn', { type: 'button', onclick: () => void act(() => this.o.api.retryChallengeOp(o.id)) }, '再試行') : null,
      h('button.small-btn', { type: 'button', onclick: () => void act(() => this.o.api.discardChallengeOp(o.id, 'discarded from aghangout')) }, '破棄'))
  }

  private attach(c: { id: string; commit: string; title: string }) {
    this.o.attach?.({ id: c.id, commit: c.commit, title: c.title })
    this.said = { tone: 'ok', text: `${c.id} を次の発言に添付しました。送信するまで何も起きません。` }
    this.render()
  }

  // ---- files and links ---------------------------------------------------------------------

  // Where a summary's link or image points: a file of this challenge at the
  // viewed revision (resolved against the summary's directory in the
  // repository, whatever its layout), a page elsewhere, or nothing.
  private resolver(c: Challenge, summaryPath: string): (t: string) => Target | null {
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
      return name ? this.target(c, name, !f) : null
    }
  }
  private target(c: Challenge, name: string, missing = false): Extract<Target, { kind: 'file' }> {
    return { kind: 'file', name, url: this.o.api.fileUrl(c.id, name, c.commit), download: this.o.api.fileUrl(c.id, name, c.commit, true), media: mediaOf(name), missing }
  }
  private files(c: Challenge, files: ChallengeFile[], strip = ''): HTMLElement {
    return h('ul.ch-files', null, files.map(f => h('li.ch-file', { dataset: { name: f.name } },
      fileView(this.target(c, f.name), `${f.name.slice(strip.length)}（${kb(f.size)}）`))))
  }

  private pinnedNote(r: ChallengeRead, c: Challenge, trial?: string): HTMLElement | null {
    if (!r.pinned) return null
    const moved = r.latest && r.latest.commit !== c.commit
    const newer = (r.latest?.trials ?? []).filter(t => !c.trials.some(x => x.name === t.name)).map(t => t.name)
    const back = () => this.showDetail(c.id, undefined, trial && (r.latest?.trials ?? []).some(t => t.name === trial) ? trial : undefined)
    return h('p.ch-pinned', { role: 'note' }, `これは版 ${short(c.commit)} の内容です（発言に添付された時点など）。ファイルも取り組みもこの版のものです。`,
      moved ? h('span', null, ` 最新版 ${short(r.latest!.commit)} があります${newer.length ? `（この版にない取り組み：${newer.join('、')}）` : ''}。`, h('button.small-btn', { type: 'button', onclick: back }, '最新版を見る')) : ' これが最新版です。')
  }

  private detail(): HTMLElement {
    const m = this.mode as Extract<Mode, { kind: 'detail' }>
    const r = this.read
    const back = h('button.ch-back', { type: 'button', onclick: () => this.showList() }, '‹ 課題一覧')
    if (!r || !r.challenge) {
      return h('div.ch-detail', null, back, this.error ? h('p.notice', null, this.error) : !r ? h('p.empty', null, '読み込み中…')
        : h('div', null, h('p.notice', null, `${m.id} はまだ公開されていません。`), ...r.operations.map(o => this.opRow(o))))
    }
    const c = r.challenge
    const moved = r.pinned && r.latest && r.latest.commit !== c.commit
    const current = !r.pinned || !moved
    const attached = new Set(this.o.attachedIds?.() ?? [])
    const sources = (this.history ?? []).filter(x => x.source).map(x => x.source!)
    const note = h('input.ch-note', { type: 'text', placeholder: '理由やいきさつ（任意・記録に残ります）', 'aria-label': '状態を変える理由', maxlength: 300 })
    const setState = async (state: string) => {
      if (!r.latest) return
      try {
        const w = await this.o.api.editChallenge(c.id, { request: newToken(), base: r.latest.commit, state, ...(note.value.trim() ? { note: note.value.trim() } : {}) })
        this.said = this.publication(w)
        this.mode = { kind: 'detail', id: c.id }
        await this.loadDetail()
      } catch (e) { this.said = { tone: 'bad', text: this.failure(e) }; this.render() }
    }
    return h('div.ch-detail', { dataset: { id: c.id, commit: c.commit, layout: c.layout } }, back,
      h('h2.ch-detail-title', null, c.summary ? c.title : `${c.id}（要約なし）`),
      h('p.ch-meta', null, stateBadge(c.state), ` ${c.id} · ${c.projects.join('、') || 'プロジェクト指定なし'}`),
      this.pinnedNote(r, c),
      h('p.small', null, `記録：${c.created.by}・${agoJa(c.created.at)} ／ 最終更新：${c.updated.by}・${agoJa(c.updated.at)} ／ 版 ${short(c.commit)}`),
      sources.length ? h('p.small', null, '出どころ：', ...sources.map(s => this.sourceLink(s))) : null,
      c.problem ? h('p.small.tone-warn', null, `ファイルについての注意：${c.problem}`) : null,
      this.notice(),
      h('div.ch-actions', null,
        this.o.attach ? h('button.small-btn', { type: 'button', disabled: attached.has(c.id), onclick: () => this.attach(c) }, attached.has(c.id) ? '添付済み' : 'この版を発言に添付') : null,
        this.o.discuss ? h('button.small-btn', { type: 'button', onclick: () => this.o.discuss!(c) }, 'この課題で議論を始める') : null,
        current ? h('button.small-btn.ch-record', { type: 'button', onclick: () => this.showRecord(c.id) }, '＋ 取り組みを記録') : null,
        current ? h('button.small-btn', { type: 'button', onclick: () => this.showEdit(c) }, c.summary ? '編集' : '要約を書く') : null),
      h('section.ch-summary', null, h('h3', null, '概要'),
        c.summary ? h('div.ch-text', null, c.body ? renderMarkdown(c.body, this.resolver(c, c.path)) : '（本文なし）')
          : h('p.small', null, 'この課題には要約（summary.md）がありません。ファイルと取り組みをそのまま示します。')),
      c.files.length ? h('section.ch-material', null, h('h3', null, `資料（${c.files.length}）`), this.files(c, c.files)) : null,
      h('section.ch-trials', null, h('h3', null, `取り組み（${c.trials.length}）`),
        h('p.small', null, 'アイディア・うまくいかなかった試み・途中まで・もっと良い方法など、何でも残せます。記録しても課題の状態は変わりません。'),
        c.trials.length ? h('ul.ch-trial-rows', null, c.trials.map(t => h('li.ch-trial-row', { dataset: { trial: t.name } },
          h('button.ch-trial-open', { type: 'button', onclick: () => this.showDetail(c.id, m.at, t.name) },
            h('span.ch-title', null, t.name),
            h('span.ch-meta', null, t.summary ? (t.summary.title ?? '要約あり') : '要約なし', ` · ${t.files.length} ファイル · ${t.updated.by}・${agoJa(t.updated.at)}`)))))
          : h('p.empty', null, 'まだ取り組みはありません。')),
      current ? h('div.ch-statebox', null,
        h('span.small', null, '管理上の状態：'), stateBadge(c.state), note,
        ...(c.state === 'open' ? [h('button.small-btn', { type: 'button', onclick: () => void setState('resolved') }, '解決済みにする'), h('button.small-btn', { type: 'button', onclick: () => void setState('withdrawn') }, '取り下げる')]
          : c.state === 'resolved' || c.state === 'withdrawn' ? [h('button.small-btn', { type: 'button', onclick: () => void setState('open') }, '未解決に戻す')]
            : [h('button.small-btn', { type: 'button', onclick: () => void setState('open') }, '未解決にする'), h('button.small-btn', { type: 'button', onclick: () => void setState('resolved') }, '解決済みにする')])) : null,
      this.historyBox(c),
      r.operations.filter(o => ['pending', 'unsynced', 'conflict', 'refused'].includes(o.state)).map(o => this.opRow(o)))
  }

  private historyBox(c: Challenge, trial?: string): HTMLElement {
    const box = h('details.ch-history', { ontoggle: (e: Event) => { if ((e.target as HTMLDetailsElement).open && !this.history) void this.o.api.challengeHistory(c.id, trial).then(x => { this.history = x; this.render(); this.body.querySelector<HTMLDetailsElement>('.ch-history')?.setAttribute('open', '') }).catch(err => { this.said = { tone: 'bad', text: (err as Error).message }; this.render() }) } },
      h('summary', null, trial ? 'この取り組みの履歴' : '履歴'),
      this.history ? h('ol.small', null, this.history.map(x => h('li', null,
        h('button.cite', { type: 'button', title: 'この版を開く', onclick: () => this.showDetail(c.id, x.commit, trial) }, short(x.commit)), ` ${agoJa(x.at)}・${x.actor}${x.onBehalfOf ? `（${x.onBehalfOf}のため）` : ''}：${x.subject}`,
        x.run ? ` · run ${x.run}` : '', x.source ? h('span', null, ' · ', this.sourceLink(x.source)) : null))) : h('p.small', null, '開くと読み込みます。'))
    if (this.history) box.open = true
    return box
  }

  // One trial at the viewed revision: its summary if it has one, its files always.
  private trialView(m: Extract<Mode, { kind: 'detail' }>): HTMLElement {
    const r = this.read
    const c = r?.challenge
    const back = h('button.ch-back', { type: 'button', onclick: () => this.showDetail(m.id, m.at) }, c ? `‹ ${c.id}「${c.summary ? c.title : c.id}」に戻る` : '‹ 課題に戻る')
    if (!r || !c) return h('div.ch-detail', null, back, this.error ? h('p.notice', null, this.error) : h('p.empty', null, '読み込み中…'))
    const t: Trial | undefined = c.trials.find(x => x.name === m.trial)
    const moved = r.pinned && r.latest && r.latest.commit !== c.commit
    if (!t) return h('div.ch-detail.ch-trial', null, back, this.pinnedNote(r, c, m.trial), h('p.notice', null, `この版（${short(c.commit)}）には取り組み ${m.trial} はありません。`))
    return h('div.ch-detail.ch-trial', { dataset: { id: c.id, trial: t.name, commit: c.commit } }, back,
      h('h2.ch-detail-title', null, `取り組み ${t.name}`),
      h('p.ch-meta', null, `${c.id} の取り組み · ${t.files.length} ファイル`),
      this.pinnedNote(r, c, t.name),
      h('p.small', null, `最初：${t.created.by}・${agoJa(t.created.at)} ／ 最終更新：${t.updated.by}・${agoJa(t.updated.at)} ／ 版 ${short(t.commit)}`),
      t.summary?.problem ? h('p.small.tone-warn', null, `要約についての注意：${t.summary.problem}`) : null,
      this.notice(),
      !r.pinned || !moved ? h('div.ch-actions', null, h('button.small-btn.ch-record', { type: 'button', onclick: () => this.showRecord(c.id, t.name) }, 'この取り組みに追記')) : null,
      t.summary ? h('section.ch-summary', null, h('h3', null, '要約'), h('div.ch-text', null, renderMarkdown(t.summary.body, this.resolver(c, t.summary.path))))
        : h('p.small.ch-nosummary', null, 'この取り組みには要約（summary.md）がありません。ファイルを見てください。'),
      h('section.ch-material', null, h('h3', null, `ファイル（${t.files.length}）`), this.files(c, t.files, `${t.dir}/`)),
      this.historyBox(c, t.name))
  }

  private sourceLink(source: string): HTMLElement {
    const m = /^conversation ([a-z0-9][a-z0-9-]*)#(\d+)$/.exec(source)
    if (!m || !this.o.conversationUrl) return h('span', null, source)
    return h('a', { href: `${this.o.conversationUrl(m[1]!)}#m${m[2]}`, target: '_blank', rel: 'noopener' }, `${m[1]} の #${m[2]} ↗`)
  }

  // ---- recording a trial -----------------------------------------------------------------

  private recorder(m: Extract<Mode, { kind: 'record' }>): HTMLElement {
    const r = this.read
    const c = r?.challenge?.id === m.id && !r.pinned ? r.challenge : null
    const back = h('button.ch-back', { type: 'button', onclick: () => this.showDetail(m.id, undefined, m.trial) }, `‹ ${m.id} に戻る（下書きは残ります）`)
    if (!c) return h('div.ch-recorder', null, back, this.error ? h('p.notice', null, this.error) : h('p.empty', null, '読み込み中…'))
    let d = local.trialDraft(c.id)
    const restored = !!d
    if (!d) { d = { challenge: c.id, request: newToken(), name: m.trial ?? `try-${new Date().toISOString().slice(0, 10)}`, summary: '', saved: new Date().toISOString() }; local.setTrialDraft(d) }
    const draft = d
    const keep = () => { draft.saved = new Date().toISOString(); local.setTrialDraft(draft) }
    const name = h('input.ch-t-name', { type: 'text', value: draft.name, maxlength: 120, 'aria-label': '取り組みの名前', placeholder: '例: speech-stretch、sam-mask-idea' })
    const exists = h('p.small.ch-t-exists')
    const sayExists = () => { exists.textContent = c.trials.some(t => t.name === name.value.trim()) ? 'この名前の取り組みは既にあります：ファイルを追加します（同じ名前のファイルと要約は置き換えます）。' : '新しい取り組みとして記録します。' }
    sayExists()
    name.addEventListener('input', () => { draft.name = name.value; keep(); sayExists() })
    const summary = h('textarea.ch-t-summary', { rows: 10, 'aria-label': '要約（summary.md・任意）', placeholder: '自由に（Markdown・任意）。たとえば：何を試したか／わかったこと／ファイル（![](out.png)、[音声](take.wav)、課題の資料は ../../voice.wav）／残る疑問。書かずにファイルだけでも構いません。' })
    summary.value = draft.summary
    summary.addEventListener('input', () => { draft.summary = summary.value; keep() })
    const list = h('ul.ch-t-files')
    const same = (a: File, b: File) => a.size === b.size && a.lastModified === b.lastModified
    const drawFiles = () => {
      clear(list)
      list.append(
        ...this.clashes.map(x => {
          const was = this.chosen.find(y => y.name === x.name)!
          return h('li.ch-t-clash', { dataset: { name: x.name } },
            h('span', null, `${x.name} は既に選ばれています（別のファイル：今 ${kb(was.file.size)}、新しく ${kb(x.file.size)}）。どちらを記録しますか？`),
            h('button.small-btn.ch-t-take', { type: 'button', onclick: () => { was.file = x.file; this.clashes = this.clashes.filter(y => y !== x); drawFiles() } }, '新しい方'),
            h('button.small-btn.ch-t-keep', { type: 'button', onclick: () => { this.clashes = this.clashes.filter(y => y !== x); drawFiles() } }, '今の方'))
        }),
        ...[...this.chosen].sort((a, b) => a.name.localeCompare(b.name)).map(x => h('li', { dataset: { name: x.name } }, h('code', null, x.name), `（${kb(x.file.size)}）`,
          h('button.x', { type: 'button', 'aria-label': `${x.name} を外す`, onclick: () => { this.chosen = this.chosen.filter(y => y !== x); this.clashes = this.clashes.filter(y => y.name !== x.name); drawFiles() } }, '✕'))),
        ...(this.skipped.length ? [h('li.small.ch-t-skipped', null, `記録しないもの：${this.skipped.join('、')}`)] : []))
    }
    const add = (items: Chosen[], folder?: string) => {
      for (const x of items) {
        if (x.name.split('/').some(seg => JUNK.has(seg))) continue
        const why = badPath(x.name)
        if (why) { if (!this.skipped.some(y => y.startsWith(`${x.name}（`))) this.skipped.push(`${x.name}（${why}）`); continue }
        const was = this.chosen.find(y => y.name === x.name)
        if (!was) this.chosen.push(x)
        else if (!same(was.file, x.file) && !this.clashes.some(y => y.name === x.name && same(y.file, x.file))) this.clashes.push(x)
      }
      // A folder chosen for a trial still named by default names it.
      if (folder && /^try-\d{4}-\d{2}-\d{2}$/.test(name.value.trim()) && !badPath(folder) && !folder.includes('/')) { name.value = folder; draft.name = folder; keep(); sayExists() }
      drawFiles()
    }
    drawFiles()
    const input = h('input.ch-t-input.visually-hidden', { type: 'file', multiple: true, 'aria-label': 'ファイルを選ぶ' })
    input.addEventListener('change', () => { add([...input.files ?? []].map(f => ({ name: f.name, file: f }))); input.value = '' })
    const folderInput = h('input.ch-t-folder.visually-hidden', { type: 'file', 'aria-label': 'フォルダを選ぶ' })
    folderInput.setAttribute('webkitdirectory', '')
    folderInput.addEventListener('change', () => { const fs = [...folderInput.files ?? []]; add(fromFolder(fs), fs[0]?.webkitRelativePath.split('/')[0]); folderInput.value = '' })
    const drop = h('div.ch-t-drop', { tabindex: -1 }, 'ここにファイルやフォルダをドロップ（フォルダは中の構造のまま記録します）')
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over') })
    drop.addEventListener('dragleave', () => drop.classList.remove('over'))
    drop.addEventListener('drop', e => {
      e.preventDefault(); drop.classList.remove('over')
      if (!e.dataTransfer) return
      const top = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry()).filter(Boolean)
      void fromDrop(e.dataTransfer).then(items => add(items, top.length === 1 && top[0]!.isDirectory ? top[0]!.name : undefined))
    })
    const save = h('button.ch-save', { type: 'button' }, '記録する')
    save.addEventListener('click', () => void this.publishTrial(c, draft, save))
    return h('div.ch-recorder', { dataset: { id: c.id } }, back,
      h('h2', null, '取り組みを記録'),
      h('p.small', null, `${c.id}「${c.summary ? c.title : c.id}」に、試したこと・考えたこと・作ったものを残します。成功でも失敗でもアイディアだけでも構いません。記録しても課題の状態（`, stateBadge(c.state), '）は変わりません。'),
      restored ? h('p.small', null, `前回の下書きを復元しました（${agoJa(draft.saved)}）。ファイルは残らないので、選び直してください。`) : null,
      this.notice(),
      h('label.ch-field', null, h('span', null, '取り組みの名前（wedo/ の下のフォルダ名）'), name), exists,
      h('label.ch-field.ch-field-body', null, h('span', null, '要約（summary.md・任意）'), summary),
      h('div.ch-field', null, h('span', null, 'ファイル（任意）'),
        h('div.ch-t-pick', null, h('label.small-btn', null, 'ファイルを選ぶ', input), h('label.small-btn', null, 'フォルダを選ぶ', folderInput)), drop, list,
        h('p.small', null, `フォルダは中のフォルダ構造のまま、取り組みのフォルダに入ります（.git やシステムのファイルは除きます）。選んだファイルは送るまでこのページにだけあります（再読み込みすると選び直しです）。1ファイル ${kb(LIMITS.file)}、1回 ${kb(LIMITS.write)} まで。もっと大きいものは保存先へのリンクを要約に書いてください。`)),
      h('p.small', null, '記録者・日時・版は自動で残ります。'),
      h('div.ch-actions', null, save, h('button.small-btn', { type: 'button', onclick: () => { local.setTrialDraft(null, c.id); this.chosen = []; this.clashes = []; this.skipped = []; this.showDetail(c.id) } }, '下書きを捨てる')))
  }

  private async publishTrial(c: Challenge, d: local.TrialDraft, button: HTMLButtonElement) {
    const name = d.name.trim()
    const bad = (text: string) => { this.said = { tone: 'bad', text }; this.render() }
    if (!name || name.includes('/') || name === '.' || name === '..' || /[\u0000-\u001f"\\]/.test(name)) return bad('取り組みの名前は、フォルダ名ひとつ（/ を含まない）で書いてください。')
    if (this.clashes.length) return bad(`同じパスに別のファイルが選ばれています（${this.clashes.map(x => x.name).join('、')}）：どちらを記録するか選んでください。`)
    if (!d.summary.trim() && !this.chosen.length) return bad('要約かファイルのどちらかを入れてください。')
    if (this.chosen.some(x => x.name === 'summary.md') && d.summary.trim()) return bad('summary.md というファイルと要約の両方があります：どちらか一方にしてください。')
    const big = this.chosen.find(x => x.file.size > LIMITS.file)
    if (big) return bad(`${big.name} は ${kb(big.file.size)} で、1ファイル ${kb(LIMITS.file)} を超えます。大きなファイルは保存先へのリンクを要約に書いてください。`)
    const total = this.chosen.reduce((n, x) => n + x.file.size, 0)
    if (total > LIMITS.write) return bad(`合計 ${kb(total)} で、1回 ${kb(LIMITS.write)} を超えます。何回かに分けて記録してください。`)
    button.disabled = true
    try {
      // Adding to a trial names the revision the person was shown: a file
      // someone changed since then is a conflict, never silently replaced. A
      // trial that did not exist then is sent without a base (all new files).
      const exists = c.trials.some(t => t.name === name)
      const files = [
        ...(d.summary.trim() ? [{ name: 'summary.md', base64: toBase64(new TextEncoder().encode(`${d.summary.replace(/\s+$/, '')}\n`)) }] : []),
        ...await Promise.all(this.chosen.map(async x => ({ name: x.name, base64: toBase64(new Uint8Array(await x.file.arrayBuffer())) }))),
      ]
      const w = await this.o.api.editChallenge(c.id, { request: d.request, trial: name, files, ...(exists ? { base: c.commit } : {}) })
      this.said = this.publication(w)
      if (w.publication.state === 'published') {
        local.setTrialDraft(null, c.id)
        this.chosen = []; this.clashes = []; this.skipped = []
        const said = this.said
        this.showDetail(c.id, undefined, name)
        this.said = said
        return
      }
      if (w.publication.state === 'conflict') await this.recordConflict(c.id, d)
    } catch (e) {
      const err = e as ApiError
      if (err instanceof ApiError && err.code === 'conflict') await this.recordConflict(c.id, d)
      else this.said = { tone: 'bad', text: this.failure(e) }
    }
    button.disabled = false
    this.render()
  }
  // The trial changed first where this one writes: the draft stays, the
  // newer revision is read and shown, and saving again (a new request on it)
  // is the person's choice.
  private async recordConflict(id: string, d: local.TrialDraft) {
    d.request = newToken(); local.setTrialDraft(d)
    this.read = await this.o.api.challenge(id).catch(() => this.read)
    this.said = { tone: 'bad', text: '記録しませんでした：同じ取り組みの同じファイルに先に別の保存がありました。下書きは残っています。最新の内容を読み直しました（取り組みのページで確かめられます）。もう一度「記録する」を押すと、最新版の上に記録します。' }
  }

  // ---- the editor --------------------------------------------------------------------------

  private draftFrom(from?: FromMessage): local.ChallengeDraft {
    const firstLine = from ? from.text.trim().split('\n')[0]!.slice(0, 80) : ''
    const quote = from ? `${from.text.trim().split('\n').map(l => `> ${l}`).join('\n')}\n\n— ${from.author}, ${from.at.slice(0, 10)}（会話 ${from.conversation} の #${from.message}）\n\n` : ''
    return { key: 'new', request: newToken(), base: null, title: firstLine, body: quote, projects: from?.projects ?? this.o.projects ?? [], state: 'open', source: from ? { conversation: from.conversation, message: from.message } : null, saved: new Date().toISOString() }
  }

  private editor(m: Extract<Mode, { kind: 'edit' }>): HTMLElement {
    const base = m.base
    let d = local.challengeDraft(m.key)
    const restored = !!d
    // A draft written on an older revision than the one now current is a
    // conflict to settle, never silently replaced.
    if (d && base && d.base !== base.commit && !this.conflict) this.conflict = base
    if (!d) {
      d = base ? { key: base.id, request: newToken(), base: base.commit, title: base.summary ? base.title : '', body: base.body, projects: base.projects, state: base.state, source: null, saved: new Date().toISOString() } : this.draftFrom(m.from)
      local.setChallengeDraft(d)
    }
    const draft = d
    const keep = () => { draft.saved = new Date().toISOString(); local.setChallengeDraft(draft) }
    const title = h('input.ch-f-title', { type: 'text', value: draft.title, maxlength: 200, placeholder: '短いタイトル（一行）', 'aria-label': 'タイトル' })
    const projects = h('input.ch-f-projects', { type: 'text', value: draft.projects.join(', '), placeholder: '関係するプロジェクト（カンマ区切り。例: gimmickimg, forge）', 'aria-label': 'プロジェクト' })
    // The states offered: the standard three, the one written now if it is
    // another (kept as written), and unspecified while it is so.
    const offered = [...new Set([...(draft.state === null || base?.state === null ? [''] : []), 'open', 'resolved', 'withdrawn', ...[draft.state, base?.state].filter((s): s is string => !!s && !(s in STATE_JA))])]
    const state = h('select.ch-f-state', { 'aria-label': '状態' }, ...offered.map(s => h('option', { value: s, selected: (draft.state ?? '') === s }, s ? stateText(s) : '未指定（このまま）')))
    const body = h('textarea.ch-f-body', { rows: 12, placeholder: '自由に書いてください（Markdown）。問題、望む結果、経緯、出どころ、解決案…元の会話がなくなっても分かるように。試したことは「取り組み」として記録できます。', 'aria-label': '本文' })
    body.value = draft.body
    title.addEventListener('input', () => { draft.title = title.value; keep() })
    projects.addEventListener('input', () => { draft.projects = projects.value.split(/[,、\s]+/).map(x => x.trim()).filter(Boolean); keep() })
    state.addEventListener('change', () => { draft.state = state.value || null; keep() })
    body.addEventListener('input', () => { draft.body = body.value; keep() })
    const save = h('button.ch-save', { type: 'button' }, base ? '保存' : '記録する')
    save.addEventListener('click', () => void this.save(m, draft, save))
    const cancel = () => { local.setChallengeDraft(null, m.key); this.conflict = null; if (base) this.showDetail(base.id); else this.showList() }
    const c = this.conflict
    return h('div.ch-editor', null,
      h('button.ch-back', { type: 'button', onclick: () => base ? this.showDetail(base.id) : this.showList() }, base ? `‹ ${base.id} に戻る（下書きは残ります）` : '‹ 課題一覧（下書きは残ります）'),
      h('h2', null, base ? `${base.id} を編集` : '課題を記録'),
      base ? h('p.small', null, '変えた項目だけが保存されます。手で書かれた他の項目や本文はそのまま残ります。') : null,
      draft.source ? h('p.small', null, `出どころ：会話 ${draft.source.conversation} の #${draft.source.message}（保存すると記録に残ります）`) : null,
      restored && !c ? h('p.small', null, `前回の下書きを復元しました（${agoJa(draft.saved)}）。`) : null,
      this.notice(),
      c ? h('div.ch-conflict', { role: 'alert' },
        h('p', null, `この課題は先に別の保存がありました（版 ${short(c.commit)}、${c.updated.by}・${agoJa(c.updated.at)}）。あなたの下書きはそのまま残っています。`),
        h('details', null, h('summary', null, '最新の内容を見る'), h('p.ch-meta', null, `${c.title}（${stateText(c.state)} · ${c.projects.join('、')}）`), h('div.ch-text', null, renderMarkdown(c.body, this.resolver(c, c.path)))),
        h('button.small-btn', { type: 'button', onclick: () => { draft.base = c.commit; draft.request = newToken(); keep(); this.conflict = null; this.mode = { kind: 'edit', key: m.key, base: c }; void this.save(this.mode, draft, save) } }, 'この下書きを最新版の上に保存する'),
        h('button.small-btn', { type: 'button', onclick: () => { local.setChallengeDraft(null, m.key); this.conflict = null; this.showEdit(c) } }, '下書きを捨てて最新版から編集')) : null,
      h('label.ch-field', null, h('span', null, 'タイトル'), title),
      h('label.ch-field', null, h('span', null, 'プロジェクト'), projects),
      h('label.ch-field', null, h('span', null, '状態'), state),
      h('label.ch-field.ch-field-body', null, h('span', null, '本文'), body),
      h('p.small', null, '記録者・日時・版は自動で残ります。決まった書式はありません。'),
      h('div.ch-actions', null, save, h('button.small-btn', { type: 'button', onclick: cancel }, '下書きを捨てる')))
  }

  private async save(m: Extract<Mode, { kind: 'edit' }>, d: local.ChallengeDraft, button: HTMLButtonElement) {
    if (!d.title.trim()) { this.said = { tone: 'bad', text: 'タイトルを書いてください。' }; this.render(); return }
    // An edit sends only what changed: WFE then leaves everything else of the summary as written.
    const b = m.base
    const changed = b ? {
      ...(d.title.trim() !== (b.summary ? b.title : '') ? { title: d.title.trim() } : {}),
      ...(d.body.replace(/\s+$/, '') !== b.body ? { body: d.body } : {}),
      ...(JSON.stringify(d.projects) !== JSON.stringify(b.projects) ? { projects: d.projects } : {}),
      ...(d.state !== null && d.state !== b.state ? { state: d.state } : {}),
    } : null
    if (changed && !Object.keys(changed).length) { this.said = { tone: 'note', text: '変更はありません。' }; this.render(); return }
    button.disabled = true
    try {
      const w: ChallengeWrite = b
        ? await this.o.api.editChallenge(b.id, { ...changed, request: d.request, base: d.base ?? b.commit })
        : await this.o.api.createChallenge({ title: d.title.trim(), body: d.body, projects: d.projects, state: d.state ?? 'open', request: d.request, ...(d.source ? { source: d.source } : {}) })
      this.said = this.publication(w)
      if (w.publication.state === 'published') {
        local.setChallengeDraft(null, m.key)
        this.mode = { kind: 'detail', id: w.operation.challenge }
        this.history = null
        await this.loadDetail()
        return
      }
      // Accepted but not durable yet, or conflicting: the draft stays.
      if (w.publication.state === 'conflict') this.conflict = (await this.o.api.challenge(w.operation.challenge))?.challenge ?? null
    } catch (e) {
      const err = e as ApiError & { detail?: unknown }
      if (err instanceof ApiError && err.code === 'conflict') {
        this.conflict = b ? (await this.o.api.challenge(b.id).catch(() => null))?.challenge ?? null : null
        this.said = { tone: 'bad', text: '保存しませんでした：先に別の保存がありました。下書きは残っています。' }
      } else this.said = { tone: 'bad', text: this.failure(e) }
    }
    button.disabled = false
    this.render()
  }

  private publication(w: ChallengeWrite): { tone: 'ok' | 'bad' | 'note'; text: string } {
    const p = w.publication
    const id = w.operation.challenge
    const done = w.operation.kind === 'create' ? `${id} を記録しました` : w.operation.trial ? `${id} に取り組み ${w.operation.trial} を記録しました` : `${id} を保存しました`
    if (p.state === 'published') return { tone: 'ok', text: `${done}（版 ${short(p.commit)}${w.duplicate ? '・同じ保存は一度だけ' : ''}）。` }
    if (p.state === 'unsynced') return { tone: 'bad', text: `${id}：WFEは受け付けましたが、まだリポジトリに公開されていません（未同期：${p.error ?? '理由不明'}）。WFEが再試行します。下書きは残っています。` }
    if (p.state === 'conflict') return { tone: 'bad', text: `${id}：先に別の保存がありました。下書きは残っています。` }
    return { tone: 'bad', text: `${id}：${OP_JA[p.state] ?? p.state}${p.error ? `（${p.error}）` : ''}` }
  }
  private failure(e: unknown): string {
    const err = e as ApiError
    if (err instanceof ApiError && err.code === 'pending-edit') return 'この課題の同じファイルには、まだ公開されていない保存があります。一覧の「まだ公開されていない保存」から再試行するか破棄してください。'
    if (err instanceof ApiError && err.uncertain) return `WFEに届いたか分かりません（${err.message}）。もう一度保存すると、同じ保存として扱われます。`
    return `保存できませんでした：${err.message}`
  }
}

// The composer's attachments: what the next message will carry, each
// removable before sending.
export function attachmentTray(items: local.Attached[], o: { remove: (id: string) => void; open: (a: local.Attached) => void }): HTMLElement | null {
  if (!items.length) return null
  return h('div.attach-tray', { 'aria-label': '添付する課題' }, h('span.to-label', null, '添付:'),
    ...items.map(a => h('span.attach-chip', { dataset: { id: a.id } },
      h('button.attach-open', { type: 'button', title: `版 ${short(a.commit)}`, onclick: () => o.open(a) }, `課題 ${a.id}「${a.title}」`),
      h('button.x', { type: 'button', 'aria-label': `${a.id} を外す`, onclick: () => o.remove(a.id) }, '✕'))))
}

// What a sent message carried: the version sent and whether a newer one exists.
export function messageAttachments(list: ChallengeAttachment[] | undefined, open: (a: ChallengeAttachment) => void): HTMLElement | null {
  if (!list?.length) return null
  return h('div.m-attach', null, ...list.map(a => h('button.attach-sent', { type: 'button', dataset: { id: a.id, commit: a.commit }, title: '添付された時点の版を開きます', onclick: () => open(a) },
    `課題 ${a.id}「${a.title}」`, h('span.attach-ver', null, ` 送信時の版 ${short(a.commit)}${a.latest && a.latest.commit !== a.commit ? '・最新版あり' : ''}`))))
}
