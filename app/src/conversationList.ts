// The lobby's conversations (argue p4 ex2, challenge p2): one column on a
// plain surface, every conversation — one-to-one, with several projects, or
// led by ponderer — each row its title, what it is for or what came of it,
// where it stands, who takes part, its shape and when it changed, and the
// way in. Ordinary conversations and operational checks are two views, each filtered by open/closed, with
// their counts; older rows are reached with "さらに表示". The list's place
// (view, filter, how many rows, scroll) is kept in the address and restored
// when the person comes back from a room.
//
// Reading the list starts nothing: WFE derives every row from its records.

import { ApiError, type Api, type ConversationRow, type Listing } from './api.ts'
import { characterOf } from './characters.ts'
import { clear, h } from './dom.ts'
import * as local from './local.ts'
import { isTsukuroi, seal, seamOf } from './ui.ts'
import { actionWord, agoJa, closeReport, FILTER_WORDS, PAGE, statusWords, summaryOf, titleOf, VIEW_WORDS, type CloseReport, type CloseResult, type Filter, type ListState } from './reading.ts'

export interface ListOptions {
  api: Api
  open: (id: string) => void
  newConversation: () => void
  // the list's place changed: the address follows it
  moved: (s: ListState) => void
}

type Lane = 'wait' | 'run' | 'idle' | 'done'
const LANES: { id: Lane; label: string }[] = [{ id: 'wait', label: 'あなたの番' }, { id: 'run', label: '進行中' }, { id: 'idle', label: '待機中' }, { id: 'done', label: '終了' }]
// your turn: you are awaited. under way: another's reply, work, a failure or a hold
// (also of a closed room that still owes work). idle: open, nothing recorded. done: closed.
function laneOf(d: ConversationRow): Lane {
  const tones = statusWords(d.status, nameOf).map(w => w.tone)
  if (tones.includes('you')) return 'wait'
  if (tones.some(t => t === 'other' || t === 'busy' || t === 'bad' || t === 'owed')) return 'run'
  return d.status.room === 'open' ? 'idle' : 'done'
}
const nameOf = (workspace: string) => characterOf({ workspace }).name

export class ConversationList {
  readonly el = h('section.discussions', { 'aria-labelledby': 'disc-heading' })
  private o: ListOptions
  state: ListState
  private data: Listing | null = null
  private error: string | null = null
  private loading = false
  // fix p2: closing several rooms at once. The selection is explicit (ids the
  // person ticked); the report accounts for each id from WFE's answer, and a
  // failed id stays selected for another try.
  private selecting = false
  private selected = new Set<string>()
  private closing = false
  private report: CloseReport | null = null

  constructor(o: ListOptions, state: ListState) {
    this.o = o
    this.state = state
    this.render()
  }

  // Reads the rows the list shows now (the first n of the view and filter).
  async load() {
    this.loading = true
    try {
      this.data = await this.o.api.list({ category: this.state.view, state: this.state.filter, limit: this.state.n })
      this.error = null
    } catch (e) {
      this.error = e instanceof ApiError ? e.message : (e as Error).message
    }
    this.loading = false
    this.render()
  }

  get disabled() { return this.data?.disabled ?? null }

  private go(next: Partial<ListState>) {
    const keepFocus = (document.activeElement as HTMLElement | null)?.dataset?.control
    this.state = { ...this.state, ...next }
    this.o.moved(this.state)
    void this.load().then(() => { if (keepFocus) (this.el.querySelector(`[data-control="${keepFocus}"]`) as HTMLElement | null)?.focus() })
  }

