// `?conv=<id>` (`&with=<ws>`, `&view=play`): the React room for every conversation — one WFE has, and one it
// does not have yet, whose first words create it (refactor_aghangout p2). Reading and playback are one
// mounted room (route.ts keys it by conversation), so switching keeps the composer and the places.
import { RoomPage } from './RoomPage.tsx'

export function RoomRoute({ conv, with: partner, play }: { conv: string; with: string | null; play: boolean }) {
  return <RoomPage conv={conv} initial={null} partner={partner} play={play} />
}
