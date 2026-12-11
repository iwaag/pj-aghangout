// What the challenge feature needs besides its components (challenge p1, p3): the state words, the
// sizes, the files chosen for a trial (a folder keeps its tree), and what WFE accepts as a path in one.
import type { Challenge, StateKind } from '../../api.ts'

export const STATE_JA: Record<string, string> = { open: '未解決', resolved: '解決済み', withdrawn: '取り下げ' }
export const KIND_JA: Record<StateKind | 'all', string> = { open: '未解決', resolved: '解決済み', withdrawn: '取り下げ', custom: '独自', unspecified: '未指定', all: 'すべて' }
export const OP_JA: Record<string, string> = { pending: '公開待ち', unsynced: '未同期', conflict: '競合', refused: '書き込めません', discarded: '破棄', published: '公開済み' }
export const short = (c: string | null | undefined) => c ? c.slice(0, 7) : '—'
export const kb = (n: number) => n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
// A state as it is: the standard ones in words, any other as written, none as unspecified.
export const stateText = (s: string | null) => s === null ? '未指定' : STATE_JA[s] ?? `${s}（独自）`
export const kindOf = (s: string | null): StateKind => s === null ? 'unspecified' : s in STATE_JA ? s as StateKind : 'custom'
export const titleOf = (c: Pick<Challenge, 'id' | 'title' | 'summary'>) => c.summary ? c.title : `${c.id}（要約なし）`

export function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

// A message to start a record from: its words and where they were said.
export interface FromMessage { conversation: string; message: number; author: string; at: string; text: string; projects: string[] }

// A file keeps its place in what was chosen: a folder (picked or dropped) brings its tree, with paths
// relative to it — its contents land in the trial's directory as they are in the folder, as
// `wfe challenge publish <dir>` puts them. A single file is its name. Nothing is renamed.
export interface Chosen { name: string; file: File }
// What WFE accepts as a path inside a trial (docs/challenges.md): relative, no empty, ".", ".." or ".git"
// segment, no control characters, quotes or backslashes.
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
export const JUNK = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini'])
// A picked folder: each file's path below the folder itself.
export const fromFolder = (files: File[]): Chosen[] => files.map(f => ({ name: (f.webkitRelativePath || f.name).split('/').slice(1).join('/') || f.name, file: f }))
// A drop: files by name, folders by their tree (below the folder itself).
export async function fromDrop(dt: DataTransfer): Promise<Chosen[]> {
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
