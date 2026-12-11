// `?challenges`, `?challenge=<id>[&trial=<name>][&at=<commit>]` (challenge p1, refactor_aghangout p3): every
// project's challenges as a page of its own, the same feature as the room's 課題 panel. The page owns the
// address: what is on screen (a challenge, a trial, a revision) is in it, so it can be linked as it is
// seen and opened directly. A source message opens its room in this tab; Back returns here.
import { useCallback, useState } from 'react'
import { newConversationId } from '../../api.ts'
import * as local from '../../local.ts'
import * as nav from '../../shell/nav.ts'
import { href } from '../../shell/route.ts'
import { services, useStore } from '../../shell/services.ts'
import { TopBar, useFocusHeading, useTitle } from '../../ui/ui.tsx'
import { Challenges, type ChallengeMode } from './Challenges.tsx'

// A new conversation with a challenge attached at the revision on screen, led by ponderer (challenge p1).
export function discussChallenge(c: { id: string; commit: string; title: string }) {
  const id = newConversationId()
  local.setAttached(id, [{ id: c.id, commit: c.commit, title: c.title }])
  nav.go(href({ conv: id }))
}

const placeOf = (m: ChallengeMode) => m.kind === 'detail' ? { challenge: m.id, ...(m.trial ? { trial: m.trial } : {}), ...(m.at ? { at: m.at } : {}) } : m.kind === 'record' ? { challenge: m.id } : m.kind === 'edit' && m.base ? { challenge: m.base.id } : { challenges: true }

export function ChallengesPage({ id, trial, at }: { id: string | null; trial: string | null; at: string | null }) {
  const person = useStore(services.listing).listing?.person ?? null
  const [mode, setMode] = useState<ChallengeMode>(() => id ? { kind: 'detail', id, ...(trial ? { trial } : {}), ...(at ? { at } : {}) } : { kind: 'list' })
  const go = useCallback((m: ChallengeMode) => { setMode(m); nav.replaceUrl(href(placeOf(m))); document.querySelector('.ag-challenges-body')?.scrollTo({ top: 0 }) }, [])
  useTitle(mode.kind === 'detail' ? `${mode.id}${mode.trial ? ` / ${mode.trial}` : ''} · 課題` : '課題')
  useFocusHeading(true)
  const source = useCallback((conv: string, message: number) => <a href={href({ conv })} title={`会話 ${conv} を開きます（戻ると課題に戻ります）`}>{conv} の #{message}</a>, [])
  return (
    <main className="ag-challenges">
      <TopBar back={{ label: 'aghangout', go: () => nav.back(href({ lobby: true })) }} title="課題" sub={<span className="st-word">すべてのプロジェクト</span>} />
      <div className="ag-challenges-body">
        <Challenges scope="page" mode={mode} go={go} person={person} discuss={discussChallenge} source={source} />
      </div>
    </main>
  )
}
