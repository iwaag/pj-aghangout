// WFE's conversation contract, as this application uses it
// (agdevworld core/docs/conversations.md). Only data handling
// lives here: no DOM, no presentation. WFE owns every conversation, message,
// run and result; this client reads them and posts the person's words.

export type Kind = 'message' | 'reply' | 'question' | 'progress' | 'result' | 'synthesis' | 'announce'

export interface Target {
  target: string // <workspace>/<workflow>
  workspace: string
  workflow: string
  project: string | null
  projectName: string | null
  workflowName: string | null
  intent: string | null
  agent: string | null
  state: 'available' | 'unavailable'
  problem: string | null
}

// ---- challenges (WFE docs/challenges.md, challenge p1, p3) --------------------------------

// A challenge is a directory of the shared repository: an optional standard
// summary, source files, and trials under wedo/<trial>/. Its state is the
// summary's: the three standard ones, any other kept as written (custom), or
// none (unspecified) — never read as open.
export type ChallengeState = 'open' | 'resolved' | 'withdrawn'
export type StateKind = ChallengeState | 'custom' | 'unspecified'
export interface Person { at: string; by: string; commit: string }
// name: its path inside the challenge (stable across layouts); path: where the repository has it.
export interface ChallengeFile { name: string; path: string; size: number }
export interface TrialSummary { name: string; path: string; title: string | null; body: string; extra: Record<string, unknown>; problem?: string }
export interface Trial { name: string; dir: string; files: ChallengeFile[]; summary: TrialSummary | null; commit: string; created: Person; updated: Person }
export interface Challenge {
  id: string; layout: 'directory' | 'legacy'; dir: string; path: string; summary: boolean
  title: string; state: string | null; stateKind: StateKind; projects: string[]; body: string; extra?: Record<string, unknown>
  commit: string; sha256: string; created: Person; updated: Person
  files: ChallengeFile[]; trials: Trial[]
  problem?: string
  matches?: { trial: string; title: string | null; excerpt: string | null }[] // a list hit inside a trial
}
export type OperationState = 'pending' | 'published' | 'unsynced' | 'conflict' | 'refused' | 'discarded'
export interface ChallengeOperation {
  id: number; request: string; kind: 'create' | 'edit'; challenge: string; base: string | null
  fields: { title?: string; state?: string | null; projects?: string[]; body?: string }
  files?: { name: string; sha256: string; size: number }[]; drop?: string[]; paths?: string[]; trial?: string | null
  actor: string; state: OperationState; commit: string | null; current: string | null; error: string | null; created: string; updated: string
}
export interface ChallengeListing {
  person: string | null; disabled: string | null
  status: { repository: { url: string; web: string | null; branch: string } | null; head: string | null; fetched: string | null; problem: string | null; limits?: { file: number; write: number; files: number } }
  counts: Record<StateKind, number>; custom: { state: string; count: number }[]; total: number; offset: number
  projects: { project: string; count: number }[]
  challenges: Challenge[]
  operations: ChallengeOperation[]
}
export interface ChallengeRead { challenge: Challenge | null; latest: { commit: string; title: string; state: string | null; updated: { at: string; by: string }; trials?: { name: string; commit: string }[] } | null; pinned: boolean; operations: ChallengeOperation[] }
export interface ChallengeRevision { commit: string; at: string; actor: string; subject: string; onBehalfOf: string | null; run: string | null; source: string | null; via: string | null; trial?: string | null; title: string | null; state: string | null; paths?: string[] }
export interface ChallengeWrite { operation: ChallengeOperation; duplicate: boolean; record: Challenge | null; publication: { state: OperationState; commit: string | null; error: string | null; repository: string | null } }
export interface ChallengeFields { title?: string; body?: string; projects?: string[]; state?: string; note?: string; source?: { conversation: string; message: number } }
// Files of a write, by their name inside the challenge (or the trial).
export interface WriteFiles { trial?: string; files?: { name: string; base64: string }[]; drop?: string[] }
// The limits WFE keeps (docs/challenges.md *Limits*): checked here before sending.
export const LIMITS = { file: 32 * 1024 * 1024, write: 64 * 1024 * 1024, files: 500 }
// What a message carried: the revision it was sent with, and the latest.
export interface ChallengeAttachment { kind: 'challenge'; id: string; commit: string; title: string; sha256: string; latest: { commit: string; title: string; state: string | null } | null }
// A file the message carried (workflow_editor p19): WFE says how to show it
// (`preview`) and where to read it (`api`, relative to the WFE base).
export interface FileAttachment { kind: 'file'; id: string; bundle: string; conversation: string; message: number; ordinal: number; name: string; mime: string | null; bytes: number; sha256: string; ref: string; preview: 'image' | 'text' | null; api: string; url?: string }
// A braindump of the catalog the message cited (WFE docs/mycatalog.md
// *Citing a braindump*): the catalog commit it was cited at, and whether its
// text changed since (`changed`: its last change) or it was removed.
export interface BraindumpAttachment { kind: 'braindump'; id: string; commit: string; title: string; sha256: string; changed: { commit: string; at: string; author: string } | null; removed: boolean }
export type MessageAttachment = ChallengeAttachment | BraindumpAttachment | FileAttachment
// A draft of the catalog (api/catalog/drafts): the text before it is a braindump; each save is a revision.
export interface CatalogDraft { id: string; revision: number; text: string; tags: string[]; path?: string; state: 'draft' | 'registered' }
export interface CatalogTags { braindumps: { tags: string[] }[]; rules: { kind: string; tag?: string; follows?: string }[] }
// A braindump as WFE's catalog lists it (api/catalog).
export interface CatalogBraindump { id: string; title: string; excerpt: string; updated?: string | null; tags?: string[] }
// What WFE says about accepting files now and its limits (absent on an older WFE).
export interface AttachmentFiles { available: boolean; problem: string | null; files: number; fileBytes: number; totalBytes: number; requestBytes: number; nameLength: number }
export interface SendFile { name: string; base64: string; mime?: string }
// What the composer holds before sending: a challenge at the revision the
// person looked at when attaching it.
export interface DraftAttachment { id: string; commit: string; title: string }

