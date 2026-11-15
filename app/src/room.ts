// A room: one conversation (WFE docs/conversations.md, challenge p2) — the
// person with one project, several projects, or a table ponderer leads. One
// room, whatever its shape; the shape only changes how it is drawn, and the
// room changing shape (a project joins, ponderer is asked to lead) keeps the
// draft, the attachments, the outbox, the place in the conversation and
// every piece of work under way.
//
// - One-to-one: the partner's room behind, their portrait, their lines
//   played in the dialogue box (the player is this shape's default view).
// - Several projects, or led by ponderer: every member at the table; the
//   default view is the page to read (argue p4 ex2) — the overview (what it
//   is trying to establish, what came of it, what is unresolved, citing the
//   messages it rests on) and what WFE records as needed now, then the
//   whole conversation verbatim. The player is 「再生表示」.
// - Who the next words reach is always shown before sending, as WFE will
//   route them: the participants chosen, else the run whose question is
//   being answered, else ponderer while it leads, else the default addressee;
//   with nobody, the composer asks whom.
// - Progression (workflow_editor p18): ponderer leads with one run for the
//   room's life, resting between turns; its graph grows stretch by stretch
//   (the opening, then one per wake). The reading view shows it under the
//   overview — the current stretch and open work unfolded, completed
//   stretches folded in a line each — with each step's messages one click
//   away and each commission's own run as a link (its details on demand).
// - Panels: progress (ponderer's activities and what is owed), requests
//   (what was asked of whom and what came of it), work (the runs and where
//   their results open), members (inviting a project, the default addressee,
//   asking ponderer to lead or to stop), records (archive and its path,
//   syntheses, hand-offs, annotations), details (title, id, category), the
//   partner's other conversations, challenges, workflows.
//
// Workflows (argue p4 ex3): a card under each message WFE associates a
// workflow record with, the turn's operations with that turn's speech, and
// the conductor's own progression folded into one line; a card opens the
// ワークフロー panel (workflowPanel.ts).
//
// Character dialogue (argue p5): each agent message may read as one short
// line in its speaker's character voice — a presentation WFE keeps apart
// from the speech (docs/dialogue.md). The line is a button that opens the
// original in place; the person's words are always shown as written.
//
// Data handling is api.ts, conversation.ts and reading.ts; this file only
// draws and wires. WFE's view is the authority: nothing here invents a
// speaker, a reply, a status, a recipient or a conclusion.

import { ApiError, newConversationId, newToken, type Api, type AttachmentFiles, type Category, type BraindumpAttachment, type ChallengeAttachment, type ConversationRow, type ConversationView, type DialogueItem, type DialogueRead, type Message, type Participant, type ProgressNode, type ProgressStretch, type WorkflowRecord } from './api.ts'
import { admit, canAttach, messageFiles, nameFor, pendingTray, sendError, toSendFiles } from './files.ts'
import { dropFiles, filesFor, keepFiles } from './filestore.ts'
import { attachmentTray, ChallengePanel, messageAttachments } from './challenges.ts'
import { citeLabel, citeNote, CitePanel, citeTray, messageCites } from './cites.ts'
import { characterOf, personAccent, sharedAccent, initials, MEETING_ROOM, type Character } from './characters.ts'
import { isTsukuroi, PERSON_SEAL, sealChar } from './ui.ts'
import { ACTIVITY_JA, activityWords, addressable, archiveWords, asking, conductorOf, conductorWords, decisions, handoffs, invitable, invitationLines, lastMessageId, merge, NODE_STATE_JA, openRequests, partnerOf, pendingActivities, projectMembers, reached, recipients, recipientWords, reviews, speakerOf, stretchLine, syntheses, titleFrom, underWay, unfolded, work, type Recipients, type RequestLine } from './conversation.ts'
import { ago, asset, clear, h } from './dom.ts'
import * as local from './local.ts'
import { KIND_WORDS, place, reveal, segments, step, unseenAfter, type Cursor } from './model.ts'
import { agoJa, citedParts, coverageOf, needs, statusWords, titleOf } from './reading.ts'
import { WorkflowPanel } from './workflowPanel.ts'
import { changeSummary, isProgression, opTime, place as placeRecords, reasonJa, RELATION_JA, targetJa, versionJa } from './workflows.ts'

const POLL_VISIBLE_MS = 3000
const POLL_HIDDEN_MS = 20000
// While a line is being made the dialogue is read again at most this often;
// otherwise only when a new message arrives (never on every poll).
const DIALOGUE_PENDING_MS = 4000
const DIALOGUE_LABEL: Record<local.DialoguePref, string> = { ja: '短い表示（日本語）', en: '短い表示（English）', original: '原文' }
type Panel = 'progress' | 'requests' | 'work' | 'members' | 'records' | 'details' | 'talks' | 'workflow' | 'challenges' | 'braindumps'
// What each kind of message is, in the readers' words.
const KIND_JA: Record<string, string> = { reply: '返答', question: '質問', progress: '途中経過', result: '結果', synthesis: '要約（解釈）', announce: 'アナウンス', message: '' }
const ROLE_JA: Record<string, string> = { converse: '1対1の応対', discuss: '複数での応対', conduct: '進行', deliver: '作業中のrunへ', await: '結果待ち' }

export type Place = { conv?: string; with?: string; lobby?: boolean; challenges?: boolean; challenge?: string; trial?: string; at?: string }
export interface RoomOptions {
  api: Api
  id: string // may not exist yet: the first send creates it
  participants: Participant[] // the projects and the facilitator WFE lists
  person: string | null
  home: string
  partner?: string | null // a new one-to-one room's project (?with=)
  navigate: (to: Place) => void
  // Starts another conversation, led by ponderer, with a challenge attached (challenge p1).
  files?: AttachmentFiles | null // what the listing says about message files (the room's own view says it again)
  discuss?: (c: { id: string; commit: string; title: string }) => void
}
type Mode = 'read' | 'play'
type Shape = 'direct' | 'shared'

export class Room {
  readonly el: HTMLElement
  private o: RoomOptions
  private view: ConversationView | null = null
  private exists: boolean | null = null
  private error: string | null = null
  private cursor: Cursor | null = null
  private replying: number | null = null
  private to = new Set<string>()
  // The next words ask ponderer to lead (an explicit facilitation start).
  private lead = false
  private timer: number | undefined
  private typing: { id: number; raf: number; text?: string } | null = null
  private stopped = false
  private panel: Panel | 'none' = 'none'
  private readonly openedSeen: number
  private shapeKey = ''
  private mode: Mode = 'play'
  // a room not created yet with several projects: its members, whether ponderer leads, its category
  // (no title: the wish names it, challenge p4)
  private chosen = new Set<string>()
  private facilitate = true
  private asCheck = false
  private setupKey = ''
  private talks: ConversationRow[] | null = null

  // the reading view (argue p4 ex2): the overview, then the conversation
  private reader = h('div.reader')
  private overviewEl = h('section.overview', { 'aria-label': '概要' })
  // p18: the conductor's one run as the room's growing graph
  private progressEl = h('section.progression', { 'aria-label': '進行のグラフ' })
  private progressKey = ''
  // stretches the reader folded or unfolded against the default
  private toggled = new Map<number, boolean>()
  private transcript = h('ol.transcript', { 'aria-label': '会話（原文）' })
  private drawn = new Set<number>()
  private overviewKey = ''
  private modeButton = h('button.modebtn', { type: 'button' })
  private detailsKey = ''
  private focusedOnce = false
  private metaSaid = ''
  private wfRecords: WorkflowRecord[] = []
  private recordsKey = ''
  private recordsHorizon = ''
  private cardsKey = ''
  private wf: WorkflowPanel
  private opener: HTMLElement | null = null
  private dlPref: local.DialoguePref = local.prefs().dialogue
  private dl: DialogueRead | null = null
  private lines = new Map<number, DialogueItem>()
  private opened = new Set<number>()
  private dlRead = { at: 0, newest: -1, language: '' }
  private dlLoading = false
  private dlSwitch = h('div.dl-switch', { role: 'group', 'aria-label': '発言の表示' })
  private dlNote = h('p.dl-note')
  private transcriptHead = h('h2.transcript-head', null, '会話（原文）')

  private status = h('div.status', { role: 'status', 'aria-live': 'polite' })
  private humanReviews = h('section.human-reviews', { 'aria-label': 'Human review一覧' })
  private boxFoot = h('div.box-foot')
  private composer = h('footer.composer')
  private stage = h('div.stage')
  private seats = h('div.seats')
  private portrait: HTMLElement = h('div.portrait.plain')
  private plate = h('div.plate')
  private text = h('div.line', { tabindex: '0' })
  private chips = h('div.chips')
  private pager = h('div.pager')
  private box = h('section.dialogue', { 'aria-label': 'Dialogue' })
  private aside = h('aside.panel')
  private tabs = h('nav.tabs')
  private actions = h('div.room-actions')
  private heading = h('div.who')
  private setup = h('div.setup')
  private addressees = h('div.addressees', { role: 'group', 'aria-label': '宛先' })
  private input = h('textarea.input', { rows: 2, 'aria-label': 'あなたの発言', enterkeyhint: 'send' })
  private send = h('button.send', { type: 'button' }, '送信')
  private replyTo = h('div.replyto')
  private outboxEl = h('div.outbox')
  private trayEl = h('div.tray')
  // Files chosen, pasted or dropped, until the message is sent (workflow_editor p19).
  private pending: File[] = []
  private pendingEl = h('div.pending')
  private fileNote = h('div.file-note', { role: 'status', 'aria-live': 'polite' })
  private fileInput = h('input.file-input', { type: 'file', multiple: true, hidden: true, 'aria-label': 'ファイルを選ぶ' })
  private attachBtn = h('button.attach-file', { type: 'button', title: 'ファイルを選ぶ（画像は貼り付け、ドロップもできます）', 'aria-label': 'ファイルを添付' }, '📎')
  private challenges: ChallengePanel
  private cites: CitePanel

