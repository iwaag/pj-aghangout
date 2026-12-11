// Where a summary's links and images point (challenge p3): the media kind of a file by its name, and paths
// inside a repository resolved against a summary's directory. Pure functions (test/markdown.test.ts); the
// reader itself is ui/Markdown.tsx, which renders text as text and asks its caller where a link points.
export type Media = 'image' | 'audio' | 'video' | null
export type Target =
  | { kind: 'file'; name: string; url: string; download: string; media: Media; missing: boolean }
  | { kind: 'external'; href: string }

const AUDIO = /\.(wav|mp3|ogg|oga|m4a|flac|opus|aac)$/i
const VIDEO = /\.(mp4|webm|mov)$/i
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg)$/i
export const mediaOf = (name: string): Media => IMAGE.test(name) ? 'image' : AUDIO.test(name) ? 'audio' : VIDEO.test(name) ? 'video' : null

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
