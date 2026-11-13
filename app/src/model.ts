// Text and playback for the room: pure functions, no DOM. What a
// conversation's records mean is conversation.ts.

// ---- text --------------------------------------------------------------------------

export type Segment = { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string }

// Plain text with its http(s) links made openable. Markdown links
// `[label](url)` keep their label; bare URLs lose trailing punctuation that
// belongs to the sentence. Nothing else is interpreted: what the agent wrote
// is shown as written.
export function segments(text: string): Segment[] {
  const out: Segment[] = []
  // A URL is ASCII (anything else arrives percent-encoded), so it ends where
  // Japanese text resumes: "…/x。続き".
  const re = /\[([^\]\n]{1,200})\]\((https?:\/\/[!#-'*-~]+)\)|(https?:\/\/[!#-&(-;=?-_a-~]+)/g
  let last = 0
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let href = m[2] ?? m[3]!
    let label = m[1] ?? href
    let end = m.index + m[0].length
    if (!m[2]) {
      const trimmed = href.replace(/[.,;:!?。、）)\]]+$/, '')
      end -= href.length - trimmed.length
      href = label = trimmed
    }
    if (m.index > last) out.push({ kind: 'text', text: text.slice(last, m.index) })
    out.push({ kind: 'link', text: label, href })
    last = end
    re.lastIndex = end
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) })
  return out
}

export const KIND_WORDS: Record<string, string> = { reply: 'reply', question: 'question', progress: 'progress', result: 'result', synthesis: 'synthesis', announce: 'announcement', message: '' }

// ---- playback ----------------------------------------------------------------------

// Which of the agent's lines is on screen. Following the newest line, a new
// one is played as it arrives; reading an older one, new lines wait behind
// the ▶ with a count. `seen` is the newest line the person has had on screen.
export interface Cursor { index: number; following: boolean; seen: number }

export function place(c: Cursor | null, items: { id: number }[], seen: number): Cursor {
  if (!items.length) return { index: -1, following: true, seen }
  if (!c) {
    // Opening a conversation: the first line not yet seen, else the newest.
    const unseen = items.findIndex(m => m.id > seen)
    return { index: unseen < 0 ? items.length - 1 : unseen, following: unseen < 0 || unseen === items.length - 1, seen: Math.max(seen, items[unseen < 0 ? items.length - 1 : unseen]!.id) }
  }
  if (c.following) { const last = items.length - 1; return { index: last, following: true, seen: Math.max(c.seen, items[last]!.id) } }
  return { ...c, index: Math.min(c.index, items.length - 1) }
}

export function step(c: Cursor, items: { id: number }[], by: number): Cursor {
  if (!items.length) return c
  const index = Math.max(0, Math.min(items.length - 1, c.index + by))
  return { index, following: index === items.length - 1, seen: Math.max(c.seen, items[index]!.id) }
}

export const unseenAfter = (c: Cursor, items: { id: number }[]) => items.filter((m, i) => i > c.index && m.id > c.seen).length

// How much of a line is revealed after `ms` at `cps` characters per second
// (grapheme-safe, so an emoji or a combined character never shows half).
export function reveal(text: string, ms: number, cps: number): { shown: string; done: boolean } {
  if (cps <= 0) return { shown: text, done: true }
  const g = graphemes(text)
  const n = Math.floor((ms / 1000) * cps)
  return n >= g.length ? { shown: text, done: true } : { shown: g.slice(0, n).join(''), done: false }
}

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
export function graphemes(text: string): string[] {
  return segmenter ? Array.from(segmenter.segment(text), s => s.segment) : Array.from(text)
}
