// Message files in the fixture (workflow_editor p19; WFE docs/message-files.md,
// fixtures/message-files.json): the limits it publishes, validation with
// WFE's error shapes, the submit token as the operation (same payload: the
// accepted message again; other content: token-conflict), the attachment
// records and the retrieval route with its headers. Bytes are kept in memory.
//
// Controls: POST /fixture/files {mode: 'on' | 'absent' | 'unavailable',
// fail: {status, code, count}} (absent: an older WFE without attachmentFiles;
// fail: the next file posts are refused with that error), GET
// /fixture/file-posts lists every post that carried files, as received.

import { createHash } from 'node:crypto'
import type { ServerResponse } from 'node:http'

export const LIMITS = { files: 20, fileBytes: 33554432, totalBytes: 67108864, requestBytes: 90527062, nameLength: 255 }
interface Stored { id: string; name: string; mime: string | null; bytes: number; sha256: string; data: Buffer; preview: 'image' | 'text' | null }
type Refusal = { status: number; body: { error: string; detail: Record<string, unknown> } }

let mode: 'on' | 'absent' | 'unavailable' = 'on'
let failing: { status: number; body: Refusal['body']; count: number } | null = null
const kept = new Map<string, Stored[]>() // conversation:message
const operations = new Map<string, string>() // conversation:token → digest
const received: unknown[] = []
let seq = 1

export function info() {
  if (mode === 'absent') return undefined
  return { available: mode === 'on', problem: mode === 'on' ? null : 'no destination for message files is configured here (attachments.json)', ...LIMITS }
}

export function control(b: Record<string, unknown>) {
  if (b.mode === 'on' || b.mode === 'absent' || b.mode === 'unavailable') mode = b.mode
  const f = b.fail as { status?: number; code?: string; count?: number; error?: string; detail?: Record<string, unknown> } | undefined
  if (f) failing = { status: f.status ?? 503, count: f.count ?? 1, body: { error: f.error ?? `fixture: ${f.code ?? 'storage-unavailable'}`, detail: { code: f.code ?? 'storage-unavailable', ...(f.detail ?? {}) } } }
  if (b.reset) { mode = 'on'; failing = null; received.length = 0 }
  return { mode, failing: failing?.count ?? 0 }
}
export const posts = () => received

const previewOf = (name: string, data: Buffer): 'image' | 'text' | null => {
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image'
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) || data.subarray(0, 4).toString('latin1') === 'GIF8') return 'image'
  return /\.(txt|md|csv|log|json)$/i.test(name) ? 'text' : null
}

// The digest of a submission: text, each file's name, hint, size and hash in order, and the routing.
const digestOf = (b: Record<string, unknown>, files: Stored[] | null) =>
  createHash('sha256').update(JSON.stringify([b.text ?? '', files?.map(f => [f.name, f.mime, f.bytes, f.sha256]) ?? [], b.challenges ?? [], b.to ?? [], b.runs ?? [], b.re ?? [], b.with ?? null, b.title ?? null, b.via ?? null])).digest('hex')

