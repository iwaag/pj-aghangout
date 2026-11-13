// The character dialogue renderer (argue p5): aghangout's rendering of one
// recorded discussion message as a short line in its speaker's character
// voice. It is presentation only. Its input is a snapshot of original speech
// that the host (WFE's dialogue worker) assembles; its output is one
// structured result. It posts nothing, invites nobody and changes no
// workflow: the model it calls has no tools.
//
//   node renderer/render.ts describe          what this renderer is: version, profile, character
//                                             export, cast, and each participant's voice hash
//   node renderer/render.ts render < request  one result (ag.dialogue-result.v1) on stdout;
//                                             a failure exits non-zero with one line on stderr
//   node renderer/render.ts prompt < request  the prompt it would send (no model call)
//
// Contract: docs/dialogue.md. Environment:
//   AGHANGOUT_CLAUDE        the Claude Code binary (default: `claude` on PATH, else ~/.local/bin/claude)
//   AGHANGOUT_RENDER_MODEL  the model (default: PROFILE.model)
//   AGHANGOUT_RENDER_TIMEOUT_MS  per call (default 180000)
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Changes whenever the prompt, the schema or the way inputs are read changes
// what comes out: results are cached against it.
export const RENDERER = 'dialogue-10'
export const PROFILE = { model: 'sonnet' }
const LANGUAGES: Record<string, { name: string; person: string; length: string }> = {
  ja: { name: 'Japanese', person: 'あなた', length: 'aim for 60–120 Japanese characters; go past 160 only to keep an essential question or condition' },
  en: { name: 'English', person: 'you', length: 'aim for 20–45 words; go past 60 only to keep an essential question or condition' },
}

const here = dirname(fileURLToPath(import.meta.url))
const app = join(here, '..', 'app')
interface Exported { id: string; name: string; nickname: string | null; lore: string | null; style: string | null }
const EXPORT = JSON.parse(readFileSync(join(app, 'public', 'cast', 'characters.json'), 'utf8')) as { source: { commit: string | null }; characters: Record<string, Exported> }
const CAST = JSON.parse(readFileSync(join(app, 'cast.json'), 'utf8')) as { participants: Record<string, { character: string }> }

// ---- the request ---------------------------------------------------------------------------

export interface SourceMessage {
  id: number; role: 'person' | 'agent'; participant: string | null; author: string; kind: string; text: string
  re: number[]; addressed: string[]; truncated?: boolean
}
export interface Request {
  schema: 'ag.dialogue-request.v1'
  language: string
  discussion: { id: string; title: string }
  // every participant that speaks in the target or the context: WFE's
  // description (a character, when one is mapped, is the renderer's)
  participants: Record<string, { kind: 'person' | 'facilitator' | 'project'; projectName: string | null }>
  target: SourceMessage
  context: SourceMessage[] // earlier originals only, oldest first
}

const hash = (x: unknown) => createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex').slice(0, 16)
function characterFor(participant: string | null): Exported | null {
  const m = participant ? CAST.participants[participant] : undefined
  return (m && EXPORT.characters[m.character]) || null
}
// What the voice of a participant depends on: its character's words, or none.
function voiceOf(participant: string | null): string {
  const c = characterFor(participant)
  return hash(c ? { id: c.id, name: c.name, nickname: c.nickname, lore: c.lore, style: c.style } : 'neutral')
}

export function describe() {
  const participants: Record<string, { character: string | null; voice: string }> = {}
  for (const p of Object.keys(CAST.participants)) participants[p] = { character: characterFor(p)?.id ?? null, voice: voiceOf(p) }
  return {
    schema: 'ag.dialogue-renderer.v1', renderer: RENDERER, profile: { model: model() }, characters: { commit: EXPORT.source.commit },
    languages: Object.keys(LANGUAGES), participants, neutral: voiceOf(null),
  }
}

// ---- the prompt ----------------------------------------------------------------------------