  private render() {
    clear(this.el)
    const d = this.data
    if (d?.disabled) { this.el.append(h('p.notice.small', null, `会話は WFE で設定されていません: ${d.disabled}`)); return }
    const counts = d?.counts
    const total = (v: 'conversation' | 'check') => counts ? counts[v].open + counts[v].closed : null
    const inView = counts?.[this.state.view]
    const n = (f: Filter) => !inView ? null : f === 'all' ? inView.open + inView.closed : inView[f]
    this.el.append(
      h('div.disc-head', null,
        h('h2#disc-heading', null, '会話'),
        h('button.new', { type: 'button', title: '複数のプロジェクトを集め、ponderer に進行を頼めます', onclick: () => this.o.newConversation() }, '＋ 複数のプロジェクトで話す'),
        h('button.select-toggle', { type: 'button', 'aria-pressed': String(this.selecting), dataset: { control: 'select' }, title: '会話を選んでまとめて終了します。終了しても作業は止まりません', onclick: () => { this.selecting = !this.selecting; if (!this.selecting) { this.selected.clear(); this.report = null }; this.render() } }, this.selecting ? '選択をやめる' : '選んで終了')),
      h('div.disc-views', { role: 'group', 'aria-label': '一覧の種類' }, ...(['conversation', 'check'] as const).map(v =>
        h('button.view', { type: 'button', 'aria-pressed': String(this.state.view === v), dataset: { control: `view-${v}` }, onclick: () => this.state.view !== v && this.go({ view: v, filter: 'all', n: PAGE }) },
          VIEW_WORDS[v], total(v) !== null ? h('span.count', null, ` ${total(v)}`) : null))),
      h('div.disc-filters', { role: 'group', 'aria-label': '状態で絞り込む' }, ...(['all', 'open', 'closed'] as const).map(f =>
        h('button.filter', { type: 'button', 'aria-pressed': String(this.state.filter === f), dataset: { control: `filter-${f}` }, onclick: () => this.state.filter !== f && this.go({ filter: f, n: PAGE }) },
          FILTER_WORDS[f], n(f) !== null ? h('span.count', null, ` ${n(f)}`) : null))))
    if (this.state.view === 'check') this.el.append(h('p.disc-note', null, '動作確認：システムの確認やフィクスチャのために開かれた会話です。普段の会話とは分けて表示しています。'))
    if (this.selecting) this.el.append(this.selectionBar())
    if (this.error) this.el.append(h('p.notice.small', { role: 'status' }, `WFE が応答しません（${this.error}）。${d ? '前回読んだ一覧を表示しています。' : '再試行します。'}`))
    if (!d) { if (!this.error) this.el.append(h('p.empty', null, '一覧を読み込んでいます…')); return }
    if (!d.conversations.length) {
      this.el.append(h('p.empty', null, this.state.view === 'check' ? 'この条件の動作確認はありません。' : this.state.filter === 'all' ? 'まだ会話はありません。上のパートナーに話しかけるか、「複数のプロジェクトで話す」から始めてください。' : 'この条件の会話はありません。'))
      return
    }
    this.el.append(h('p.visually-hidden', { role: 'status' }, `${d.total}件中 ${d.conversations.length}件を表示`),
      isTsukuroi() ? this.lanes(d.conversations) : h('ol.disc-list', null, d.conversations.map(x => this.row(x))))
    const rest = d.total - d.conversations.length
    if (rest > 0) this.el.append(h('button.more', { type: 'button', dataset: { control: 'more' }, disabled: this.loading, onclick: () => this.go({ n: this.state.n + PAGE }) }, `さらに表示（残り${rest}件）`))
  }

  // The bar above the rows while selecting: how many, the close, and the
  // report of the last close (each id's result, failures first to retry).
  private selectionBar(): HTMLElement {
    const n = this.selected.size
    const r = this.report
    return h('div.sel-bar', { role: 'region', 'aria-label': 'まとめて終了' },
      h('p.sel-count', null, this.closing ? '終了を記録しています…' : `${n}件を選択中`),
      h('div.sel-actions', null,
        h('button.sel-close', { type: 'button', disabled: !n || this.closing, dataset: { control: 'close-selected' }, onclick: () => void this.closeSelected() }, r?.failed.length && [...this.selected].every(id => r.failed.includes(id)) ? '失敗した会話を再試行' : '選択した会話を終了'),
        h('span.small', null, '終了しても、始まっている作業は止まりません。未着手の依頼は取り下げられます。')),
      r ? h('ul.sel-report', { role: 'status' }, r.lines.map(l => h(`li.tone-${l.tone}` as 'li', null, l.text))) : null)
  }
  // Each selected id is closed on its own; success is WFE saying `closed`.
  // Ids that failed stay selected; those closed are released. The list is
  // read again afterwards: what it shows is the record, not the request.
  private async closeSelected() {
    if (this.closing || !this.selected.size) return
    this.closing = true
    this.report = null
    this.render()
    const ids = (this.data?.conversations ?? []).map(d => d.id).filter(id => this.selected.has(id)).concat([...this.selected].filter(id => !this.data?.conversations.some(d => d.id === id)))
    const results: CloseResult[] = []
    for (const id of ids) {
      const title = titleOf(this.data?.conversations.find(d => d.id === id) ?? { title: id, displayTitle: null })
      try {
        const r = await this.o.api.setOpen(id, false, 'aghangout: 一覧でまとめて終了')
        if (r.conversation?.state !== 'closed') throw new Error(`WFE の記録は ${r.conversation?.state ?? '不明'} のままです`)
        results.push({ id, title, ok: true, already: !!r.already, withdrawn: r.withdrawn?.length ?? 0, error: null })
        this.selected.delete(id)
      } catch (e) {
        results.push({ id, title, ok: false, already: false, withdrawn: 0, error: e instanceof ApiError ? e.message : (e as Error).message })
      }
    }
    this.report = closeReport(results)
    this.closing = false
    await this.load()
  }

