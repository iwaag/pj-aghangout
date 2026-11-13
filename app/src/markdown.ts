// A small Markdown reader for summaries someone wrote (challenge p3): the
// common blocks (headings, paragraphs, lists, quotes, fenced code, rules) and
// inline marks (code, bold, italic, links, images). It builds DOM nodes only —
// never HTML from the text — so whatever a summary holds is shown as text,
// not run. Where a link or an image points is the caller's decision
// (`resolve`): a file of the challenge at the viewed revision, a page
// elsewhere, or nothing (then the words stay as text).
import { h } from './dom.ts'

export type Media = 'image' | 'audio' | 'video' | null
export type Target =
  | { kind: 'file'; name: string; url: string; download: string; media: Media; missing: boolean }
  | { kind: 'external'; href: string }

const AUDIO = /\.(wav|mp3|ogg|oga|m4a|flac|opus|aac)$/i
const VIDEO = /\.(mp4|webm|mov)$/i
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg)$/i
export const mediaOf = (name: string): Media => IMAGE.test(name) ? 'image' : AUDIO.test(name) ? 'audio' : VIDEO.test(name) ? 'video' : null

// A file shown where it is linked: an image, a player, or a link and its download.
export function fileView(t: Extract<Target, { kind: 'file' }>, label: string): HTMLElement {
  const open = h('a.md-file', { href: t.url, target: '_blank', rel: 'noopener', dataset: { name: t.name } }, `${label}${t.missing ? '（この版にはありません）' : ''} ↗`)
  const down = h('a.md-download', { href: t.download, download: t.name.split('/').pop() ?? 'file', 'aria-label': `${t.name} をダウンロード` }, '⬇')
  if (t.missing) return h('span.md-filebox.missing', null, open)
  if (t.media === 'image') return h('span.md-filebox', null, h('a', { href: t.url, target: '_blank', rel: 'noopener' }, h('img.md-img', { src: t.url, alt: label, loading: 'lazy', dataset: { name: t.name } })), h('span.md-cap', null, open, ' ', down))
  if (t.media === 'audio') return h('span.md-filebox', null, h('audio.md-audio', { controls: true, preload: 'none', src: t.url, dataset: { name: t.name } }), h('span.md-cap', null, open, ' ', down))
  if (t.media === 'video') return h('span.md-filebox', null, h('video.md-video', { controls: true, preload: 'metadata', src: t.url, dataset: { name: t.name } }), h('span.md-cap', null, open, ' ', down))
  return h('span.md-filebox.inline', null, open, ' ', down)
}

type Resolve = (target: string) => Target | null

function inline(text: string, resolve: Resolve): (Node | string)[] {
  const out: (Node | string)[] = []
  // Code first (nothing inside it is a mark), then images, links, bold, italic, bare URLs.
  const re = /(`+)([\s\S]*?)\1|!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|\[([^\]]+)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|(?<![A-Za-z0-9])_([^_\s][^_]*)_(?![A-Za-z0-9])|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?、。」）])/g
  let last = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index))
    last = m.index! + m[0].length
    if (m[1]) out.push(h('code', null, m[2]!))
    else if (m[4] !== undefined) {
      const t = resolve(m[4])
      const alt = m[3] || m[4]
      out.push(t?.kind === 'file' ? fileView(t, alt) : t?.kind === 'external' ? h('a', { href: t.href, target: '_blank', rel: 'noopener' }, `画像: ${alt} ↗`) : m[0])
    } else if (m[6] !== undefined) {
      const t = resolve(m[6])
      const label = inline(m[5]!, resolve)
      if (t?.kind === 'file') out.push(t.media ? fileView(t, m[5]!) : h('span.md-filebox.inline', null, h('a.md-file', { href: t.url, target: '_blank', rel: 'noopener', dataset: { name: t.name } }, ...label, t.missing ? '（この版にはありません）' : '', ' ↗'), t.missing ? null : h('a.md-download', { href: t.download, download: t.name.split('/').pop() ?? 'file', 'aria-label': `${t.name} をダウンロード` }, ' ⬇')))
      else if (t?.kind === 'external') out.push(h('a', { href: t.href, target: '_blank', rel: 'noopener' }, ...label))
      else out.push(...label)
    } else if (m[7] !== undefined || m[8] !== undefined) out.push(h('strong', null, ...inline(m[7] ?? m[8]!, resolve)))
    else if (m[9] !== undefined || m[10] !== undefined) out.push(h('em', null, ...inline(m[9] ?? m[10]!, resolve)))
    else if (m[11]) out.push(h('a', { href: m[11], target: '_blank', rel: 'noopener' }, m[11]))
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

const LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/

export function renderMarkdown(text: string, resolve: Resolve): HTMLElement {
  const root = h('div.md')
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  let para: string[] = []
  const flush = () => { if (para.length) { root.append(h('p', null, ...para.flatMap((l, k) => k ? [h('br'), ...inline(l, resolve)] : inline(l, resolve)))); para = [] } }
  while (i < lines.length) {
    const line = lines[i]!
    const fence = /^\s*(```+|~~~+)\s*([\w-]*)\s*$/.exec(line)
    if (fence) {
      flush()
      const end = lines.findIndex((l, k) => k > i && l.trim().startsWith(fence[1]!))
      const body = lines.slice(i + 1, end < 0 ? lines.length : end)
      root.append(h('pre', null, h('code', fence[2] ? { dataset: { lang: fence[2] } } : null, body.join('\n'))))
      i = end < 0 ? lines.length : end + 1
      continue
    }
    const head = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (head) { flush(); root.append(h(`h${Math.min(6, head[1]!.length + 2)}` as 'h3', { class: 'md-h' }, ...inline(head[2]!, resolve))); i++; continue }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); root.append(h('hr')); i++; continue }
    if (/^\s*>/.test(line)) {
      flush()
      const q: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i]!)) q.push(lines[i++]!.replace(/^\s*>\s?/, ''))
      root.append(h('blockquote', null, ...renderMarkdown(q.join('\n'), resolve).childNodes))
      continue
    }
    const item = LIST.exec(line)
    if (item) {
      flush()
      const ordered = /\d/.test(item[2]!)
      const list = h(ordered ? 'ol' : 'ul', null)
      while (i < lines.length) {
        const it = LIST.exec(lines[i]!)
        if (!it) break
        const parts = [it[3]!]
        i++
        // Continuation lines (indented, not a new item) belong to the item.
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]!) && !LIST.exec(lines[i]!)) parts.push(lines[i++]!.trim())
        const li = h('li')
        parts.forEach((p, k) => { if (k) li.append(h('br')); li.append(...inline(p, resolve)) })
        list.append(li)
      }
      root.append(list)
      continue
    }
    if (!line.trim()) { flush(); i++; continue }
    para.push(line)
    i++
  }
  flush()
  return root
}

// Paths inside a repository, '/'-separated: `base` is a directory.
export function joinPath(base: string, rel: string): string | null {
  const out = base ? base.split('/') : []
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') { if (!out.length) return null; out.pop() } else out.push(seg)
  }
  return out.join('/')
}
export const dirOf = (p: string) => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''
