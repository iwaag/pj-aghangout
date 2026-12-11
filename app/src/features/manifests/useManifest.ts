// One manifest as WFE records it (WFE docs/manifests.md), kept current for one mounted editor: read
// every 3 s while visible and 18 s while hidden, and at once when the tab is shown again. Each read
// carries the manifest and a generation; a response for another manifest or a superseded read is
// dropped. Unchanged reads keep the same object.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Api, Manifest, ManifestSummary } from '../../api.ts'
import { getJson, signallerUrl } from '../../notices.ts'
import { taskName, type Overview } from '../../clusterModel.ts'
import { services } from '../../shell/services.ts'

const POLL_MS = 3000

export interface ManifestRead { m: Manifest | null; loaded: boolean; error: string | null; readAt: number | null }

export function useManifest(api: Api, id: string) {
  const [state, setState] = useState<ManifestRead>({ m: null, loaded: false, error: null, readAt: null })
  const gen = useRef(0)
  const key = useRef('')
  const timer = useRef<number | undefined>(undefined)
  const alive = useRef(true)

  const refresh = useCallback(async (): Promise<Manifest | null> => {
    const g = ++gen.current
    clearTimeout(timer.current)
    let got: Manifest | null = null
    try {
      const m = await api.manifest(id)
      if (!alive.current || g !== gen.current) return null
      got = m
      if (m && m.id !== id) return null
      const k = JSON.stringify(m)
      if (k !== key.current) { key.current = k; setState({ m, loaded: true, error: null, readAt: Date.now() }) }
      else setState(s => s.error || !s.loaded ? { ...s, loaded: true, error: null, readAt: Date.now() } : s)
    } catch (e) {
      if (!alive.current || g !== gen.current) return null
      setState(s => ({ ...s, error: (e as Error).message }))
    }
    if (alive.current && g === gen.current) timer.current = window.setTimeout(() => void refresh(), document.hidden ? POLL_MS * 6 : POLL_MS)
    return got
  }, [api, id])

  // A write answered with WFE's record: taken as the newest read.
  const take = useCallback((m: Manifest) => {
    gen.current += 1
    key.current = JSON.stringify(m)
    setState({ m, loaded: true, error: null, readAt: Date.now() })
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void refresh(), POLL_MS)
  }, [refresh])

  useEffect(() => {
    alive.current = true
    void refresh()
    const onVisibility = () => { if (!document.hidden) void refresh() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => { alive.current = false; gen.current += 1; clearTimeout(timer.current); document.removeEventListener('visibilitychange', onVisibility) }
  }, [refresh])

  return { ...state, refresh, take }
}

// A room's manifests (for the list and the siblings beside the editor), read once and on demand.
export function useRoomManifests(api: Api, conv: string | null, every = 0) {
  const [rows, setRows] = useState<ManifestSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const read = useCallback(async () => {
    if (!conv) { setRows([]); return }
    try { const r = await api.manifests(conv); setRows(prev => JSON.stringify(prev) === JSON.stringify(r) ? prev : r); setError(null) } catch (e) { setError((e as Error).message) }
  }, [api, conv])
  useEffect(() => {
    void read()
    if (!every) return
    const t = window.setInterval(() => { if (!document.hidden) void read() }, every)
    return () => clearInterval(t)
  }, [read, every])
  return { rows, error, read }
}

// Each recurring task that uses this manifest (signaller's overview) and from which cycle a version applies.
export async function manifestUsage(id: string): Promise<string[]> {
  const ov = await getJson<Overview>(new URL('api/overview', await signallerUrl(services.home)).toString())
  return ov.tasks.filter(t => t.manifest?.manifest === id).map(t => {
    const mf = t.manifest!
    const v = mf.accepted_latest?.version ?? mf.version
    if (v == null) return ''
    return `${taskName(t)} は${mf.pending ? `サイクル ${t.next?.cycle ?? '?'} から v${v} を適用` : `v${v} を適用済み`}`
  }).filter(Boolean)
}

export function stateWords(m: Pick<ManifestSummary, 'state' | 'draft' | 'accepted'>): string {
  if (m.state === 'accepted' && m.accepted) return `承認済み v${m.accepted.version}`
  return m.accepted ? `草稿 r${m.draft.revision}（v${m.accepted.version} 承認後の変更）` : `草稿 r${m.draft.revision}・未承認`
}

// crypto.subtle exists only in a secure context; the LAN page is plain http (sha256.ts).
export async function sha256(text: string): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('')
  }
  const { sha256Hex } = await import('../../sha256.ts')
  return sha256Hex(text)
}
