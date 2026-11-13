// Files of a message not yet confirmed (workflow_editor p19): a browser cannot
// keep megabytes in localStorage, so the Files themselves wait in IndexedDB
// (and in memory), keyed by the outbox token or by the composer's
// conversation. Like everything in local.ts it is not authoritative and the
// page works when storage is unavailable.

const memory = new Map<string, File[]>()
type Stored = { name: string; type: string; modified: number; bytes: ArrayBuffer }
let db: Promise<IDBDatabase | null> | null = null

function open(): Promise<IDBDatabase | null> {
  db ??= new Promise(resolve => {
    try {
      const r = indexedDB.open('aghangout-files', 1)
      r.onupgradeneeded = () => r.result.createObjectStore('files')
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => resolve(null)
    } catch { resolve(null) }
  })
  return db
}

async function tx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const d = await open()
  if (!d) return null
  return new Promise(resolve => {
    try {
      const r = f(d.transaction('files', mode).objectStore('files'))
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => resolve(null)
    } catch { resolve(null) }
  })
}

export async function keepFiles(key: string, files: File[]): Promise<void> {
  if (!files.length) return dropFiles(key)
  memory.set(key, files)
  // plain bytes: WebKit does not reliably store File objects
  const rows: Stored[] = await Promise.all(files.map(async f => ({ name: f.name, type: f.type, modified: f.lastModified, bytes: await f.arrayBuffer() })))
  await tx('readwrite', s => s.put(rows, key))
}
export async function dropFiles(key: string): Promise<void> {
  memory.delete(key)
  await tx('readwrite', s => s.delete(key))
}
export async function filesFor(key: string): Promise<File[]> {
  const m = memory.get(key)
  if (m) return m
  const rows = await tx<Stored[]>('readonly', s => s.get(key) as IDBRequest<Stored[]>)
  const stored = (rows ?? []).map(r => r instanceof File ? r : new File([r.bytes], r.name, { type: r.type, lastModified: r.modified }))
  if (stored.length) memory.set(key, stored)
  return stored
}
