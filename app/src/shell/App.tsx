// The application shell: the address is the place (route.ts). One component is
// mounted per destination, keyed so that a change of address that stays in the
// same place (a list filter, Simple ↔ Detail) keeps it mounted; leaving
// unmounts it, which stops its reads and timers.
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { RoomRoute } from '../features/room/RoomRoute.tsx'
import { LobbyPage } from '../features/lobby/LobbyPage.tsx'
import { Dashboard } from '../features/tasks/Dashboard.tsx'
import { ManifestList } from '../features/manifests/ManifestList.tsx'
import { ManifestPage } from '../features/manifests/ManifestPage.tsx'
import { openPartner, startWith } from './redirects.ts'
import { ChallengesPage } from '../features/challenges/ChallengesPage.tsx'
import { NewBraindump } from '../features/catalog/NewBraindump.tsx'
import * as nav from './nav.ts'
import { keyOf, parse, type Dest } from './route.ts'

export function App() {
  const search = useSyncExternalStore(nav.subscribe, nav.snapshot)
  const dest = useMemo(() => parse(search), [search])
  // A view that rewrites its own address (the challenges page) is remounted only when the person arrives again.
  const key = dest.kind === 'challenges' ? `challenges:${nav.seq}` : keyOf(dest)
  return <Destination key={key} dest={dest} search={search} />
}

function Destination({ dest, search }: { dest: Dest; search: string }) {
  switch (dest.kind) {
    case 'lobby': return <LobbyPage search={search} />
    case 'room': return <RoomRoute conv={dest.conv} with={dest.with} play={dest.play} />
    case 'braindump-new': return <NewBraindump />
    case 'cluster': return <Dashboard detail={dest.detail} />
    case 'challenges': return <ChallengesPage id={dest.id} trial={dest.trial} at={dest.at} />
    case 'manifest': return <ManifestPage id={dest.id} conv={dest.conv} v={dest.v} />
    case 'manifests': return <ManifestList conv={dest.conv} />
    case 'partner': return <Redirect to={() => openPartner(dest.with)} />
    case 'start': return <Redirect to={() => startWith(dest.cite, dest.attach, dest.guild)} />
    case 'redirect': return <Redirect to={() => Promise.resolve(dest.to)} />
  }
}

// A place that resolves to another (a partner's last room, a prepared composer, an old link).
function Redirect({ to }: { to: () => Promise<string> }) {
  useEffect(() => {
    let gone = false
    void to().then(url => { if (!gone) nav.go(url, true) })
    return () => { gone = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return <p className="ag-loading" role="status">開いています…</p>
}