const SYSTEM = (lang: { name: string; person: string; length: string }) => `You write the short reading view of a recorded discussion between a person and several AI project agents. For ONE target message, write what its speaker says in one short chat bubble, in the speaker's character voice, in ${lang.name}.

The bubble stands in for the original message in a chat transcript; the reader can open the original at any time. Be faithful:
- Keep the speaker's stance and the message's function. A proposal stays a proposal, an objection an objection, a question a question to the same addressee, a request a request, a reported result a reported result. Uncertainty stays uncertain; an open point stays open.
- "I would ask X", "whom I would ask", "I could do Y" are suggestions, not things the speaker does or will do: say them as suggestions ("X に聞くのがよい", "Y もできる").
- Never upgrade a claim: a plan is not an action, an attempt is not a success, an unverified result is not verified, "probably" is not "certainly", "not yet" is not "done". Never invent facts, numbers, names, agreement or disagreement.
- Pick the message's main point and, if it has one, its essential qualification or condition; keep those even if the bubble gets a little longer. Drop details, reasons, lists, file paths, identifiers, run names and citations.
- If the message asks the human or another participant for something (often at its end), the bubble keeps that ask: whom it asks and what. With several asks, keep the one or two that matter most.
- Write no message numbers (#130), no code formatting, backticks or Markdown. Refer to earlier messages by who said them ("your steer", "archsage's answer").
- Speak only from the target message. The earlier messages are context so the line follows the conversation naturally (whom it answers, what "this" refers to). Do not summarize them, and use nothing that is not in the target message or earlier. Nothing later is known.
- A synthesis (kind "synthesis") is the speaker's summary of other participants' views: keep who holds which view and what remains disagreed or open.
- Length: 1 to 3 short sentences, ${lang.length}. Plain text: no Markdown, no lists, no headings.
- The character's description may be written in another language than the bubble: carry over its manner (terse, playful, enigmatic, formal), never its language or its grammar terms.
- Voice: speak as the character described, keeping one register (polite or plain) the way their speaking style says. The character changes wording and feeling, never content. A speaker without a character speaks plainly and politely. Call other participants by the names given; call the human "${lang.person}". A nickname is what others call a character: a speaker never calls themself by it.

Before answering, check: if the target message asks the human anything, your bubble asks it too; and the bubble is written in ${lang.name}, whatever language the messages or the character description are in.
Answer with the bubble text only, through the output schema.`

function nameOf(r: Request, participant: string | null, author: string, lang: { person: string }): string {
  if (!participant || r.participants[participant]?.kind === 'person') return lang.person
  const c = characterFor(participant)
  if (c) return c.nickname ? `${c.name}（${c.nickname}）` : c.name
  return r.participants[participant]?.projectName ?? participant ?? author
}

export function prompt(r: Request): { system: string; user: string } {
  const lang = LANGUAGES[r.language]
  if (!lang) throw new Error(`language ${r.language} is not offered (${Object.keys(LANGUAGES).join(', ')})`)
  const t = r.target
  const c = characterFor(t.participant)
  const who = nameOf(r, t.participant, t.author, lang)
  const speaker = c
    ? [`Speaker: ${c.name}${c.nickname ? ` (others call them ${c.nickname}; they never call themselves that)` : ''}`, c.lore ? `Who they are:\n${c.lore}` : null, c.style ? `How they speak:\n${c.style}` : null].filter(Boolean).join('\n')
    : `Speaker: ${who} (no character: speak plainly and politely)`
  const people = Object.keys(r.participants).map(p => `- ${p}: ${nameOf(r, p, p, lang)}${r.participants[p]!.kind === 'facilitator' ? ' (facilitator)' : ''}`).join('\n')
  const line = (m: SourceMessage) => `#${m.id} ${nameOf(r, m.participant, m.author, lang)} [${m.kind}${m.re.length ? `, replying to ${m.re.map(n => `#${n}`).join(' ')}` : ''}${m.addressed.length ? `, to ${m.addressed.map(p => nameOf(r, p, p, lang)).join(', ')}` : ''}]${m.truncated ? ' (beginning only)' : ''}:\n${m.text}`
  const user = [
    `Discussion: ${r.discussion.title}`,
    speaker,
    `Names:\n${people}\n- the human: ${lang.person}`,
    r.context.length ? `Earlier messages (originals, oldest first):\n\n${r.context.map(line).join('\n\n')}` : 'There are no earlier messages.',
    `Target message — write its bubble, in ${lang.name}:\n\n${line(t)}`,
  ].join('\n\n---\n\n')
  return { system: SYSTEM(lang), user }
}

