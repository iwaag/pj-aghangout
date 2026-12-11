// Shared controls (design.md *Layout and controls*, *Words and feedback*).
import { useEffect, useRef, type ReactNode } from 'react'
import { services } from '../shell/services.ts'

// The top bar of every destination: back to where the person came from, the title, the destination's own controls, Home.
export function TopBar({ back, title, sub, children }: { back: { label: string; go: () => void }; title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="ag-top">
      <button type="button" className="ag-back" onClick={back.go} aria-label={`${back.label}へ戻る`}>‹ <span className="ag-back-label">{back.label}</span></button>
      <div className="ag-title">
        <h1 tabIndex={-1}>{title}</h1>
        {sub ? <span className="ag-sub">{sub}</span> : null}
      </div>
      <div className="ag-top-tools">{children}</div>
      <a className="ag-home" href={services.home} target="_blank" rel="noopener">Home ↗</a>
    </header>
  )
}

export type Phase = 'pending' | 'ok' | 'bad' | 'stale' | 'quiet'
// One line of feedback beside the action it is about.
export function Feedback({ phase, children, retry, edit }: { phase: Phase; children: ReactNode; retry?: (() => void) | undefined; edit?: (() => void) | undefined }) {
  return (
    <p className={`ag-fb ag-fb-${phase}`} role={phase === 'bad' || phase === 'stale' ? 'alert' : 'status'}>
      <span className="ag-fb-text">{children}</span>
      {retry ? <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" onClick={retry}>再試行</button> : null}
      {edit ? <button type="button" className="ag-btn ag-btn-quiet ag-btn-small" onClick={edit}>編集</button> : null}
    </p>
  )
}

// The page's title, for the browser tab and history.
export function useTitle(title: string | null) {
  useEffect(() => { if (title !== null) document.title = title ? `${title} · aghangout` : 'aghangout' }, [title])
}

// Focus the destination's heading once it is on screen (unless the person already focused something).
export function useFocusHeading(ready: boolean) {
  const done = useRef(false)
  useEffect(() => {
    if (!ready || done.current) return
    done.current = true
    const a = document.activeElement
    if (a && a !== document.body) return
    document.querySelector<HTMLElement>('.ag-top h1')?.focus({ preventScroll: true })
  }, [ready])
}
