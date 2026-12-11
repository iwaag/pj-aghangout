// Who a participant is to the person: aghangout's own presentation.
// The characters themselves (names, lore, style, accent, portrait, rooms)
// belong to the characters project; aghangout reads one pinned export of it
// (public/cast/characters.json, `npm run characters -- <rev>`) and maps WFE
// participants to those characters in cast.json (argue p5). Changing or
// adding a character is a new export and a mapping line, never code here. A
// participant without a mapping, or mapped to a character the export lacks,
// gets a plain presentation from what WFE says about it, so a new project
// agent can be talked with before anyone draws it.
//
// The lore is presentation, not the agent's instructions.

import cast from '../cast.json' with { type: 'json' }
import exported from '../public/cast/characters.json' with { type: 'json' }
import { personSeam, seamOf, shared } from './ui.ts'

export interface Character {
  id: string // the participant (WFE workspace)
  character: string | null // the character id in the export, when one stands for it
  name: string
  nickname: string | null
  role: string
  lore: string
  style: string
  face: string | null // relative to the page
  faceSmall: string | null // a 128 px derivative (public/faces/, scripts/faces.sh) for avatars of a few dozen px
  room: string // background, relative to the page
  accent: string // name plate and highlights
}

interface Exported { id: string; name: string; nickname: string | null; color: string | null; lore: string | null; style: string | null; portrait: { path: string } | null }
interface Cast { partner: string; rooms: { lobby: string; meeting: string }; participants: Record<string, { character: string; room?: string; role?: string }> }
const EXPORT = exported as unknown as { source: { commit: string | null }; characters: Record<string, Exported>; rooms: Record<string, { background: { path: string } }> }
const CAST = cast as Cast
// The one partner the top page talks to (cast.json `partner`); no per-visit choice.
export const FIXED_PARTNER = CAST.partner
// The accent of a room with several projects in it (ponderer leads those).
export const personAccent = personSeam
export const sharedAccent = () => shared()

const roomPath = (id: string | undefined) => {
  const r = id ? EXPORT.rooms[id] : undefined
  return `cast/${(r ?? EXPORT.rooms[CAST.rooms.lobby])!.background.path}`
}
export const LOBBY_ROOM = roomPath(CAST.rooms.lobby)
// A discussion's meeting room: the lobby picture (the "Arguing Room") with
// the members drawn at the table by the page (p16; the person's preference
// in discussion p16-s3-room #130: no new generated backdrop for the first
// version).
export const MEETING_ROOM = roomPath(CAST.rooms.meeting)
// The export this page was built with (shown in the footer's details).
export const CAST_REVISION = EXPORT.source.commit

// A participant's character: by its workspace (the project), else plain.
export function characterOf(target: { workspace: string; projectName?: string | null; intent?: string | null }): Character {
  const m = CAST.participants[target.workspace]
  const c = m ? EXPORT.characters[m.character] : undefined
  if (m && c) return {
    id: target.workspace,
    character: c.id,
    name: c.name,
    nickname: c.nickname,
    role: m.role ?? target.intent?.split('\n')[0] ?? `The ${target.workspace} project's agent.`,
    lore: c.lore ?? '',
    style: c.style ?? '',
    face: c.portrait ? `cast/${c.portrait.path}` : null,
    faceSmall: c.portrait ? `faces/${c.id}.webp` : null,
    room: roomPath(m.room),
    accent: seamOf(target.workspace),
  }
  return {
    id: target.workspace,
    character: null,
    name: target.projectName ?? target.workspace,
    nickname: null,
    role: target.intent?.split('\n')[0] ?? `The ${target.workspace} project's agent.`,
    lore: '',
    style: '',
    face: null,
    faceSmall: null,
    room: LOBBY_ROOM,
    accent: seamOf(target.workspace),
  }
}

// The order participants are offered in: the mapped ones first, as cast.json lists them.
export function rank(workspace: string): number {
  const i = Object.keys(CAST.participants).indexOf(workspace)
  return i < 0 ? 100 : i
}

// Letters only: "Lowerpoly (mesh simplification / LOD research)" is "LM",
// never "L(" (p15 step 6, a target WFE listed as unavailable).
export function initials(name: string): string {
  return name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w => w[0]!.toUpperCase()).join('').slice(0, 2) || '?'
}
