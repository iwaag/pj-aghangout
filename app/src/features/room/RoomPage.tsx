// A conversation to read, play back and reply in (design.md *The room*): who and what at the top, what is
// needed now, the conversation (reading view, or playback with `&view=play`), the panels, the composer.
// One conversation store, one composer and one delivery serve both modes; switching keeps the composer,
// the character presentation, the reading place and the playback cursor. A room WFE does not have yet is
// the same page: its setup sits above the composer and its first words create it (refactor_aghangout p2).
// WFE's view is the authority for every speaker, status, recipient and receipt; the browser keeps only the
// person's unsent words and messages on their way.
//
// `embedded` (refactor_aghangout p3): the same room in a column of another destination (a manifest beside
// it). That destination owns the page title, the heading, Back and the first focus; the room keeps its own
// bar (its title, reading / playback, its actions) and its reading place apart from the standalone room's.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type ConversationView, type ManifestSummary, type Message, type WorkflowRecord } from '../../api.ts'
import { characterOf, initials } from '../../characters.ts'
import { asking, invitationLines, lastMessageId, partnerOf, projectMembers, speakerOf } from '../../conversation.ts'
import * as local from '../../local.ts'
import { place, type Cursor } from '../../model.ts'
import { agoJa, citedParts, coverageOf, statusWords, titleOf } from '../../reading.ts'
import * as nav from '../../shell/nav.ts'
import { href } from '../../shell/route.ts'
import { services, useStore } from '../../shell/services.ts'
import { PERSON_SEAL, sealChar } from '../../ui.ts'
import { Feedback, TopBar, useFocusHeading, useTitle } from '../../ui/ui.tsx'
import { isProgression, place as placeRecords } from '../../workflows.ts'
import { Challenges, type ChallengeMode } from '../challenges/Challenges.tsx'
import { discussChallenge } from '../challenges/ChallengesPage.tsx'
import { Composer } from './Composer.tsx'
import { MessageSlip, type Speaker } from './MessageSlip.tsx'
import { BraindumpPicker } from './BraindumpPicker.tsx'
import { GuildPicker } from './GuildPicker.tsx'
import { Panel, PanelTabs, WorkflowCard, type PanelId } from './Panels.tsx'
import { WorkflowRecordView } from './WorkflowRecord.tsx'
import { Player } from './Player.tsx'
import { Reader, type ReaderHandle } from './Reader.tsx'
import { PENDING_REVIEW, REVIEW_STATE_JA, ReviewAction, roundOf } from './ReviewAction.tsx'
import { RoomActions } from './RoomActions.tsx'
import { bumpTrays, useTrays } from './trays.ts'
import { useConversation } from './useConversation.ts'
import { useDialogue } from './useDialogue.ts'

const DIALOGUE_LABEL: Record<local.DialoguePref, string> = { ja: '短い表示（日本語）', en: '短い表示（English）', original: '原文' }
const time = (t: number) => new Date(t).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const narrow = () => matchMedia('(max-width: 600px)').matches