export interface RunStatus { state: string; label: string; reason: string; text: string; tone: string }

export interface LinkedRun {
  key: string
  workspace: string
  workflow: string
  run: string
  relation: string
  url: string | null
  files: string | null
  situation: string
  execution: string
  title: string | null
  waiting: string[]
  status: RunStatus | null
  presentations: { id: string; title: string; url: string }[]
  problem?: string
}

export interface Link { id: number; message: number; run: string; relation: string; note: string; by: string; supersedes: number | null }

// A failed call says whether the request may have reached WFE (`uncertain`:
// the connection broke after sending) — a post is then repeated with the same
// token, which WFE recognises as the same message.
export class ApiError extends Error {
  readonly status: number | null
  readonly code: string | null
  readonly uncertain: boolean
  readonly detail: Record<string, unknown> | null
  constructor(message: string, status: number | null, code: string | null, uncertain: boolean, detail: Record<string, unknown> | null = null) {
    super(message)
    this.status = status
    this.code = code
    this.uncertain = uncertain
    this.detail = detail
  }
}

// ---- conversations (WFE docs/conversations.md, challenge p2) ---------------------------
// One kind of conversation: a person with one project (direct), several
// (group), or a room ponderer leads (facilitated). Members, response
// requests, an optional default addressee and an optional facilitation.

