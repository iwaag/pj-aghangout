// Braindumps of the catalog cited with a message (WFE docs/mycatalog.md
// *Citing a braindump*, agdev user_catalog p4). A braindump is free text on
// what the person wants and why; citing one gives whoever the message reaches
// its text as it is now, with its review and the projects grounded on it, as
// the ground the words stand on. It is offered beside challenges and never
// required. Braindumps are read from WFE's api/catalog and written on WFE's
// Catalog page; nothing of them is kept here except what the composer holds.
import type { Api, BraindumpAttachment, CatalogBraindump } from './api.ts'
import { clear, h } from './dom.ts'
import * as local from './local.ts'

const short = (c: string) => c.slice(0, 7)

export interface CitePanelOptions {
  api: Api
  home: string // WFE's base: its Catalog page is where a braindump is read whole
  cited: () => local.Cited[]
  setCited: (list: local.Cited[]) => void
}

// The catalog's braindumps, each with its title and excerpt, to cite or not.
export class CitePanel {
  readonly el = h('div.cite-panel')
  private list: CatalogBraindump[] | null = null
  private problem: string | null = null
  private loaded = false
  private filter = h('input.cite-filter', { type: 'search', placeholder: '絞り込み', 'aria-label': 'ブレインダンプを絞り込む' })
  private o: CitePanelOptions
  constructor(o: CitePanelOptions) {
    this.o = o
    this.filter.addEventListener('input', () => this.render())
    this.render()
  }
  refresh() { if (!this.loaded) void this.load(); else this.render() }
  private async load() {
    this.loaded = true
    try { this.list = await this.o.api.braindumps(); this.problem = this.list ? null : 'この WFE にはカタログがありません' } catch (e) { this.problem = (e as Error).message; this.loaded = false }
    this.render()
  }
  private render() {
    const cited = this.o.cited()
    const q = this.filter.value.trim().toLowerCase()
    const rows = (this.list ?? []).filter(b => !q || `${b.id} ${b.title} ${b.excerpt}`.toLowerCase().includes(q))
    const had = document.activeElement === this.filter
    clear(this.el)
    this.el.append(...[
      h('h2', null, 'ブレインダンプ'),
      h('p.cite-help', null, 'カタログのブレインダンプ（やりたいこととその理由）を、この発言の拠り所として引用できます。届いた相手には、送信時点の本文・レビュー・それを根拠にするプロジェクト名が渡ります。全部を実行せよという指示ではありません。引用は任意です。'),
      h('div.cite-tools', null, this.filter, h('a', { href: `${this.o.home}#/catalog`, target: '_blank', rel: 'noopener' }, 'カタログを開く ↗')),
      this.problem ? h('p.notice', null, this.problem) : null,
      !this.problem && this.list === null ? h('p.cite-help', null, '読み込み中…') : null,
      ...rows.map(b => {
        const on = cited.some(c => c.id === b.id)
        return h('article.cite-item', { dataset: { id: b.id } },
          h('div.cite-head', null, h('strong', null, b.title), h('code', null, b.id)),
          h('p.cite-excerpt', null, b.excerpt),
          h('button.cite-toggle', { type: 'button', 'aria-pressed': String(on), onclick: () => { this.o.setCited(on ? cited.filter(c => c.id !== b.id) : [...cited, { id: b.id, title: b.title }]); this.render() } }, on ? '引用を外す' : '引用する'))
      }),
      this.list && !rows.length ? h('p.cite-help', null, q ? '該当するブレインダンプはありません' : 'ブレインダンプはまだありません') : null].filter((x): x is HTMLElement => !!x))
    if (had) this.filter.focus()
  }
}

// What the composer cites, until the message is sent.
export function citeTray(items: local.Cited[], o: { remove: (id: string) => void }): HTMLElement | null {
  if (!items.length) return null
  return h('div.attach-tray.cite-tray', { 'aria-label': '引用するブレインダンプ' }, h('span.to-label', null, '引用:'),
    ...items.map(a => h('span.attach-chip.cite-chip', { dataset: { id: a.id } },
      h('span.attach-open', { title: '送信時点のカタログの版で引用されます' }, `ブレインダンプ ${a.id}${a.title && a.title !== a.id ? `「${a.title}」` : ''}`),
      h('button.x', { type: 'button', 'aria-label': `${a.id} の引用を外す`, onclick: () => o.remove(a.id) }, '✕'))))
}

export const citeLabel = (a: BraindumpAttachment) => `引用 ${a.id}「${a.title}」`
export const citeNote = (a: BraindumpAttachment) => a.removed ? '・その後カタログから削除' : a.changed ? `・その後変更あり（${a.changed.author} ${a.changed.at.slice(0, 10)}）` : ''

// What a sent message cited: the catalog version it was cited at, and whether the text changed since.
export function messageCites(list: BraindumpAttachment[] | undefined, home: string): HTMLElement | null {
  if (!list?.length) return null
  return h('div.m-attach.m-cites', null, ...list.map(a => h('a.attach-sent.cite-sent', { href: `${home}#/catalog`, target: '_blank', rel: 'noopener', dataset: { id: a.id, commit: a.commit }, title: '引用されたのは送信時点の版です。カタログで現在の本文を開きます' },
    citeLabel(a), h('span.attach-ver', null, ` 送信時の版 ${short(a.commit)}${citeNote(a)}`))))
}
