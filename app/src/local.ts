// What this browser keeps for the person: display preferences, unsent
// drafts and messages whose sending is not confirmed yet. None of it is
// authoritative — conversations and work are WFE's — and every access
// survives storage being unavailable (a private window, blocked site data):
// the page then works without remembering.

const PREFIX = 'aghangout.'

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key)
    return raw === null ? fallback : JSON.parse(raw) as T
  } catch { return fallback }
}
function write(key: string, value: unknown) {
  try {
    if (value === null || value === undefined) localStorage.removeItem(PREFIX + key)
    else localStorage.setItem(PREFIX + key, JSON.stringify(value))
  } catch { /* not remembered */ }
}

// ---- preferences -------------------------------------------------------------------

export type TextSpeed = 'instant' | 'fast' | 'normal'
// dialogue: how agent messages read (argue p5) — short
// character lines in a language, or every message as written.
export type DialoguePref = 'ja' | 'en' | 'original'
// direct / shared: how a one-to-one room and a room with several projects
// are shown — the player (one-to-one's default, the partner's portrait) or
// the transcript to read (the default with several, argue p4 ex2).
export interface Prefs { speed: TextSpeed; direct: 'read' | 'play'; shared: 'read' | 'play'; dialogue: DialoguePref }
const DEFAULT_PREFS: Prefs = { speed: 'fast', direct: 'play', shared: 'read', dialogue: 'ja' }
export const prefs = (): Prefs => ({ ...DEFAULT_PREFS, ...read<Partial<Prefs>>('prefs', {}) })
export const setPrefs = (p: Partial<Prefs>) => write('prefs', { ...prefs(), ...p })
export const charsPerSecond = (s: TextSpeed) => s === 'instant' ? 0 : s === 'fast' ? 90 : 40

// ---- a retired choice ------------------------------------------------------------

// Browsers that once chose a look hold `aghangout.ui`; there is one look now,
// so the value is dropped, never read.
export const forgetLook = () => write('ui', null)

// ---- where the person was --------------------------------------------------------

// The newest agent line the person has had on screen, per conversation.
export const seen = (conv: string): number => read<number>(`seen.${conv}`, 0)
export const setSeen = (conv: string, id: number) => { if (id > seen(conv)) write(`seen.${conv}`, id) }

// The conversation last open with each partner.
export const lastWith = (workspace: string): string | null => read<string | null>(`last.${workspace}`, null)
export const setLastWith = (workspace: string, conv: string) => write(`last.${workspace}`, conv)

// ---- drafts ------------------------------------------------------------------------

// The text in the composer, per conversation, until it is sent.
export const draft = (conv: string): string => read<string>(`draft.${conv}`, '')
export const setDraft = (conv: string, text: string) => write(`draft.${conv}`, text.trim() ? text : null)

// ---- attachments (challenge p1) -------------------------------------------------------

// The challenges attached to the composer, per conversation or discussion,
// until the message is sent: each at the revision it was attached from.
export interface Attached { id: string; commit: string; title: string }
export const attached = (conv: string): Attached[] => read<Attached[]>(`attach.${conv}`, [])
export const setAttached = (conv: string, list: Attached[]) => write(`attach.${conv}`, list.length ? list : null)

// The braindumps of the catalog the composer cites (agdev user_catalog p4),
// per conversation, until the message is sent. No commit: a citation is
// pinned by WFE to the catalog's head when the message is accepted.
export interface Cited { id: string; title: string }
export const cited = (conv: string): Cited[] => read<Cited[]>(`cite.${conv}`, [])
export const setCited = (conv: string, list: Cited[]) => write(`cite.${conv}`, list.length ? list : null)

// Guild requests the composer cites (agguild p5), per conversation, until the message is sent: each at the
// revision shown when it was chosen. Send reads that revision and freezes it into the message's text.
export interface GuildCited { id: string; revision: number; title: string }
export const guildCited = (conv: string): GuildCited[] => read<GuildCited[]>(`guild.${conv}`, [])
export const setGuildCited = (conv: string, list: GuildCited[]) => write(`guild.${conv}`, list.length ? list : null)

// A challenge being written: the editor's fields, the revision it was based
// on and the request identity, kept until WFE has published it — a failed
// or conflicting save is retried or redone from here, never lost.
export interface ChallengeDraft {
  key: string // 'new' or the challenge id
  request: string
  base: string | null
  title: string; body: string; projects: string[]; state: string | null // null: unspecified (kept so)
  source: { conversation: string; message: number } | null
  saved: string
}
export const challengeDraft = (key: string): ChallengeDraft | null => read<ChallengeDraft | null>(`challenge.${key}`, null)
export const setChallengeDraft = (d: ChallengeDraft | null, key?: string) => write(`challenge.${d?.key ?? key}`, d)