  // Tsukuroi v3 only: the rows by state, each lane a spine (label and count)
  // and an ordinary list. The lane is derived from the status words WFE's
  // record gives; nothing is invented and no row is shown twice.
  private lanes(rows: ConversationRow[]): HTMLElement {
    const groups: Record<Lane, ConversationRow[]> = { wait: [], run: [], idle: [], done: [] }
    for (const r of rows) groups[laneOf(r)].push(r)
    return h('div.lanes', null, ...LANES.filter(l => groups[l.id].length).map(l =>
      h(`section.lane.lane-${l.id}` as 'section', { dataset: { lane: l.id }, 'aria-label': l.label },
        h('div.spine', { 'aria-hidden': 'true' }, l.label, h('i', null, String(groups[l.id].length))),
        h('ol.disc-list', null, groups[l.id].map(x => this.row(x))))))
  }

  private row(d: ConversationRow): HTMLElement {
    const s = d.mode === 'direct' && !d.overview && d.last ? { label: null, text: `${d.last.role === 'agent' ? `${nameOf(d.last.participant ?? d.last.author)}: ` : 'あなた: '}${d.last.text.split('\n')[0]!.slice(0, 120)}`, coverage: null } : summaryOf(d)
    const href = `?conv=${encodeURIComponent(d.id)}`
    const words = statusWords(d.status, nameOf)
    const action = actionWord(d, local.seen(d.id))
    const shape = d.mode === 'direct' ? `${d.participants.map(nameOf).join('')}と1対1` : d.mode === 'facilitated' ? `${d.facilitation ? nameOf(d.facilitation.workspace) : '進行役'}が進行` : '複数のプロジェクト'
    // The one leading is said by the shape, not listed again among those taking part.
    const taking = d.participants.filter(p => p !== d.facilitation?.workspace)
    return h(`li.disc-row${this.selecting ? '.selecting' : ''}${this.selected.has(d.id) ? '.is-selected' : ''}` as 'li', { dataset: { conversation: d.id, mode: d.mode }, style: isTsukuroi() ? `--c:${seamOf(d.participants[0] ?? '')};--c2:${seamOf(d.participants[1] ?? d.participants[0] ?? '')}` : '' },
      this.selecting ? h('label.sel', { title: d.state === 'closed' ? 'すでに終了しています' : '終了する会話に含める' },
        h('input.sel-box', { type: 'checkbox', checked: this.selected.has(d.id), disabled: this.closing, 'aria-label': `「${titleOf(d)}」を選ぶ`, onchange: (e: Event) => { if ((e.target as HTMLInputElement).checked) this.selected.add(d.id); else this.selected.delete(d.id); this.render() } })) : null,
      h('a.disc-link', { href, onclick: (e: MouseEvent) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); this.o.open(d.id) } },
        h('h3.d-title', null, titleOf(d)),
        h('p.d-summary', null, s.label ? h(`span.d-label${s.label === '依頼文の抜粋' ? '.is-brief' : ''}` as 'span', null, s.label) : null, h('span.d-text', null, s.text)),
        s.coverage ? h('p.d-coverage', null, s.coverage) : null,
        isTsukuroi() ? h('p.d-who', null, ...d.participants.flatMap(p => [seal(p, nameOf(p))]), h('span.d-who-names', null, d.participants.map(nameOf).join(' · '))) : null,
        h('p.d-status', null, ...words.map(w => h(`span.st-word.tone-${w.tone}` as 'span', null, w.text))),
        h('p.d-meta', null,
          h('span.d-shape', null, shape),
          d.mode !== 'direct' && taking.length ? h('span', null, taking.map(nameOf).join('、')) : null,
          h('span', null, `発言 ${d.count}`),
          h('span', null, h('time', { datetime: d.updated }, `更新 ${agoJa(d.updated)}`)),
          h('span.d-action', { 'aria-hidden': 'true' }, `${action} →`)),
        isTsukuroi() ? h('span.stub', { 'aria-hidden': 'true' }, h('time', { datetime: d.updated, class: Date.now() - Date.parse(d.updated) > 86400000 ? 'late' : '' }, agoJa(d.updated)), h('b', null, words.find(w => w.tone === 'you')?.text ?? words[0]!.text), h('span.no', null, `№${String(d.count).padStart(4, '0')}`)) : null,
        h('span.visually-hidden', null, `（${action}）`)))
  }
}
