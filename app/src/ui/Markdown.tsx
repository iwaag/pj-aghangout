// A small Markdown reader for summaries someone wrote (challenge p3), as React nodes (refactor_aghangout p3):
// the common blocks (headings, paragraphs, lists, quotes, fenced code, rules) and inline marks (code, bold,
// italic, links, images). Text is always given to React as text — never as HTML — so whatever a summary
// holds is shown, not run. Where a link or an image points is the caller's decision (`resolve`): a file of
// the challenge at the viewed revision, a page elsewhere, or nothing (then the words stay as text).
// The pure path helpers stay in markdown.ts.
import type { ReactNode } from 'react'
import type { Target } from '../markdown.ts'

type Resolve = (target: string) => Target | null
type FileTarget = Extract<Target, { kind: 'file' }>

// A file shown where it is linked: an image, a player, or a link and its download.
export function FileView({ t, label }: { t: FileTarget; label: string }) {
  const open = <a className="md-file" href={t.url} target="_blank" rel="noopener" data-name={t.name}>{`${label}${t.missing ? '（この版にはありません）' : ''} ↗`}</a>
  const down = <a className="md-download" href={t.download} download={t.name.split('/').pop() ?? 'file'} aria-label={`${t.name} をダウンロード`}>⬇</a>
  if (t.missing) return <span className="md-filebox missing">{open}</span>
  if (t.media === 'image') return <span className="md-filebox"><a href={t.url} target="_blank" rel="noopener"><img className="md-img" src={t.url} alt={label} loading="lazy" data-name={t.name} /></a><span className="md-cap">{open} {down}</span></span>
  if (t.media === 'audio') return <span className="md-filebox"><audio className="md-audio" controls preload="none" src={t.url} data-name={t.name} /><span className="md-cap">{open} {down}</span></span>
  if (t.media === 'video') return <span className="md-filebox"><video className="md-video" controls preload="metadata" src={t.url} data-name={t.name} /><span className="md-cap">{open} {down}</span></span>
  return <span className="md-filebox inline">{open} {down}</span>
}

const INLINE = /(`+)([\s\S]*?)\1|!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|\[([^\]]+)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|(?<![A-Za-z0-9])_([^_\s][^_]*)_(?![A-Za-z0-9])|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?、。」）])/g

function inline(text: string, resolve: Resolve, key = ''): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let k = 0
  const id = () => `${key}.${k++}`
  for (const m of text.matchAll(INLINE)) {
    if (m.index! > last) out.push(text.slice(last, m.index))
    last = m.index! + m[0].length
    if (m[1]) out.push(<code key={id()}>{m[2]!}</code>)
    else if (m[4] !== undefined) {
      const t = resolve(m[4])
      const alt = m[3] || m[4]
      out.push(t?.kind === 'file' ? <FileView key={id()} t={t} label={alt} /> : t?.kind === 'external' ? <a key={id()} href={t.href} target="_blank" rel="noopener">画像: {alt} ↗</a> : m[0])
    } else if (m[6] !== undefined) {
      const t = resolve(m[6])
      const label = inline(m[5]!, resolve, id())
      if (t?.kind === 'file') {
        out.push(t.media ? <FileView key={id()} t={t} label={m[5]!} />
          : <span key={id()} className="md-filebox inline"><a className="md-file" href={t.url} target="_blank" rel="noopener" data-name={t.name}>{label}{t.missing ? '（この版にはありません）' : ''} ↗</a>
            {t.missing ? null : <a className="md-download" href={t.download} download={t.name.split('/').pop() ?? 'file'} aria-label={`${t.name} をダウンロード`}> ⬇</a>}</span>)
      } else if (t?.kind === 'external') out.push(<a key={id()} href={t.href} target="_blank" rel="noopener">{label}</a>)
      else out.push(...label)
    } else if (m[7] !== undefined || m[8] !== undefined) out.push(<strong key={id()}>{inline(m[7] ?? m[8]!, resolve, id())}</strong>)
    else if (m[9] !== undefined || m[10] !== undefined) out.push(<em key={id()}>{inline(m[9] ?? m[10]!, resolve, id())}</em>)
    else if (m[11]) out.push(<a key={id()} href={m[11]} target="_blank" rel="noopener">{m[11]}</a>)
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

const LIST = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/

function blocks(text: string, resolve: Resolve, key = 'b'): ReactNode[] {
  const out: ReactNode[] = []
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  let para: string[] = []
  const id = () => `${key}.${out.length}`
  const flush = () => {
    if (!para.length) return
    const k = id()
    out.push(<p key={k}>{para.flatMap((l, n) => n ? [<br key={`${k}.br${n}`} />, ...inline(l, resolve, `${k}.${n}`)] : inline(l, resolve, `${k}.${n}`))}</p>)
    para = []
  }
  while (i < lines.length) {
    const line = lines[i]!
    const fence = /^\s*(```+|~~~+)\s*([\w-]*)\s*$/.exec(line)
    if (fence) {
      flush()
      const end = lines.findIndex((l, n) => n > i && l.trim().startsWith(fence[1]!))
      const body = lines.slice(i + 1, end < 0 ? lines.length : end)
      out.push(<pre key={id()}><code data-lang={fence[2] || undefined}>{body.join('\n')}</code></pre>)
      i = end < 0 ? lines.length : end + 1
      continue
    }
    const head = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    if (head) {
      flush()
      const level = Math.min(6, head[1]!.length + 2)
      const k = id()
      const kids = inline(head[2]!, resolve, k)
      out.push(level === 3 ? <h3 key={k} className="md-h">{kids}</h3> : level === 4 ? <h4 key={k} className="md-h">{kids}</h4> : level === 5 ? <h5 key={k} className="md-h">{kids}</h5> : <h6 key={k} className="md-h">{kids}</h6>)
      i++
      continue
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); out.push(<hr key={id()} />); i++; continue }
    if (/^\s*>/.test(line)) {
      flush()
      const q: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i]!)) q.push(lines[i++]!.replace(/^\s*>\s?/, ''))
      const k = id()
      out.push(<blockquote key={k}>{blocks(q.join('\n'), resolve, k)}</blockquote>)
      continue
    }
    const item = LIST.exec(line)
    if (item) {
      flush()
      const ordered = /\d/.test(item[2]!)
      const items: ReactNode[] = []
      const k = id()
      while (i < lines.length) {
        const it = LIST.exec(lines[i]!)
        if (!it) break
        const parts = [it[3]!]
        i++
        // Continuation lines (indented, not a new item) belong to the item.
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]!) && !LIST.exec(lines[i]!)) parts.push(lines[i++]!.trim())
        const ik = `${k}.${items.length}`
        items.push(<li key={ik}>{parts.flatMap((p, n) => n ? [<br key={`${ik}.br${n}`} />, ...inline(p, resolve, `${ik}.${n}`)] : inline(p, resolve, `${ik}.${n}`))}</li>)
      }
      out.push(ordered ? <ol key={k}>{items}</ol> : <ul key={k}>{items}</ul>)
      continue
    }
    if (!line.trim()) { flush(); i++; continue }
    para.push(line)
    i++
  }
  flush()
  return out
}

export function Markdown({ text, resolve }: { text: string; resolve: Resolve }) {
  return <div className="md">{blocks(text, resolve)}</div>
}