export type ParticipantKind = 'person' | 'facilitator' | 'project'
// A project that can take part (with the workflow it uses one-to-one and
// among several), or the facilitator, as WFE lists it now.
export interface Participant extends Target { participant: string; kind: 'project' | 'facilitator'; converse: string | null; discuss: string | null }
export type Mode = 'direct' | 'group' | 'facilitated'
// Reading a conversation (WFE *Reading a conversation*, argue p4 ex2): its
// category, a display title recorded for readers, the overview (an
// interpretation citing messages as [#n], covering the speech through one
// message; `after` messages came since) or, without one, the brief; and
// where it stands, derived by WFE from its records.
export type Category = 'conversation' | 'check'
export interface Overview { id: number; author: string; run: string | null; purpose: string; outcome: string | null; unresolved: string[]; through: number; sources: number[]; note: string; at: string; after: number }
export interface Brief { message: number; author: string; participant: string | null; text: string }
export interface ConversationStatus {
  room: 'open' | 'closed'
  working: number
  owed: number
  awaiting: { message: number; question: string | null; from: string; receiver: { kind: 'person' | 'run'; id: string; agent: string | null }; you: boolean }[]
  failed: { invitation: number; participant: string; error: string | null }[]
  held: { run: string; situation: string; recovery?: string | null }[] // recovery: the recovery run on it now (agdev fixes/run-status-gaps)
  // runs whose saved work has not reached its branch (agdev fixes/run-status-gaps)
  undelivered?: { run: string; problem: string }[]
  // continuations held for an explicit resume (closed, or no longer facilitated)
  continuations: { requests: number[]; awaitedBy: string | null; why: string }[]
}
export interface Facilitation { id: number; workspace: string; workflow: string; state: 'active' | 'ended'; brief: number | null; horizon: number; by: string; by_run: string | null; at: string; ended_at: string | null; ended_by: string | null; end_note: string | null; note: string }
export interface MetaRecord { id: number; field: 'category' | 'displayTitle' | 'defaultTo'; value: string | null; by: string; run: string | null; at: string; note: string }
export interface ConversationRow {
  id: string; title: string; displayTitle: string | null; category: Category; created: string; updated: string; state: 'open' | 'closed'
  count: number; newest: number; members: string[]; participants: string[]; open: number
  mode: Mode; defaultTo: string | null; facilitation: Facilitation | null
  overview: Overview | null; brief: Brief | null; status: ConversationStatus
  last: { id: number; at: string; role: 'person' | 'agent'; author: string; participant: string | null; kind: Kind; text: string } | null
}
export type ViewCounts = Record<Category, { open: number; closed: number }>
export interface Listing { attachmentFiles?: AttachmentFiles; person: string | null; disabled: string | null; participants: Participant[]; counts: ViewCounts | null; total: number; offset: number; conversations: ConversationRow[] }
export interface ListQuery { category?: Category; state?: 'open' | 'closed' | 'all'; with?: string; mode?: Mode; limit?: number; offset?: number }
export interface Member { participant: string; kind: ParticipantKind; workspace: string | null; workflow: string | null; since: string; by: string }
export interface MembershipEvent { id: number; participant: string; kind: ParticipantKind; action: 'join' | 'leave'; by: string; at: string; note: string }
export interface Message {
  id: number; role: 'person' | 'agent'; author: string; participant: string | null; text: string; at: string; via: string | null; re: number[]; kind: Kind
  run: string | null; runUrl: string | null; attempt: string | null; question: string | null; invitation: number | null; addressed: string[]
  node?: string | null // the conductor's node it was spoken for (argue p4)
  requests?: number[] // a person's message: the requests it made (challenge p2)
  attachments?: MessageAttachment[] // challenges (challenge p1) and files (workflow_editor p19) it carried
}
// A response request: what a message (or the conductor) asked of whom, with
// the workflow chosen for it and what came of it.
export type RequestState = 'pending' | 'started' | 'answered' | 'unanswered' | 'failed' | 'withdrawn'
export type RequestRole = 'converse' | 'discuss' | 'conduct' | 'deliver' | 'await'
export interface Request {
  id: number; participant: string; target: string; question: string; source: number[]; by: string; byRun: string | null; awaitedBy: string | null
  horizon: number; state: RequestState; late: boolean; run: string | null; runUrl: string | null; error: string | null; tries: number
  created: string; updated: string; answeredBy: number | null; deliveredTo: number | null; instruct: boolean
  awaits?: string | null; activity?: number | null // an awaited result; the ask it belongs to (argue p4)
  role: RequestRole | null; receipt: string | null; held: string | null
}
export interface Horizon { message: number; link: number; membership: number; event: number; activity?: number; annotation?: number; workflow?: number; workflowEvent?: number }
// The conductor's activities (WFE *Activities*, argue p4): what its run did
// and does, each bound to messages, requests, a decision.
export type ActivityKind = 'announce' | 'ask' | 'ponder' | 'talk'
export interface Obligation { kind: 'invitation' | 'result' | 'question' | 'run' | 'delegation' | 'continuation'; ref: string; owes: string; owner: string; receiver: string; since: string }
export interface Activity {
  id: number; run: string; node: string; attempt: string | null; kind: ActivityKind; state: 'waiting' | 'completed' | 'settled' | 'withdrawn'; text: string; sources: number[]
  message: number | null; question: string | null; awaits: string | null; invitations: number[]
  decision: { next: { activity: string; node: string }[]; revision: string | null } | null
  obligations: Obligation[] | null; outcome: string | null; created: string; updated: string
}
export interface Annotation { id: number; kind: string; author: string; text: string; re: number[]; run: string | null; at: string }
export type Requester = { kind: 'person'; id: string } | { kind: 'run'; run: string; agent: string | null }
export interface ArchiveStatus {
  // unverified (argue p4 ex1): published in another repository than the
  // configured one; WFE verifies it in the configured one at its next export
  state: 'current' | 'behind' | 'unverified' | 'failed' | 'never' | 'disabled'
  live: Horizon
  published: { commit: string; horizon: Horizon; at: string | null; url: string | null; destination?: string | null } | null
  error: string | null; tries: number; attempted: string | null; repository: string | null
  path: string // discussions/<id> (begun as a discussion) or conversations/<id>; never moves
}
export interface ConversationView {
  attachmentFiles?: AttachmentFiles
  person: string | null
  conversation: {
    id: string; title: string; created: string; updated: string; state: 'open' | 'closed'; by: string; origin: 'conversation' | 'discussion'
    category: Category; displayTitle: string | null; defaultTo: string | null; mode: Mode
    conductor: string | null; requester: Requester | null; facilitation: Facilitation | null
  }
  facilitations: Facilitation[]
  overview: Overview | null
  overviews: Overview[]
  brief: Brief | null
  status: ConversationStatus
  meta: MetaRecord[]
  activities?: Activity[]
  annotations?: Annotation[]
  obligations?: Obligation[]
  members: Member[]
  membership: MembershipEvent[]
  messages: Message[]
  requests: Request[]
  links: Link[]
  runs: LinkedRun[]
  // Human review rounds of the runs serving the room (WFE docs/reviews.md,
  // workflow_editor p17): finished work the person starts with one button.
  reviews?: Review[]
  // The conductor's one run read as the room's growing graph (WFE
  // docs/conversations.md *Progression*, workflow_editor p18).
  progression?: Progression
  asking: number[]
  horizon: Horizon
  archive: ArchiveStatus
}
// workflow_editor p18: a conversation's standing conductor — one run for the
// room's life, resting between turns — and its stretches (the opening and one
// per wake), each node with the messages it concerns and the recipients'
// own runs as links.
export interface Standing { role: 'conductor'; conversation: string; state: 'open' | 'suspended' | 'closed'; since: string; reason: string; replaces?: string; wakes: { n: number; node: string; at: string; events: string[] }[]; held: string[] }
export interface ProgressRecipient {
  kind: 'ask' | 'await' | 'delegation'; participant: string; workflow: string | null; run: string | null; url: string | null
  state: string; status: RunStatus | null; purpose: string; request: number | null; delegation: string | null; corrections: number; answeredBy: number | null
}
export interface ProgressNode {
  id: string; name: string; type: string; activity: string | null; state: string; started: string | null; ended: string | null
  outcome: string | null; wait: string | null; messages: number[]; topic: string | null; recipients: ProgressRecipient[]; review: { id: string; state: string } | null
}
export interface ProgressStretch { n: number; at: string; topic: string | null; open: boolean; wake: { node: string; events: string[]; messages: number[] } | null; nodes: ProgressNode[] }
export interface Progression {
  conductor: { run: string; url: string | null; status: RunStatus | null; standing: Standing | null } | null
  stretches: ProgressStretch[]
  earlier: { run: string; url: string | null; status: RunStatus | null; relation: 'replaced' | 'earlier' }[]
}
export interface Review {
  id: string; runKey: string
  state: 'awaiting' | 'starting' | 'reviewing' | 'start-failed' | 'approved' | 'complete' | 'changes-requested' | 'cancelled'
  text: string; summary: string; reviewer: string | null; prepared: { at: string; by: string }
  subjects: { title: string; presentation: string; run: string }[]
  decision: { outcome: 'approved' | 'changes'; by: string; at: string; synthetic: boolean } | null
  page: string | null // WFE's review page: pages, approval, requested changes
  api: string // the round's route under the WFE base
}
// Workflows of a conversation (WFE docs/conversations.md *Workflows in a
// conversation*, argue p4 ex3): which workflow a turn referenced, created,
// edited or executed, at which version, as WFE recorded it.
export type WorkflowRelation = 'referenced' | 'created' | 'edited' | 'executed'
export interface WorkflowVersion { kind: 'draft' | 'committed' | 'revision'; at?: string; sha256: string; definitionDigest: string | null; path?: string; commit?: string; run?: string; revision?: string; seq?: number }
export type WorkflowTarget = { kind: 'definition'; file: string } | { kind: 'run'; run: string }
export interface NodeChange { id: string; name: string; props: { prop: string; before: unknown; after: unknown }[]; style: string[]; moved: boolean }
export interface WorkflowChanges {
  behavioural: boolean
  added: { id: string; name: string; type: string }[]; removed: { id: string; name: string; type: string }[]
  changed: NodeChange[]; restyled: NodeChange[]
  edgesAdded: [string, string][]; edgesRemoved: [string, string][]
  fields: { field: string; before: unknown; after: unknown }[]
  generated: { added: string[]; removed: string[] }
}
export interface WorkflowPreview { width: number; height: number; nodes: { id: string; x: number; y: number; type: string; mark?: string }[]; edges: [string, string][]; removed: string[] }
export interface WorkflowRecord {
  id: number; relation: WorkflowRelation; role: 'subject' | 'progression'; project: string; workflow: string; target: WorkflowTarget
  after: WorkflowVersion | null; before: WorkflowVersion | null; nodes: string[]; note: string; evidence: 'operation' | 'claim' | 'backfill'; operation: string
  messages: number[]; activity: number | null; invitation: number | null; run: string | null; attempt: string | null; actor: string; origin: string | null
  state: 'recorded' | 'unconfirmed'; at: string
  name: string; available: boolean; unavailable: string | null; beforeAvailable: boolean | null; changes: WorkflowChanges | null; preview: WorkflowPreview | null
  runUrl: string | null; editorUrl: string | null
}
// A parsed workflow as WFE's graph needs it (shared/model.ts Workflow).
export interface WorkflowDef {
  id: string; name: string; intent: string
  nodes: Record<string, { type: string; name: string; description: string; repositories: string[]; workflow?: string; project?: string; activity?: string; confirms?: string; appearance?: { icon: string; color: string } }>
  edges: { from: string; to: string }[]
  repositories: Record<string, { path: string; access: string }>
  layout: { nodes: Record<string, { x: number; y: number }> }
  [k: string]: unknown
}
export interface GraphSide { version: WorkflowVersion | null; available: boolean; unavailable?: string; workflow?: WorkflowDef; effective?: { nodes: Record<string, unknown>; edges: { from: string; to: string }[] } | null }
export type NodeStates = { basis: string; seq: number; at: string; nodes: Record<string, string> } | { unavailable: string }
export interface WorkflowGraph { ref: WorkflowRecord; after: GraphSide; before: GraphSide | null; changes: WorkflowChanges | null; state: NodeStates; time: string; runUrl: string | null; editorUrl: string | null }
export interface WorkflowCurrent { ref: WorkflowRecord; current: (GraphSide & { state?: NodeStates; same?: boolean; at?: string }) | { available: false; unavailable: string }; editorUrl?: string | null }

