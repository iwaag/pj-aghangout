// Files on a message (workflow_editor p19; WFE docs/message-files.md): what
// the composer holds before sending, how a file is checked against WFE's
// published limits, how WFE's refusals read, and how a sent file is shown.
// WFE stores and associates; this client reads the limits it publishes and
// uses the routes it gives.

import type { ApiError, AttachmentFiles, FileAttachment, MessageAttachment, SendFile } from './api.ts'
import { h } from './dom.ts'

export function sizeWords(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`
}

// What can be sent at all: absent (an older WFE) or unavailable means no files.
export const canAttach = (f: AttachmentFiles | null | undefined): f is AttachmentFiles => !!f && f.available

// A file name WFE accepts: 1–255 characters, no / \ NUL or control characters.
// A pasted image often has no useful name, so it gets one from the time.
export function nameFor(file: { name: string; type: string }, limit: number, now = new Date()): string {
  let name = file.name.replace(/[\\/\u0000-\u001f\u007f]/g, '_').trim()
  if (!name || /^image\.(png|jpe?g|gif|webp)$/i.test(name)) {
    const p = (n: number) => String(n).padStart(2, '0')
    const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' } as Record<string, string>)[file.type] ?? 'bin'
    name = `clipboard-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}.${ext}`
  }
  if (name.length > limit) { const dot = name.lastIndexOf('.'); const ext = dot > 0 && name.length - dot <= 16 ? name.slice(dot) : ''; name = name.slice(0, limit - ext.length) + ext }
  return name
}

// Adds what fits within the limits; says, in words, what did not.
export function admit(have: File[], add: File[], limits: AttachmentFiles): { files: File[]; refused: string[] } {
  const files = [...have]
  const refused: string[] = []
  let total = files.reduce((n, f) => n + f.size, 0)
  for (const f of add) {
    if (files.length >= limits.files) refused.push(`「${f.name}」: 1 通に付けられるのは ${limits.files} 個までです`)
    else if (f.size > limits.fileBytes) refused.push(`「${f.name}」は ${sizeWords(f.size)} で、1 ファイルの上限 ${sizeWords(limits.fileBytes)} を超えています`)
    else if (total + f.size > limits.totalBytes) refused.push(`「${f.name}」を加えると合計が上限 ${sizeWords(limits.totalBytes)} を超えます`)
    else { files.push(f); total += f.size }
  }
  return { files, refused }
}

export async function toBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}

export async function toSendFiles(files: File[]): Promise<SendFile[]> {
  const out: SendFile[] = []
  for (const f of files) out.push({ name: f.name, base64: await toBase64(f), ...(f.type ? { mime: f.type } : {}) })
  return out
}

// WFE's refusals of a message with files, in words (its own text follows).
export function sendError(e: ApiError): string {
  const d = e.detail ?? {}
  switch (e.code) {
    case 'attachment-limit': return `添付が上限を超えています（${limitWords(String(d.limit ?? ''))}）。${e.message}`
    case 'storage-unavailable': return `ファイルの保存先がいま使えないため、ファイル付きでは送れません（${String(d.state ?? '')}）。ファイルを外せば文章だけは送れます。${e.message}`
    case 'token-conflict': return `この送信は別の内容で使われた識別子と衝突しました。編集して送り直してください。${e.message}`
    case 'invalid-attachment': return `${typeof d.file === 'number' ? `${d.file} 番目のファイル` : 'ファイル'}を WFE が受け付けませんでした。${e.message}`
    default: return e.message
  }
}
const limitWords = (l: string) => ({ files: '個数', fileBytes: '1 ファイルの大きさ', totalBytes: '合計の大きさ', requestBytes: '送信全体の大きさ' } as Record<string, string>)[l] ?? l

// ---- the composer's pending files ---------------------------------------------------------

export function pendingTray(files: File[], remove: (i: number) => void): HTMLElement | null {
  if (!files.length) return null
  return h('ul.pending-files', { 'aria-label': '送信前のファイル' }, ...files.map((f, i) => {
    const image = /^image\/(png|jpeg|gif|webp)$/.test(f.type)
    return h('li.pending-file', { dataset: { name: f.name } },
      image ? h('img.pf-thumb', { src: URL.createObjectURL(f), alt: '', onload: (e: Event) => URL.revokeObjectURL((e.target as HTMLImageElement).src) }) : h('span.pf-icon', { 'aria-hidden': 'true' }, '📄'),
      h('span.pf-name', { title: f.name }, f.name), h('span.pf-size', null, sizeWords(f.size)),
      h('button.x', { type: 'button', 'aria-label': `${f.name} を外す`, onclick: () => remove(i) }, '✕'))
  }))
}

// ---- the files a sent message carries -----------------------------------------------------

export const filesOf = (list: MessageAttachment[] | undefined): FileAttachment[] => (list ?? []).filter((a): a is FileAttachment => a.kind === 'file')

// Each message shows its own files: an image WFE says may be previewed inline,
// anything else as a name with its size and an original download. The URLs
// are WFE's (`api`), never built from the name.
export function messageFiles(list: MessageAttachment[] | undefined, url: (a: FileAttachment, download: boolean) => string): HTMLElement | null {
  const files = filesOf(list)
  if (!files.length) return null
  const box = h('ul.m-files', { 'aria-label': '添付ファイル' })
  for (const a of files) {
    const item = h('li.m-file', { dataset: { id: a.id, name: a.name } })
    const note = h('span.mf-problem', { role: 'status' })
    if (a.preview === 'image') {
      item.append(h('a.mf-image', { href: url(a, false), target: '_blank', rel: 'noopener', title: a.name },
        h('img', { src: url(a, false), alt: a.name, loading: 'lazy', onerror: () => { note.textContent = '画像を読み込めませんでした（保存先に無い、または内容が記録と違う可能性があります）' } })))
    }
    item.append(h('span.mf-line', null,
      h('span.mf-name', null, a.name), h('span.mf-size', null, sizeWords(a.bytes)),
      h('a.mf-download', { href: url(a, true), download: a.name, title: '元のファイルをダウンロード' }, 'ダウンロード')), note)
    box.append(item)
  }
  return box
}

