// The characters' short lines (argue p5, WFE docs/dialogue.md): read when a
// message arrives, when the language changes, and every few seconds while a
// line is being made. The original stays the message; a line only stands in for it.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Api, DialogueItem, DialogueRead } from '../../api.ts'
import * as local from '../../local.ts'

const PENDING_MS = 4000

export interface Dialogue { pref: local.DialoguePref; read: DialogueRead | null; lines: Map<number, DialogueItem> }

export function useDialogue(api: Api, conv: string, newest: number) {
  const [pref, setPrefState] = useState<local.DialoguePref>(() => local.prefs().dialogue)
  const [read, setRead] = useState<DialogueRead | null>(null)
  const last = useRef({ newest: -1, pref: '', at: 0 })
  const busy = useRef(false)

  const load = useCallback(async (force = false) => {
    if (pref === 'original' || busy.current || newest <= 0) return
    const waiting = read?.items.some(i => i.state === 'pending' || i.state === 'running') ?? false
    const due = force || newest !== last.current.newest || pref !== last.current.pref || (waiting && Date.now() - last.current.at >= PENDING_MS)
    if (!due) return
    busy.current = true
    try {
      const r = await api.dialogue(conv, pref)
      last.current = { newest, pref, at: Date.now() }
      if (r && r.language === pref) setRead(prev => JSON.stringify(prev) === JSON.stringify(r) ? prev : r)
    } catch { /* the originals stay; the next turn tries again */ } finally { busy.current = false }
  }, [api, conv, newest, pref, read])

  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const waiting = read?.items.some(i => i.state === 'pending' || i.state === 'running')
    if (!waiting || pref === 'original') return
    const t = window.setInterval(() => void load(), PENDING_MS)
    return () => clearInterval(t)
  }, [read, pref, load])

  const setPref = (p: local.DialoguePref) => { if (p === pref) return; local.setPrefs({ dialogue: p }); setRead(null); last.current = { newest: -1, pref: '', at: 0 }; setPrefState(p) }
  const retry = async (message: number) => { await api.retryDialogue(conv, message, pref); void load(true) }
  const lines = new Map((read && read.language === pref ? read.items : []).map(i => [i.message, i]))
  return { pref, setPref, read: pref === 'original' ? null : read, lines, retry }
}