// Character dialogue (argue p5; WFE docs/dialogue.md): the short reading
// view. A line stands for one original message; it is presentation only.
export type DialogueState = 'original' | 'ready' | 'pending' | 'running' | 'failed' | 'unrequested'
export interface DialogueItem { message: number; participant: string | null; state: DialogueState; text?: string; character?: string | null; created?: string; error?: string; tries?: number; stale?: boolean }
export interface DialogueRead { discussion: string; language: string; available: boolean; problem: string | null; renderer: { version: string; model: string; characters: string | null } | null; items: DialogueItem[]; queued: number }

export interface RoomChange { ok: boolean; already?: boolean; conversation: { id: string; state: 'open' | 'closed' }; withdrawn?: number[]; status?: ConversationStatus }
export interface Posted { sent: boolean; duplicate: boolean; reopened: boolean; created: boolean; message: Message; requests: Request[] }
// What the person's message says about whom it is for (WFE *Routing*).
export interface PostBody { text: string; token: string; with?: string; title?: string; to?: string[]; runs?: string[]; re?: number[]; challenges?: string[]; cites?: string[]; files?: SendFile[] }

// ---- manifests (WFE docs/manifests.md, big_long_task p3, p4) ----------------------------
// Each manifest is its own agreement with its own id; a conversation may hold
// several. The draft (revision), an agent's proposals made on an older draft,
// and the accepted versions (catalog commits, never changed).
export interface ManifestProposal { id: string; base: number; baseText: string | null; text: string; by: string; note: string; at: string; run?: string; state: 'pending' | 'applied' | 'dismissed'; resolved?: { at: string; by: string; revision?: number } }
// situation_aware_workflow p1 (WFE docs/manifests.md *Review policy*): the review agreed for the ordinary cycle.
export interface PolicyPoint { id: string; kind: 'milestone' | 'reserved'; clause: string; needs: string }
export interface ReviewPolicy { ordinaryCycle: 'delegated' | 'required'; clause: string; points: PolicyPoint[]; basis?: 'accepted' | 'bound'; by?: string; at?: string; note?: string }
export interface ManifestVersion { version: number; sha256: string; bytes: number; at: string; by: string; revision: number; api: string; raw: string | null; page: string | null; ref: string; catalog: { commit: string; path: string }; web: string | null; legacy?: string; reviewPolicy?: ReviewPolicy }
export interface ManifestEdit { revision: number; at: string; by: string; sha256: string; note?: string; proposal?: string; clause?: string }
export interface ManifestWish { conversation?: string; message?: number | null; text?: string | null; braindump?: string; commit?: string }
export interface ManifestSummary {
  id: string; title: string; state: 'drafting' | 'accepted'; rooms: string[]; wish: ManifestWish | null
  draft: { revision: number; at: string; by: string; sha256: string; accepted: boolean }
  pendingProposals: number
  accepted: { version: number; ref: string; sha256: string; at: string; by: string; commit: string; page: string | null } | null
  page: string | null
}
export interface Manifest extends Omit<ManifestSummary, 'draft'> {
  opened: { at: string; by: string; run?: string }
  draft: { revision: number; text: string; at: string; by: string; sha256: string; accepted: boolean }
  edits: ManifestEdit[]; proposals: ManifestProposal[]; versions: ManifestVersion[]
  closed: { at: string; by: string; version: number } | null
  policy?: { policy: ReviewPolicy; sha256: string; by: string; at: string; revision: number } | null
  // ensure_notification p2: an open request that the person accept exactly this draft
  acceptance?: { id: string; revision: number; sha256: string; policySha256: string | null; why: string; by: string; at: string; now: 'open' | 'accepted' | 'superseded' }[]
}
// What an address names: a manifest (and version), or a room with several (a link from before p4).
export type ManifestTarget = { manifest: string; version?: number } | { conversation: string; manifests: string[] }
export interface ManifestSave { text: string; base: number; note?: string; clause?: string; resolves?: string }

