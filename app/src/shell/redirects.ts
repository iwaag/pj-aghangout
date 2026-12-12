// Places that resolve to another before anything is shown (route.ts `partner`, `start`): a partner's room
// and a new conversation prepared with citations or challenges. The shell's Redirect replaces the address
// with the result, so Back never lands on the intermediate place.
import { newConversationId } from '../api.ts'
import { citation, excerpt } from '../guild.ts'
import * as local from '../local.ts'
import { CHALLENGE_ID, href } from './route.ts'
import { services } from './services.ts'

// A partner's room: the conversation last open with them, else their newest open one-to-one, else a new one.
export async function openPartner(workspace: string): Promise<string> {
  let conv = local.lastWith(workspace)
  if (!conv) {
    const newest = await services.api.list({ with: workspace, mode: 'direct', limit: 1 }).then(l => l.conversations[0]).catch(() => undefined)
    conv = (newest && newest.state === 'open' ? newest.id : null) ?? newConversationId()
  }
  return href({ with: workspace, conv })
}

// A new conversation with braindumps cited or challenges attached (agdev user_catalog p4).
export async function startWith(cites: string[], attach: string[], guild?: { id: string; rev: number | null }): Promise<string> {
  const id = newConversationId()
  // A guild request from the guild page (agguild p5): the new room's draft cites that revision; nothing is posted.
  // An unreadable request still opens the room, with the request named so the person can pick it in the panel.
  if (guild) {
    const c = await citation(services.home, guild.id, guild.rev ?? undefined).catch(() => null)
    local.setGuildCited(id, [{ id: guild.id, revision: c?.revision ?? guild.rev ?? 1, title: c ? excerpt(c.text, 40) : guild.id }])
    local.setSetup(id, { members: [], facilitate: true, check: false })
  }
  const known = cites.length ? await services.api.braindumps().catch(() => null) : null
  local.setCited(id, [...new Set(cites)].filter(c => /^[a-z0-9][a-z0-9_.-]*(\/[a-z0-9][a-z0-9_.-]*)*$/.test(c)).map(c => ({ id: c, title: known?.find(b => b.id === c)?.title ?? c })))
  const held: local.Attached[] = []
  for (const c of [...new Set(attach)]) {
    if (!CHALLENGE_ID.test(c)) continue
    const r = await services.api.challenge(c).catch(() => null)
    if (r?.latest) held.push({ id: c, commit: r.latest.commit, title: r.latest.title })
  }
  if (held.length) local.setAttached(id, held)
  return href({ conv: id })
}
