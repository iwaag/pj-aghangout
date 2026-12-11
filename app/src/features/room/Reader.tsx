// The reading position (design.md *The room*): one scroll container, kept
// mounted for the room's life. A reader at the live end follows new messages;
// a reader further up stays where they are and is offered the new ones. The
// room opens at the place kept for Back (or a reload), else at the first
// unread message, else at the end.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import * as local from '../../local.ts'
import * as nav from '../../shell/nav.ts'
import { session } from '../../shell/session.ts'

const END_PX = 48
export interface ReaderHandle { show(id: number): void; follow(): void; keep(): void; anchor(): number | null }
interface Kept { id: number; offset: number }

// `place` names where the reading position is kept: the room's own (`read.<conv>`, kept for Back), or another
// for the same room embedded elsewhere (beside a manifest), so one never moves the other.
export function Reader({ conv, ids, seenAtOpen, head, children, handle, hidden = false, place = `read.${conv}` }: { conv: string; ids: number[]; seenAtOpen: number; head: ReactNode; children: ReactNode; handle: RefObject<ReaderHandle | null>; hidden?: boolean; place?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  const placed = useRef(false)
  const readTo = useRef(0) // the newest message the reader has had at the live end
  const lastId = ids.at(-1) ?? 0
  const [fresh, setFresh] = useState(0)
  const saveTimer = useRef<number | undefined>(undefined)

  const el = (id: number) => box.current?.querySelector<HTMLElement>(`#m${id}`) ?? null
  const toEnd = useCallback(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight }, [])
  const caughtUp = useCallback(() => {
    readTo.current = Math.max(readTo.current, lastId)
    setFresh(0)
    if (lastId) local.setSeen(conv, lastId)
  }, [conv, lastId])

  // Where the reader is: at the end or not, and the first message in view (kept for Back, reload and playback).
  const firstInView = () => {
    const b = box.current
    if (!b) return null
    const top = b.getBoundingClientRect().top
    const first = [...b.querySelectorAll<HTMLElement>('li.msg')].find(li => li.getBoundingClientRect().bottom > top + 8)
    return first ? { id: Number(first.dataset.id), offset: first.getBoundingClientRect().top - top } : null
  }
  const save = () => {
    const b = box.current
    if (!b || !b.isConnected || b.offsetParent === null) return
    const f = firstInView()
    session(place, atEnd.current || !f ? null : f satisfies Kept)
  }
  const onScroll = () => {
    const b = box.current
    if (!b || hidden) return
    atEnd.current = b.scrollHeight - b.scrollTop - b.clientHeight < END_PX
    if (atEnd.current) caughtUp()
    clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(save, 250)
  }
  // Shown again after playback: back to the place kept when it was hidden.
  const wasHidden = useRef(hidden)
  useLayoutEffect(() => {
    const b = box.current
    if (wasHidden.current && !hidden && b && placed.current) {
      const kept = session<Kept>(place)
      const at = kept ? el(kept.id) : null
      if (at) b.scrollTop += at.getBoundingClientRect().top - b.getBoundingClientRect().top - kept!.offset
      else toEnd()
      atEnd.current = b.scrollHeight - b.scrollTop - b.clientHeight < END_PX
    }
    wasHidden.current = hidden
  })

  // Opening: the kept place on Back or reload, else the first unread, else the end.
  useLayoutEffect(() => {
    const b = box.current
    if (placed.current || !b || !ids.length || hidden) return
    placed.current = true
    const kept = nav.arrival === 'pop' || nav.arrival === 'load' ? session<Kept>(place) : null
    const unread = seenAtOpen > 0 ? ids.find(id => id > seenAtOpen) : undefined
    const at = kept && el(kept.id) ? el(kept.id) : unread ? el(unread) : null
    if (at) b.scrollTop += at.getBoundingClientRect().top - b.getBoundingClientRect().top - (kept && el(kept.id) ? kept.offset : 8)
    else toEnd()
    atEnd.current = b.scrollHeight - b.scrollTop - b.clientHeight < END_PX
    readTo.current = atEnd.current ? lastId : (unread ? unread - 1 : lastId)
    if (atEnd.current) caughtUp()
    else setFresh(ids.filter(id => id > readTo.current).length)
  })

  // A new message: followed at the end; otherwise counted and offered.
  useLayoutEffect(() => {
    if (!placed.current || hidden) return
    if (atEnd.current) { toEnd(); caughtUp() }
    else setFresh(ids.filter(id => id > readTo.current).length)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastId])

  // Leaving: a save still pending would read a reader no longer on the page.
  useEffect(() => () => clearTimeout(saveTimer.current), [])

  // The page around the reader changes size (the composer grows, a panel opens): stay at the end if there.
  useEffect(() => {
    const b = box.current
    if (!b) return
    const ro = new ResizeObserver(() => { if (atEnd.current) toEnd() })
    ro.observe(b)
    return () => ro.disconnect()
  }, [toEnd])

  const show = useCallback((id: number) => {
    const m = el(id)
    if (!m) return
    m.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    m.classList.remove('flash'); void m.offsetWidth; m.classList.add('flash')
    m.focus({ preventScroll: true })
  }, [])
  const follow = useCallback(() => { atEnd.current = true; toEnd(); caughtUp() }, [toEnd, caughtUp])
  const keep = useCallback(() => { clearTimeout(saveTimer.current); save() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const anchor = useCallback(() => atEnd.current ? null : firstInView()?.id ?? null, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { handle.current = { show, follow, keep, anchor }; return () => { handle.current = null } }, [handle, show, follow, keep, anchor])

  const jump = () => {
    const first = ids.find(id => id > readTo.current)
    if (first && el(first)) { el(first)!.scrollIntoView({ block: 'start' }); el(first)!.focus({ preventScroll: true }) } else follow()
  }

  return (
    <div className="ag-reader-wrap" hidden={hidden}>
      <div className="ag-reader" ref={box} onScroll={onScroll}>
        {head}
        {children}
      </div>
      {fresh > 0 && !hidden ? <button type="button" className="ag-fresh" onClick={jump}>新しい発言 {fresh}件 ↓</button> : null}
    </div>
  )
}