export interface Api {
  // Every conversation, with the participants WFE lists (no transcript is read).
  list(q?: ListQuery): Promise<Listing>
  view(id: string, since?: number): Promise<ConversationView | null>
  create(body: { id: string; title: string; members: string[]; facilitate?: boolean; category?: Category; defaultTo?: string | null }): Promise<ConversationView>
  post(id: string, body: PostBody): Promise<Posted>
  // Facilitation: start with a brief (the person's words to the conductor), or end.
  facilitation(id: string, body: { action: 'start'; text: string; token: string; re?: number[]; challenges?: string[]; cites?: string[] } | { action: 'end'; note?: string }): Promise<void>
  setDefault(id: string, participant: string | null, note?: string): Promise<void>
  member(id: string, body: { participant: string; action: 'join' | 'leave'; note?: string }): Promise<void>
  setMeta(id: string, body: { category?: Category; displayTitle?: string | null; note: string }): Promise<void>
  // fix p2: close or reopen; the answer is WFE's record (the room's state,
  // what was withdrawn, whether it was already so), never the request's sending.
  setOpen(id: string, open: boolean, reason?: string): Promise<RoomChange>
  resume(id: string, request?: number): Promise<void>
  retryRequest(id: string, request: number): Promise<void>
  replaceConductor(id: string, reason: string): Promise<void>
  // Reads only: no model, no run, no write (argue p4 ex3).
  workflows(id: string): Promise<WorkflowRecord[]>
  workflowGraph(id: string, record: number): Promise<WorkflowGraph>
  workflowCurrent(id: string, record: number): Promise<WorkflowCurrent>
  // Where the embeddable graph renderer is (WFE's /wfe/embed/graph.js).
  embedUrl(): string
  // Character dialogue (argue p5): a read may queue missing lines on WFE's
  // side but never calls a model; retry queues one line again.
  dialogue(id: string, language: string): Promise<DialogueRead | null>
  retryDialogue(id: string, message: number, language: string): Promise<void>
  // Challenges (challenge p1): reads start nothing; writes go to WFE's
  // journal and answer with their publication.
  challenges(q?: { text?: string; project?: string; state?: string; limit?: number }): Promise<ChallengeListing>
  // The catalog's braindumps, to cite (agdev user_catalog p4); null where WFE has no catalog.
  braindumps(): Promise<CatalogBraindump[] | null>
  // The tags of the person's catalog and the tag rules they adopted (`api/catalog` `braindumps[].tags`, `rules`); null where WFE has no catalog.
  catalogTags(): Promise<CatalogTags | null>
  // Writing a braindump (WFE docs/mycatalog.md *Drafts*): the person's name, then a draft kept outside Git, then
  // its registration as a braindump. `author` is the person as WFE names them (`GET api/person`).
  person(): Promise<string | null>
  draftCreate(b: { text: string; tags: string[]; path: string; author: string }): Promise<CatalogDraft>
  draftSave(id: string, b: { text: string; tags: string[]; path: string; base: number; author: string }): Promise<CatalogDraft>
  draftRegister(id: string, b: { path?: string; base: number; author: string; reuseArchived?: boolean }): Promise<{ path: string; commit: string; message: string }>
  challenge(id: string, at?: string): Promise<ChallengeRead | null>
  challengeHistory(id: string, trial?: string): Promise<ChallengeRevision[]>
  createChallenge(body: ChallengeFields & { request: string; title: string; body: string }): Promise<ChallengeWrite>
  editChallenge(id: string, body: ChallengeFields & WriteFiles & { request: string; base?: string }): Promise<ChallengeWrite>
  retryChallengeOp(op: number): Promise<ChallengeOperation>
  discardChallengeOp(op: number, reason: string): Promise<ChallengeOperation>
  // A message file's own route, as WFE gave it (never built from the name).
  attachmentUrl(a: FileAttachment, download?: boolean): string
  fileUrl(id: string, name: string, at?: string, download?: boolean): string
  // The person's Start review (p17): WFE records it and starts every page.
  startReview(review: Review, by: string): Promise<void>
  // Manifests (big_long_task p4): each by its id. null when there is none (or WFE has no
  // manifest route). Writes answer with WFE's record. Nothing here starts a run.
  manifests(conversation?: string): Promise<ManifestSummary[]>
  resolveManifest(name: string, version?: number): Promise<ManifestTarget | null>
  manifest(id: string): Promise<Manifest | null>
  newManifest(body: { title: string; conversation?: string; text?: string }): Promise<Manifest>
  linkManifest(id: string, conversation: string): Promise<Manifest>
  renameManifest(id: string, title: string): Promise<Manifest>
  saveManifest(id: string, body: ManifestSave): Promise<Manifest>
  dismissProposal(id: string, proposal: string): Promise<Manifest>
  acceptManifest(id: string, base: number, sha256: string, policySha256: string | null): Promise<{ version: ManifestVersion; manifest: Manifest }>
  manifestVersion(id: string, version: number): Promise<{ text: string; sha256: string; version: number; at: string; by: string; catalog: { commit: string; path: string } } | null>
  manifestRawUrl(id: string, version: number): string
  // What waits for the person across projects (WFE docs/person-requests.md, situation_aware_workflow p2).
  personRequests(maxAge?: number): Promise<PersonRequests>
  // A run question's answer by the run's own route; `ifOpen` refuses when an answer was recorded meanwhile.
  answerRunQuestion(api: string, body: { question: string; text: string; by: string; receipt: string }): Promise<{ duplicate: boolean }>
  // ensure_notification p3: the checked close of a request registered by hand (done with evidence, or withdrawn with a reason)
  closeManual(api: string, body: { outcome: 'done' | 'withdrawn'; evidence: string; by: string; receipt: string }): Promise<{ duplicate: boolean; state: string }>
}

