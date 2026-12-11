// The conversation as WFE records it, kept current for one mounted room: read
// in full first, then incrementally (`since`), every 3 s while visible and
// 20 s while hidden, and at once when the tab is shown again or after a send.
// Each read carries the conversation and a generation; a response for another
// conversation or a superseded read is dropped. Unchanged reads keep the same
// object, so nothing below re-renders.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Api, ConversationView } from '../../api.ts'
import { lastMessageId, merge, partnerOf } from '../../conversation.ts'
import * as local from '../../local.ts'

const POLL_VISIBLE_MS = 3000
const POLL_HIDDEN_MS = 20000

export interface Conversation {
  view: ConversationView | null
  exists: boolean | null
  error: string | null
  readAt: number | null
}

export function useConversation(api: Api, id: string, initial: ConversationView | null) {
  const [state, setState] = useState<Conversation>({ view: initial, exists: initial ? true : null, error: null, readAt: initial ? Date.now() : null })
  const view = useRef<ConversationView | null>(initial)
  const key = useRef(initial ? JSON.stringify(initial) : '')
  const gen = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  const alive = useRef(true)

  const refresh = useCallback(async (full = false) => {
    const g = ++gen.current
    clearTimeout(timer.current)
    try {
      const next = await api.view(id, full || !view.current ? 0 : lastMessageId(view.current))
      if (!alive.current || g !== gen.current) return
      if (next === null) { view.current = null; key.current = ''; setState({ view: null, exists: false, error: null, readAt: Date.now() }) }
      else if (next.conversation.id === id) {
        const merged = merge(full ? null : view.current, next)
        const k = JSON.stringify(merged)
        const p = partnerOf(merged)
        if (p) local.setLastWith(p, id)
        if (k !== key.current) { key.current = k; view.current = merged; setState({ view: merged, exists: true, error: null, readAt: Date.now() }) }
        else setState(s => s.error ? { ...s, error: null, readAt: Date.now() } : s)
      }
    } catch (e) {
      if (!alive.current || g !== gen.current) return
      setState(s => ({ ...s, error: (e as Error).message }))
    }
    if (alive.current && g === gen.current) timer.current = window.setTimeout(() => void refresh(), document.hidden ? POLL_HIDDEN_MS : POLL_VISIBLE_MS)
  }, [api, id])

  useEffect(() => {
    alive.current = true
    void refresh(!initial)
    const onVisibility = () => { if (!document.hidden) void refresh() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => { alive.current = false; gen.current += 1; clearTimeout(timer.current); document.removeEventListener('visibilitychange', onVisibility) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh])

  return { ...state, refresh }
}