// Files of a post. null: the post carries none; a refusal; or the files.
export function receive(conv: string, b: Record<string, unknown>): { files: Stored[] | null; digest: string } | Refusal {
  const raw = b.files
  if (raw !== undefined && !Array.isArray(raw)) return { status: 400, body: { error: 'files must be a list', detail: { code: 'invalid-attachment' } } }
  const list = (raw ?? []) as Record<string, unknown>[]
  if (list.length) {
    received.push({ conversation: conv, token: b.token, text: b.text ?? '', files: list.map(f => ({ name: f.name, mime: f.mime ?? null, base64: f.base64 })) })
    if (failing && failing.count > 0) { failing.count--; return { status: failing.status, body: failing.body } }
    if (mode !== 'on') return { status: 503, body: { error: 'message files cannot be stored now: no destination is configured', detail: { code: 'storage-unavailable', state: 'unconfigured' } } }
    if (list.length > LIMITS.files) return { status: 413, body: { error: `${list.length} files; at most ${LIMITS.files}`, detail: { code: 'attachment-limit', limit: 'files', actual: list.length } } }
  }
  const files: Stored[] = []
  let total = 0
  for (const [i, f] of list.entries()) {
    const name = f?.name
    if (typeof name !== 'string' || !name || name.length > LIMITS.nameLength || /[\\/\u0000-\u001f\u007f]/.test(name) || typeof f.base64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(f.base64))
      return { status: 400, body: { error: `file ${i + 1}${typeof name === 'string' ? ` (${name})` : ''} is not acceptable`, detail: { code: 'invalid-attachment', file: i + 1 } } }
    const data = Buffer.from(f.base64, 'base64')
    if (data.length > LIMITS.fileBytes) return { status: 413, body: { error: `file ${i + 1} (${name}) is ${data.length} bytes; one file may be ${LIMITS.fileBytes}`, detail: { code: 'attachment-limit', limit: 'fileBytes', actual: data.length, file: i + 1 } } }
    total += data.length
    if (total > LIMITS.totalBytes) return { status: 413, body: { error: `the files total ${total} bytes; at most ${LIMITS.totalBytes}`, detail: { code: 'attachment-limit', limit: 'totalBytes', actual: total } } }
    files.push({ id: `f-${String(seq++).padStart(4, '0')}${createHash('sha256').update(data).digest('hex').slice(0, 16)}`, name, mime: typeof f.mime === 'string' ? f.mime : null, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'), data, preview: previewOf(name, data) })
  }
  const digest = digestOf(b, list.length ? files : null)
  const before = operations.get(`${conv}:${b.token}`)
  if (before && before !== digest) return { status: 409, body: { error: `token ${b.token} was already used for another submission`, detail: { code: 'token-conflict', operation: 1 } } }
  return { files: list.length ? files : null, digest }
}
export const isRefusal = (r: unknown): r is Refusal => !!r && typeof r === 'object' && 'status' in r

export function accept(conv: string, token: string, message: number, digest: string, files: Stored[] | null) {
  operations.set(`${conv}:${token}`, digest)
  if (files) kept.set(`${conv}:${message}`, files)
}

export function views(conv: string, message: number, base: string) {
  return (kept.get(`${conv}:${message}`) ?? []).map((f, i) => ({
    kind: 'file', id: f.id, bundle: 'b-fixture', conversation: conv, message, ordinal: i + 1, name: f.name, mime: f.mime, bytes: f.bytes, sha256: f.sha256,
    ref: `shared://agshare/conversations/${conv}/attachments/b-fixture/${f.id}`, preview: f.preview,
    api: `api/conversations/${conv}/messages/${message}/attachments/${f.id}`, url: `${base}api/conversations/${conv}/messages/${message}/attachments/${f.id}`,
  }))
}

// GET api/conversations/<id>/messages/<n>/attachments[/<attachment>][?download=1]
export function route(res: ServerResponse, conv: string, message: number, attachment: string | undefined, download: boolean, head = false) {
  const list = kept.get(`${conv}:${message}`) ?? []
  const refuse = (status: number, code: string, error: string) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error, detail: { code } })) }
  if (!attachment) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ conversation: conv, message, attachments: views(conv, message, '') })) }
  const f = list.find(x => x.id === attachment)
  if (!f) return refuse(404, 'attachment-not-found', `message #${message} of ${conv} has no attachment ${attachment}`)
  const inline = f.preview !== null && !download
  res.writeHead(200, {
    'content-type': f.preview === 'image' ? (f.data[0] === 0x89 ? 'image/png' : f.data[0] === 0xff ? 'image/jpeg' : 'image/gif') : f.preview === 'text' ? 'text/plain; charset=utf-8' : 'application/octet-stream',
    'content-length': String(f.bytes), 'x-content-type-options': 'nosniff', 'content-security-policy': 'sandbox',
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'x-attachment-sha256': f.sha256, 'cache-control': 'no-store',
  })
  res.end(head ? undefined : f.data)
}