// ---- the person's pending requests (WFE GET api/person/requests) ----------------------
export type RequestKind = 'review' | 'question' | 'decision' | 'handoff' | 'manual'
export interface RequestRun { workspace: string; project: string; workflow: string; run: string; uid: string; seq: number; url: string | null }
export interface RequestTask { id: string; cycle: number | null; url: string | null; state?: string; via?: string }
// ensure_notification p1: why the person is needed (WFE shared/assignment.ts)
export interface RequestAssignment { party: string; basis: string; reason: string; evidence?: string[]; scope?: string; blocks?: string[]; decider: string | null; represented?: string; requester?: string; fault?: string }
export interface PersonRequest {
  id: string; kind: RequestKind | string; source: 'wfe-review' | 'wfe-question' | 'wfe-handoff' | 'conversation' | 'signaller' | 'manual' | string
  text: string; addressee: string; addresseeGiven?: string; from: string | null; since: string | null
  project: string | null; run: RequestRun | null; task: RequestTask | null
  work: { node: string | null; name: string | null; waits: string; reserved?: { id: string; point?: string; clause?: string; needs?: string; kind?: string }; disposition?: { outcome?: string; reason?: string }; cycle?: unknown; affects?: string[] }
  state?: string
  action: { kind: 'review-page' | 'answer' | 'task-page' | 'run-page' | 'link' | 'service-page' | 'manual-close' | 'none' | string; url: string | null; api?: string; question?: string; choices?: { value: string; label: string }[]; room?: { conversation: string; message: number; open: boolean }; actions?: string[]; native?: { ref: string; revision: string | null; opening?: string | null }; label?: string
    // ensure_notification p3: a managed service's own page for this same request (e.g. Guild's approval of an intake question)
    specialized?: { url: string; by: string; label: string | null; native?: { ref: string; revision: string | null; opening: string } } }
  scope?: string
  origin?: string
  assignment?: RequestAssignment | null
  via?: { delegation: string; parent: string } | null
  opened?: { at: string; seq: number } | null
  // ensure_notification p4: a request of another installation (WFE's combined view): acted on at its source, never here
  remote?: { instance: string; label: string; native: string; opening: number; revision: string; scope: string; state: string; relays?: { delegation: string; parent: string } | null }
}
export interface RequestSource { state: 'ok' | 'failed' | 'unavailable' | 'unconfigured'; at: string | null; ageSeconds: number | null; error: string | null; items: number }
export interface RequestFault { id: string; kind: string; reason: string; run: RequestRun | null; correction: string }
// ensure_notification p4: a followed installation (WFE `GET api/person/requests/combined`): its read state, kept apart from the local sources
export interface RequestOrigin { instance: string; label: string; state: 'ok' | 'never' | 'unreachable' | 'incompatible' | 'invalid' | 'refused' | 'revoked' | string; stale: boolean; lastOk: string | null; error: string | null; open: number; suppressed: number; health: { complete: boolean; failed: string[]; at: string | null } | null; inbox: string | null }
export interface PersonRequests { person: string | null; at: string; complete: boolean; items: PersonRequest[]; sources: Record<string, RequestSource>; excluded: { id: string; reason: string }[]; faults?: RequestFault[]; index?: { cursor: number; collectedAt: string | null; open: number; closed: number; error: string | null } | null
  combined?: boolean; origins?: Record<string, RequestOrigin>; local?: { complete: boolean; count: number } }

export class HttpApi implements Api {
  readonly base: string
  constructor(base: string) { this.base = base.replace(/\/?$/, '/') }

  private async call<T>(path: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<{ status: number; body: T | null }> {
    let res: Response
    const write = (init.method ?? 'GET') !== 'GET'
    try {
      res = await fetch(new URL(path, this.base), { ...init, signal: AbortSignal.timeout(timeoutMs) })
    } catch (e) {
      throw new ApiError(`WFE is not answering (${(e as Error).message})`, null, null, write)
    }
    const text = await res.text()
    let body: unknown = null
    try { body = JSON.parse(text) } catch { /* not JSON */ }
    if (!res.ok && res.status !== 404) {
      const b = body as { error?: string; detail?: { code?: string } } | null
      throw new ApiError(b?.error ?? `WFE answered ${res.status}`, res.status, b?.detail?.code ?? null, false, (b?.detail as Record<string, unknown> | undefined) ?? null)
    }
    return { status: res.status, body: body as T }
  }

  private async write<T>(path: string, body: unknown, timeoutMs = 60_000): Promise<T> {
    const r = await this.call<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, timeoutMs)
    if (r.status === 404 || !r.body) throw new ApiError((r.body as { error?: string } | null)?.error ?? 'WFE has no such conversation route', 404, null, false)
    return r.body
  }
  private conv(id: string, rest = '') { return `api/conversations/${encodeURIComponent(id)}${rest}` }
  private mf(id: string, rest = '') { return `api/manifests/${encodeURIComponent(id)}${rest}` }
  async manifests(conversation?: string): Promise<ManifestSummary[]> {
    const r = await this.call<{ manifests: ManifestSummary[] }>(conversation ? this.conv(conversation, '/manifests') : 'api/manifests')
    return r.status === 404 ? [] : r.body?.manifests ?? []
  }
  async resolveManifest(name: string, version?: number): Promise<ManifestTarget | null> {
    const r = await this.call<ManifestTarget>(`api/manifests/resolve?name=${encodeURIComponent(name)}${version ? `&v=${version}` : ''}`)
    return r.status === 404 ? null : r.body
  }
  async manifest(id: string): Promise<Manifest | null> {
    const r = await this.call<{ manifest: Manifest | null }>(this.mf(id))
    return r.status === 404 ? null : r.body?.manifest ?? null
  }
  async newManifest(body: { title: string; conversation?: string; text?: string }): Promise<Manifest> { return (await this.write<{ manifest: Manifest }>('api/manifests', body)).manifest }
  async linkManifest(id: string, conversation: string): Promise<Manifest> { return (await this.write<{ manifest: Manifest }>(this.mf(id, '/link'), { conversation })).manifest }
  async renameManifest(id: string, title: string): Promise<Manifest> { return (await this.write<{ manifest: Manifest }>(this.mf(id, '/title'), { title })).manifest }
  async saveManifest(id: string, body: ManifestSave): Promise<Manifest> { return (await this.write<{ manifest: Manifest }>(this.mf(id, '/draft'), body)).manifest }
  async dismissProposal(id: string, proposal: string): Promise<Manifest> { return (await this.write<{ manifest: Manifest }>(this.mf(id, '/dismiss'), { proposal })).manifest }
  // the policy digest shown, or null when none was shown (a policy added since is then refused)
  async acceptManifest(id: string, base: number, sha256: string, policySha256: string | null) { return await this.write<{ version: ManifestVersion; manifest: Manifest }>(this.mf(id, '/accept'), { base, sha256, policySha256 }) }
  async manifestVersion(id: string, version: number) {
    const r = await this.call<{ text: string; sha256: string; version: number; at: string; by: string; catalog: { commit: string; path: string } }>(this.mf(id, `/versions/${version}?format=json`))
    return r.status === 404 ? null : r.body
  }
  // ensure_notification p4: the combined view (this installation's requests and every followed installation's, keyed by
  // origin); an older WFE without it answers 404 and the local view is read instead.
  private combined: boolean | null = null
  async personRequests(maxAge = 10): Promise<PersonRequests> {
    if (this.combined !== false) {
      const c = await this.call<PersonRequests>(`api/person/requests/combined?maxAge=${maxAge}`, {}, 30_000)
      if (c.status !== 404 && c.body) { this.combined = true; return c.body }
      this.combined = false
    }
    const r = await this.call<PersonRequests>(`api/person/requests?maxAge=${maxAge}`, {}, 30_000)
    if (r.status === 404 || !r.body) throw new ApiError('WFE has no api/person/requests (an older release)', 404, null, false)
    return r.body
  }
  async answerRunQuestion(api: string, body: { question: string; text: string; by: string; receipt: string }): Promise<{ duplicate: boolean }> {
    const r = await this.write<{ duplicate?: boolean }>(api, { op: 'question.answer', question: body.question, text: body.text, from: body.by, by: body.by, receipt: body.receipt, ifOpen: true })
    return { duplicate: !!r.duplicate }
  }
  async closeManual(api: string, body: { outcome: 'done' | 'withdrawn'; evidence: string; by: string; receipt: string }): Promise<{ duplicate: boolean; state: string }> {
    const r = await this.write<{ duplicate?: boolean; request?: { state: string } }>(api, { op: 'close', ...body })
    return { duplicate: !!r.duplicate, state: r.request?.state ?? body.outcome }
  }
  manifestRawUrl(id: string, version: number): string { return new URL(this.mf(id, `/versions/${version}`), this.base).href }
  async startReview(review: Review, by: string): Promise<void> { await this.write(`${review.api}/start`, { by, receipt: `hangout:${review.runKey}:${review.id}:start:${Date.now()}` }) }