  constructor(o: RoomOptions) {
    this.o = o
    this.challenges = new ChallengePanel({
      api: o.api, person: o.person, ...(o.partner ? { projects: [o.partner] } : {}),
      attach: a => { local.setAttached(this.o.id, [...local.attached(this.o.id).filter(x => x.id !== a.id), a]); this.renderTray(); this.renderTabs() },
      attachedIds: () => local.attached(this.o.id).map(a => a.id),
      ...(o.discuss ? { discuss: (c: { id: string; commit: string; title: string }) => o.discuss!(c) } : {}),
      conversationUrl: conv => `?conv=${encodeURIComponent(conv)}`,
    })
    this.cites = new CitePanel({ api: o.api, home: o.home, cited: () => local.cited(this.o.id), setCited: list => { local.setCited(this.o.id, list); this.renderTray(); this.renderTabs() } })
    this.wf = new WorkflowPanel({ api: o.api, discussion: o.id, messages: () => this.items(), nameOf: p => this.nameOf(p), jump: n => this.showMessage(n), close: () => this.closePanel() })
    this.openedSeen = local.seen(o.id)
    this.input.title = 'Enter で送信 · Shift+Enter で改行'
    this.input.value = local.draft(o.id)
    this.input.addEventListener('input', () => { local.setDraft(this.o.id, this.input.value); this.autosize() })
    this.input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); void this.submit() }
    })
    this.send.addEventListener('click', () => void this.submit())
    this.input.addEventListener('paste', e => {
      // Only files take the paste over; text pastes as it always did.
      const files = [...(e.clipboardData?.files ?? [])]
      if (!files.length) return
      if (!canAttach(this.limits())) { this.fileNote.textContent = this.noFilesWhy(); return }
      e.preventDefault()
      this.addFiles(files)
    })
    this.attachBtn.addEventListener('click', () => this.fileInput.click())
    this.fileInput.addEventListener('change', () => { this.addFiles([...(this.fileInput.files ?? [])]); this.fileInput.value = '' })
    this.composer.addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); this.composer.classList.add('dropping') } })
    this.composer.addEventListener('dragleave', e => { if (e.target === this.composer) this.composer.classList.remove('dropping') })
    this.composer.addEventListener('drop', e => {
      this.composer.classList.remove('dropping')
      const files = [...(e.dataTransfer?.files ?? [])]
      if (!files.length) return
      e.preventDefault()
      if (!canAttach(this.limits())) { this.fileNote.textContent = this.noFilesWhy(); return }
      this.addFiles(files)
    })
    void filesFor(`pending.${o.id}`).then(f => { if (f.length && !this.pending.length) { this.pending = f; this.renderPending() } })
    this.text.addEventListener('click', () => this.finishTyping())
    this.boxFoot.append(this.status, this.pager)
    this.box.append(this.plate, this.text, this.chips, this.boxFoot)
    this.reader.append(this.overviewEl, this.progressEl, h('div.transcript-bar', null, this.transcriptHead, this.dlSwitch), this.dlNote, this.transcript)
    this.modeButton.addEventListener('click', () => this.setMode(this.mode === 'read' ? 'play' : 'read'))
    this.el = h('main.room', null,
      h('header.top', null,
        h('button.back', { type: 'button', onclick: () => o.navigate({ lobby: true }), 'aria-label': 'ロビーへ戻る' }, '‹', h('span.back-label', null, ' aghangout')),
        this.heading, this.actions, this.tabs, this.modeButton,
        h('a.home', { href: o.home, target: '_blank', rel: 'noopener' }, 'Home ↗')),
      this.stage,
      this.reader,
      this.aside,
      this.composer)
    this.composer.append(this.humanReviews, this.setup, this.addressees, this.replyTo, this.outboxEl, this.trayEl, this.pendingEl, this.fileNote, h('div.compose-row', null, this.attachBtn, this.fileInput, this.input, this.send))
    this.applyShape()
    document.addEventListener('visibilitychange', this.onVisibility)
    window.addEventListener('keydown', this.onKeys)
    this.render()
    void this.refresh(true)
    void this.flushOutbox()
  }

  destroy() {
    this.stopped = true
    clearTimeout(this.timer)
    if (this.typing) cancelAnimationFrame(this.typing.raf)
    document.removeEventListener('visibilitychange', this.onVisibility)
    window.removeEventListener('keydown', this.onKeys)
    this.wf.dispose()
  }

  // A room to read starts at its overview's heading; otherwise (a new one
  // too: the wish comes first) at the composer.
  focus() {
    if (this.exists === null) return // not read yet: the first read focuses
    if (this.exists === false) { this.input.focus(); return }
    const head = this.overviewEl.querySelector<HTMLElement>('h1')
    if (head && this.mode === 'read') head.focus({ preventScroll: true })
    else this.input.focus()
  }

  // ---- shape and mode ----------------------------------------------------------------

  private shape(): Shape {
    if (this.view) return this.view.conversation.mode === 'direct' ? 'direct' : 'shared'
    return this.o.partner ? 'direct' : 'shared'
  }
  private partner(): string | null { return partnerOf(this.view) ?? (this.view ? null : this.o.partner ?? null) }
  private facilitator(): string | null { return this.o.participants.find(p => p.kind === 'facilitator')?.participant ?? null }

  // The stage and the default view follow the shape; a shape change (a
  // project joined, ponderer leads) redraws the stage and keeps everything else.
  private applyShape() {
    const shape = this.shape()
    const partner = this.partner()
    const key = `${shape}:${partner ?? ''}`
    if (key === this.shapeKey) return
    const first = !this.shapeKey
    this.shapeKey = key
    const c = partner ? this.character(partner) : null
    this.el.classList.toggle('meeting', shape === 'shared')
    this.el.style.setProperty('--room', `url("${asset(shape === 'direct' && c ? c.room : MEETING_ROOM)}")`)
    this.el.style.setProperty('--accent', shape === 'direct' && c ? c.accent : sharedAccent())
    clear(this.stage)
    this.stage.className = shape === 'direct' ? 'stage' : 'stage meeting-stage'
    if (shape === 'direct' && c) {
      this.portrait = c.face ? h('img.portrait', { src: c.face, alt: c.name }) : h('div.portrait.plain', { 'aria-label': c.name }, initials(c.name))
      this.stage.append(this.portrait, this.box)
    } else this.stage.append(this.seats, this.box)
    const pref = local.prefs()[shape]
    if (first || this.mode !== pref) { this.mode = pref; this.applyMode() }
  }
  private setMode(m: Mode) {
    this.mode = m
    local.setPrefs({ [this.shape()]: m })
    this.applyMode()
    this.render()
  }
  private applyMode() {
    this.el.classList.toggle('mode-read', this.mode === 'read')
    this.el.classList.toggle('mode-play', this.mode === 'play')
    this.modeButton.textContent = this.mode === 'read' ? '再生表示' : '読む表示'
    this.modeButton.setAttribute('aria-pressed', String(this.mode === 'play'))
    this.modeButton.title = this.mode === 'read' ? '発言を1つずつ再生します' : '概要と会話の全文を読みます'
    // The status line (work under way, a request to retry, a continuation to
    // resume) is in the dialogue box while playing; while reading the stage is
    // hidden, so it stands above the composer.
    if (this.mode === 'read') this.composer.prepend(this.status); else this.boxFoot.prepend(this.status)
  }

  // ---- data ----------------------------------------------------------------------------

  private onVisibility = () => { if (!document.hidden) void this.refresh() }

  private schedule() {
    clearTimeout(this.timer)
    if (this.stopped) return
    this.timer = window.setTimeout(() => void this.refresh(), document.hidden ? POLL_HIDDEN_MS : POLL_VISIBLE_MS)
  }

  private async refresh(full = false) {
    try {
      const next = await this.o.api.view(this.o.id, full || !this.view ? 0 : lastMessageId(this.view))
      this.error = null
      if (next === null) { this.exists = false; this.view = null }
      else {
        this.exists = true
        this.view = merge(full ? null : this.view, next)
        const p = partnerOf(this.view)
        if (p) local.setLastWith(p, this.o.id)
      }
    } catch (e) { this.error = (e as Error).message }
    const first = full && this.exists !== null && !this.focusedOnce
    if (first) this.focusedOnce = true
    this.render()
    void this.loadWorkflows()
    void this.loadDialogue()
    if (first && (document.activeElement === document.body || !document.activeElement)) this.focus()
    this.schedule()
  }

  // The workflow records, read again when WFE's horizon says they changed.
  private async loadWorkflows() {
    const h0 = this.view?.horizon
    if (!h0) return
    const key = `${h0.workflow ?? 0}:${h0.workflowEvent ?? 0}`
    if (key === this.recordsHorizon) return
    try {
      const rows = await this.o.api.workflows(this.o.id)
      this.recordsHorizon = key
      const k = JSON.stringify(rows)
      if (k !== this.recordsKey) { this.recordsKey = k; this.wfRecords = rows; this.wf.refresh(rows); this.render() }
    } catch { /* a failed read leaves the conversation as it is; the next poll tries again */ }
  }

  // The short lines (argue p5): read when a message arrived, when the
  // language changed, or every few seconds while some line is being made.
  private async loadDialogue(force = false) {
    if (this.dlPref === 'original' || !this.view || this.dlLoading) return
    const newest = lastMessageId(this.view)
    const waiting = [...this.lines.values()].some(i => i.state === 'pending' || i.state === 'running')
    const due = force || newest !== this.dlRead.newest || this.dlPref !== this.dlRead.language || (waiting && Date.now() - this.dlRead.at >= DIALOGUE_PENDING_MS)
    if (!due) return
    this.dlLoading = true
    try {
      const r = await this.o.api.dialogue(this.o.id, this.dlPref)
      this.dlRead = { at: Date.now(), newest, language: this.dlPref }
      if (r && r.language === this.dlPref) { this.dl = r; this.lines = new Map(r.items.map(i => [i.message, i])) }
    } catch { /* the originals stay; the next poll tries again */ } finally { this.dlLoading = false }
    this.renderDialogue()
    if (this.mode === 'play' && this.cursor && this.cursor.index >= 0) this.renderLine(this.items())
  }

  private setDialogue(p: local.DialoguePref) {
    if (p === this.dlPref) return
    this.dlPref = p
    local.setPrefs({ dialogue: p })
    this.dl = null
    this.lines = new Map()
    this.renderDialogue()
    if (this.mode === 'play' && this.cursor) { this.stopTyping(); this.renderLine(this.items()) }
    void this.loadDialogue(true)
  }

  private lineOf(m: Message): DialogueItem | null {
    if (this.dlPref === 'original' || m.role === 'person') return null
    const i = this.lines.get(m.id)
    return i?.state === 'ready' && i.text ? i : null
  }

  private character(participant: string): Character {
    const p = this.o.participants.find(x => x.participant === participant)
    return characterOf({ workspace: participant, projectName: p?.projectName ?? null, intent: p?.intent ?? null })
  }
  private nameOf(participant: string): string {
    if (participant === this.o.person || participant === this.view?.person) return 'あなた'
    const m = this.view?.members.find(x => x.participant === participant) ?? this.view?.membership.find(x => x.participant === participant)
    return m?.kind === 'person' ? participant : this.character(participant).name
  }

  // ---- sending -------------------------------------------------------------------------

  // Whom the next words reach (the composer shows it before sending).
  private whom(): Recipients {
    const creating = this.exists === false && !this.o.partner
    if (creating) {
      if (this.facilitate) return { kind: 'conductor', to: this.facilitator() ?? 'ponderer' }
      if (this.to.size) return { kind: 'chosen', to: [...this.to] }
      return this.chosen.size === 1 ? { kind: 'default', to: [...this.chosen][0]! } : { kind: 'none' }
    }
    return recipients(this.view, { to: this.to, replying: this.replying, facilitator: this.facilitator(), lead: this.lead, partner: this.o.partner ?? null })
  }

  private async submit() {
    const text = this.input.value.trim()
    if (!text && !this.pending.length) return
    const creating = this.exists === false && !this.o.partner
    if (creating && !this.chosen.size && !this.facilitate) { this.renderAddressees(); return }
    const r = this.whom()
    if (r.kind === 'none') { this.renderAddressees(); this.addressees.querySelector<HTMLElement>('button.to')?.focus(); return }
    const attached = local.attached(this.o.id)
    const cited = local.cited(this.o.id)
    const files = this.lead ? [] : this.pending
    if (this.lead && this.pending.length) { this.fileNote.textContent = '進行の依頼にはファイルを付けられません。ファイルを外すか、進行の依頼をやめてください。'; return }
    if (this.lead && !text) return
    const token = newToken()
    const out: local.Outgoing = {
      conv: this.o.id, token, text, at: new Date().toISOString(), state: 'sending', error: null, refused: false,
      // a partner's room not read yet may be new: its first words name whom it is with
      ...(this.exists !== true && this.o.partner ? { with: this.o.partner } : {}),
      // the title is fixed with the words, so a retry creates the same room
      ...(creating ? { create: { title: titleFrom(text) || files[0]?.name || '', members: [...this.chosen], facilitate: this.facilitate, check: this.asCheck } } : {}),
      ...(this.lead ? { lead: true } : {}),
      ...(this.to.size && !this.lead ? { to: [...this.to] } : {}),
      ...(this.replying ? { re: [this.replying] } : {}),
      ...(attached.length ? { challenges: attached.map(a => `${a.id}@${a.commit}`) } : {}),
      ...(cited.length ? { cites: cited.map(a => a.id) } : {}),
      ...(files.length ? { files: files.map(f => ({ name: f.name, size: f.size, type: f.type })) } : {}),
    }
    if (files.length) await keepFiles(token, files)
    local.putOutgoing(out)
    this.pending = []
    void dropFiles(`pending.${this.o.id}`)
    this.fileNote.textContent = ''
    this.input.value = ''
    local.setDraft(this.o.id, '')
    local.setAttached(this.o.id, [])
    local.setCited(this.o.id, [])
    this.renderTray()
    if (this.panel === 'braindumps') this.cites.refresh()
    this.renderPending()
    this.replying = null
    this.to.clear()
    this.lead = false
    this.autosize()
    this.render()
    await this.deliver(out)
  }

  // Creates the room when the words create it, then sends them with their
  // token (a facilitation start when they ask ponderer to lead); on a failure
  // they stay for a retry and are never lost.
  private async deliver(out: local.Outgoing) {
    local.putOutgoing({ ...out, state: 'sending', error: null })
    this.renderOutbox()
    try {
      if (out.create && this.exists !== true) {
        const c = out.create
        await this.o.api.create({ id: this.o.id, title: c.title || titleFrom(out.text) || out.files?.[0]?.name || '', members: c.members, facilitate: c.facilitate, ...(c.check ? { category: 'check' as Category } : {}) })
        this.exists = true
      }
      let files: Awaited<ReturnType<typeof toSendFiles>> = []
      if (out.files?.length) {
        const held = await filesFor(out.token)
        if (held.length !== out.files.length) throw Object.assign(new Error('添付ファイルの中身がこのブラウザに残っていません。編集してファイルを選び直してください'), { status: 400, code: 'files-gone' })
        files = await toSendFiles(held)
      }
      if (out.lead) await this.o.api.facilitation(out.conv, { action: 'start', text: out.text, token: out.token, ...(out.re ? { re: out.re } : {}), ...(out.challenges ? { challenges: out.challenges } : {}), ...(out.cites ? { cites: out.cites } : {}) })
      else await this.o.api.post(out.conv, { text: out.text, token: out.token, ...(out.with ? { with: out.with } : {}), ...(out.to ? { to: out.to } : {}), ...(out.re ? { re: out.re } : {}), ...(out.challenges ? { challenges: out.challenges } : {}), ...(out.cites ? { cites: out.cites } : {}), ...(files.length ? { files } : {}) })
      local.dropOutgoing(out.token)
      void dropFiles(out.token)
      if (this.cursor) this.cursor = { ...this.cursor, following: true }
      await this.refresh()
    } catch (e) {
      const err = e as ApiError
      const why = err.code === 'choose-recipient' ? '宛先を選んでください（既定の宛先がありません）' : sendError(err)
      local.putOutgoing({ ...out, state: 'failed', error: why, refused: err.status !== null && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429 })
      this.renderOutbox()
    }
  }

  private async flushOutbox() {
    for (const o of local.outbox(this.o.id)) if (o.state === 'sending') await this.deliver(o)
    this.renderOutbox()
  }

  // An action on the room (membership, facilitation, default addressee,
  // close, resume, retry): WFE records it; the view is read again.
  private async act(f: () => Promise<void>) {
    try { await f(); await this.refresh(); this.renderPanel() } catch (e) { this.error = (e as Error).message; this.render() }
  }

  // ---- drawing ------------------------------------------------------------------------

  private items(): Message[] { return this.view?.messages ?? [] }

  private render() {
    if (this.stopped) return
    this.applyShape()
    const items = this.items()
    this.cursor = place(this.cursor, items, local.seen(this.o.id))
    this.renderHeading()
    this.renderActions()
    if (this.mode === 'play') {
      if (this.shape() === 'shared') this.renderSeats(items)
      this.renderLine(items)
    } else {
      this.stopTyping()
      this.renderOverview()
      this.renderProgression()
      this.renderTranscript(items)
      this.renderDialogue()
      this.renderCards(items)
      const newest = items.at(-1)?.id
      if (newest) local.setSeen(this.o.id, newest)
    }
    this.renderStatus()
    this.renderSetup()
    this.renderAddressees()
    this.renderOutbox()
    this.renderReplyTo()
    this.renderTray()
    this.renderPending()
    this.renderTabs()
    this.renderPanel()
    const r = this.whom()
    this.input.placeholder = this.exists === false && !this.o.partner ? (this.facilitate ? 'あなたの願いを、あなたの言葉でそのまま…（ponderer が最初に読みます。タイトルは自動で付きます）' : 'あなたの願いや最初の発言を…（タイトルは自動で付きます）')
      : r.kind === 'none' ? '宛先を選んでから書いてください…'
        : this.lead ? '進行の依頼：何を話し合いたいか、あなたの言葉で…'
          : `${this.recipientWords(r)}へ…`
    this.send.disabled = r.kind === 'none' || (!!this.o.partner && this.exists === false && this.o.participants.find(p => p.participant === this.o.partner)?.state === 'unavailable')
  }

  private recipientWords(r: Recipients): string {
    switch (r.kind) {
      case 'chosen': return r.to.map(p => this.nameOf(p)).join('、')
      case 'answer': return `${this.nameOf(r.to)}（#${r.message} の質問への答え）`
      case 'conductor': return `${this.nameOf(r.to)}（進行役）`
      case 'default': return this.nameOf(r.to)
      case 'none': return '（宛先なし）'
    }
  }

  private renderHeading() {
    clear(this.heading)
    const v = this.view
    const partner = this.partner()
    const c = partner ? this.character(partner) : null
    const shape = this.shape()
    const title = shape === 'direct' && c ? c.name : v ? titleOf(v.conversation) : this.exists === false ? '新しい会話' : '会話'
    this.heading.append(...[h('strong', null, title),
      shape === 'direct' && c?.nickname ? h('span.nick', null, c.nickname) : null,
      shape === 'direct' && v ? h('span.dest', { title: v.conversation.title }, titleOf(v.conversation).slice(0, 60)) : null,
      v?.conversation.facilitation ? h('span.nick.leading', null, `${this.nameOf(v.conversation.facilitation.workspace)}が進行中`) : shape === 'shared' && v ? h('span.nick', null, `${projectMembers(v).length}プロジェクト`) : null,
      v ? h('span.nick.roomstate', null, v.conversation.state === 'closed' ? '終了' : '未終了') : null,
      v?.conversation.category === 'check' ? h('span.nick', null, '動作確認') : null].filter((x): x is HTMLElement => !!x))
  }

  // The room's direct actions: invite a project, ask ponderer to lead (or
  // stop leading). Joining starts nothing; leading starts with your brief.
  private renderActions() {
    clear(this.actions)
    const v = this.view
    if (!v) return
    const open = v.conversation.state === 'open'
    if (open) {
      if (invitable(v, this.o.participants).length) this.actions.append(h('button.small-btn.invite', { type: 'button', onclick: () => this.openPanel('members') }, '＋ 参加'))
      const fac = this.facilitator()
      if (v.conversation.facilitation) this.actions.append(h('button.small-btn.lead-end', { type: 'button', title: '進行を終えます。止まる作業はありません', onclick: () => { if (confirm(`${this.nameOf(v.conversation.facilitation!.workspace)}の進行を終えますか？ 以後の発言は既定の宛先へ届きます。進行中の作業は止まりません。`)) void this.act(() => this.o.api.facilitation(this.o.id, { action: 'end', note: 'aghangout から' })) } }, '進行を終える'))
      else if (fac) this.actions.append(h(`button.small-btn.lead${this.lead ? '.on' : ''}` as 'button', { type: 'button', 'aria-pressed': String(this.lead), title: '次の発言を依頼文として、ponderer にこの会話の進行を頼みます', onclick: () => { this.lead = !this.lead; this.to.clear(); this.render(); this.input.focus() } }, `${this.nameOf(fac)}に進行を頼む`))
    }
    // fix p2: closing and reopening live in the header, on every screen. The
    // wording beside the button says what closing does not do.
    this.actions.append(h(`button.small-btn.closeconv${open ? '' : '.reopen'}` as 'button', { type: 'button', dataset: { act: open ? 'close' : 'reopen' }, disabled: this.acting,
      title: open ? '終了を記録します。始まっている作業は止まらず、結果は記録されます。未着手の依頼は取り下げられます。発言すると再開します。' : '同じ進行役で続きます。取り下げた依頼や保留中の続きは自動では再送されません。',
      onclick: () => void this.roomAct(open ? 'close' : 'reopen') },
    open ? '会話を終了' : '会話を再開', open ? h('span.hint', null, '（作業は止まりません）') : null))
  }

  // fix p2: close or reopen from the header. Success is WFE's record of the
  // new state, read back; a failure stays visible with a way to try again.
  private note: { text: string; tone: 'ok' | 'bad' | 'quiet'; retry?: () => void } | null = null
  private acting = false
  private async roomAct(kind: 'close' | 'reopen') {
    if (this.acting) return
    this.acting = true
    this.note = { text: kind === 'close' ? '終了を記録しています…' : '再開を記録しています…', tone: 'quiet' }
    this.renderActions(); this.renderStatus()
    try {
      const r = await this.o.api.setOpen(this.o.id, kind === 'reopen', `aghangout: 会話の見出しの「${kind === 'close' ? '会話を終了' : '会話を再開'}」`)
      const want = kind === 'close' ? 'closed' : 'open'
      if (r.conversation?.state !== want) throw new Error(`WFE の記録は ${r.conversation?.state ?? '不明'} のままです`)
      this.note = kind === 'close'
        ? { text: r.already ? 'この会話はすでに終了していました（WFE の記録）。' : `会話を終了しました（WFE の記録）。${r.withdrawn?.length ? `未着手の依頼 ${r.withdrawn.length}件を取り下げました。` : ''}始まっている作業は止まっていません。`, tone: 'ok' }
        : { text: r.already ? 'この会話はすでに未終了でした（WFE の記録）。' : '会話を再開しました（WFE の記録）。同じ進行役で続きます。', tone: 'ok' }
    } catch (e) {
      this.note = { text: `${kind === 'close' ? '終了' : '再開'}を記録できませんでした：${(e as Error).message}`, tone: 'bad', retry: () => void this.roomAct(kind) }
    }
    this.acting = false
    await this.refresh(true)
    this.renderPanel()
  }

  // ---- the reading view (argue p4 ex2) ----------------------------------------------------

  private renderOverview() {
    const v = this.view
    const key = JSON.stringify([this.exists, this.error && !v, this.shape(), v && [v.conversation, v.overview, v.brief, v.status]])
    if (key === this.overviewKey) return
    this.overviewKey = key
    clear(this.overviewEl)
    if (this.exists === false) {
      this.overviewEl.append(h('h1', { tabindex: '-1' }, this.o.partner ? `${this.nameOf(this.o.partner)}との会話` : '新しい会話'),
        h('p.ov-empty', null, this.o.partner ? '下の欄に話しかけてください。' : '何を望んでいるかを、下の欄にあなたの言葉で書いて送信してください。タイトルは最初の一行から自動で付きます。ponderer に進行を頼むと、ponderer が最初に読み、ほかの参加者に声をかけ、分かりやすいタイトルも付けます。'))
      return
    }
    if (!v) { this.overviewEl.append(h('p.ov-empty', null, this.error ? `WFE が応答しません（${this.error}）。再試行します。` : '会話を開いています…')); return }
    const d = v.conversation
    const cite = (text: string) => citedParts(text).map(p => p.kind === 'text' ? p.text
      : h('span.cites', null, ...p.ids.map(n => h('button.cite', { type: 'button', onclick: () => this.showMessage(n), 'aria-label': `根拠の発言 #${n} を開く` }, `#${n}`))))
    const words = statusWords(v.status, x => this.nameOf(x))
    this.overviewEl.append(
      h('h1', { tabindex: '-1' }, titleOf(d)),
      h('p.ov-status', null, ...words.map(w => h(`span.st-word.tone-${w.tone}` as 'span', null, w.text)), d.category === 'check' ? h('span.st-word.tone-closed', null, '動作確認') : null))
    const o = v.overview
    if (o) {
      this.overviewEl.append(h('dl.ov', null,
        h('dt', null, '目的'), h('dd', null, ...cite(o.purpose)),
        h('dt', null, '結論'), h('dd', null, ...(o.outcome ? cite(o.outcome) : [h('span.muted', null, '（この要約では結論は示されていません）')])),
        ...(o.unresolved.length ? [h('dt', null, '未解決'), h('dd', null, h('ul', null, o.unresolved.map(u => h('li', null, ...cite(u)))))] : [])),
        h('p.ov-meta', null, `この概要は${this.authorName(o.author, o.run)}による解釈で、発言の原文ではありません（${agoJa(o.at)}・${coverageOf(o)}）。[#番号] から根拠の発言を開けます。`))
    } else if (v.brief && this.shape() === 'shared') {
      const b = v.brief
      this.overviewEl.append(h('p.ov-missing', null, 'この会話の概要（目的・結論）はまだ書かれていません。以下は依頼文の抜粋で、結論ではありません。'),
        h('blockquote.brief', null, h('p', null, b.text), h('footer', null, `${this.authorName(b.author, null)}・`, h('button.cite', { type: 'button', onclick: () => this.showMessage(b.message) }, `#${b.message} を開く`))))
    }
    const need = needs(v.status, x => this.nameOf(x))
    this.overviewEl.append(h('div.ov-next', null, h('h2', null, '次に必要なこと'),
      need.length ? h('ul', null, need.map(n => h(`li.tone-${n.tone}` as 'li', null, n.text, n.you && n.message ? h('button.reply-now', { type: 'button', onclick: () => this.replyTo_(n.message!) }, '返信する') : null)))
        : h('p.small', null, d.state === 'open' ? 'WFE の記録では、待っている返答や作業はありません。' : '会話は終了しています。WFE の記録では、未完了の作業はありません。')),
      h('p.ov-jump', null, h('button.linklike', { type: 'button', onclick: () => this.toNewest() }, '最新の発言へ ↓'), ' ',
        v.messages.some(m => m.id > this.openedSeen) && this.openedSeen > 0 ? h('button.linklike', { type: 'button', onclick: () => this.toUnread() }, `前回以降の発言 ${v.messages.filter(m => m.id > this.openedSeen).length}件 ↓`) : null))
  }

  // ---- the progression (workflow_editor p18) ------------------------------------------------

  private renderProgression() {
    const p = this.view?.progression
    const key = JSON.stringify([p, [...this.toggled], this.wfRecords.filter(isProgression).length])
    if (key === this.progressKey) return
    this.progressKey = key
    clear(this.progressEl)
    if (!p?.conductor) { this.progressEl.hidden = true; return }
    this.progressEl.hidden = false
    this.progressEl.append(this.progressionTree('reader'))
  }

  // The room's progression: ponderer's one run, its stretches, each step with
  // its messages and the commissions it made (their runs, on demand).
  private progressionTree(where: 'reader' | 'panel'): HTMLElement {
    const p = this.view?.progression
    const c = p?.conductor
    if (!p || !c) return h('p.empty', null, '進行の run はまだありません。')
    const words = conductorWords(c.status)
    const shown = unfolded(p)
    const latest = this.wfRecords.filter(isProgression).at(-1)
    const stand = c.standing
    const out = h(`div.prog.prog-${where}` as 'div', null,
      h('div.prog-head', null,
        where === 'reader' ? h('h2', null, '進行のグラフ') : null,
        h(`span.st-word.tone-${words.tone}` as 'span', { title: c.status?.text ?? '' }, `${this.nameOf(c.run.split('/')[0]!)}：${words.text}`),
        h('span.prog-meta', null, `ひとつの run（${c.run}）がこの会話の進行を最後まで受け持ちます${stand?.wakes.length ? `・後の発言で続行 ${stand.wakes.length}回` : ''}`),
        c.url ? h('a.prog-link', { href: c.url, target: '_blank', rel: 'noopener' }, 'run ↗') : null,
        latest ? h('button.linklike.prog-graph', { type: 'button', onclick: (e: Event) => this.openWorkflow(latest, e.currentTarget as HTMLElement) }, 'グラフで見る') : null),
      stand?.held.length ? h('p.prog-held', null, `会話を閉じていた間に届いたもの（${stand.held.join('、')}）は保留中です。「再開」で進行役に渡します。`) : null,
      ...p.stretches.map(st => this.stretchBlock(st, this.toggled.get(st.n) ?? shown.has(st.n))),
      p.earlier.length ? h('details.prog-earlier', null, h('summary', null, `以前の進行 run（${p.earlier.length}件）`),
        h('ul.small', null, p.earlier.map(e => h('li', null, e.url ? h('a', { href: e.url, target: '_blank', rel: 'noopener' }, `${e.run} ↗`) : e.run,
          ` · ${e.relation === 'replaced' ? '取り消され、今の進行 run に交代しました' : '以前（応答ごとに run を作っていた頃）の進行'}${e.status ? ` · ${conductorWords(e.status).text}` : ''}`)))) : null)
    return out
  }

  // The step of the progression a message concerns (spoken for it, or one it
  // rests on), the latest one when several do.
  private stepOf(message: number): { stretch: number; node: string } | null {
    let found: { stretch: number; node: string } | null = null
    for (const st of this.view?.progression?.stretches ?? []) for (const n of st.nodes) if (n.messages.includes(message)) found = { stretch: st.n, node: n.id }
    return found
  }
  private showStep(at: { stretch: number; node: string }) {
    this.toggled.set(at.stretch, true)
    this.progressKey = ''
    this.renderProgression()
    const el = this.progressEl.querySelector<HTMLElement>(`li.step[data-node="${CSS.escape(at.node)}"]`)
    if (!el) return
    el.tabIndex = -1
    el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash')
    el.focus({ preventScroll: true })
  }

  private stretchBlock(st: ProgressStretch, open: boolean): HTMLElement {
    const jump = (n: number) => h('button.cite', { type: 'button', onclick: () => this.showMessage(n), 'aria-label': `発言 #${n} を開く` }, `#${n}`)
    const d = h(`details.stretch${st.open ? '.has-open' : ''}` as 'details', { open, dataset: { n: String(st.n) } },
      h('summary', null, h('span.stretch-line', null, stretchLine(st)), st.open ? h('span.st-word.tone-busy', null, '未完了あり') : null),
      h('ol.steps', null, st.nodes.map(n => this.stepItem(n, jump))))
    d.addEventListener('toggle', () => { if (d.open !== open) this.toggled.set(st.n, d.open) })
    return d
  }

  private stepItem(n: ProgressNode, jump: (n: number) => HTMLElement): HTMLElement {
    const kind = n.type === 'review' ? 'review' : n.type === 'delegate' ? 'delegate' : n.activity ?? n.type
    const kindWord = ACTIVITY_JA[kind] ?? kind
    return h(`li.step.ns-${n.state}` as 'li', { dataset: { node: n.id } },
      h('div.step-head', null,
        h(`span.step-state.ns-${n.state}` as 'span', null, NODE_STATE_JA[n.state] ?? n.state),
        h('span.step-kind', null, kindWord),
        n.name !== kindWord ? h('strong.step-name', null, n.name) : null,
        n.topic ? h('span.step-topic', null, n.topic) : null,
        n.messages.length ? h('span.step-msgs', null, ...n.messages.slice(-6).map(jump)) : null),
      n.outcome && n.state === 'completed' ? h('div.step-out', null, n.outcome) : null,
      n.wait && n.state === 'waiting' ? h('div.step-wait', null, n.wait) : null,
      n.review ? h('div.step-review', null, `Human review ${n.review.id}：${({ awaiting: 'レビュー待ち', starting: '起動中', reviewing: 'レビュー中', 'start-failed': '起動失敗', approved: '承認済み・後片付け中', complete: '承認済み・完了', 'changes-requested': '修正依頼済み', cancelled: 'キャンセル済み' } as Record<string, string>)[n.review.state] ?? n.review.state}`) : null,
      n.recipients.length ? h('ul.recipients', null, n.recipients.map(r => h('li.rcp', null,
        h('details', null,
          h('summary', null, h('strong', null, this.nameOf(r.participant)), ` ${r.kind === 'delegation' ? `への依頼（${r.workflow}）` : r.kind === 'await' ? 'の結果待ち' : 'への問いかけ'} · `, h('span.rcp-state', null, recipientWords(r)),
            r.purpose ? h('span.rcp-purpose', null, ` — ${r.purpose.length > 80 ? `${r.purpose.slice(0, 80)}…` : r.purpose}`) : null),
          h('div.rcp-body', null,
            r.purpose ? h('p.small', null, r.purpose) : null,
            h('p.small', null, r.run ? `依頼先の run: ${r.run}` : 'まだ run になっていません', r.status ? ` · ${r.status.text}` : '', r.answeredBy ? [' · 回答 ', jump(r.answeredBy)] : null),
            r.corrections ? h('p.small', null, `結果を同じ依頼先へ ${r.corrections}回 戻して直してもらいました（新しい依頼ではありません）。`) : null,
            r.url ? h('a.small-btn', { href: r.url, target: '_blank', rel: 'noopener' }, '依頼先の run を開く ↗') : null))))) : null)
  }

  private authorName(author: string, run: string | null): string {
    if (run) return `${this.nameOf(run.split('/')[0]!)}（${author}）`
    return author === this.view?.person ? 'あなた' : author
  }

  private renderTranscript(items: Message[]) {
    if (!items.length) {
      if (!this.drawn.size) { clear(this.transcript); this.transcript.append(h('li.empty', null, this.exists === false ? '' : this.view ? 'まだ誰も発言していません。' : '')) }
      return
    }
    if (!this.drawn.size) clear(this.transcript)
    for (const m of items) {
      if (this.drawn.has(m.id)) continue
      if (this.openedSeen > 0 && m.id > this.openedSeen && ![...this.drawn].some(id => id > this.openedSeen)) this.transcript.append(h('li.unread-mark', { id: 'unread' }, 'ここから前回以降の発言'))
      this.drawn.add(m.id)
      this.transcript.append(this.messageItem(m))
    }
    const askingYou = new Set(this.view?.status.awaiting.filter(a => a.you).map(a => a.message) ?? [])
    for (const li of this.transcript.querySelectorAll<HTMLElement>('li.msg')) li.classList.toggle('asks-you', askingYou.has(Number(li.dataset.id)))
    // When ponderer began to lead, and from where (a marker before the brief).
    for (const f of this.view?.facilitations ?? []) {
      if (!f.brief || this.transcript.querySelector(`[data-fac="${f.id}"]`)) continue
      const at = this.transcript.querySelector(`#m${f.brief}`)
      if (at) at.before(h('li.fac-mark', { dataset: { fac: String(f.id) } }, `ここから${this.nameOf(f.workspace)}が進行（${f.by === this.view?.person ? 'あなた' : f.by}の依頼・#${f.horizon}までの発言を前提に）${f.state === 'ended' ? `・${agoJa(f.ended_at!)}に終了` : ''}`))
    }
  }

  private messageItem(m: Message): HTMLElement {
    const who = m.role === 'person' ? this.nameOf(m.author) : this.character(speakerOf(m)).name
    const accent = m.role === 'person' ? null : this.character(speakerOf(m)).accent
    return h(`li.msg.m-${m.role}${m.kind === 'synthesis' ? '.m-synthesis' : ''}${m.kind === 'announce' ? '.m-announce' : ''}` as 'li', { id: `m${m.id}`, tabindex: '-1', dataset: { id: String(m.id) }, style: accent ? `--who:${accent}` : '' },
      h('div.m-head', null,
        h('span.m-no', null, `#${m.id}`),
        h('strong.m-who', { dataset: isTsukuroi() ? { seal: m.role === 'person' ? PERSON_SEAL : sealChar(speakerOf(m), who) } : {} }, who),
        m.role === 'agent' ? h('span.m-author', null, m.author) : m.via ? h('span.m-author', null, `via ${m.via}`) : null,
        m.addressed.length ? h('span', null, `→ ${m.addressed.map(p => p.includes('/') ? p : this.nameOf(p)).join('、')}`) : null,
        KIND_JA[m.kind] ? h(`span.m-kind.k-${m.kind}` as 'span', null, KIND_JA[m.kind]) : null,
        m.re.length ? h('span', null, '返信先 ', ...m.re.map(n => h('button.cite', { type: 'button', onclick: () => this.showMessage(n) }, `#${n}`))) : null,
        this.stepOf(m.id) ? h('button.cite.to-step', { type: 'button', onclick: () => this.showStep(this.stepOf(m.id)!), title: '進行のグラフでこの発言のステップを開く' }, '進行 ↑') : null,
        h('time', { datetime: m.at, title: m.at }, agoJa(m.at))),
      m.role === 'agent' ? h('div.m-short') : null,
      h('div.m-text', { id: `mt${m.id}` }, ...segments(m.text).map(x => x.kind === 'link' ? h('a', { href: x.href, target: '_blank', rel: 'noopener' }, x.text) : x.text)),
      messageAttachments(m.attachments?.filter((a): a is ChallengeAttachment => a.kind === 'challenge'), a => this.openChallenge(a.id, a.commit)),
      messageCites(m.attachments?.filter((a): a is BraindumpAttachment => a.kind === 'braindump'), this.o.home),
      messageFiles(m.attachments, (a, d) => this.o.api.attachmentUrl(a, d)),
      h('div.m-cards'),
      h('div.m-foot', null,
        h('span.m-asks', null, 'あなたへの質問です'),
        h('button.m-reply', { type: 'button', onclick: () => this.replyTo_(m.id) }, '返信する'),
        h('button.m-record', { type: 'button', title: 'この発言を出どころにして課題を記録します', onclick: () => this.recordFrom(m) }, '課題に記録'),
        m.runUrl ? h('a.m-run', { href: m.runUrl, target: '_blank', rel: 'noopener' }, `${m.run} ↗`) : null))
  }

  // ---- character dialogue (argue p5) ------------------------------------------------------

  private renderDialogue() {
    if (this.mode !== 'read') return
    clear(this.dlSwitch)
    this.dlSwitch.append(h('span.dl-label', null, '表示:'), ...(['ja', 'en', 'original'] as const).map(p =>
      h('button.dl-opt', { type: 'button', 'aria-pressed': String(this.dlPref === p), dataset: { pref: p }, onclick: () => this.setDialogue(p) }, DIALOGUE_LABEL[p])))
    const short = this.dlPref !== 'original'
    this.transcriptHead.textContent = short ? '会話（短い表示）' : '会話（原文）'
    const unavailable = short && this.dl && !this.dl.available
    this.dlNote.textContent = !short ? 'すべての発言を原文で表示しています。'
      : unavailable ? `短い表示は今は使えません（${this.dl!.problem ?? '理由不明'}）。原文で表示しています。`
        : 'エージェントの発言は、キャラクターによる短い言い換えです（解釈であり原文ではありません）。吹き出しを押すと原文に切り替わります。返信や引用は常に原文に対して行われます。'
    this.dlNote.classList.toggle('bad', !!unavailable)
    for (const li of this.transcript.querySelectorAll<HTMLElement>('li.msg.m-agent')) {
      const m = this.items().find(x => x.id === Number(li.dataset.id))
      if (m) this.drawShort(li, m)
    }
  }

  private drawShort(li: HTMLElement, m: Message) {
    const slot = li.querySelector<HTMLElement>('.m-short')
    const original = li.querySelector<HTMLElement>('.m-text')
    if (!slot || !original) return
    const item = this.dlPref === 'original' ? null : this.lines.get(m.id) ?? null
    const line = this.lineOf(m)
    const open = this.opened.has(m.id)
    const key = JSON.stringify([this.dlPref, item?.state, line?.text, open, item?.error])
    if (li.dataset.short === key) return
    li.dataset.short = key
    const hadFocus = slot.contains(document.activeElement)
    clear(slot)
    li.classList.toggle('short', !!line && !open)
    li.classList.toggle('short-open', !!line && open)
    original.hidden = !!line && !open
    if (line) {
      const c = this.character(m.participant ?? speakerOf(m))
      const face = c.face ? h('img.sh-face', { src: c.face, alt: '' }) : h('span.sh-face.plain', { 'aria-hidden': 'true' }, initials(c.name))
      const toggle = h('button.sh-bubble', { type: 'button', 'aria-expanded': String(open), 'aria-controls': `mt${m.id}`, title: open ? '短い表示に戻す' : '原文を表示する', onclick: () => this.toggleOriginal(m.id) },
        open ? h('span.sh-back', null, '短い表示に戻す') : h('span.sh-text', null, line.text!),
        h('span.sh-hint', { 'aria-hidden': 'true' }, open ? '▲ 原文を表示中' : '原文 ▸'))
      slot.append(face, toggle)
      if (hadFocus) toggle.focus({ preventScroll: true })
    } else if (item && (item.state === 'pending' || item.state === 'running')) {
      slot.append(h('p.sh-wait', null, '短い表示を準備中… いまは原文を表示しています'))
    } else if (item?.state === 'failed') {
      const retry = h('button.small-btn', { type: 'button', onclick: async () => {
        try { await this.o.api.retryDialogue(this.o.id, m.id, this.dlPref); this.lines.set(m.id, { ...item, state: 'pending' }); li.dataset.short = ''; this.drawShort(li, m); void this.loadDialogue(true) } catch (e) { this.error = (e as Error).message; this.renderStatus() }
      } }, '短い表示を再試行')
      slot.append(h('p.sh-wait.bad', null, '短い表示を作れませんでした。原文を表示しています。 ', retry))
      if (hadFocus) retry.focus({ preventScroll: true })
    }
  }

  private toggleOriginal(id: number) {
    if (this.opened.has(id)) this.opened.delete(id); else this.opened.add(id)
    const li = this.transcript.querySelector<HTMLElement>(`#m${id}`)
    const m = this.items().find(x => x.id === id)
    if (!li || !m) return
    const y0 = li.getBoundingClientRect().top
    this.drawShort(li, m)
    this.reader.scrollTop += li.getBoundingClientRect().top - y0
    li.querySelector<HTMLElement>('.sh-bubble')?.focus({ preventScroll: true })
  }

  // ---- workflow cards (argue p4 ex3) --------------------------------------------------------

  private renderCards(items: Message[]) {
    const key = JSON.stringify([this.recordsKey, items.length, this.wf.shown])
    if (key === this.cardsKey) return
    this.cardsKey = key
    const placed = placeRecords(this.wfRecords, items)
    for (const li of this.transcript.querySelectorAll<HTMLElement>('li.msg')) {
      const slot = li.querySelector<HTMLElement>('.m-cards')
      if (!slot) continue
      clear(slot)
      const here = placed.under.get(Number(li.dataset.id))
      if (!here) continue
      if (here.linked.length) slot.append(...this.cardGroup(here.linked))
      if (here.turn.length) slot.append(h('p.wf-turn-note', null, 'このターンの操作（どの発言についてかは記録されていません）'), ...this.cardGroup(here.turn))
    }
    for (const old of this.transcript.querySelectorAll('li.wf-op')) old.remove()
    for (const group of placed.alone) {
      const r0 = group[0]!
      const when = opTime(r0)
      const row = h('li.wf-op', { dataset: { at: when } },
        h('div.wf-op-head', null, h('span.wf-op-kind', null, '発言のない操作'), ' ',
          h('strong', null, r0.run ? this.nameOf(r0.run.split('/')[0]!) : r0.actor), ' ',
          h('span.muted', null, `${r0.run ?? ''}${r0.attempt ? ` · attempt ${r0.attempt}` : ''}${r0.invitation ? ` · 依頼 ${r0.invitation}` : ''}${r0.origin ? ` · ${r0.origin} のため` : ''}`), ' ',
          h('time', { datetime: when, title: when }, agoJa(when))),
        ...this.cardGroup(group))
      const next = [...this.transcript.querySelectorAll<HTMLElement>('li.msg')].find(li => (items.find(m => m.id === Number(li.dataset.id))?.at ?? '') > when)
      if (next) this.transcript.insertBefore(row, next); else this.transcript.append(row)
    }
  }
  private cardGroup(records: WorkflowRecord[]): HTMLElement[] {
    const subject = records.filter(r => !isProgression(r)), prog = records.filter(isProgression)
    const out = subject.map(r => this.card(r))
    if (prog.length) out.push(h('details.wf-prog', null, h('summary', null, `進行の更新 ${prog.length}件（${this.nameOf(prog[0]!.project)}の進め方の記録）`), h('div.wf-prog-cards', null, prog.map(r => this.card(r, true)))))
    return out
  }
  private card(r: WorkflowRecord, compact = false): HTMLElement {
    const summary = changeSummary(r)
    const selected = this.panel === 'workflow' && this.wf.shown === r.id
    return h(`button.wf-card.rel-${r.relation}${compact ? '.compact' : ''}${selected ? '.selected' : ''}${r.state === 'unconfirmed' ? '.unconfirmed' : ''}` as 'button', {
      type: 'button', dataset: { record: String(r.id) }, 'aria-current': selected ? 'true' : 'false',
      'aria-label': `${RELATION_JA[r.relation]}：${r.name || r.workflow}（${targetJa(r)}、${versionJa(r.after)}）${summary ? `。${summary}` : ''}。パネルで開く`,
      onclick: (e: Event) => this.openWorkflow(r, e.currentTarget as HTMLElement),
    },
      h('span.wf-card-head', null, h(`span.wf-rel.rel-${r.relation}` as 'span', null, RELATION_JA[r.relation]), h('strong.wf-name', null, r.name || r.workflow),
        h('span.wf-meta', null, `${r.project}/${r.workflow} · ${targetJa(r)} · ${versionJa(r.after)}${r.relation === 'created' ? '（公開・実行はされていません）' : ''}`)),
      summary ? h('span.wf-summary', null, summary) : r.note && !compact ? h('span.wf-summary', null, r.note.length > 140 ? `${r.note.slice(0, 140)}…` : r.note) : null,
      r.state === 'unconfirmed' ? h('span.wf-summary', null, '操作が最後まで記録されず、結果を確認できませんでした') : null,
      !r.available ? h('span.wf-summary.wf-missing', null, `この版は表示できません（${reasonJa(r.unavailable)}）`) : null,
      !compact && r.preview ? this.preview(r) : null,
      h('span.wf-open', { 'aria-hidden': 'true' }, selected ? h('strong.wf-showing', null, '表示中 ') : null, '開く ▸'))
  }
  private preview(r: WorkflowRecord): HTMLElement {
    const p = r.preview!
    const W = 240, H = 64
    const k = Math.min(W / p.width, H / p.height)
    const NS = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(NS, 'svg')
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('width', String(W)); svg.setAttribute('height', String(H)); svg.setAttribute('aria-hidden', 'true'); svg.classList.add('wf-mini')
    const pos = new Map(p.nodes.map(n => [n.id, n]))
    const bw = 240 * k, bh = 128 * k
    for (const [a, b] of p.edges) {
      const x = pos.get(a), y = pos.get(b)
      if (!x || !y) continue
      const l = document.createElementNS(NS, 'line')
      l.setAttribute('x1', String(x.x * k + bw)); l.setAttribute('y1', String(x.y * k + bh / 2)); l.setAttribute('x2', String(y.x * k)); l.setAttribute('y2', String(y.y * k + bh / 2))
      svg.append(l)
    }
    for (const n of p.nodes) {
      const rect = document.createElementNS(NS, 'rect')
      rect.setAttribute('x', String(n.x * k)); rect.setAttribute('y', String(n.y * k)); rect.setAttribute('width', String(Math.max(bw, 4))); rect.setAttribute('height', String(Math.max(bh, 3))); rect.setAttribute('rx', '2')
      rect.classList.add(`t-${n.type}`); if (n.mark) rect.classList.add(`mk-${n.mark}`)
      svg.append(rect)
    }
    return h('span.wf-preview', null, svg)
  }
  private openWorkflow(r: WorkflowRecord, from: HTMLElement | null) {
    this.opener = from
    const y0 = from && this.reader.contains(from) ? from.getBoundingClientRect().top : null
    this.panel = 'workflow'
    this.wf.open(r)
    this.cardsKey = ''
    this.render()
    if (y0 !== null) {
      const again = this.transcript.querySelector<HTMLElement>(`.wf-card[data-record="${r.id}"]`)
      if (again) this.reader.scrollTop += again.getBoundingClientRect().top - y0
    }
    this.wf.el.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
  }
  private closePanel() {
    const back = this.panel === 'workflow' ? this.opener : null
    this.panel = 'none'
    this.cardsKey = ''
    this.render()
    const id = back?.dataset.record
    const again = id ? this.transcript.querySelector<HTMLElement>(`.wf-card[data-record="${id}"]`) : null
    ;(again ?? back)?.focus({ preventScroll: false })
  }

  // Replying names a message. Answering a question of a run still open goes
  // to that run; any other reply is to whom it is addressed (or the default).
  private replyTo_(id: number) {
    this.replying = id
    this.lead = false
    this.render()
    this.input.focus()
  }

  private showMessage(id: number) {
    if (this.mode === 'play') { this.jumpTo(id); return }
    const el = this.transcript.querySelector<HTMLElement>(`#m${id}`)
    if (!el) return
    const m = this.items().find(x => x.id === id)
    if (m && this.lineOf(m) && !this.opened.has(id)) { this.opened.add(id); this.drawShort(el, m) }
    el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash')
    el.focus({ preventScroll: true })
  }
  private toNewest() { const last = this.items().at(-1); if (last) this.showMessage(last.id) }
  private toUnread() { const first = this.items().find(m => m.id > this.openedSeen); if (first) this.showMessage(first.id) }

  // ---- the player (再生表示) -----------------------------------------------------------------

  // Everyone at the table (several projects): the members WFE lists (for a
  // room not created yet, the ones chosen), the speaker raised.
  private renderSeats(items: Message[]) {
    clear(this.seats)
    const cur = this.cursor && this.cursor.index >= 0 ? items[this.cursor.index] : null
    const speaking = cur ? speakerOf(cur) : null
    const fac = this.facilitator()
    const members = this.view ? projectMembers(this.view)
      : this.exists === false ? [...(this.facilitate && fac ? [fac] : []), ...this.chosen] : []
    const open = openRequests(this.view)
    for (const p of members) {
      const c = this.character(p)
      const busy = open.find(l => l.invitation.participant === p)
      const leads = this.view?.conversation.facilitation?.workspace === p
      this.seats.append(h(`div.seat${p === speaking ? '.speaking' : ''}` as 'div', { style: `--accent:${c.accent}`, title: `${c.name} (${p})${leads ? ' — 進行役' : ''}` },
        c.face ? h('img.seat-face', { src: c.face, alt: '' }) : h('div.seat-face.plain', null, initials(c.name)),
        h('span.seat-name', null, c.name, leads ? h('span.seat-role', null, ' 進行') : null),
        busy ? h(`span.seat-state.${busy.phase}` as 'span', null, busy.phase === 'working' ? 'thinking…' : 'waiting for a slot') : null))
    }
  }

  private renderLine(items: Message[]) {
    clear(this.plate); clear(this.chips); clear(this.pager)
    const cur = this.cursor!
    const m = cur.index >= 0 ? items[cur.index]! : null
    const partner = this.partner()
    if (!m) {
      this.stopTyping()
      clear(this.text)
      const pc = partner ? this.character(partner) : null
      this.plate.append(h('span.name', null, pc?.name ?? 'Meeting room'))
      this.text.append(h('p.narration', null,
        this.exists === null && !this.error ? '会話を開いています…'
          : this.exists === false && pc ? `${pc.name}がいます。${pc.role} 下の欄から話しかけてください。返答、質問、頼んだ作業の結果はここに届きます。`
            : this.exists === false ? '新しい会話です。参加するプロジェクトを選んで、あなたの願いを書いてください（タイトルは自動で付きます）。'
              : 'まだ誰も発言していません。'))
      return
    }
    local.setSeen(this.o.id, cur.seen)
    const who = speakerOf(m)
    const c = m.role === 'person' ? null : this.character(who)
    this.box.style.setProperty('--accent', c?.accent ?? personAccent())
    this.box.classList.toggle('synthesis', m.kind === 'synthesis')
    this.box.classList.toggle('announce', m.kind === 'announce')
    this.plate.append(...[
      h('span.name', null, m.role === 'person' ? this.nameOf(m.author) : c!.name),
      m.role === 'agent' ? h('span.author', { title: 'The agent that wrote this line' }, m.author) : m.via ? h('span.author', null, `via ${m.via}`) : null,
      m.addressed.length && this.shape() === 'shared' ? h('span.re', null, `to ${m.addressed.map(p => p.includes('/') ? p : this.nameOf(p)).join(', ')}`) : null,
      KIND_WORDS[m.kind] ? h(`span.kind.k-${m.kind}` as 'span', null, m.kind === 'synthesis' ? 'synthesis — an interpretation' : KIND_WORDS[m.kind]) : null,
      m.re.length ? h('span.re', null, `re ${m.re.map(n => `#${n}`).join(' ')}`) : null,
      h('span.at', { title: m.at }, `#${m.id} · ${ago(m.at)}`)].filter((x): x is HTMLSpanElement => !!x))
    if (!this.typing || this.typing.id !== m.id) this.play(m, m.id > this.openedSeen && m.role === 'agent')
    else if (this.typing.text !== this.shownText(m)) this.play(m, false)
    const run = m.run ? this.view?.runs.find(r => r.key === m.run) : null
    if (m.runUrl) this.chips.append(h('a.chip', { href: m.runUrl, target: '_blank', rel: 'noopener', title: m.run ?? '' }, `run ${m.run!.split('/').slice(1).join('/')}${run?.status ? ` · ${run.status.label}` : ''} ↗`))
    for (const p of run?.presentations ?? []) this.chips.append(h('a.chip.review', { href: p.url, target: '_blank', rel: 'noopener' }, `review: ${p.title} ↗`))
    for (const r of m.role === 'person' ? reached(this.view, m) : []) this.chips.append(h(`span.chip.inv-${r.state}` as 'span', null, `→ ${this.nameOf(r.participant)}: ${r.state}`))
    for (const a of (m.attachments ?? []).filter((x): x is ChallengeAttachment => x.kind === 'challenge')) this.chips.append(h('button.chip.attach-sent', { type: 'button', dataset: { id: a.id, commit: a.commit }, onclick: () => this.openChallenge(a.id, a.commit) }, `課題 ${a.id}「${a.title}」${a.latest && a.latest.commit !== a.commit ? '・最新版あり' : ''}`))
    for (const a of (m.attachments ?? []).filter((x): x is BraindumpAttachment => x.kind === 'braindump')) this.chips.append(h('a.chip.attach-sent.cite-sent', { href: `${this.o.home}#/catalog`, target: '_blank', rel: 'noopener', dataset: { id: a.id, commit: a.commit } }, `${citeLabel(a)}${citeNote(a)}`))
    if (this.lineOf(m)) this.chips.append(h('button.chip.dl-chip', { type: 'button', 'aria-pressed': String(this.opened.has(m.id)), onclick: () => { if (this.opened.has(m.id)) this.opened.delete(m.id); else this.opened.add(m.id); this.renderLine(this.items()) } },
      this.opened.has(m.id) ? '短い表示に戻す' : '原文を表示'))
    this.chips.append(h('button.chip.record', { type: 'button', title: 'この発言を出どころにして課題を記録します', onclick: () => this.recordFrom(m) }, '課題に記録'))
    this.chips.append(h('button.chip.answer', { type: 'button', onclick: () => this.replyTo_(m.id) }, m.kind === 'question' && this.view?.asking.includes(m.id) ? `answer this (#${m.id})` : `reply to #${m.id}`))
    const unseen = unseenAfter(cur, items)
    this.pager.append(
      h('button.nav', { type: 'button', disabled: cur.index <= 0, onclick: () => this.move(-1), 'aria-label': 'Previous line' }, '◀'),
      h('span.count', null, `${cur.index + 1} / ${items.length}`),
      h('button.nav', { type: 'button', disabled: cur.index >= items.length - 1, onclick: () => this.move(1), 'aria-label': 'Next line' }, unseen ? `▶ ${unseen} new` : '▶'))
  }

  private shownText(m: Message): string {
    const line = this.lineOf(m)
    return line && !this.opened.has(m.id) ? line.text! : m.text
  }

  private play(m: Message, animate: boolean) {
    this.stopTyping()
    const text = this.shownText(m)
    this.text.classList.toggle('short-line', text !== m.text)
    const cps = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : local.charsPerSecond(local.prefs().speed)
    if (!animate || cps === 0) { this.drawText(text); this.typing = { id: m.id, raf: 0, text }; return }
    const start = performance.now()
    const tick = () => {
      const r = reveal(text, performance.now() - start, cps)
      this.drawText(r.shown, !r.done)
      if (!r.done) this.typing = { id: m.id, raf: requestAnimationFrame(tick), text }
    }
    this.typing = { id: m.id, raf: requestAnimationFrame(tick), text }
  }

  private finishTyping() {
    const m = this.cursor && this.items()[this.cursor.index]
    if (!m || !this.typing || this.typing.id !== m.id) return
    cancelAnimationFrame(this.typing.raf)
    this.drawText(this.typing.text ?? m.text)
  }

  private stopTyping() { if (this.typing) cancelAnimationFrame(this.typing.raf); this.typing = null }

  private drawText(text: string, partial = false) {
    clear(this.text)
    for (const s of segments(text)) this.text.append(s.kind === 'link' ? h('a', { href: s.href, target: '_blank', rel: 'noopener' }, s.text) : s.text)
    this.text.classList.toggle('typing', partial)
  }

  private move(by: number) {
    if (!this.cursor) return
    this.cursor = step(this.cursor, this.items(), by)
    if (this.shape() === 'shared') this.renderSeats(this.items())
    this.renderLine(this.items())
    this.text.scrollTop = 0
  }

  private jumpTo(id: number) {
    const items = this.items()
    const i = items.findIndex(m => m.id === id)
    if (i < 0 || !this.cursor) return
    this.cursor = step({ ...this.cursor, index: i }, items, 0)
    if (this.shape() === 'shared') this.renderSeats(items)
    this.renderLine(items)
  }

  private onKeys = (e: KeyboardEvent) => {
    const a = document.activeElement
    if (e.key === 'Escape' && this.panel !== 'none' && !e.isComposing && a !== this.input) { e.preventDefault(); this.closePanel(); return }
    if (this.mode !== 'play' || a === this.input || a instanceof HTMLInputElement || a instanceof HTMLSelectElement || e.altKey || e.metaKey || e.ctrlKey) return
    if (e.key === 'ArrowLeft') this.move(-1)
    else if (e.key === 'ArrowRight') this.move(1)
    else if (e.key === 'Enter' || e.key === ' ') { if (a === this.text || a === document.body) { e.preventDefault(); this.finishTyping() } }
  }

  // Where things stand, in a line each: work under way, requests that could
  // not be delivered (retry at the same recipient), what ponderer asks, the
  // questions for the person, continuations held, a closed room, the archive.
  private renderStatus() {
    clear(this.status)
    clear(this.humanReviews)
    const v = this.view
    const say = (cls: string, ...parts: (Node | string | null)[]) => this.status.append(h(`span.st.${cls}` as 'span', null, ...parts))
    if (this.note) say(`${this.note.tone}.room-note`, this.note.text, this.note.retry ? h('button.small-btn.retry', { type: 'button', onclick: this.note.retry }, '再試行') : null)
    if (this.error) say('bad', `WFE が応答しません（${this.error}）。再試行します。表示は前回読んだ内容です。`)
    const partner = this.o.partner && !v ? this.o.participants.find(p => p.participant === this.o.partner) : null
    if (partner && partner.state !== 'available') say('bad', `${this.nameOf(partner.participant)}は今は応答できません：${partner.problem ?? '理由不明'}。ほかの誰かが代わりに受け取ることはありません。`)
    if (!v) return
    for (const l of invitationLines(v)) {
      const name = this.nameOf(l.invitation.participant)
      const link = l.invitation.runUrl ? h('a', { href: l.invitation.runUrl, target: '_blank', rel: 'noopener' }, ' run ↗') : null
      if (l.phase === 'working') say('busy', h('span.dots', null, ''), `${name}が対応中（依頼 ${l.invitation.id}）`, l.run?.status ? ` · ${l.run.status.text}` : '', link)
      else if (l.phase === 'waiting') say('busy', `${name}は順番待ち（依頼 ${l.invitation.id}）`, link)
      else if (l.phase === 'failed' && v.conversation.state === 'open') say('bad', `${name}に届けられませんでした（依頼 ${l.invitation.id}）：${l.invitation.error ?? '理由不明'}。ほかの誰にも送られていません。 `,
        h('button.small-btn.retry', { type: 'button', onclick: () => void this.act(() => this.o.api.retryRequest(this.o.id, l.invitation.id)) }, '再試行'))
    }
    for (const p of pendingActivities(v)) {
      if (p.activity.kind !== 'ask') continue
      const who = p.activity.awaits ? `${p.activity.awaits} の結果` : p.asked.map(x => this.nameOf(x.participant)).join('、')
      if (!who) continue // an ask with nobody asked (the conductor's own question is shown as such below)
      say('busy', `${this.nameOf(p.activity.run.split('/')[0]!)}が${who}に尋ねています`, p.asked.length > 1 ? `（${p.answered}/${p.asked.length} 回答）` : '', ' · ', h('button.linklike', { type: 'button', onclick: () => this.openPanel('progress') }, '進行'))
    }
    const rounds = v.reviews ?? []
    if (rounds.length) {
      const pending = new Set(['awaiting', 'start-failed', 'reviewing', 'starting', 'approved'])
      const labels: Record<string, string> = { awaiting: 'レビュー待ち', starting: '起動中', reviewing: 'レビュー中', 'start-failed': '起動失敗・再試行できます', approved: '承認済み・後片付け中', complete: '承認済み・完了', 'changes-requested': '修正依頼済み', cancelled: 'キャンセル済み' }
      const list = h('ul.human-review-list')
      this.humanReviews.append(h('h2', null, `Human review · ${rounds.length}件`), list)
      for (const r of [...rounds].sort((a, b) => Number(pending.has(b.state)) - Number(pending.has(a.state)) || b.prepared.at.localeCompare(a.prepared.at))) {
        const actionable = ['awaiting', 'start-failed', 'reviewing'].includes(r.state)
        const action = actionable ? h('button.small-btn.review-start', { type: 'button', onclick: () => {
          if (r.page) window.open(r.page, '_blank', 'noopener')
          void this.act(() => this.o.api.startReview(r, v.person ?? 'person'))
        } }, r.state === 'reviewing' ? 'レビューを続ける' : r.state === 'start-failed' ? 'もう一度開始' : 'レビューを開始')
          : r.page ? h('a.small-btn', { href: r.page, target: '_blank', rel: 'noopener' }, r.state === 'starting' ? '起動状況を見る' : '結果を見る ↗') : null
        list.append(h('li.human-review-card', { dataset: { review: `${r.runKey}/${r.id}` } },
          h('div.human-review-info', null,
            h('strong', null, r.subjects.map(x => x.title).join('、') || r.summary),
            h('span.human-review-state', null, labels[r.state] ?? r.text),
            h('small', null, `${r.runKey} · ${r.id}${r.decision ? ` · ${r.decision.by}${r.decision.synthetic ? '（動作確認）' : ''}` : ''}`)), action))
      }
    }
    // p18: ponderer at rest says so (it holds nothing and waits for words);
    // a cancelled conductor is replaced only by the person's explicit act.
    const pc = v.progression?.conductor
    if (pc && v.conversation.facilitation && v.conversation.state === 'open') {
      if (pc.status?.state === 'listening') say('quiet', `${this.nameOf(pc.run.split('/')[0]!)}は待機中です。次の発言で同じ進行が続きます。`)
      if (pc.status?.state === 'cancelled') say('bad', `進行役の run（${pc.run}）は取り消されています。自動では交代しません。 `,
        h('button.small-btn.replace', { type: 'button', onclick: () => { const why = prompt('新しい進行役に交代する理由（記録に残ります）'); if (why?.trim()) void this.act(() => this.o.api.replaceConductor(this.o.id, why.trim())) } }, '新しい進行役に交代'))
    }
    for (const q of asking(v)) say('ask', `${this.nameOf(speakerOf(q))}があなたに質問しています（#${q.id}）。返信すると、質問したrunに答えとして届きます。`)
    for (const c of v.status.continuations ?? []) say('owed', `保留中：${c.awaitedBy ? this.nameOf(c.awaitedBy.split('/')[0]!) : '進行役'}が待っていた結果が届いています（${c.why}）。 `,
      v.conversation.state === 'open' ? h('button.small-btn.resume', { type: 'button', onclick: () => void this.act(() => this.o.api.resume(this.o.id)) }, '再開') : '再開するには会話を開き直してください。')
    if (v.conversation.state === 'closed') say('quiet', 'この会話は終了しています。発言すると再開します。終了しても作業は止まっていません。')
    const a = archiveWords(v)
    if (a.tone === 'bad') say('bad', a.text)
  }

  // A room not created yet with several projects: who joins, whether
  // ponderer leads from the start, and whether it is a check. Rebuilt only
  // when what it shows changes (the poll must not take focus). It has no
  // title: the first words name the room (challenge p4).
  private renderSetup() {
    const projects = this.o.participants.filter(p => p.kind === 'project')
    const key = JSON.stringify([this.exists, this.o.partner, projects.map(p => [p.participant, p.state, p.agent, p.problem]), [...this.chosen], this.facilitate, this.asCheck])
    if (key === this.setupKey) return
    this.setupKey = key
    clear(this.setup)
    if (this.exists !== false || this.o.partner) return
    const fac = this.facilitator()
    this.setup.append(h('div.choose', { role: 'group', 'aria-label': '参加するプロジェクト' }, h('span.choose-label', null, '参加:'),
      ...projects.filter(p => p.participant !== fac || p.converse || p.discuss).map(p => {
        const c = this.character(p.participant)
        const ok = p.state === 'available'
        return h('label.pick', { title: ok ? p.agent ?? '' : `Unavailable: ${p.problem ?? ''}` },
          h('input', { type: 'checkbox', checked: this.chosen.has(p.participant), disabled: !ok, onchange: (e: Event) => { if ((e.target as HTMLInputElement).checked) this.chosen.add(p.participant); else this.chosen.delete(p.participant); this.render() } }),
          ` ${c.name}${ok ? '' : '（利用不可）'}`)
      })),
      ...(fac ? [h('label.pick.lead-pick', { title: 'ponderer が最初の発言を依頼文として読み、参加者に声をかけて進めます' },
        h('input', { type: 'checkbox', checked: this.facilitate, onchange: (e: Event) => { this.facilitate = (e.target as HTMLInputElement).checked; this.render() } }), ` ${this.nameOf(fac)}に進行を頼む`)] : []),
      h('label.pick.as-check', { title: 'システムの確認やフィクスチャのための会話は、一覧の「動作確認」に分けて表示されます' },
        h('input', { type: 'checkbox', checked: this.asCheck, onchange: (e: Event) => { this.asCheck = (e.target as HTMLInputElement).checked } }), ' 動作確認として作成'))
  }

  // Whom the words reach, shown before sending; the members can be chosen
  // (nobody chosen: the route WFE takes, said in words).
  private renderAddressees() {
    clear(this.addressees)
    const r = this.whom()
    const creating = this.exists === false && !this.o.partner
    const choices = creating ? [...this.chosen].map(p => ({ participant: p, kind: 'project' as const })) : addressable(this.view, this.o.participants.filter(p => p.kind === 'project'))
    const fac = this.view?.conversation.facilitation?.workspace
    this.addressees.append(h(`span.to-route.r-${r.kind}` as 'span', null, r.kind === 'none' ? '宛先を選んでください' : `→ ${this.recipientWords(r)}`),
      ...(this.lead ? [h('button.x', { type: 'button', onclick: () => { this.lead = false; this.render() }, 'aria-label': '進行の依頼をやめる' }, '✕')] : []))
    if (this.lead || (creating && this.facilitate) || choices.length < 2 && !fac && r.kind !== 'none') return
    this.addressees.append(h('span.to-label', null, '宛先:'),
      h('button.to', { type: 'button', 'aria-pressed': String(!this.to.size), onclick: () => { this.to.clear(); this.render() } }, fac ? '進行役に任せる' : this.view?.conversation.defaultTo ? `既定（${this.nameOf(this.view.conversation.defaultTo)}）` : '既定'),
      ...choices.map(m => h('button.to', {
        type: 'button', 'aria-pressed': String(this.to.has(m.participant)),
        onclick: () => { if (this.to.has(m.participant)) this.to.delete(m.participant); else this.to.add(m.participant); this.render() },
      }, this.character(m.participant).name, m.participant === fac ? h('span.to-kind', null, '（進行役）') : null)))
  }

  private renderReplyTo() {
    clear(this.replyTo)
    if (!this.replying) return
    this.replyTo.append(h('span', null, `#${this.replying} への返信`), h('button.x', { type: 'button', onclick: () => { this.replying = null; this.render() }, 'aria-label': '返信先を外す' }, '✕'))
  }

  private renderOutbox() {
    clear(this.outboxEl)
    for (const o of local.outbox(this.o.id)) {
      const whom = o.lead ? 'ponderer に進行の依頼: ' : o.to?.length ? `to ${o.to.map(p => this.nameOf(p)).join(', ')}: ` : ''
      this.outboxEl.append(h(`div.out.${o.state}` as 'div', null,
        h('span.out-text', null, `${whom}${o.text.length > 140 ? `${o.text.slice(0, 140)}…` : o.text}`, o.files?.length ? h('span.out-files', null, ` 📎${o.files.map(f => f.name).join('、')}`) : null),
        o.state === 'sending' ? h('span.out-state', null, '送信中…')
          : h('span.out-state', null, `送れていません：${o.error ?? '理由不明'}`,
            o.refused ? null : h('button', { type: 'button', onclick: () => void this.deliver(o) }, '再試行'),
            h('button', { type: 'button', onclick: () => { local.dropOutgoing(o.token); if (!this.input.value.trim()) { this.input.value = o.text; local.setDraft(this.o.id, o.text) } this.restoreAttached(o); void this.restoreFiles(o); if (o.to) this.to = new Set(o.to); if (o.re) this.replying = o.re[0] ?? null; this.render(); this.input.focus() } }, '編集'))))
    }
  }

  // ---- challenges (challenge p1) ------------------------------------------------------------

  private restoreAttached(o: local.Outgoing) {
    if (o.cites?.length) {
      const cited = local.cited(this.o.id)
      for (const id of o.cites) if (!cited.some(a => a.id === id)) cited.push({ id, title: id })
      local.setCited(this.o.id, cited)
      this.renderTray()
    }
    if (!o.challenges?.length) return
    const have = local.attached(this.o.id)
    for (const c of o.challenges) { const [id, commit] = c.split('@'); if (id && commit && !have.some(a => a.id === id)) have.push({ id, commit, title: id }) }
    local.setAttached(this.o.id, have)
    this.renderTray()
  }
  // ---- message files (workflow_editor p19) ----------------------------------------------------

  private limits() { return this.view?.attachmentFiles ?? this.o.files ?? null }
  private noFilesWhy(): string { const l = this.limits(); return l ? `いまファイルは送れません：${l.problem ?? '保存先が使えません'}` : 'この WFE はまだメッセージへのファイル添付に対応していません' }
  private addFiles(files: File[]) {
    const l = this.limits()
    if (!canAttach(l)) { this.fileNote.textContent = this.noFilesWhy(); return }
    const named = files.map(f => new File([f], nameFor(f, l.nameLength), { type: f.type, lastModified: f.lastModified }))
    const r = admit(this.pending, named, l)
    this.pending = r.files
    this.fileNote.textContent = r.refused.join(' ／ ')
    void keepFiles(`pending.${this.o.id}`, this.pending)
    this.renderPending()
    this.input.focus()
  }
  private async restoreFiles(o: local.Outgoing) {
    if (!o.files?.length) return
    const held = await filesFor(o.token)
    await dropFiles(o.token)
    if (!held.length) { this.fileNote.textContent = '前回のファイルの中身が残っていません。もう一度選んでください'; return }
    this.pending = [...this.pending, ...held]
    void keepFiles(`pending.${this.o.id}`, this.pending)
    this.renderPending()
  }
  private renderPending() {
    clear(this.pendingEl)
    const t = pendingTray(this.pending, i => { this.pending = this.pending.filter((_, j) => j !== i); void keepFiles(`pending.${this.o.id}`, this.pending); this.fileNote.textContent = ''; this.renderPending() })
    if (t) this.pendingEl.append(t)
    const ok = canAttach(this.limits()) && !this.lead
    this.attachBtn.hidden = !canAttach(this.limits())
    this.attachBtn.disabled = !ok
  }
  private renderTray() {
    clear(this.trayEl)
    const t = attachmentTray(local.attached(this.o.id), {
      remove: id => { local.setAttached(this.o.id, local.attached(this.o.id).filter(a => a.id !== id)); this.renderTray(); this.renderTabs(); if (this.panel === 'challenges') this.challenges.refresh() },
      open: a => this.openChallenge(a.id, a.commit),
    })
    if (t) this.trayEl.append(t)
    const c = citeTray(local.cited(this.o.id), { remove: id => { local.setCited(this.o.id, local.cited(this.o.id).filter(a => a.id !== id)); this.renderTray(); this.renderTabs(); if (this.panel === 'braindumps') this.cites.refresh() } })
    if (c) this.trayEl.append(c)
  }
  private openChallenge(id: string, at?: string) {
    this.challenges.showDetail(id, at)
    this.openPanel('challenges')
  }
  private recordFrom(m: Message) {
    const who = m.role === 'person' ? this.nameOf(m.author) : `${this.character(speakerOf(m)).name} (${m.author})`
    const projects = m.role === 'agent' && m.participant && this.o.participants.some(p => p.participant === m.participant && p.kind === 'project') ? [m.participant] : this.partner() ? [this.partner()!] : []
    this.challenges.showNew({ conversation: this.o.id, message: m.id, author: who, at: m.at, text: m.text, projects })
    this.openPanel('challenges')
  }

  private autosize() {
    this.input.style.height = 'auto'
    this.input.style.height = `${Math.min(this.input.scrollHeight, Math.round(window.innerHeight * 0.3))}px`
  }

  // ---- panels ---------------------------------------------------------------------------

  private openPanel(p: Panel) { this.panel = p; if (p === 'talks') void this.loadTalks(); this.renderTabs(); this.renderPanel() }

  private renderTabs() {
    clear(this.tabs)
    const v = this.view
    const tab = (id: Panel, label: string, badge = '') => h('button.tab', { type: 'button', dataset: { panel: id }, 'aria-pressed': String(this.panel === id), onclick: () => { if (this.panel === id) this.panel = 'none'; else this.openPanel(id); this.renderTabs(); this.renderPanel() } }, label, badge ? h('span.badge', null, badge) : null)
    const open = openRequests(v).length
    const waiting = pendingActivities(v).length
    const wfs = this.wfRecords.filter(r => !isProgression(r)).length
    const attached = local.attached(this.o.id).length
    const cited = local.cited(this.o.id).length
    // p18: a conductor at rest is not work; p17: nor is work handed to the person's review.
    const active = work(v).filter(underWay).length
    const led = !!v?.conversation.facilitation || !!v?.activities?.length
    this.tabs.append(...[
      led ? tab('progress', '進行', waiting ? String(waiting) : '') : null,
      tab('requests', '依頼', open ? String(open) : ''),
      tab('work', '作業', active ? String(active) : ''),
      tab('members', 'メンバー'),
      this.partner() ? tab('talks', '会話') : null,
      tab('records', '記録'), tab('details', '詳細'), tab('challenges', '課題', attached ? `📎${attached}` : ''), tab('braindumps', 'ブレインダンプ', cited ? `📎${cited}` : ''),
      ...(this.wfRecords.length ? [tab('workflow', 'ワークフロー', wfs ? String(wfs) : '')] : [])].filter((x): x is HTMLButtonElement => !!x))
  }

  private renderPanel() {
    // The challenge panel holds the person's search and drafts: it stays on
    // the page while shown, never redrawn by the poll.
    if (this.panel === 'challenges' && this.challenges.el.parentNode === this.aside) return
    if (this.panel === 'braindumps' && this.cites.el.parentNode === this.aside) return
    // The details panel holds the person's unsaved input: polling redraws it
    // only when what it shows changed.
    const key = this.panel === 'details' ? JSON.stringify([this.view?.conversation, this.view?.meta.length, this.view?.overviews.length, this.metaSaid]) : ''
    if (key && key === this.detailsKey && this.aside.childElementCount) return
    this.detailsKey = key
    clear(this.aside)
    this.el.classList.toggle('with-panel', this.panel !== 'none')
    this.el.classList.toggle('wf-wide', this.panel === 'workflow')
    if (this.panel === 'none') return
    this.aside.append(h('button.close', { type: 'button', 'aria-label': 'パネルを閉じる', onclick: () => this.closePanel() }, '✕'))
    if (this.panel === 'workflow') { this.aside.append(this.wfRecords.length && this.wf.shown === null ? this.workflowIndex() : this.wf.el); return }
    if (this.panel === 'challenges') { this.aside.append(this.challenges.el); this.challenges.refresh(); return }
    if (this.panel === 'braindumps') { this.aside.append(this.cites.el); this.cites.refresh(); return }
    const p = this.panel
    this.aside.append(p === 'progress' ? this.progress() : p === 'requests' ? this.requestList() : p === 'work' ? this.workList() : p === 'members' ? this.memberList() : p === 'talks' ? this.talkList() : p === 'records' ? this.records() : this.details())
  }

  // ponderer's progress (argue p4): its run, what it asks whom now, its
  // decisions with what they rest on, every activity, and what is still owed.
  private progress(): HTMLElement {
    const v = this.view
    const c = conductorOf(v)
    const jump = (id: number | null) => id ? h('button.jump', { type: 'button', onclick: () => this.showMessage(id) }, `#${id}`) : null
    const req = v?.conversation.requester
    const pend = pendingActivities(v)
    const acts = v?.activities ?? []
    const f = v?.conversation.facilitation
    return h('section', null, h('h2', null, '進行'),
      this.progressionTree('panel'),
      h('p.small', null, f ? `${this.nameOf(f.workspace)}が進行中（${f.by === v?.person ? 'あなた' : f.by}の依頼・${agoJa(f.at)}・#${f.horizon}までを前提に）` : '今は誰も進行していません。'),
      h('p.small', null, c ? h('span', null, '進行の run: ', h('strong', null, this.nameOf(c.run.split('/')[0]!)), ` (${c.run})`, c.linked?.status ? ` · ${c.linked.status.text}` : '', ' ', c.linked?.url ? h('a', { href: c.linked.url, target: '_blank', rel: 'noopener' }, 'run and graph ↗') : null)
        : '進行の run はまだありません。'),
      req ? h('p.small', null, `依頼者: ${req.kind === 'person' ? (req.id === v?.person ? 'あなた' : req.id) : `${req.agent ?? req.run} (${req.run})`}`) : null,
      h('h3', null, 'Now'),
      pend.length ? h('ul.work', null, pend.map(p => h('li.inv', null,
        h('div.w-title', null, `${p.activity.kind} · ${p.activity.node}`),
        h('div.w-status', null, activityWords(p.activity, x => this.nameOf(x), v)),
        p.asked.length ? h('div.small', null, ...p.asked.flatMap(x => [`${this.nameOf(x.participant)}: ${x.state}`, x.answer ? jump(x.answer) : null, ' '])) : null,
        p.activity.text && p.activity.kind !== 'ponder' ? h('div.h-text', null, p.activity.text.length > 300 ? `${p.activity.text.slice(0, 300)}…` : p.activity.text) : null))) : h('p.empty', null, c ? 'Nothing is waiting: the conductor is deciding, or the conversation is at rest.' : 'Nothing yet.'),
      h('h3', null, 'Decisions'),
      decisions(v).length ? h('ol.history', null, decisions(v).map(a => h('li', null,
        h('div.h-head', null, `${a.node} · ${ago(a.created)}`, a.decision?.revision ? ` · revision ${a.decision.revision}` : '', a.sources.length ? ' · rests on ' : '', ...a.sources.map(n => jump(n))),
        h('div.h-text', null, a.text),
        a.decision?.next.length ? h('div.h-note', null, `next: ${a.decision.next.map(x => `${x.activity} ${x.node}`).join(' → ')}`) : null))) : h('p.empty', null, 'No decision recorded yet.'),
      h('h3', null, 'Activities'),
      acts.length ? h('ol.small', null, acts.map(a => h('li', null, `${a.kind} ${a.node}: ${activityWords(a, x => this.nameOf(x), v)} `, jump(a.message), a.state !== 'waiting' && a.outcome && a.kind === 'ask' ? h('span.muted', null, ` — ${a.outcome.split('\n').length - 1 || 1} outcome(s)`) : null))) : h('p.empty', null, 'None yet.'),
      h('h3', null, 'Still owed'),
      v?.obligations?.length ? h('ul.talks', null, v.obligations.map(o => h('li', null, h('span.t-title', null, `${o.ref}: ${o.owes}`), h('span.t-meta', null, `owner ${o.owner} · later to ${o.receiver} · since ${ago(o.since)}`)))) : h('p.empty', null, 'Nothing is owed.'))
  }

  private workflowIndex(): HTMLElement {
    return h('section', null, h('h2', null, 'ワークフロー'),
      h('p.small', null, 'この会話で参照・作成・編集・実行されたワークフローです。カードを選ぶと、そのターン時点の版を表示します。'),
      h('div.wf-index', null, ...this.cardGroup(this.wfRecords)))
  }

  // What was asked of whom (a response request each) and what came of it.
  private requestList(): HTMLElement {
    const rows = invitationLines(this.view)
    const line = (l: RequestLine) => {
      const i = l.invitation
      return h(`li.inv.phase-${l.phase}` as 'li', null,
        h('div.w-title', null, `${i.id} → ${this.nameOf(i.participant)}`, h('span.w-key', null, `${i.role ? `${ROLE_JA[i.role] ?? i.role} · ` : ''}${i.target}`)),
        h('div.w-status', null, `${l.phase === 'idle' ? '受け取り済み・進行役は待機中' : l.phase}${i.late ? ' (late)' : ''}`, l.run?.status ? ` · ${l.run.status.text}` : '', i.error ? ` — ${i.error}` : '', i.held ? ` — 続きは保留中（${i.held}）` : ''),
        h('div.small', null, `by ${i.by === this.view?.person ? 'あなた' : i.byRun ? `${this.nameOf(i.byRun.split('/')[0]!)} (${i.byRun})` : i.by}${i.awaitedBy ? ', awaited' : ''} · about ${i.source.map(n => `#${n}`).join(' ')} · horizon #${i.horizon}`),
        h('div.h-text', null, i.question.length > 300 ? `${i.question.slice(0, 300)}…` : i.question),
        h('div.w-links', null, i.runUrl ? h('a', { href: i.runUrl, target: '_blank', rel: 'noopener' }, 'run view ↗') : null,
          l.answer ? h('button.jump', { type: 'button', onclick: () => this.showMessage(l.answer!.id) }, `answered by #${l.answer.id}`) : null,
          l.phase === 'failed' ? h('button.small-btn', { type: 'button', onclick: () => void this.act(() => this.o.api.retryRequest(this.o.id, i.id)) }, '再試行') : null))
    }
    return h('section', null, h('h2', null, '依頼'),
      h('p.small', null, '依頼は、あなたの発言や進行役の問いかけを相手に届け、作業を始めたり続けたりするものです。それぞれ何が起きたかを示します。'),
      rows.length ? h('ul.work', null, [...rows].reverse().map(line)) : h('p.empty', null, 'まだありません。'))
  }

  // The runs of the conversation and where their results open.
  private workList(): HTMLElement {
    const runs = work(this.view)
    const rv = reviews(this.view)
    const p = this.partner()
    return h('section', null, h('h2', null, '作業'),
      runs.length ? h('ul.work', null, runs.map(r => h('li', null,
        h('div.w-title', null, r.title ?? `${r.workspace} ${r.workflow}`, h('span.w-key', null, r.key)),
        h('div.w-status', { class: r.status?.tone ? `tone-${r.status.tone}` : '' }, r.status?.text ?? r.situation, r.problem ? ` (${r.problem})` : '', ` · ${r.relation}`),
        h('div.w-links', null, r.url ? h('a', { href: r.url, target: '_blank', rel: 'noopener' }, 'run view ↗') : null,
          ...r.presentations.map(x => h('a', { href: x.url, target: '_blank', rel: 'noopener' }, `review ${x.title} ↗`)))))) : h('p.empty', null, 'まだ作業はありません。'),
      rv.length ? h('p.small', null, `レビューページ ${rv.length}件が表示中です。`) : null,
      h('p.small', null, h('a', { href: `${this.o.home}#/home/context`, target: '_blank', rel: 'noopener' }, 'Context in WFE ↗'),
        p ? [' · ', h('a', { href: `${this.o.home}#/ws/${encodeURIComponent(p)}`, target: '_blank', rel: 'noopener' }, `${p} in WFE ↗`)] : null))
  }

  // Members: who is here, inviting a project (nothing starts), the default
  // addressee, ponderer's leading. Closing and reopening are the header's (fix p2).
  private memberList(): HTMLElement {
    const v = this.view
    const current = v?.members ?? []
    const outside = invitable(v, this.o.participants)
    const fac = this.facilitator()
    const exists = !!this.exists && !!v
    return h('section', null, h('h2', null, 'メンバー'),
      h('ul.talks', null, current.map(m => h('li', null, h('span.t-title', null, m.kind === 'person' ? this.nameOf(m.participant) : this.character(m.participant).name,
        v?.conversation.facilitation?.workspace === m.participant ? h('span.to-kind', null, '（進行役）') : null,
        v?.conversation.defaultTo === m.participant ? h('span.to-kind', null, '（既定の宛先）') : null),
        h('span.t-meta', null, `${m.kind === 'person' ? 'person' : m.participant} · since ${ago(m.since)}`),
        exists && m.kind !== 'person' && v!.conversation.defaultTo !== m.participant && projectMembers(v).length > 1 ? h('button.small-btn', { type: 'button', onclick: () => void this.act(() => this.o.api.setDefault(this.o.id, m.participant, 'aghangout から')) }, '既定の宛先にする') : null,
        exists && m.kind !== 'person' ? h('button.small-btn', { type: 'button', onclick: () => void this.act(() => this.o.api.member(this.o.id, { participant: m.participant, action: 'leave' })) }, '退出') : null))),
      exists && outside.length ? h('div.join', null, h('span.small', null, '招待（参加するだけで、作業は始まりません）: '), ...outside.map(p => h('button.small-btn.join-btn', { type: 'button', dataset: { participant: p.participant }, disabled: p.state !== 'available', title: p.problem ?? '', onclick: () => void this.act(() => this.o.api.member(this.o.id, { participant: p.participant, action: 'join', note: 'invited in aghangout' })) }, `+ ${this.character(p.participant).name}`))) : null,
      exists && fac ? h('div.join', null, v!.conversation.facilitation
        ? h('button.small-btn.lead-end', { type: 'button', onclick: () => void this.act(() => this.o.api.facilitation(this.o.id, { action: 'end', note: 'aghangout から' })) }, `${this.nameOf(fac)}の進行を終える（作業は止まりません）`)
        : h('button.small-btn.lead', { type: 'button', onclick: () => { this.lead = true; this.to.clear(); this.render(); this.input.focus() } }, `${this.nameOf(fac)}に進行を頼む（次の発言が依頼文になります）`)) : null,
      v?.conversation.defaultTo && projectMembers(v).length > 1 && !v.conversation.facilitation ? h('button.small-btn', { type: 'button', onclick: () => void this.act(() => this.o.api.setDefault(this.o.id, null, 'aghangout から')) }, '既定の宛先をなくす（毎回選ぶ）') : null,
      h('h3', null, '履歴'),
      h('ol.small', null, (v?.membership ?? []).map(r => h('li', null, `${ago(r.at)}: ${r.kind === 'person' ? this.nameOf(r.participant) : this.character(r.participant).name} ${r.action === 'join' ? '参加' : '退出'}（${r.by === v?.person ? 'あなた' : r.by}${r.note ? `：${r.note}` : ''}）`))),
      exists ? h('p.small', null, '会話の終了と再開は、上の見出しの「会話を終了」「会話を再開」から（fix p2）。') : null)
  }

  // The partner's other conversations (a one-to-one room).
  private async loadTalks() {
    const p = this.partner()
    if (!p) return
    try { this.talks = (await this.o.api.list({ with: p, limit: 30 })).conversations } catch { this.talks = [] }
    if (this.panel === 'talks') this.renderPanel()
  }
  private talkList(): HTMLElement {
    const p = this.partner()!
    const c = this.character(p)
    const rows = this.talks
    return h('section', null, h('h2', null, `${c.name}との会話`),
      h('button.new', { type: 'button', onclick: () => this.o.navigate({ with: p, conv: newConversationId() }) }, '＋ 新しい会話'),
      rows === null ? h('p.empty', null, '読み込み中…') : rows.length ? h('ul.talks', null, rows.map(r => h(`li${r.id === this.o.id ? '.current' : ''}` as 'li', null,
        h('button', { type: 'button', onclick: () => this.o.navigate({ conv: r.id }) },
          h('span.t-title', null, titleOf(r)), h('span.t-meta', null, `${r.mode === 'direct' ? '' : r.mode === 'facilitated' ? '進行つき · ' : '複数 · '}${r.state === 'closed' ? '終了 · ' : ''}${r.count}件 · ${ago(r.updated)}`))))) : h('p.empty', null, 'まだありません。'))
  }

  private records(): HTMLElement {
    const v = this.view
    const a = archiveWords(v)
    const pub = v?.archive.published
    const syn = syntheses(v)
    const hand = handoffs(v)
    return h('section', null, h('h2', null, '記録'),
      h('h3', null, 'Archive'),
      h(`p.small.tone-${a.tone}` as 'p', null, a.text),
      v ? h('p.small', null, `場所: ${v.archive.path}`) : null,
      pub?.url ? h('p.small', null, h('a', { href: pub.url, target: '_blank', rel: 'noopener' }, `${v!.archive.path} at ${pub.commit.slice(0, 7)} ↗`)) : null,
      v?.archive.repository ? h('p.small', null, 'Repository: ', /^https?:/.test(v.archive.repository) ? h('a', { href: v.archive.repository, target: '_blank', rel: 'noopener' }, `${v.archive.repository} ↗`) : v.archive.repository) : null,
      h('h3', null, 'Syntheses'),
      syn.length ? h('ul.talks', null, syn.map(m => h('li', null, h('button', { type: 'button', onclick: () => this.showMessage(m.id) },
        h('span.t-title', null, `#${m.id} ${m.text.split('\n')[0]!.slice(0, 90)}`), h('span.t-meta', null, `interpretation by ${m.author} · cites ${m.re.map(n => `#${n}`).join(' ') || 'nothing'} · ${ago(m.at)}`))))) : h('p.empty', null, 'No synthesis yet. Original speech is in the conversation.'),
      h('h3', null, 'Outside the speech'),
      v?.annotations?.length ? h('ul.talks', null, v.annotations.map(x => h('li', null, h('span.t-title', null, `${x.kind} by ${x.author}`), h('span.t-meta', null, `${x.re.length ? `about ${x.re.map(n => `#${n}`).join(' ')} · ` : ''}${ago(x.at)}`), h('div.h-text', null, x.text)))) : h('p.empty', null, 'No intervention, recovery or evaluation recorded.'),
      h('h3', null, 'Handed to'),
      hand.length ? h('ul.talks', null, hand.map(x => h('li', null, x.url ? h('a', { href: x.url, target: '_blank', rel: 'noopener' }, `${x.run} ↗`) : x.run, h('span.t-meta', null, ` from #${x.message}: ${x.note}`)))) : h('p.empty', null, 'Nothing handed to a project yet.'))
  }

  // The details (argue p4 ex2): the original title and id, how the
  // conversation is listed (category, display title — correctable, recorded
  // with the reason, sending nothing), its conductor, requester and members.
  private details(): HTMLElement {
    const v = this.view
    if (!v) return h('section', null, h('h2', null, '詳細'), h('p.empty', null, this.exists === false ? 'まだ作成されていません。' : '読み込み中…'))
    const d = v.conversation
    const req = d.requester
    const note = h('input.meta-note', { type: 'text', placeholder: '変更の理由（記録に残ります）', 'aria-label': '変更の理由', maxlength: 200 })
    const category = h('select.meta-category', { 'aria-label': '一覧での種類' },
      h('option', { value: 'conversation', selected: d.category === 'conversation' }, '会話'), h('option', { value: 'check', selected: d.category === 'check' }, '動作確認'))
    const title = h('input.meta-title', { type: 'text', value: d.displayTitle ?? '', placeholder: '（元のタイトルを表示）', 'aria-label': '表示タイトル', maxlength: 200 })
    const said = h('p.small.meta-said', { role: 'status' }, this.metaSaid)
    const save = async (body: { category?: Category; displayTitle?: string | null }) => {
      if (!note.value.trim()) { note.setAttribute('aria-invalid', 'true'); note.focus(); said.textContent = '変更の理由を書いてください。'; return }
      try { await this.o.api.setMeta(this.o.id, { ...body, note: note.value.trim() }); this.metaSaid = '記録しました。'; this.overviewKey = ''; await this.refresh(true) } catch (e) { said.textContent = `記録できませんでした：${(e as Error).message}` }
    }
    const members = v.members.filter(m => m.kind !== 'person')
    return h('section.details', null, h('h2', null, '詳細'),
      h('dl.facts', null,
        h('dt', null, '元のタイトル'), h('dd', null, d.title),
        h('dt', null, 'ID'), h('dd', null, h('code', null, d.id)),
        h('dt', null, '作成'), h('dd', null, `${d.by === v.person ? 'あなた' : d.by}・${agoJa(d.created)}${d.origin === 'discussion' ? '（議論として作成）' : ''}`),
        h('dt', null, '進行'), h('dd', null, d.facilitation ? `${this.nameOf(d.facilitation.workspace)}${d.conductor ? `（${d.conductor}）` : ''}` : 'なし'),
        h('dt', null, '既定の宛先'), h('dd', null, d.defaultTo ? this.nameOf(d.defaultTo) : 'なし'),
        h('dt', null, '依頼者'), h('dd', null, req ? req.kind === 'person' ? (req.id === v.person ? 'あなた' : req.id) : `${req.agent ?? req.run}（${req.run}）` : '記録なし'),
        h('dt', null, '参加'), h('dd', null, members.map(m => this.character(m.participant).name).join('、') || 'なし')),
      h('h3', null, '一覧での表示'),
      h('p.small', null, 'ここでの変更は一覧での表示だけを変えます。発言・依頼・再開は行わず、誰がなぜ変えたかが記録に残ります。'),
      h('div.meta-row', null, h('label', null, '種類 ', category), h('button.small-btn', { type: 'button', dataset: { save: 'category' }, onclick: () => void save({ category: category.value as Category }) }, '保存')),
      h('div.meta-row', null, h('label', null, '表示タイトル ', title),
        h('button.small-btn', { type: 'button', dataset: { save: 'title' }, onclick: () => void save({ displayTitle: title.value.trim() || null }) }, '保存'),
        d.displayTitle ? h('button.small-btn', { type: 'button', onclick: () => void save({ displayTitle: null }) }, '元に戻す') : null),
      note, said,
      v.meta.length ? h('details', null, h('summary', null, `変更履歴（${v.meta.length}件）`), h('ol.small', null, v.meta.map(m => h('li', null, `${agoJa(m.at)}：${m.field === 'category' ? '種類' : m.field === 'defaultTo' ? '既定の宛先' : '表示タイトル'} = ${m.value ?? '（なし）'}（${m.by}${m.note ? `：${m.note}` : ''}）`)))) : null,
      v.overviews.length > 1 ? h('details', null, h('summary', null, `概要の改訂（${v.overviews.length}件）`), h('ol.small', null, v.overviews.map(o => h('li', null, `${agoJa(o.at)}：${this.authorName(o.author, o.run)}・#${o.through}まで${o.note ? `（${o.note}）` : ''}`)))) : null)
  }
}
