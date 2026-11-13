// The lobby: everyone who can be talked with, and how each is doing. A
// target WFE lists as unavailable is shown with its reason and cannot be
// chosen; nothing silently stands in for it.
import type { ConversationRow, Listing, Participant } from './api.ts'
import { characterOf, initials, LOBBY_ROOM, rank } from './characters.ts'
import { ago, asset, h } from './dom.ts'
import { isTsukuroi, sealChar, switcher } from './ui.ts'

// The conversations are their own component (conversationList.ts), kept
// across the lobby's refreshes so the list's place survives them. The
// partners are the projects WFE offers one-to-one (a `converse` workflow),
// each with its newest one-to-one conversation.
export function lobby(o: { listing: Listing | null; latest: Map<string, ConversationRow>; error: string | null; home: string; release: string | null; open: (p: Participant) => void; conversations: HTMLElement | null; challenges?: number | null; openChallenges?: () => void }): HTMLElement {
  const targets = [...(o.listing?.participants ?? [])].filter(p => p.kind === 'project' && p.converse).sort((a, b) => rank(a.workspace) - rank(b.workspace))
  const cards = targets.map(t => {
    const c = characterOf(t)
    const last = o.latest.get(t.participant) ?? null
    const ok = t.state === 'available'
    return h('button.card', {
      type: 'button', disabled: !ok, style: `--accent:${c.accent}`, dataset: { target: t.participant },
      'aria-label': `Talk with ${c.name}`, onclick: () => ok && o.open(t),
    },
    c.face ? h('img.card-face', { src: c.face, alt: '', loading: 'lazy' }) : h('div.card-face.plain', null, initials(c.name)),
    h('div.card-body', null,
      h('div.card-name', { dataset: isTsukuroi() ? { seal: sealChar(t.workspace, c.name) } : {} }, c.name, c.nickname ? h('span.card-nick', null, c.nickname) : null),
      h('div.card-role', null, c.role),
      h('div.card-meta', null, `${t.projectName ?? t.workspace} · ${t.workflowName ?? t.workflow}${t.agent ? ` · ${t.agent}` : ''}`),
      ok
        ? h('div.card-last', null, last?.last ? `${last.last.role === 'agent' ? `${c.name}: ` : 'You: '}${last.last.text.split('\n')[0]!.slice(0, 90)} · ${ago(last.updated)}` : 'No conversation yet — say hello.')
        : h('div.card-problem', { role: 'note' }, `Unavailable: ${t.problem ?? 'WFE cannot start a turn here now'}`),
    ))
  })
  const body = o.listing?.disabled
    ? h('p.notice', null, `Conversations are not configured on WFE: ${o.listing.disabled}`)
    : !o.listing && o.error
      ? h('p.notice', null, `WFE is not answering: ${o.error}. Retrying…`)
      : !o.listing
        ? h('p.notice', null, 'Looking for everyone…')
        : targets.length
          ? h('div.cards', null, cards)
          : h('p.notice', null, 'Nobody is configured to talk with (WFE conversations.json projects).')
  // The partners stand in the lobby's picture; the conversations are read on
  // a plain surface below it (argue p4 ex2: no artwork behind reading).
  return h('main.lobby', null,
    h('div.lobby-hero', { style: `--room:url("${asset(LOBBY_ROOM)}")` },
      h('header.lobby-head', null,
        h('h1', null, 'aghangout'),
        h('p', null, 'Drop by and talk with a project agent; others can join the same conversation, and ponderer can lead it.'),
        o.error && o.listing ? h('p.notice.small', null, `WFE is not answering (${o.error}); showing what was last read.`) : null),
      body),
    o.conversations,
    // Challenges (challenge p1): every project's open problems, one click away.
    o.openChallenges && o.challenges !== null && o.challenges !== undefined ? h('section.lobby-challenges', null,
      h('h2', null, '課題'),
      h('p.small', null, 'いつか解決したい問題の記録です。どのプロジェクトのものでも探して読め、会話に添付できます。'),
      h('button.ch-lobby-open', { type: 'button', onclick: () => o.openChallenges!() }, `課題を見る（未解決 ${o.challenges}件）`)) : null,
    h('footer.lobby-foot', null,
      o.release ? h('span.release', { title: 'Served release' }, `release ${o.release}`) : null,
      o.release ? ' · ' : null,
      switcher(), ' · ',
      h('a', { href: o.home, target: '_blank', rel: 'noopener' }, 'WFE Home ↗')))
}
