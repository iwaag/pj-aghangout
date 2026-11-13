// Which look the page wears (Tsukuroi is now its v3 form). The original look is src/styles.css and is
// never edited for the new one; the Tsukuroi look (繕い電脳, "Mended Net") is
// src/tsukuroi.css, loaded only when it is chosen and scoped under
// html[data-ui="tsukuroi"]. The choice is asked on the very first page, kept
// in this browser (src/local.ts) and changed from the lobby's footer or with
// ?ui=old / ?ui=tsukuroi. Nothing but colour of presentation differs: the
// characters (names, portraits, rooms, words) are the same in both.
import * as local from './local.ts'
import { h } from './dom.ts'

export type Ui = local.UiVersion

// Seam colour = the speaker (Tsukuroi guide.md *Palette*). The three beyond
// Front and Forge are the guide's choice; a participant without one has no
// seam of its own and keeps the character's colour in the old look, a
// neutral thread in the new.
const SEAM: Record<string, string> = { front: '#ff6fae', forge: '#5bd48a', archsage: '#e8a33d', autolab: '#5aa9e6', ponderer: '#a58bff' }
const NEUTRAL = '#b9aebf'

let current: Ui = 'old'
export const isTsukuroi = () => current === 'tsukuroi'
export const seamOf = (workspace: string): string | null => current === 'tsukuroi' ? SEAM[workspace] ?? NEUTRAL : null
// Hanko (v3): one ink kanji per participant; the printed name always sits beside it.
const SEAL: Record<string, string> = { front: '前', forge: '鍛', archsage: '賢', autolab: '検', ponderer: '考' }
export const PERSON_SEAL = '君'
export const sealChar = (workspace: string, name: string): string => SEAL[workspace] ?? [...name][0] ?? '・'
// The seal element for the Tsukuroi list; null in the original look.
export function seal(workspace: string, name: string): HTMLElement | null {
  return current === 'tsukuroi' ? h('i.seal', { 'aria-hidden': 'true', style: `--c:${seamOf(workspace)}` }, sealChar(workspace, name)) : null
}
// The person's own seam: the counter's colour (guide.md: a project may give the user one, only one).
export const personSeam = (): string => current === 'tsukuroi' ? '#ff6fae' : '#ffffff'
export const shared = (): string | null => current === 'tsukuroi' ? SEAM.ponderer! : null

// The look for this load: ?ui= (remembered), else the remembered choice, else
// null — the chooser is shown.
export function chosen(): Ui | null {
  const q = new URLSearchParams(location.search).get('ui')
  if (q === 'old' || q === 'tsukuroi') { local.setUi(q); return q }
  return local.ui()
}

export async function apply(ui: Ui) {
  current = ui
  if (ui === 'tsukuroi') await import('./tsukuroi.css')
  document.documentElement.dataset.ui = ui
}

// Switching reloads, so no style of the other look is left behind.
export function choose(ui: Ui) {
  local.setUi(ui)
  const url = new URL(location.href)
  url.searchParams.delete('ui')
  location.replace(url)
}

// The first page: the two versions side by side, the new one first.
export function chooser(): HTMLElement {
  const option = (ui: Ui, title: string, sub: string, text: string, recommended = false) =>
    h(`button.ui-option.ui-${ui}` as 'button', { type: 'button', dataset: { ui }, onclick: () => choose(ui) },
      h('span.ui-swatches', { 'aria-hidden': 'true' }, ...(ui === 'tsukuroi' ? ['#16120e', '#efe3c4', '#ff6fae', '#5bd48a', '#e8a33d', '#5aa9e6', '#a58bff'] : ['#0b0e16', '#11151f', '#9fb7ff', '#8ef0b0', '#ffd36e']).map(c => h('i', { style: `background:${c}` }))),
      h('strong.ui-title', null, title, recommended ? h('span.ui-tag', null, '新しい') : null),
      h('span.ui-sub', null, sub),
      h('span.ui-text', null, text))
  return h('main.ui-chooser', null,
    h('h1', null, 'aghangout'),
    h('p.ui-lead', null, 'どちらの見た目で入りますか？ いつでもロビー下部の「表示」から切り替えられます。'),
    h('div.ui-options', null,
      option('tsukuroi', '繕い電脳（新版）', 'Tsukuroi v3 · Lit paper, punched ticket', '灯の紙、穿つ札（v3）。行灯のように内から灯る紙、切符の半券、判子、障子の格子、暖簾、縦書きの札、ニキシー管の数字。昭和の情報の道具と電子の部品が一つの素材になった暗い画面で、話し手ごとの色の継ぎ目から光が差します。', true),
      option('old', '従来版', 'Classic', '今までの見た目と動作のままです。')),
    h('p.ui-note', null, 'キャラクター（名前・絵・性格）はどちらも同じです。選んだ版はこのブラウザに覚えられます。'))
}

// The lobby's footer: which look this is and the way to the other.
export function switcher(): HTMLElement {
  const other: Ui = current === 'tsukuroi' ? 'old' : 'tsukuroi'
  return h('span.ui-switch', null, '表示: ', current === 'tsukuroi' ? '繕い電脳' : '従来版', ' · ',
    h('button.linklike.ui-switch-btn', { type: 'button', dataset: { ui: other }, onclick: () => choose(other) }, other === 'tsukuroi' ? '繕い電脳（新版）にする' : '従来版に戻す'))
}