  async list(q: ListQuery = {}): Promise<Listing> {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]))
    const r = await this.call<Listing>(`api/conversations${p.size ? `?${p}` : ''}`)
    if (r.status === 404 || !r.body) throw new ApiError('WFE has no conversation route', 404, null, false)
    return r.body
  }
  async view(id: string, since = 0): Promise<ConversationView | null> {
    const r = await this.call<ConversationView>(this.conv(id, since ? `?since=${since}` : ''))
    return r.status === 404 ? null : r.body
  }
  create(body: { id: string; title: string; members: string[]; facilitate?: boolean; category?: Category; defaultTo?: string | null }): Promise<ConversationView> { return this.write('api/conversations', body) }
  post(id: string, body: PostBody): Promise<Posted> { return this.write(this.conv(id, '/messages'), body) }
  async facilitation(id: string, body: { action: 'start'; text: string; token: string; re?: number[]; challenges?: string[]; cites?: string[] } | { action: 'end'; note?: string }): Promise<void> { await this.write(this.conv(id, '/facilitation'), body) }
  async setDefault(id: string, participant: string | null, note?: string): Promise<void> { await this.write(this.conv(id, '/default'), { participant, ...(note ? { note } : {}) }) }
  async member(id: string, body: { participant: string; action: 'join' | 'leave'; note?: string }): Promise<void> { await this.write(this.conv(id, '/members'), body) }
  // Corrects how the conversation is listed; WFE records who and why, and sends nothing.
  async setMeta(id: string, body: { category?: Category; displayTitle?: string | null; note: string }): Promise<void> { await this.write(this.conv(id, '/meta'), body) }
  async setOpen(id: string, open: boolean, reason?: string): Promise<RoomChange> { return this.write(this.conv(id, open ? '/reopen' : '/close'), reason ? { reason } : {}) }
  async resume(id: string, request?: number): Promise<void> { await this.write(this.conv(id, '/resume'), request === undefined ? {} : { request }) }
  async retryRequest(id: string, request: number): Promise<void> { await this.write(this.conv(id, `/requests/${request}/retry`), {}) }
  // A new conductor for a cancelled one (workflow_editor p18): never done by itself.
  async replaceConductor(id: string, reason: string): Promise<void> { await this.write(this.conv(id, '/conductor'), { action: 'replace', reason }) }

  async workflows(id: string): Promise<WorkflowRecord[]> {
    const r = await this.call<{ workflows: WorkflowRecord[] }>(`api/conversations/${encodeURIComponent(id)}/workflows`)
    return r.status === 404 ? [] : r.body?.workflows ?? []
  }
  private async read<T>(path: string, what: string): Promise<T> {
    const r = await this.call<T>(path)
    if (r.status === 404 || !r.body) throw new ApiError(`WFE has no ${what}`, 404, null, false)
    return r.body
  }
  workflowGraph(id: string, record: number): Promise<WorkflowGraph> { return this.read(`api/conversations/${encodeURIComponent(id)}/workflows/${record}`, `workflow record ${record}`) }
  workflowCurrent(id: string, record: number): Promise<WorkflowCurrent> { return this.read(`api/conversations/${encodeURIComponent(id)}/workflows/${record}/current`, `workflow record ${record}`) }
  embedUrl(): string { return new URL('embed/graph.js', this.base).toString() }
  async dialogue(id: string, language: string): Promise<DialogueRead | null> {
    const r = await this.call<DialogueRead>(`api/conversations/${encodeURIComponent(id)}/dialogue?lang=${encodeURIComponent(language)}`)
    return r.status === 404 ? null : r.body
  }
  async retryDialogue(id: string, message: number, language: string): Promise<void> { await this.write(`api/conversations/${encodeURIComponent(id)}/dialogue/retry`, { message, language }) }

  async challenges(q: { text?: string; project?: string; state?: string; limit?: number } = {}): Promise<ChallengeListing> {
    const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]))
    return this.read(`api/challenges${p.size ? `?${p}` : ''}`, 'challenge route')
  }
  async braindumps(): Promise<CatalogBraindump[] | null> {
    type RawBraindump = Omit<CatalogBraindump, 'updated'> & { updated?: { at?: string } | string | null }
    const r = await this.call<{ configured?: boolean; braindumps?: RawBraindump[]; cluster?: { braindumps?: RawBraindump[] } | null }>('api/catalog')
    if (r.status === 404 || !r.body?.configured) return null
    // agdev cluster_building p1: on a child installation the braindumps are the cluster's (the parent's
    // catalog), cited as cluster:<path>.
    // `updated` is the time of the braindump's last commit in the catalog (api/catalog `updated.at`), the only
    // time WFE gives a braindump; `tags` are its own.
    const keep = (b: RawBraindump) => ({ updated: typeof b.updated === 'string' ? b.updated : b.updated?.at ?? null, tags: Array.isArray(b.tags) ? b.tags : [] })
    return [...(r.body.braindumps ?? []).map(b => ({ id: b.id, title: b.title, excerpt: b.excerpt, ...keep(b) })),
      ...(r.body.cluster?.braindumps ?? []).map(b => ({ id: `cluster:${b.id}`, title: `${b.title}（クラスタ）`, excerpt: b.excerpt, ...keep(b) }))]
  }
  async catalogTags(): Promise<CatalogTags | null> {
    const r = await this.call<{ configured?: boolean; braindumps?: { tags?: string[] }[]; rules?: CatalogTags['rules'] }>('api/catalog')
    if (r.status === 404 || !r.body?.configured) return null
    return { braindumps: (r.body.braindumps ?? []).map(b => ({ tags: Array.isArray(b.tags) ? b.tags : [] })), rules: Array.isArray(r.body.rules) ? r.body.rules : [] }
  }
  async person(): Promise<string | null> {
    const r = await this.call<{ person?: string }>('api/person')
    return r.status === 404 ? null : r.body?.person ?? null
  }
  private async send<T>(method: 'POST' | 'PUT', path: string, body: unknown): Promise<T> {
    const r = await this.call<T>(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (r.status === 404 || !r.body) throw new ApiError((r.body as { error?: string } | null)?.error ?? 'this WFE has no catalog drafts', 404, null, false)
    return r.body
  }
  async draftCreate(b: { text: string; tags: string[]; path: string; author: string }): Promise<CatalogDraft> { return (await this.send<{ draft: CatalogDraft }>('POST', 'api/catalog/drafts', b)).draft }
  async draftSave(id: string, b: { text: string; tags: string[]; path: string; base: number; author: string }): Promise<CatalogDraft> { return (await this.send<{ draft: CatalogDraft }>('PUT', `api/catalog/drafts/${encodeURIComponent(id)}`, b)).draft }
  draftRegister(id: string, b: { path?: string; base: number; author: string; reuseArchived?: boolean }) { return this.send<{ path: string; commit: string; message: string }>('POST', `api/catalog/drafts/${encodeURIComponent(id)}/register`, b) }
  async challenge(id: string, at?: string): Promise<ChallengeRead | null> {
    const r = await this.call<ChallengeRead>(`api/challenges/${encodeURIComponent(id)}${at ? `?at=${encodeURIComponent(at)}` : ''}`)
    return r.status === 404 ? null : r.body
  }
  async challengeHistory(id: string, trial?: string): Promise<ChallengeRevision[]> { return (await this.read<{ history: ChallengeRevision[] }>(`api/challenges/${encodeURIComponent(id)}/history${trial ? `?trial=${encodeURIComponent(trial)}` : ''}`, `history of ${id}`)).history }
  createChallenge(body: ChallengeFields & { request: string; title: string; body: string }): Promise<ChallengeWrite> { return this.write('api/challenges', body) }
  // Files travel base64 in the body: a large write may take a while.
  editChallenge(id: string, body: ChallengeFields & WriteFiles & { request: string; base?: string }): Promise<ChallengeWrite> { return this.write(`api/challenges/${encodeURIComponent(id)}`, body, body.files?.length ? 600_000 : 60_000) }
  async retryChallengeOp(op: number): Promise<ChallengeOperation> { return (await this.write<{ operation: ChallengeOperation }>(`api/challenges/operations/${op}/retry`, {})).operation }
  async discardChallengeOp(op: number, reason: string): Promise<ChallengeOperation> { return (await this.write<{ operation: ChallengeOperation }>(`api/challenges/operations/${op}/discard`, { reason })).operation }
  attachmentUrl(a: FileAttachment, download = false): string { return new URL(a.api + (download ? '?download=1' : ''), this.base).toString() }
  fileUrl(id: string, name: string, at?: string, download = false): string {
    const q = new URLSearchParams([...(at ? [['at', at]] : []), ...(download ? [['download', '1']] : [])])
    return new URL(`api/challenges/${encodeURIComponent(id)}/files/${name.split('/').map(encodeURIComponent).join('/')}${q.size ? `?${q}` : ''}`, this.base).toString()
  }
}

// Where WFE is: `config.json` beside the page may name `apiBase` (a client
// hosted elsewhere, whose origin WFE must allow); otherwise the agdev
// origin's /wfe/ on the page's own origin, so writes are same-origin.
export async function apiBase(): Promise<string> {
  try {
    const r = await fetch(new URL('config.json', location.href), { cache: 'no-store' })
    if (r.ok) {
      const c = await r.json() as { apiBase?: unknown }
      if (typeof c.apiBase === 'string' && c.apiBase) return new URL(c.apiBase, location.href).toString()
    }
  } catch { /* no configuration: the default */ }
  return new URL('/wfe/', location.origin).toString()
}

// A conversation id this client mints (docs/conversations.md: the client
// mints it): readable time plus randomness, so two tabs never collide.
export function newConversationId(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
  return `${stamp}-${Math.random().toString(36).slice(2, 8)}`
}

export function newToken(): string {
  return `hangout-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