export function RoomPage({ conv, initial, partner: withPartner, play: playInAddress, embedded = false }: { conv: string; initial: ConversationView | null; partner: string | null; play: boolean; embedded?: boolean }) {
  // Standalone, the address says reading or playback (&view=play); embedded, the room keeps it itself.
  const [playHere, setPlayHere] = useState(false)
  const play = embedded ? playHere : playInAddress
  const api = services.api
  const { listing } = useStore(services.listing)
  const c = useConversation(api, conv, initial)
  const v = c.view
  const exists = c.exists
  const participants = useMemo(() => listing?.participants ?? [], [listing])
  const person = listing?.person ?? v?.person ?? null
  const reader = useRef<ReaderHandle | null>(null)
  const input = useRef<HTMLTextAreaElement | null>(null)
  const [seenAtOpen] = useState(() => local.seen(conv))
  const [addressing, setAddr] = useState(() => local.addressing(conv))
  const setAddressing = useCallback((a: local.Addressing) => { setAddr(a); local.setAddressing(conv, a) }, [conv])
  const [opened, setOpened] = useState<Set<number>>(() => new Set())
  const [acting, setActing] = useState<Record<string, { phase: 'pending' | 'bad'; text: string }>>({})
  const [manifests, setManifests] = useState<ManifestSummary[]>([])
  const [records, setRecords] = useState<WorkflowRecord[]>([])
  const [panel, setPanel] = useState<PanelId | null>(null)
  // The 課題 panel's place (the same feature as the page; the room keeps where it is, the page keeps it in its address).
  const [chMode, setChMode] = useState<ChallengeMode>({ kind: 'list' })
  useTrays()
  const [wfShown, setWfShown] = useState<number | null>(null)
  const [cursorState, setCursor] = useState<Cursor | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const dl = useDialogue(api, conv, v ? lastMessageId(v) : 0)

  // A partner's room is the partner's (the address names them, or WFE's record does once it exists).
  const facilitator = participants.find(p => p.kind === 'facilitator')?.participant ?? null
  const listed = withPartner && participants.some(p => p.participant === withPartner && p.kind === 'project') ? withPartner : null
  const partner = partnerOf(v) ?? (v ? null : listed)
  const [setup, setSetupState] = useState<local.Setup>(() => local.setup(conv) ?? { members: [], facilitate: true, check: false })
  const setSetup = useCallback((s: local.Setup) => { setSetupState(s); local.setSetup(conv, s) }, [conv])
  useEffect(() => { if (exists) local.setSetup(conv, null) }, [exists, conv])

  // Speakers resolved once per participant list: the character's name, seal, seam colour and face.
  const speakers = useMemo(() => {
    const cache = new Map<string, Speaker>()
    return (participant: string): Speaker => {
      let s = cache.get(participant)
      if (!s) {
        const p = participants.find(x => x.participant === participant)
        const ch = characterOf({ workspace: participant, projectName: p?.projectName ?? null, intent: p?.intent ?? null })
        s = { name: ch.name, seal: sealChar(participant, ch.name), accent: ch.accent, face: ch.faceSmall ?? ch.face ?? null, initials: initials(ch.name) }
        cache.set(participant, s)
      }
      return s
    }
  }, [participants])
  const nameOf = useCallback((participant: string) => {
    if (participant === person || participant === v?.person) return 'あなた'
    const m = v?.members.find(x => x.participant === participant) ?? v?.membership.find(x => x.participant === participant)
    return m?.kind === 'person' ? participant : speakers(participant).name
  }, [person, v?.person, v?.members, v?.membership, speakers])
  const personSpeaker = useMemo(() => {
    const cache = new Map<string, Speaker>()
    return (author: string): Speaker => {
      let s = cache.get(author)
      if (!s) { s = { name: nameOf(author), seal: PERSON_SEAL, accent: null, face: null, initials: '' }; cache.set(author, s) }
      return s
    }
  }, [nameOf])

  const title = v ? titleOf(v.conversation) : partner ? `${speakers(partner).name}との会話` : exists === false ? '新しい会話' : '会話'
  useTitle(embedded ? null : partner && v ? `${speakers(partner).name} · ${title}` : title)
  useFocusHeading(!embedded && exists !== null)

  // The room's manifests (big_long_task p4), read when a message arrives; workflow records when WFE's horizon moves.
  const newest = v ? lastMessageId(v) : 0
  useEffect(() => { if (exists) api.manifests(conv).then(setManifests).catch(() => setManifests([])) }, [api, conv, newest, exists])
  const horizon = v?.horizon ? `${v.horizon.workflow ?? 0}:${v.horizon.workflowEvent ?? 0}` : ''
  useEffect(() => { if (horizon) api.workflows(conv).then(rows => setRecords(prev => JSON.stringify(prev) === JSON.stringify(rows) ? prev : rows)).catch(() => { /* the next horizon tries again */ }) }, [api, conv, horizon])

  // ---- moving within the conversation --------------------------------------------------------
  const items = useMemo(() => v?.messages ?? [], [v])
  // Playback's cursor: placed once (the first unseen line, else the newest), then kept by the room.
  const cursor = place(cursorState, items, seenAtOpen)
  useEffect(() => { if (!cursorState && items.length) setCursor(cursor) }, [items.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const show = useCallback((id: number) => {
    if (play) { const i = items.findIndex(m => m.id === id); if (i >= 0) setCursor({ index: i, following: i === items.length - 1, seen: Math.max(cursor.seen, id) }); return }
    const m = items.find(x => x.id === id)
    if (m && dl.lines.get(id)?.state === 'ready') setOpened(s => s.has(id) ? s : new Set(s).add(id))
    requestAnimationFrame(() => reader.current?.show(id))
  }, [play, items, cursor.seen, dl.lines])
  const showRef = useRef(show)
  showRef.current = show
  const onShow = useCallback((id: number) => showRef.current(id), [])
  // From a panel: the message in the room; on a phone the panel gives way to it (its tab brings it back).
  const jump = useCallback((id: number) => { if (narrow()) setPanel(null); showRef.current(id) }, [])
  const onReply = useCallback((id: number) => { setAddressing({ ...local.addressing(conv), re: id, lead: false }); input.current?.focus() }, [conv, setAddressing])
  const onToggle = useCallback((id: number) => setOpened(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n }), [])
  const retryLine = useRef(dl.retry)
  retryLine.current = dl.retry
  const onRetryLine = useCallback((id: number) => { void retryLine.current(id) }, [])

  // Reading ↔ playback: the address says which (?view=play); the reading place is kept, and playback starts
  // at the message the reader had at the top (or where it was left).
  const setMode = (next: boolean) => {
    if (next === play) return
    if (next) {
      reader.current?.keep()
      const at = reader.current?.anchor() ?? null
      const i = at !== null ? items.findIndex(m => m.id === at) : -1
      if (i >= 0) setCursor({ index: i, following: i === items.length - 1, seen: Math.max(cursor.seen, items[i]!.id) })
    }
    if (embedded) setPlayHere(next)
    else nav.replaceUrl(href({ conv, ...(withPartner ? { with: withPartner } : {}), ...(next ? { play: true } : {}) }))
  }

  // ---- panels ---------------------------------------------------------------------------------
  const openPanel = useCallback((p: PanelId) => { opener.current = document.activeElement as HTMLElement | null; setPanel(p) }, [])
  const togglePanel = (p: PanelId) => { if (panel === p) closePanel(); else openPanel(p) }
  const closePanel = () => {
    setPanel(null)
    const back = opener.current
    requestAnimationFrame(() => { if (back?.isConnected) back.focus({ preventScroll: true }); else document.querySelector<HTMLElement>(`.ag-tab[data-panel="${panel}"]`)?.focus() })
  }
  // A workflow record: from its card (under a message, or in the panel's index) to its view in the panel.
  const openRecord = useCallback((r: WorkflowRecord) => { setWfShown(r.id); openPanel('workflow') }, [openPanel])
  const toComposer = useCallback(() => { setPanel(null); requestAnimationFrame(() => input.current?.focus()) }, [])
  const openChallenge = useCallback((id: string, commit: string) => { setChMode({ kind: 'detail', id, at: commit }); openPanel('challenges') }, [openPanel])
  const onRecord = useCallback((m: Message) => {
    const who = m.role === 'person' ? nameOf(m.author) : `${speakers(speakerOf(m)).name} (${m.author})`
    const projects = m.role === 'agent' && m.participant && participants.some(p => p.participant === m.participant && p.kind === 'project') ? [m.participant] : partner ? [partner] : []
    setChMode({ kind: 'edit', key: 'new', base: null, from: { conversation: conv, message: m.id, author: who, at: m.at, text: m.text, projects } })
    openPanel('challenges')
  }, [conv, participants, partner, speakers, nameOf, openPanel])
  // The 課題 panel: attach the revision on screen, then back to the words being written; a source message in
  // this room is a jump, another room a link (Back returns here).
  const challenges = <Challenges scope={conv} mode={chMode} go={setChMode} person={person} {...(partner ? { projects: [partner] } : {})}
    attach={a => { local.setAttached(conv, [...local.attached(conv).filter(x => x.id !== a.id), a]); bumpTrays() }}
    attachedIds={local.attached(conv).map(a => a.id)}
    toComposer={toComposer}
    discuss={discussChallenge}
    source={(c, n) => c === conv ? <button type="button" className="cite" onClick={() => jump(n)}>#{n}（この会話）</button> : <a href={href({ conv: c })}>{c} の #{n}</a>} />
  const shownRecord = wfShown !== null ? records.find(r => r.id === wfShown) ?? null : null
  const workflow = shownRecord ? <WorkflowRecordView r={shownRecord} conv={conv} messages={items} nameOf={nameOf} jump={jump} back={() => setWfShown(null)} /> : null
  const openActions = () => { const d = document.querySelector<HTMLDetailsElement>('.ag-room-actions'); if (d) { d.open = true; d.querySelector<HTMLElement>('summary')?.focus() } }

  // Workflow records under the messages they concern (argue p4 ex3).
  const cards = useMemo(() => {
    const placed = placeRecords(records, items)
    const out = new Map<number, WorkflowRecord[]>()
    for (const [id, here] of placed.under) out.set(id, [...here.linked, ...here.turn].filter(r => !isProgression(r)))
    return out
  }, [records, items])

  // An action on the room (retry a request, resume): pending beside it, then WFE's record read again.
  const act = async (key: string, f: () => Promise<unknown>) => {
    setActing(a => ({ ...a, [key]: { phase: 'pending', text: '記録しています…' } }))
    try { await f(); setActing(a => { const { [key]: _, ...rest } = a; return rest }); await c.refresh() }
    catch (e) { setActing(a => ({ ...a, [key]: { phase: 'bad', text: `記録できませんでした：${(e as Error).message}` } })) }
  }

  const askingYou = new Set(v?.status.awaiting.filter(a => a.you).map(a => a.message) ?? [])
  const firstUnread = seenAtOpen > 0 ? items.find(m => m.id > seenAtOpen)?.id ?? null : null
  const words = v ? statusWords(v.status, nameOf) : []
  const lines = invitationLines(v)
  const open = v?.conversation.state === 'open'
  const fac = v?.conversation.facilitation

  const needs = (
    <section className="ag-needs" aria-label="必要なこと">
      {c.error ? <Feedback phase="stale" retry={() => void c.refresh()}>WFE に接続できません（{c.error}）。表示は {c.readAt ? time(c.readAt) : '最初'} に読んだ内容です</Feedback> : null}
      {(v?.reviews ?? []).filter(r => PENDING_REVIEW.has(r.state)).map(r => <p key={`rv${r.runKey}/${r.id}`} className="ag-need ag-need-you ag-need-review" data-review={`${r.runKey}/${r.id}`}>
        Human review：{r.subjects.map(x => x.title).join('、') || r.summary}（{REVIEW_STATE_JA[r.state] ?? r.text}・{r.runKey}）{' '}
        <ReviewAction round={roundOf(r)} by={v?.person ?? person} done={() => void c.refresh()} /></p>)}
      {v ? asking(v).map(q => <p key={`q${q.id}`} className="ag-need ag-need-you">{nameOf(speakerOf(q))}があなたに質問しています（#{q.id}）。返信すると、質問した run に答えとして届きます。 <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" onClick={() => { onReply(q.id); onShow(q.id) }}>返信する</button></p>) : null}
      {lines.filter(l => l.phase === 'working' || l.phase === 'waiting').map(l => <p key={`w${l.invitation.id}`} className="ag-need ag-need-busy">
        {l.phase === 'working' ? `${nameOf(l.invitation.participant)}が対応中` : `${nameOf(l.invitation.participant)}は順番待ち`}（依頼 {l.invitation.id}）{l.run?.status ? ` · ${l.run.status.text}` : ''}
        {l.invitation.runUrl ? <> <a href={l.invitation.runUrl} target="_blank" rel="noopener">run ↗</a></> : null}</p>)}
      {open ? lines.filter(l => l.phase === 'failed').map(l => {
        const k = `retry${l.invitation.id}`
        return acting[k]?.phase === 'pending' ? <Feedback key={k} phase="pending">{nameOf(l.invitation.participant)}への依頼 {l.invitation.id} を再試行しています…</Feedback>
          : <Feedback key={k} phase="bad" retry={() => void act(k, () => api.retryRequest(conv, l.invitation.id))}>
            {nameOf(l.invitation.participant)}に届けられませんでした（依頼 {l.invitation.id}）：{acting[k]?.text ?? l.invitation.error ?? '理由不明'}。ほかの誰にも送られていません。</Feedback>
      }) : null}
      {(v?.status.continuations ?? []).map((x, i) => <p key={`c${i}`} className="ag-need ag-need-owed">保留中：{x.awaitedBy ? nameOf(x.awaitedBy.split('/')[0]!) : '進行役'}が待っていた結果が届いています（{x.why}）。
        {open ? <> <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" disabled={acting.resume?.phase === 'pending'} onClick={() => void act('resume', () => api.resume(conv))}>{acting.resume?.phase === 'pending' ? '再開しています…' : '再開'}</button></> : ' 再開するには会話を開き直してください。'}
        {acting.resume?.phase === 'bad' ? <span className="ag-fb-text bad"> {acting.resume.text}</span> : null}</p>)}
      {v?.progression?.conductor?.status?.state === 'cancelled' && fac && open ? <Feedback phase="bad">進行役の run（{v.progression.conductor.run}）は取り消されています。自動では交代しません。 <button type="button" className="ag-btn ag-btn-secondary ag-btn-small" onClick={() => { const why = prompt('新しい進行役に交代する理由（記録に残ります）'); if (why?.trim()) void act('replace', () => api.replaceConductor(conv, why.trim())) }}>新しい進行役に交代</button></Feedback> : null}
      {v && !open ? <p className="ag-need ag-need-quiet">この会話は終了しています。発言すると再開します。終了しても作業は止まっていません。</p> : null}
    </section>
  )

  const o = v?.overview
  const cite = (text: string) => citedParts(text).map((part, i) => part.kind === 'text' ? part.text
    : <span key={i} className="cites">{part.ids.map(n => <button key={n} type="button" className="cite" onClick={() => onShow(n)} aria-label={`根拠の発言 #${n} を開く`}>#{n}</button>)}</span>)
  const head = (
    <header className="ag-room-head">
      {exists === false ? <div className="ag-intro">
        <p>{partner ? `${speakers(partner).name}がいます。下の欄から話しかけてください。最初の発言で会話ができます。` : '何を望んでいるかを、下の欄にあなたの言葉で書いて送信してください。タイトルは最初の一行から自動で付きます。ponderer に進行を頼むと、ponderer が最初に読み、ほかの参加者に声をかけ、分かりやすいタイトルも付けます。'}</p>
      </div> : null}
      {o ? <details className="ag-overview" open={!items.length}>
        <summary>概要 <span className="ag-muted">（{o.run ? nameOf(o.run.split('/')[0]!) : o.author}による解釈・{agoJa(o.at)}・{coverageOf(o)}）</span></summary>
        <dl className="ov">
          <dt>目的</dt><dd>{cite(o.purpose)}</dd>
          <dt>結論</dt><dd>{o.outcome ? cite(o.outcome) : <span className="muted">（この要約では結論は示されていません）</span>}</dd>
          {o.unresolved.length ? <><dt>未解決</dt><dd><ul>{o.unresolved.map((u, i) => <li key={i}>{cite(u)}</li>)}</ul></dd></> : null}
        </dl>
      </details> : null}
      {v ? <div className="transcript-bar">
        <h2 className="transcript-head">{dl.pref === 'original' ? '会話（原文）' : '会話（短い表示）'}</h2>
        <div className="dl-switch" role="group" aria-label="発言の表示">
          {(['ja', 'en', 'original'] as const).map(x => <button key={x} type="button" className="dl-opt" aria-pressed={dl.pref === x} onClick={() => dl.setPref(x)}>{DIALOGUE_LABEL[x]}</button>)}
        </div>
      </div> : null}
      {dl.pref !== 'original' && dl.read && !dl.read.available ? <p className="dl-note bad">短い表示は今は使えません（{dl.read.problem ?? '理由不明'}）。原文で表示しています。</p> : null}
    </header>
  )

  const lineOf = (m: Message) => dl.pref === 'original' || m.role === 'person' ? null : (dl.lines.get(m.id)?.state === 'ready' && dl.lines.get(m.id)?.text ? dl.lines.get(m.id)! : null)
  const modeSwitch = (
    <div className="ag-seg" role="group" aria-label="表示">
      <button type="button" className="ag-chip ag-mode-read" aria-pressed={!play} onClick={() => setMode(false)}>読む</button>
      <button type="button" className="ag-chip ag-mode-play" aria-pressed={play} onClick={() => setMode(true)}>▶ 再生</button>
    </div>
  )
  const sub = <>
    {words.map((w, i) => <span key={i} className={`st-word tone-${w.tone}`}>{w.text}</span>)}
    {fac ? <span className="st-word tone-busy">{nameOf(fac.workspace)}が進行中</span> : v && !partner ? <span className="st-word">{projectMembers(v).length}プロジェクト</span> : null}
    {v?.conversation.category === 'check' ? <span className="st-word tone-closed">動作確認</span> : null}
    {exists === false ? <span className="st-word">まだ作成されていません</span> : null}
  </>
  const roomActions = v ? <RoomActions v={v} participants={participants} nameOf={nameOf} refresh={() => c.refresh()} lead={!!addressing.lead} setLead={on => setAddressing({ ...addressing, lead: on, to: on ? [] : addressing.to })} /> : null
  return (
    <main className={`ag-room${embedded ? ' ag-room-embedded' : ''}${play ? ' ag-mode-play' : ''}${panel ? ' with-panel' : ''}`} style={{ ['--accent' as string]: partner ? speakers(partner).accent ?? undefined : undefined }}>
      {embedded ? <header className="ag-room-bar">
        <h2 className="ag-room-bar-title">{partner && v ? <>{speakers(partner).name} <span className="ag-title-conv">{title}</span></> : title}</h2>
        <span className="ag-sub">{sub}</span>
        <div className="ag-top-tools">{modeSwitch}{roomActions}<a className="ag-btn ag-btn-quiet ag-btn-small" href={href({ conv })}>会話だけを開く</a></div>
      </header> : <TopBar back={{ label: 'aghangout', go: () => nav.back(href({ lobby: true })) }}
        title={partner && v ? <>{speakers(partner).name} <span className="ag-title-conv">{title}</span></> : title}
        sub={sub}>
        {modeSwitch}
        {manifests.map(m => <a key={m.id} className="ag-btn ag-btn-secondary ag-btn-small ag-wide-only ag-manifest-link" href={href({ manifest: m.id, conv })} title={m.id}>{m.title.length > 24 ? `${m.title.slice(0, 23)}…` : m.title}<span className="ag-muted">{m.state === 'accepted' && m.accepted ? ` 承認版 v${m.accepted.version}` : ` 草稿 r${m.draft.revision}`}</span></a>)}
        {v ? <a className="ag-btn ag-btn-secondary ag-btn-small ag-manifests" href={href({ manifests: conv })}>{manifests.length ? <>マニフェスト<span className="ag-muted ag-narrow-only"> {manifests.length}</span><span className="ag-muted ag-wide-only"> 一覧</span></> : 'マニフェスト'}</a> : null}
        {roomActions}
      </TopBar>}
      <PanelTabs v={v} conv={conv} partner={partner} records={records} panel={panel} toggle={togglePanel} />
      {needs}
      <div className="ag-room-body">
        <div className="ag-room-main">
          <Reader conv={conv} place={embedded ? `read.${conv}.beside` : `read.${conv}`} ids={items.map(m => m.id)} seenAtOpen={seenAtOpen} head={head} handle={reader} hidden={play}>
            <ol className="transcript" aria-label="会話">
              {items.length ? items.map(m => {
                const here = cards.get(m.id)
                return <MessageSlip key={m.id} m={m}
                  speaker={m.role === 'person' ? personSpeaker(m.author) : speakers(speakerOf(m))}
                  addressed={m.addressed.map(x => x.includes('/') ? x : nameOf(x)).join('、')}
                  line={dl.pref === 'original' || m.role === 'person' ? null : dl.lines.get(m.id) ?? null}
                  open={opened.has(m.id)} asksYou={askingYou.has(m.id)} unreadBefore={m.id === firstUnread}
                  onToggle={onToggle} onReply={onReply} onShow={onShow} onRetryLine={onRetryLine} onRecord={onRecord} openChallenge={openChallenge}
                  cards={here?.length ? here.map(r => <WorkflowCard key={r.id} r={r} selected={panel === 'workflow' && wfShown === r.id} open={openRecord} />) : undefined} />
              }) : <li className="empty">{exists === false ? '' : v ? 'まだ誰も発言していません。' : '会話を開いています…'}</li>}
            </ol>
          </Reader>
          {play ? <Player v={v} exists={exists} partner={partner} participants={participants} members={[...(setup.facilitate && facilitator ? [facilitator] : []), ...setup.members]}
            cursor={cursor} setCursor={setCursor} nameOf={nameOf} line={lineOf} opened={opened} onToggle={onToggle} onReply={onReply} onRecord={onRecord} openChallenge={openChallenge} jump={onShow} /> : null}
        </div>
        {panel ? <Panel panel={panel} close={closePanel} v={v} conv={conv} exists={exists} partner={partner} participants={participants} nameOf={nameOf} person={person}
          jump={jump} refresh={() => c.refresh()} records={records} openRecord={openRecord} challenges={challenges} braindumps={<BraindumpPicker conv={conv} toComposer={toComposer} />} guild={<GuildPicker conv={conv} toComposer={toComposer} />} workflow={workflow} openActions={openActions} /> : null}
      </div>
      <Composer conv={conv} view={v} exists={exists} partner={partner} setup={exists === false && !partner ? setup : null} setSetup={setSetup}
        participants={participants} nameOf={nameOf} addressing={addressing} setAddressing={setAddressing}
        input={input} sent={() => { if (play) setCursor({ ...cursor, following: true }); else reader.current?.follow() }} refresh={() => c.refresh()} openChallenge={openChallenge} />
    </main>
  )
}