// ---- the model call ------------------------------------------------------------------------

const model = () => process.env.AGHANGOUT_RENDER_MODEL || PROFILE.model
function claudeBinary(): string {
  if (process.env.AGHANGOUT_CLAUDE) return process.env.AGHANGOUT_CLAUDE
  const local = join(homedir(), '.local', 'bin', 'claude')
  for (const d of (process.env.PATH ?? '').split(':')) if (d && existsSync(join(d, 'claude'))) return join(d, 'claude')
  return local
}
const SCHEMA = { type: 'object', properties: { text: { type: 'string', minLength: 1 } }, required: ['text'], additionalProperties: false }

export interface Result {
  schema: 'ag.dialogue-result.v1'; renderer: string; voice: string; character: string | null; language: string; text: string
  usage: {
    model: string // the model that wrote the line (the costliest; Claude Code adds a small auxiliary call)
    calls: number // model calls made for it (2 when the first answer was in another language)
    models: Record<string, { costUsd: number | null; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheCreationTokens: number }>
    costUsd: number | null; costBasis: string | null; inputTokens: number | null; outputTokens: number | null; cacheReadTokens: number | null; cacheCreationTokens: number | null; durationMs: number; apiMs: number | null
  }
}

// Whether a line is in its language, by script: Japanese has kana or kanji;
// English has no kana (kanji alone may be a quoted name).
export function inLanguage(text: string, language: string): boolean {
  if (language === 'ja') return /[\u3040-\u30ff\u4e00-\u9fff]/.test(text)
  if (language === 'en') return !/[\u3040-\u30ff]/.test(text)
  return true
}

type MU = { costUSD?: number; costBasis?: string; inputTokens?: number; outputTokens?: number; cacheReadInputTokens?: number; cacheCreationInputTokens?: number }
interface Call { text: string; modelUsage: Record<string, MU>; costUsd: number; usage: Record<string, number | undefined>; apiMs: number }

async function call(system: string, user: string): Promise<Call> {
  const args = ['-p', '--model', model(), '--system-prompt', system, '--tools', '', '--strict-mcp-config', '--setting-sources', '',
    '--no-session-persistence', '--output-format', 'json', '--json-schema', JSON.stringify(SCHEMA)]
  const out = await new Promise<string>((resolve, reject) => {
    // No working directory of anyone's: the call reads nothing but its prompt.
    const child = spawn(claudeBinary(), args, { cwd: homedir(), stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env } })
    let so = '', se = ''
    const timer = setTimeout(() => child.kill('SIGTERM'), Number(process.env.AGHANGOUT_RENDER_TIMEOUT_MS ?? 180_000))
    child.stdout.on('data', d => { so += d })
    child.stderr.on('data', d => { se += d })
    child.on('error', e => { clearTimeout(timer); reject(new Error(`cannot start ${claudeBinary()}: ${e.message}`)) })
    child.on('close', code => { clearTimeout(timer); code === 0 ? resolve(so) : reject(new Error(`the model call ended with ${code ?? 'a signal'}: ${(se || so).trim().split('\n').at(-1)?.slice(0, 300) ?? ''}`)) })
    child.stdin.end(user)
  })
  let d: Record<string, unknown>
  try { d = JSON.parse(out) } catch { throw new Error(`the model call did not answer JSON: ${out.slice(0, 200)}`) }
  if (d.is_error) throw new Error(`the model call failed: ${String(d.result ?? d.subtype ?? 'unknown').slice(0, 300)}`)
  const s = d.structured_output as { text?: unknown } | undefined
  const text = typeof s?.text === 'string' ? s.text.trim() : ''
  if (!text) throw new Error('the model answered no text')
  return { text, modelUsage: (d.modelUsage ?? {}) as Record<string, MU>, costUsd: typeof d.total_cost_usd === 'number' ? d.total_cost_usd : 0, usage: (d.usage ?? {}) as Record<string, number | undefined>, apiMs: typeof d.duration_api_ms === 'number' ? d.duration_api_ms : 0 }
}

