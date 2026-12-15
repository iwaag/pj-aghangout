// Recommended tags of the new-braindump screen, built the way agdevgui's catalog view builds them (`tagChoicesOf`):
// the tags in use in the person's catalog, most used first, then fixed examples, deduplicated ignoring case;
// each with a short meaning and what the person's adopted tag rule makes follow from it. Display only.
import type { CatalogTags } from '../../api.ts'

const EXAMPLE_TAGS = ['mybraindump', 'style', 'desire', 'bounty', 'public', 'private']
const HINTS: Record<string, string> = {
  mybraindump: 'おすすめ：タグや書き方など、あなたの流儀を書くブレインダンプ。エージェントはあなたの決めごととして読みます（設定は変えません）',
  style: '開発をどう進めたいか', desire: '実現してほしい具体的なこと', bounty: '誰かにやってほしいこと',
  public: '公開してよいもの', private: '内部に留めたいもの', todo: '自分でやるつもりのこと', mystyle: '自分の開発の仕方',
}
export interface TagChoice { tag: string; meaning: string; recommended: boolean }

export const normalizeTag = (t: string) => t.trim().replace(/^#/, '')
export const tagList = (s: string) => { const seen = new Set<string>(); return s.split(/[\s,、]+/).map(normalizeTag).filter(t => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase())) }

export function tagChoices(c: CatalogTags | null): TagChoice[] {
  const inUse = new Map<string, { tag: string; n: number }>()
  for (const b of c?.braindumps ?? []) for (const t of b.tags) { const k = t.toLowerCase(); inUse.set(k, { tag: inUse.get(k)?.tag ?? t, n: (inUse.get(k)?.n ?? 0) + 1 }) }
  const order = [...[...inUse.values()].sort((a, b) => b.n - a.n).map(x => x.tag), ...EXAMPLE_TAGS]
  const seen = new Set<string>(), out: TagChoice[] = []
  for (const t of order) {
    const k = t.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    const r = (c?.rules ?? []).find(x => x.kind === 'tag' && x.tag && x.tag.toLowerCase() === k)
    const follows = r ? (r.follows === 'never-publish' ? 'あなたのルール：公開しない' : 'あなたのルール：公開リストの候補（これだけでは公開されません）') : ''
    const meaning = HINTS[k] ?? (inUse.has(k) ? `${inUse.get(k)!.n} 件のブレインダンプで使用中` : 'タグ')
    out.push({ tag: inUse.get(k)?.tag ?? t, meaning: follows ? `${meaning} — ${follows}` : meaning, recommended: k === 'mybraindump' })
  }
  return out
}