// A trial being recorded (challenge p3): its name and summary text, with the
// request identity, until WFE has published it. The files chosen are not
// kept here (a browser cannot keep them): after a reload they are chosen again.
export interface TrialDraft { challenge: string; request: string; name: string; summary: string; saved: string }
export const trialDraft = (challenge: string): TrialDraft | null => read<TrialDraft | null>(`trial.${challenge}`, null)
export const setTrialDraft = (d: TrialDraft | null, challenge?: string) => write(`trial.${d?.challenge ?? challenge}`, d)

// ---- the outbox ----------------------------------------------------------------------

// A message on its way: kept from the moment Send is pressed until WFE
// confirms it, with its submit token, so a retry after a failure or a reload
// is the same message to WFE, never a second one.
export interface Outgoing {
  conv: string
  token: string
  text: string
  with?: string // the project a new one-to-one conversation is with
  re?: number[]
  to?: string[] // the participants it is addressed to (WFE docs/conversations.md *Routing*)
  lead?: boolean // the brief that asks ponderer to lead (a facilitation start)
  create?: { title: string; members: string[]; facilitate: boolean; check: boolean } // a room made with its first message, its title taken from the words when sent
  challenges?: string[] // attached challenges, each <id>@<commit> (challenge p1)
  cites?: string[] // cited braindumps of the catalog, each its path (agdev user_catalog p4)
  files?: { name: string; size: number; type: string }[] // the files it carries; their bytes wait in filestore.ts under the token (workflow_editor p19)
  quotes?: { id: string; revision: number; title: string; text: string }[] // cited guild requests, frozen at Send (agguild p5); sent below the words
  at: string
  state: 'sending' | 'failed'
  error: string | null
  // A refusal WFE gave (4xx): retrying the same words will not help.
  refused: boolean
}

export const outbox = (conv?: string): Outgoing[] => read<Outgoing[]>('outbox', []).filter(o => !conv || o.conv === conv)
export function putOutgoing(o: Outgoing) {
  write('outbox', [...read<Outgoing[]>('outbox', []).filter(x => x.token !== o.token), o])
}
export function dropOutgoing(token: string) {
  write('outbox', read<Outgoing[]>('outbox', []).filter(x => x.token !== token))
}

// ---- the composer's addressing (refactor_aghangout p1) ----------------------------------------

// Whom the words are for and the message they reply to, per conversation, until sent:
// kept with the draft so a reload or a trip to another page keeps the reply target.
export interface Addressing { re: number | null; to: string[]; lead?: boolean }
export const addressing = (conv: string): Addressing => read<Addressing>(`addressing.${conv}`, { re: null, to: [] })
export const setAddressing = (conv: string, a: Addressing) => write(`addressing.${conv}`, a.re || a.to.length || a.lead ? a : null)

// ---- a room not created yet (refactor_aghangout p2) ------------------------------------------

// Who joins a new room, whether ponderer leads it and whether it is a check, per conversation id,
// until its first words create it (then the outbox message carries them until WFE has the room).
export interface Setup { members: string[]; facilitate: boolean; check: boolean }
export const setup = (conv: string): Setup | null => read<Setup | null>(`setup.${conv}`, null)
export const setSetup = (conv: string, s: Setup | null) => write(`setup.${conv}`, s)

// ---- a manifest being edited (refactor_aghangout p3) -----------------------------------------

// The person's text of one manifest not saved yet, with the draft revision it was made on (and that
// revision's text, for merging onto a newer draft), until WFE has it. Kept per manifest id, so two
// documents opened in turn each keep their own text and revision.
export interface ManifestEdit { text: string; base: number; baseText: string; at: string }
export const manifestEdit = (id: string): ManifestEdit | null => read<ManifestEdit | null>(`manifest.${id}`, null)
export const setManifestEdit = (id: string, e: ManifestEdit | null) => write(`manifest.${id}`, e)

// ---- a braindump being written (features/catalog/) ---------------------------------
// The text, tags and path on the screen and the WFE draft they were saved to (its revision), kept so a reload
// or a failed save loses nothing. Cleared when the braindump is registered.
export interface NewBraindump { text: string; tags: string; path: string; draft: { id: string; revision: number } | null }
export const newBraindump = (): NewBraindump | null => read<NewBraindump | null>('braindump.new', null)
export const setNewBraindump = (b: NewBraindump | null) => write('braindump.new', b)