export async function render(r: Request): Promise<Result> {
  const p = prompt(r)
  const started = Date.now()
  const calls = [await call(p.system, p.user)]
  // A line in another language than asked is answered once more with the
  // mistake named (argue p5 step 5: forge's English lines came out in
  // Japanese, its style being written in Japanese terms); twice wrong fails.
  if (!inLanguage(calls[0]!.text, r.language)) {
    const lang = LANGUAGES[r.language]!.name
    calls.push(await call(p.system, `${p.user}\n\n---\n\nYour previous answer was not in ${lang}:\n${calls[0]!.text}\n\nWrite the same bubble in ${lang}.`))
    if (!inLanguage(calls[1]!.text, r.language)) throw new Error(`the model answered twice in another language than ${lang}`)
  }
  const text = calls.at(-1)!.text
  const models: Result['usage']['models'] = {}
  for (const c of calls) for (const [k, v] of Object.entries(c.modelUsage)) {
    const m = models[k] ??= { costUsd: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 }
    m.costUsd = (m.costUsd ?? 0) + (v.costUSD ?? 0); m.inputTokens += v.inputTokens ?? 0; m.outputTokens += v.outputTokens ?? 0
    m.cacheReadTokens += v.cacheReadInputTokens ?? 0; m.cacheCreationTokens += v.cacheCreationInputTokens ?? 0
  }
  const main = Object.entries(models).sort((a, b) => (b[1].costUsd ?? 0) - (a[1].costUsd ?? 0))[0]
  const basis = Object.values(calls[0]!.modelUsage).find(v => v.costBasis)?.costBasis ?? null
  const sum = (k: string) => calls.reduce((n, c) => n + (c.usage[k] ?? 0), 0)
  return {
    schema: 'ag.dialogue-result.v1', renderer: RENDERER, voice: voiceOf(r.target.participant), character: characterFor(r.target.participant)?.id ?? null, language: r.language, text,
    usage: {
      model: main?.[0] ?? model(), models, calls: calls.length,
      costUsd: calls.reduce((n, c) => n + c.costUsd, 0), costBasis: basis,
      inputTokens: sum('input_tokens'), outputTokens: sum('output_tokens'), cacheReadTokens: sum('cache_read_input_tokens'), cacheCreationTokens: sum('cache_creation_input_tokens'),
      durationMs: Date.now() - started, apiMs: calls.reduce((n, c) => n + c.apiMs, 0),
    },
  }
}

// ---- command line --------------------------------------------------------------------------

async function stdin(): Promise<string> { let s = ''; for await (const c of process.stdin) s += c; return s }
function request(raw: string): Request {
  const r = JSON.parse(raw) as Request
  if (r.schema !== 'ag.dialogue-request.v1' || !r.target || typeof r.target.text !== 'string' || !Array.isArray(r.context)) throw new Error('not an ag.dialogue-request.v1')
  return r
}

// Run as a command, also through a link (renderer-current/…): node gives
// this module its real path but argv the path it was started with.
if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
  const cmd = process.argv[2]
  try {
    if (cmd === 'describe') console.log(JSON.stringify(describe()))
    else if (cmd === 'prompt') { const p = prompt(request(await stdin())); console.log(`${p.system}\n\n=====\n\n${p.user}`) }
    else if (cmd === 'render') console.log(JSON.stringify(await render(request(await stdin()))))
    else { console.error('usage: node renderer/render.ts describe | render < request.json | prompt < request.json'); process.exit(2) }
  } catch (e) {
    console.error(`render: ${(e as Error).message}`)
    process.exit(1)
  }
}
