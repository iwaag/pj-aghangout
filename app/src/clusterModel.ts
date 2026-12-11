// The long-task dashboard's model (design B, "station timetable"; big_long_task p7). Pure functions over
// the records the page reads: signaller's recurring tasks and plans, WFE's delegations, attempts, queued jobs,
// workers and observations. Nothing here invents work: a fact that is missing is said to be missing.

// ---- what the feeds answer (only the fields used) ----
export interface Attempt {
  id: string; worker: string; workspace: string; workflow: string; run: string; lane: string; job: number
  state: string; began: string; ended: string | null; outcome: string | null; stopRequested: string | null
  decision: { id: number; by: string | null; at: string | null; action: string | null; reason: string | null } | null
}
export interface QueuedJob {
  job: number; workspace: string; workflow: string; run: string; kind: string; reason: string; state: string; created: string
  worker: string | null; admission: 'admitted' | 'deferred' | 'awaiting'; deferUntil: string | null; note: string | null
  decision: { id: number; by: string | null; at: string | null; worker: string | null; reason: string | null; reconsider: { until?: string; on?: string[] } | null } | null
}
export interface AttemptsPage { observed: string; from: string; to: string; total: number; attempts: Attempt[]; next: string | null; queued?: QueuedJob[] }
export interface Worker { id: string; label?: string; profiles?: string[] | null; state: string; at?: string | null; local?: boolean; address?: string
  // worker_gate p1: accepting new runs (workerGate.ts)
  gate?: { accepting: boolean; since: string; by: string; reason: string | null } | null; accepting?: boolean; queued?: { id: number; note: string | null }[] }
export interface Waiting { reason?: string; responsible?: string | null; since?: string }
export interface Progress { seq?: number; at?: string; op?: string; by?: string }
export interface Cycle {
  n: number; state: string; run: string | null; run_url?: string | null; plan_url?: string | null; claimed_at: string | null; ended_at: string | null; run_state: string | null
  outcome: string | null; artifact: string | string[] | null; open_question: string | null; handover_at?: string | null
  // Short display titles (signaller; ponderer supplies them with plans and hand-overs, older cycles have a backfill)
  titles?: { work?: string | null; result?: string | null; artifact?: string | null } | null
  proposed: { action?: string; at?: string; from?: string; reason?: string } | null; missing?: unknown; error?: unknown
  profiles?: TaskProfiles | null // frozen at the claim (signaller rtask_cycles.profiles)
}
export interface WorkItem {
  action: string; recipient: string; state: string; child: string | null; child_url?: string | null; situation?: string | null; worker?: string | null
  progress: Progress | null; waiting: Waiting | null; queue: unknown; hold: { kind?: string; reason?: string; since?: string; handoff?: Handoff | null } | null; observed_at?: string
}
// The person's words to a task as a whole (signaller `words`): applied_from is null until a cycle took them.
// Execution profiles of a task (signaller `profiles`): support = ponderer's own run, projects = per-project runs. null = workflow defaults.
export interface TaskProfiles { support?: string | null; projects?: Record<string, string> | null }
export interface TaskWord { id?: number | string; words: string; by?: string; source?: string; receipt?: string; given?: string; applied_from?: number | null }
export interface RecurringTask {
  id: string; url: string; title: string; name?: string | null; objective: string | null; person: string | null; label: string | null; state: string
  manifest: { ref?: string; manifest?: string; accepted_latest?: { ref?: string; version?: number; by?: string; at?: string } | null; pending?: string | null; version?: number } | null; next: { kind: string; text?: string; at?: string; cycle?: number; who?: string } | null
  owner: string | null; phase: string; phase_text: string; open_cycle: number | null
  live: { at?: string; situation?: string; execution?: string; active?: unknown[]; waiting?: Waiting | null; hold?: unknown; progress?: Progress | null; attempt_open?: boolean; queue?: unknown; worker?: string | null } | null
  work: WorkItem[]; delay: { source?: string; text?: string } | null; last_outcome: Cycle | null; cycles: Cycle[]; ended?: { by?: string; at?: string; reason?: string } | null
  // The run/stop flag (big_long_task p8): on = active, off = paused (or idle). It never touches a cycle in flight.
  // signaller's record of the person's look (expo p2); absent = not known.
  looked?: { through_cycle?: number; at?: string; by?: string; occasion?: { label?: string; ref?: string } | null } | null; since_looked?: number | null
  words?: TaskWord[] | null; words_count?: number
  profiles?: TaskProfiles | null
  run?: { on: boolean; settable: boolean; in_flight: number | null; then: string; finish_proposed: string | null } | null
}
// The person: the listing's (WFE's) person; the task's stored one only when none is known. Any `who` that is not an
// agent identity (signaller, ponderer, warden, curator, summoner, omni-agent, *-agent, a project of the cluster) is the person.
let listingPerson: string | null = null
let clusterProjects = new Set<string>()
export const setPerson = (p: string | null) => { listingPerson = p }
export const setProjects = (ids: Iterable<string>) => { clusterProjects = new Set(ids) }
const AGENTS = new Set(['signaller', 'ponderer', 'warden', 'curator', 'summoner', 'omni-agent', 'omni', 'coordination', 'recovery'])
export const isPerson = (who: string | null | undefined): boolean => !!who && !AGENTS.has(who) && !/-agent$/.test(who) && !clusterProjects.has(who)
export const personOf = (t: { person: string | null }): string => listingPerson ?? t.person ?? 'the owner'
export const FREE = '空き次第'
// 「v<N> 承認済み・サイクル <n> から適用」: signaller's own words (manifest.pending), else built from accepted_latest and the next cycle.
export function pendingLine(t: RecurringTask): string | null {
  const m = t.manifest
  if (!m?.pending) return null
  const v = m.accepted_latest?.version
  const n = t.next?.cycle
  return v != null && n != null ? `v${v} 承認済み・サイクル ${n} から適用` : m.pending
}
// 「サイクル N まで確認済み（<label>）・その後 M サイクル」, or 「まだ確認していない」 when signaller says null; undefined when the field is absent (not known).
export function lookedLine(t: RecurringTask): { text: string; ref: string | null; none: boolean } | null {
  if (t.looked === undefined) return null
  if (t.looked === null) return { text: 'まだ確認していない', ref: null, none: true }
  const n = t.looked.through_cycle, label = t.looked.occasion?.label, ref = t.looked.occasion?.ref
  const since = typeof t.since_looked === 'number' ? (t.since_looked === 0 ? '・その後なし' : `・その後 ${t.since_looked} サイクル`) : ''
  return { text: `サイクル ${n ?? '?'} まで確認済み${label ? `（${label}）` : ''}${since}`, ref: typeof ref === 'string' && /^https?:\/\//.test(ref) ? ref : null, none: false }
}
export interface Overview { at: string; tasks: RecurringTask[] }
export interface Plan {
  run: string; view?: string; objective?: string | null; next_decision?: string | null; first_result?: string | null
  waits?: { action?: string; owner?: string; last_fact?: string; check_at?: string | null; check_rule?: string | null; child_url?: string | null }[]
  next?: { text?: string } | null
}
export interface Delegation { id: string; node: string; state: string; dispatched?: { at?: string } | null; child?: { workspace: string; workflow: string; run: string } | null }
export interface Observation {
  identity?: { workspace: string; workflow: string; run: string }; situation?: string; updated?: string
  execution?: { state?: string; ready?: string[]; active?: string[]; blocked?: string[]; waiting?: string[] }
  hold?: unknown; attempts?: { open?: unknown }; queue?: { job?: number | null }; waiting?: Waiting | null; progress?: Progress | null
  inputs?: { questions?: unknown[] }
}

// ---- time: one local convention throughout ----
export const ZONE = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time' } catch { return 'local time' } })()
const pad = (n: number) => String(n).padStart(2, '0')
export function fmtTime(iso: string | number | null | undefined, withDate = true): string {
  if (iso === null || iso === undefined || iso === '') return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  const t = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  return withDate ? `${d.getMonth() + 1}/${d.getDate()} ${t}` : t
}
export function fmtDuration(ms: number): string {
  const m = Math.round(ms / 60000)
  if (m < 1) return `${Math.max(1, Math.round(ms / 1000))} s`
  if (m < 90) return `${m} min`
  const h = Math.floor(m / 60)
  return h < 48 ? `${h} h ${pad(m % 60)} min` : `${Math.floor(h / 24)} d ${h % 24} h`
}
export const WEEKDAY = ['日', '月', '火', '水', '木', '金', '土']
export const DAY = 86_400_000
export const SPAN_DAYS = 7
export function localMidnight(ms: number): number { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime() }
// The view on entry: seven local days, today the fifth, so the last four days, now and two upcoming days show.
export function initialViewStart(now: number): number { return localMidnight(now - 4 * DAY + DAY / 2) }
export function addDays(ms: number, n: number): number { const d = new Date(ms); d.setDate(d.getDate() + n); d.setHours(0, 0, 0, 0); return d.getTime() }

// ---- attribution: by recorded cycle and delegation relationships only ----
export const runKey = (workspace: string, workflow: string, run: string) => `${workspace}/${workflow}/${run}`
export interface Relation { task: string; title: string; cycle: number; role: 'planning' | 'delegated'; action?: string; color: string; work: string | null }
export const TASK_COLORS = ['#5fb8ff', '#5fe08a', '#ffb23e', '#ff7fb6', '#b99cff', '#4fd6d0']
export const KIND_COLOR = { oneoff: '#c8b48a', coordination: '#7d7262', conversation: '#a3a8b8' }
export function shortTitle(t: RecurringTask): string {
  const s = t.name || t.id.replace(/-cycles$/, '')
  return s.length <= 18 ? s : s.slice(0, 17) + '…'
}
export function taskColors(tasks: RecurringTask[]): Map<string, string> {
  const m = new Map<string, string>()
  orderTasks(tasks).forEach((t, i) => m.set(t.id, TASK_COLORS[i % TASK_COLORS.length]!))
  return m
}
export function relations(tasks: RecurringTask[], delegations: Map<string, Delegation[]>, colors: Map<string, string>): Map<string, Relation> {
  const out = new Map<string, Relation>()
  for (const t of tasks) {
    const color = colors.get(t.id) ?? TASK_COLORS[0]!
    for (const c of t.cycles) {
      if (!c.run) continue
      const work = c.titles?.work ?? null
      out.set(c.run, { task: t.id, title: shortTitle(t), cycle: c.n, role: 'planning', color, work })
      for (const d of delegations.get(c.run) ?? []) if (d.child) out.set(runKey(d.child.workspace, d.child.workflow, d.child.run), { task: t.id, title: shortTitle(t), cycle: c.n, role: 'delegated', action: d.node, color, work })
    }
    const openWork = t.cycles.find(c => c.n === t.open_cycle)?.titles?.work ?? null
    for (const w of t.work) if (w.child && t.open_cycle !== null && !out.has(w.child)) out.set(w.child, { task: t.id, title: shortTitle(t), cycle: t.open_cycle, role: 'delegated', action: w.action, color, work: openWork })
  }
  return out
}
export type Kind = 'task' | 'oneoff' | 'coordination' | 'conversation'
export function kindOf(a: { lane: string; workspace: string; workflow: string; run: string }, rel: Map<string, Relation>): Kind {
  if (rel.has(runKey(a.workspace, a.workflow, a.run))) return 'task'
  if (a.lane === 'coordination') return 'coordination'
  if (a.lane === 'conversation') return 'conversation'
  return 'oneoff'
}
export function attemptLabel(a: Attempt, rel: Map<string, Relation>): string {
  const r = rel.get(runKey(a.workspace, a.workflow, a.run))
  const run = `${a.workspace}/${a.workflow}/${a.run.replace(/^run-/, '')}`
  if (r) return `${r.title} c${r.cycle} · ${r.role === 'planning' ? 'plan' : r.action ?? a.workflow} · ${run}`
  return run
}

// ---- attempts: dedupe, states, counters ----
export type BarState = 'running' | 'completed' | 'interrupted' | 'unknown'
export function barState(a: Attempt): BarState {
  if (!a.ended) return 'running'
  if (a.outcome === 'interrupted') return 'interrupted'
  if (a.outcome === 'exited' || a.outcome === 'completed') return 'completed'
  return 'unknown'
}
// One attempt per id: a later observation replaces an earlier one (an open attempt's end arrives later).
export function merge(into: Map<string, { a: Attempt; seen: string }>, page: AttemptsPage) {
  for (const a of page.attempts) {
    const had = into.get(a.id)
    if (!had || had.seen <= page.observed) into.set(a.id, { a, seen: page.observed })
  }
}
export function overlaps(a: Attempt, from: number, to: number, observed: number): boolean {
  const s = Date.parse(a.began), e = a.ended ? Date.parse(a.ended) : observed
  return s < to && e >= from
}
export function counters(attempts: Attempt[], queued: QueuedJob[], from: number, to: number, observed: number) {
  const inView = attempts.filter(a => overlaps(a, from, to, observed))
  return {
    running: attempts.filter(a => !a.ended).length,
    queued: queued.length,
    completed: inView.filter(a => barState(a) === 'completed').length,
    interrupted: inView.filter(a => barState(a) === 'interrupted').length,
    unknown: inView.filter(a => barState(a) === 'unknown').length,
  }
}

// ---- geometry ----
export const pct = (ms: number, start: number, span: number) => (Math.max(0, Math.min(span, ms - start)) / span) * 100
export interface Placed { a: Attempt; left: number; width: number; track: number; clipL: boolean; clipR: boolean; form: 'bar' | 'block' | 'marker' }
// A drawn item: one attempt, or several short ones on one track that would cover each other at this scale
// (shown as one selectable "×n" marker; each is listed with its own times when selected).
export interface Drawn { items: Placed[]; left: number; width: number; track: number }
// Tracks: attempts that actually overlap in time never share one; packing uses actual intervals only, so a
// burst of sequential short attempts stays on one track. The drawn width is the actual one, with no minimum.
export function place(attempts: Attempt[], start: number, span: number, observed: number, markerPct = 1.6): { drawn: Drawn[]; tracks: number; count: number } {
  const end = start + span
  const sorted = attempts.filter(a => overlaps(a, start, end, observed)).sort((x, y) => x.began.localeCompare(y.began) || x.id.localeCompare(y.id))
  const lastEnd: number[] = []
  const placed: Placed[] = []
  for (const a of sorted) {
    const s = Date.parse(a.began), e = a.ended ? Date.parse(a.ended) : observed
    const left = pct(s, start, span), right = pct(e, start, span), width = right - left
    const form: Placed['form'] = width >= 6 ? 'bar' : width >= 0.35 ? 'block' : 'marker'
    let track = lastEnd.findIndex(x => x <= s)
    if (track < 0) { track = lastEnd.length; lastEnd.push(0) }
    lastEnd[track] = e
    placed.push({ a, left, width, track, clipL: s < start, clipR: e > end, form })
  }
  const drawn: Drawn[] = []
  const open = new Map<number, Drawn>()
  for (const p of placed) {
    const g = open.get(p.track)
    const visualEnd = (d: Drawn) => d.left + Math.max(d.width, markerPct)
    if (g && p.form === 'marker' && g.items.every(i => i.form === 'marker') && p.left < visualEnd(g)) {
      g.items.push(p)
      g.width = Math.max(g.left + g.width, p.left + p.width) - g.left
    } else {
      const d: Drawn = { items: [p], left: p.left, width: p.width, track: p.track }
      drawn.push(d); open.set(p.track, d)
    }
  }
  return { drawn, tracks: Math.max(1, lastEnd.length), count: placed.length }
}

// ---- the owner's account of each task ----
export function orderTasks(tasks: RecurringTask[]): RecurringTask[] {
  const rank = (t: RecurringTask) => (t.state === 'ended' ? 1 : 0)
  return [...tasks].sort((a, b) => rank(a) - rank(b))
}
export const isMain = (t: RecurringTask) => t.state !== 'ended'
export function firstUrl(v: string | string[] | null | undefined): string | null {
  const all = Array.isArray(v) ? v.join(' ') : v ?? ''
  return /https?:\/\/[^\s)\]]+/.exec(all)?.[0] ?? null
}
export function headline(text: string | null | undefined, max = 140): string {
  if (!text) return ''
  const s = text.replace(/\s+/g, ' ').trim()
  const cut = /^(.{24,}?)(?:[.;](?:\s|$)|:\s|\s—\s|。)/.exec(s)?.[1] ?? s
  return cut.length > max ? cut.slice(0, max - 1) + '…' : cut
}
export const cycleObjective = (text: string | null | undefined) => (text ?? '').replace(/^Cycle \d+ of [\w-]+:\s*/i, '')
export function settled(t: RecurringTask, n = 4): Cycle[] {
  return t.cycles.filter(c => c.state === 'ended' && c.outcome).sort((a, b) => a.n - b.n).slice(-n)
}

// A stall (要確認): an unfinished run with no ready work, no active attempt, no queued continuation, nobody
// responsible and no recorded wake condition, on fresh evidence. A timed trigger, a pending question or review,
// or an assigned recovery is a named next move instead. An old timestamp alone is never a stall.
export const FRESH_MS = 3 * 60_000
export interface Attention { run: string; url: string; blocked: string[]; since: string | null; lastProgress: string | null; why: string }
export function stalled(o: Observation, observedAt: number, now: number, wake: string | null): Attention | null {
  if (now - observedAt > FRESH_MS) return null
  const ex = o.execution ?? {}
  const finished = ['completed', 'cancelled'].includes(ex.state ?? '') || ['completed', 'cancelled'].includes(o.situation ?? '')
  if (finished) return null
  if ((ex.ready?.length ?? 0) > 0 || (ex.active?.length ?? 0) > 0) return null
  if (o.attempts?.open) return null
  if (o.queue?.job !== null && o.queue?.job !== undefined) return null
  const resp = o.waiting?.responsible ?? null
  if (resp && resp !== 'none') return null
  if ((o.inputs?.questions?.length ?? 0) > 0) return null
  if (o.hold) return null
  if (wake) return null
  const id = o.identity
  if (!id) return null
  return {
    run: runKey(id.workspace, id.workflow, id.run), url: wfeRunUrl(id.workspace, id.workflow, id.run),
    blocked: ex.blocked ?? [], since: o.waiting?.since ?? null, lastProgress: o.progress?.at ?? null,
    why: `${o.waiting?.reason ?? ex.state ?? 'stopped'}; nothing ready, no attempt, nothing queued, nobody responsible, no time to look again`,
  }
}
export function wfeRunUrl(workspace: string, workflow: string, run: string): string {
  return `/wfe/#/ws/${encodeURIComponent(workspace)}/run/${encodeURIComponent(workflow)}/${encodeURIComponent(run)}`
}
export function splitKey(k: string): [string, string, string] | null {
  const m = /^([^/]+)\/([^/]+)\/([^/]+)$/.exec(k)
  return m ? [m[1]!, m[2]!, m[3]!] : null
}

// Who acts next and whether the owner must. `person` is the owner; any other actor is named with its move.
export interface Account { now: string; who: string; next: string; act: 'yes' | 'no' | 'check'; actWhy: string }
export function account(t: RecurringTask, plan: Plan | null, attention: Attention[], running: Attempt[], queued: QueuedJob[]): Account {
  const person = personOf(t)
  const nx = t.next
  if (t.state === 'ended') return { now: `終了 — ${t.ended?.reason ?? nx?.text ?? 'reason not recorded'}`, who: '—', next: 'nothing follows', act: 'no', actWhy: 'the task has ended' }
  if (t.state === 'paused' || t.state === 'idle') {
    // The flag is off. A cycle in flight still reads as what it is doing; only what follows it is withheld.
    if (t.open_cycle !== null) {
      const a = account({ ...t, state: 'active' }, plan, attention, running, queued)
      return { ...a, now: `${a.now} · このサイクルで停止`, next: `${a.next} — 次の cycle は発行しません` }
    }
    const fin = t.run?.finish_proposed
    return { now: `停止中 — ${t.state === 'idle' ? '未開始: 実行にすると最初の cycle を始めます' : '次の cycle は発行されません'}`, who: fin ? 'あなた' : '—',
      next: fin ? `ponderer の終了提案: ${fin}` : wouldHave(t) ?? nx?.text ?? '—', act: fin ? 'yes' : 'no', actWhy: fin ? `${person} decides: running it ends the task` : 'stopped by the flag' }
  }
  if (attention.length) {
    const a = attention[0]!
    return { now: `cycle ${t.open_cycle}: ${plan?.objective ? headline(cycleObjective(plan.objective), 200) : 'its objective is not readable'}`, who: 'nobody (recorded)', next: `${a.run} stopped with ${a.blocked.length ? `blocked step ${a.blocked.join(', ')}` : 'no blocked step recorded'}; no one is responsible`, act: 'check', actWhy: '要確認: work cannot continue by itself' }
  }
  if (t.open_cycle !== null) {
    const doing = running.length ? `running on ${[...new Set(running.map(r => r.worker))].join(', ')} since ${fmtTime(running[0]!.began)}`
      : queued.length ? `queued: ${queuedWords(queued[0]!)}` : null
    const w = t.work.find(x => x.state !== 'settled' && x.state !== 'closed')
    const resp = w?.waiting?.responsible ?? t.live?.waiting?.responsible ?? null
    const who = resp === 'recovery' ? 'recovery (warden, Observer)' : resp?.startsWith('delegation:') ? (w?.recipient ?? 'the child run') : resp && resp !== 'none' ? resp : (t.owner ?? 'ponderer')
    const waitText = w ? `${w.recipient} ${w.child ? `(${w.child.split('/').slice(1).join('/')})` : ''}: ${doing ?? w.waiting?.reason ?? w.situation ?? 'state not recorded'}` : doing ?? t.live?.waiting?.reason ?? t.phase_text
    const check = plan?.waits?.find(x => x.check_at)?.check_at
    return {
      now: `cycle ${t.open_cycle}: ${plan?.objective ? headline(cycleObjective(plan.objective), 200) : 'objective not readable (plan unavailable)'}`,
      who, next: `${waitText}${plan?.next_decision ? ` → then ${plan.next_decision}` : ''}${check ? ` (looks again ${fmtTime(check)})` : ''}`,
      act: isPerson(who) || isPerson(nx?.who) ? 'yes' : 'no', actWhy: isPerson(who) ? `${person} owes the next move` : `${who} owes the next move`,
    }
  }
  if (nx?.kind === 'time') return { now: `between cycles — cycle ${nx.cycle} is scheduled`, who: 'signaller (time trigger), then ponderer', next: `cycle ${nx.cycle} at ${fmtTime(nx.at)}`, act: 'no', actWhy: 'a timed trigger is recorded' }
  if (nx?.kind === 'free') return { now: `between cycles — cycle ${nx.cycle ?? ''} starts when the cluster is free`, who: 'signaller (free pace), then ponderer', next: `cycle ${nx.cycle ?? ''} ${FREE}`, act: 'no', actWhy: 'the next cycle follows as soon as the cluster is free' }
  if (nx?.kind === 'event') return { now: `between cycles — waiting for an event`, who: 'signaller (event trigger)', next: nx.text ?? 'event not named', act: 'no', actWhy: 'an event trigger is recorded' }
  if (nx && ['decision', 'finish', 'incident', 'handover', 'start'].includes(nx.kind)) {
    const who = isPerson(nx.who ?? t.owner ?? person) ? 'あなた' : (nx.who ?? t.owner ?? person)
    return { now: nx.text ?? t.phase_text, who, next: nx.text ?? '—', act: who === 'あなた' ? 'yes' : 'no', actWhy: who === 'あなた' ? `${person} decides` : `${who} decides` }
  }
  return { now: t.phase_text, who: t.owner ?? 'not recorded', next: nx?.text ?? 'the next move is not recorded', act: isPerson(t.owner) ? 'yes' : 'no', actWhy: t.owner ? `${t.owner} owes the next move` : 'nobody is recorded' }
}
export function queuedWords(j: QueuedJob): string {
  if (j.admission === 'deferred') return `deferred${j.deferUntil ? ` until ${fmtTime(j.deferUntil)}` : ''}${j.decision?.reconsider?.on?.length ? ` or on ${j.decision.reconsider.on.join(', ')}` : ''}: ${j.decision?.reason ?? 'reason not recorded'}`
  if (j.admission === 'admitted') return `admitted on ${j.decision?.worker ?? j.worker ?? 'its node'}; starts when it next claims`
  return `awaiting warden's decision${j.note ? ` (${j.note})` : ''}`
}

// Known future events: timed triggers and deferrals' reconsiderations. A condition without a time stays in the card.
export interface Future { at: number; text: string; href: string; worker: string | null; color: string; stopped?: boolean }
export function futures(tasks: RecurringTask[], queued: QueuedJob[], colors: Map<string, string>, rel: Map<string, Relation>, plans: Map<string, Plan>): Future[] {
  const out: Future[] = []
  for (const t of tasks) {
    if (t.state !== 'active' && t.state !== 'paused') continue
    const stopped = t.state === 'paused'
    if (t.next?.kind === 'time' && t.next.at) out.push({ at: Date.parse(t.next.at), text: `${shortTitle(t)} cycle ${t.next.cycle}: ${stopped ? '停止中 — 発行されません' : 'time trigger'}`, href: t.url, worker: null, color: colors.get(t.id) ?? TASK_COLORS[0]!, stopped })
    const open = t.cycles.find(c => c.n === t.open_cycle)
    const p = open?.run ? plans.get(open.run) : undefined
    for (const w of p?.waits ?? []) if (w.check_at) out.push({ at: Date.parse(w.check_at), text: `${shortTitle(t)} cycle ${t.open_cycle}: ponderer looks again at ${w.action ?? 'its wait'}`, href: p?.view ?? t.url, worker: null, color: colors.get(t.id) ?? TASK_COLORS[0]! })
  }
  for (const j of queued) {
    if (!j.deferUntil) continue
    const r = rel.get(runKey(j.workspace, j.workflow, j.run))
    out.push({ at: Date.parse(j.deferUntil), text: `${j.workspace}/${j.workflow}/${j.run}: warden reconsiders (decision ${j.decision?.id ?? '?'})`, href: wfeRunUrl(j.workspace, j.workflow, j.run), worker: j.decision?.worker ?? null, color: r?.color ?? KIND_COLOR.oneoff })
  }
  return out.filter(f => Number.isFinite(f.at))
}

// ======== Simple mode (big_long_task p7 ex1): one sentence, one state and one result per task; named tickets ========
export const taskName = (t: RecurringTask) => t.name || t.id.replace(/-cycles$/, '')
export type Tone = 'attn' | 'ask' | 'recover' | 'run' | 'queue' | 'go' | 'sched' | 'idle' | 'ended'
export interface SimpleState { word: string; tone: Tone; reason: string | null; link: { href: string; text: string } | null }
// The card's one state. Order matters: what needs the owner first, then what is moving, then what is waiting.
// failure_farming p2: an interrupted hold handed to a person (`wfe run handoff`): who, what they must do, what runs then.
export interface Handoff { to?: string; needs?: string; then?: string | null; by?: string; at?: string }
export function simpleState(t: RecurringTask, attention: Attention[], running: Attempt[], queued: QueuedJob[], obs: Observation[], now: number): SimpleState {
  const person = personOf(t)
  const st = (word: string, tone: Tone, reason: string | null = null, link: SimpleState['link'] = null): SimpleState => ({ word, tone, reason, link })
  if (t.state === 'ended') return st('終了', 'ended')
  if (t.state === 'paused' || t.state === 'idle') {
    // The flag is off (big_long_task p8): a cycle in flight keeps its own state; nothing in flight reads 停止中.
    if (t.open_cycle !== null) {
      const a = simpleState({ ...t, state: 'active' }, attention, running, queued, obs, now)
      return { ...a, reason: `${a.reason ? `${a.reason} · ` : ''}このサイクルで停止` }
    }
    if (t.state === 'idle') return st('停止中', 'idle', '未開始 — 実行にすると最初の cycle を始めます')
    return st('停止中', 'idle', wouldHave(t, now))
  }
  if (attention.length) return st('要確認', 'attn', '再開する担当なし', { href: attention[0]!.url, text: '止まっている実行を見る' })
  const q = obs.find(o => (o.inputs?.questions?.length ?? 0) > 0)
  if (q?.identity) return st('回答待ち', 'ask', 'あなたへの質問があります', { href: wfeRunUrl(q.identity.workspace, q.identity.workflow, q.identity.run), text: '回答する' })
  if (t.next?.kind === 'decision' && isPerson(t.next.who)) return st('回答待ち', 'ask', 'あなたの判断を待っています', { href: t.url, text: '回答する' })
  if (running.length) return st('作業中', 'run', `${[...new Set(running.map(r => r.worker))].join('・')} で実行中`)
  if (queued.length) return st('待機中', 'queue', queued[0]!.admission === 'deferred' && queued[0]!.deferUntil ? `${fmtTime(queued[0]!.deferUntil, false)} まで保留` : '実行の割り当て待ち')
  const w = t.work.find(x => x.state !== 'settled' && x.state !== 'closed')
  const resp = w?.waiting?.responsible ?? t.live?.waiting?.responsible ?? null
  const handed = w?.hold?.handoff ?? ((t.live?.hold ?? null) as { handoff?: Handoff | null } | null)?.handoff ?? null
  if (t.open_cycle !== null && handed) return st('要対応', 'attn', `${handed.to ?? person} の対応が必要: ${handed.needs ?? ''}`, w?.child_url ? { href: w.child_url, text: '対応内容を見る' } : null)
  if (t.open_cycle !== null && (resp === 'recovery' || w?.hold)) {
    const since = w?.hold?.since ?? w?.waiting?.since ?? null
    return st('復旧待ち', 'recover', since ? `${fmtTime(since, sameDay(since, now) ? false : true)} に中断 · 再開は未確認` : '中断 · 再開は未確認')
  }
  if (t.open_cycle !== null) return st('進行中', 'go', w ? '委任先の作業待ち' : null)
  if (t.next?.kind === 'time' && t.next.at) return st('次回予定', 'sched', `${fmtTime(t.next.at, !sameDay(t.next.at, now))} に開始`)
  if (t.next?.kind === 'free') return st('次回予定', 'sched', `サイクル ${t.next.cycle ?? ''} は${FREE}`)
  if (t.next?.kind === 'event') return st('次回待ち', 'sched', 'きっかけの到着待ち')
  return st('判断待ち', 'idle', t.owner && t.owner !== person ? `${t.owner} が次を決めます` : null)
}
// What the next step would have been, for a task whose flag is off and that has nothing in flight.
export function wouldHave(t: RecurringTask, now = Date.now()): string | null {
  const nx = t.next
  if (t.run?.finish_proposed) return 'ponderer が終了を提案しています'
  if (nx?.kind === 'time' && nx.at) return Date.parse(nx.at) <= now ? `次回は ${fmtTime(nx.at, !sameDay(nx.at, now))} の予定でした（実行にするとすぐ始まります）` : `次回は ${fmtTime(nx.at, !sameDay(nx.at, now))} の予定でした`
  if (nx?.kind === 'free') return `次回は ${FREE}でした（実行にするとすぐ始まります）`
  if (nx?.kind === 'event') return 'きっかけ待ちでした'
  if (nx?.kind === 'decision') return `${isPerson(nx.who) ? 'あなた' : nx.who ?? '誰か'}の判断待ちでした`
  return null
}
// The switch's words: what turning it on or off does now, in the owner's terms.
export function runSwitch(t: RecurringTask, now = Date.now()): { on: boolean; settable: boolean; title: string; finish: string | null } {
  const on = t.run ? t.run.on : t.state === 'active'
  const settable = t.run ? t.run.settable : t.state !== 'ended'
  const finish = t.run?.finish_proposed ?? null
  const inFlight = t.open_cycle !== null
  const title = !settable ? '終了したタスク'
    : on ? `実行中 — 停止にすると${inFlight ? `今の cycle ${t.open_cycle} は最後まで進み、` : ''}次の cycle を発行しません`
    : finish ? `停止中 — 実行にすると ponderer の提案どおり終了します: ${finish}`
    : t.state === 'idle' ? '停止中（未開始） — 実行にすると最初の cycle をすぐに始めます'
    : inFlight ? `停止中 — cycle ${t.open_cycle} は進行中。実行にすると、その後の次の cycle が予定どおり発行されます`
    : `停止中 — 実行にすると次の cycle を${t.next?.kind === 'time' && t.next.at ? (Date.parse(t.next.at) <= now ? 'すぐに' : ` ${fmtTime(t.next.at, !sameDay(t.next.at, now))} に`) : t.next?.kind === 'event' ? 'きっかけが来たときに' : t.next?.kind === 'decision' ? '判断のあとに' : '予定どおり'}発行します`
  return { on, settable, title, finish }
}
export function sameDay(iso: string | number, now: number): boolean { return new Date(iso).toDateString() === new Date(now).toDateString() }
// The latest settled artifact, named. A missing title keeps the actual link usable.
export function latestResult(t: RecurringTask): { href: string; text: string; n: number } | null {
  const c = [...t.cycles].filter(x => x.state === 'ended' && x.outcome).sort((a, b) => b.n - a.n)[0]
  if (!c) return null
  const href = firstUrl(c.artifact) ?? c.run_url
  if (!href) return null
  return { href, text: c.titles?.artifact || c.titles?.result || `cycle ${c.n} の成果を開く`, n: c.n }
}
// The one line of current work: the open cycle's title; between cycles, what comes next.
export function currentWork(t: RecurringTask, now: number): { text: string; known: boolean } {
  if (t.open_cycle !== null) {
    const c = t.cycles.find(x => x.n === t.open_cycle)
    return c?.titles?.work ? { text: c.titles.work, known: true } : { text: `cycle ${t.open_cycle}（作業名は未記録）`, known: false }
  }
  if (t.state === 'ended') return { text: '終了したタスク', known: true }
  const last = latestResult(t)
  if (t.state === 'paused' || t.state === 'idle') return last ? { text: `cycle ${last.n} を終えて停止中`, known: true } : { text: '停止中（未開始）', known: true }
  if (t.next?.kind === 'time' && t.next.at) return { text: `次の cycle ${t.next.cycle ?? ''} を ${fmtTime(t.next.at, !sameDay(t.next.at, now))} に始める`, known: true }
  if (t.next?.kind === 'free') return { text: `次の cycle ${t.next.cycle ?? ''} を${FREE}始める`, known: true }
  return last ? { text: `cycle ${last.n} を終えたところ`, known: true } : { text: '最初の cycle を待っています', known: true }
}

// ---- the simple timetable ----
export type Scale = '6h' | 'today' | '7d'
export const SCALES: Record<Scale, string> = { '6h': '6時間', today: '今日', '7d': '7日' }
// The window for a scale, ending at the anchor (null: now). 6 h keeps a little room after now for the next trigger.
export function scaleWindow(scale: Scale, now: number, anchor: number | null): { start: number; end: number } {
  if (scale === '6h') { const e = (anchor ?? now) + 40 * 60_000; return { start: e - 6 * 3600_000 - 40 * 60_000, end: e } }
  const day = localMidnight(anchor ?? now)
  if (scale === 'today') return { start: day, end: addDays(day, 1) }
  return { start: addDays(day, -6), end: addDays(day, 1) }
}
export function shiftAnchor(scale: Scale, now: number, anchor: number | null, dir: -1 | 1): number | null {
  const base = anchor ?? now
  const next = scale === '6h' ? base + dir * 6 * 3600_000 : addDays(base, dir * (scale === 'today' ? 1 : 7)) + DAY / 2
  return next >= now ? null : next
}
// group: what runs belong together for a summary (a recurring task, or one project's ordinary requests); cycle: the task cycle when known.
export interface WorkRef { key: string; label: string; color: string; kind: Kind; task: string | null; href: string; planning?: boolean; group?: string; groupName?: string; cycle?: number }
export interface Span { work: WorkRef; worker: string; start: number; end: number; open: boolean; state: BarState; attempts: Attempt[]; members?: Span[] }
// One span per stretch of the same work on the same worker; retries are joined only when the gap between them is
// small at this scale, so separate executions with idle time between them stay separate.
export function spans(attempts: Attempt[], workOf: (a: Attempt) => WorkRef, from: number, to: number, observed: number, span: number): Span[] {
  const gapMax = Math.max(2 * 60_000, span * 0.0025)
  const by = new Map<string, Attempt[]>()
  for (const a of attempts) {
    if (!overlaps(a, from, to, observed)) continue
    const k = `${a.worker}|${runKey(a.workspace, a.workflow, a.run)}`
    by.set(k, [...(by.get(k) ?? []), a])
  }
  const out: Span[] = []
  for (const xs of by.values()) {
    xs.sort((x, y) => x.began.localeCompare(y.began))
    let cur: Span | null = null
    for (const a of xs) {
      const s = Date.parse(a.began), e = a.ended ? Date.parse(a.ended) : observed
      if (cur && s - cur.end <= gapMax) { cur.end = Math.max(cur.end, e); cur.attempts.push(a); cur.open ||= !a.ended; cur.state = cur.open ? 'running' : barState(a) }
      else { cur = { work: workOf(a), worker: a.worker, start: s, end: e, open: !a.ended, state: barState(a), attempts: [a] }; out.push(cur) }
    }
  }
  return out
}
// Placement in pixels: named work first (tasks in card order, then ordinary requests, recent first). A ticket
// whose label fits inside its interval carries it inside; otherwise the label sits beside the mark. Space after
// each named ticket is reserved for a drill-down; an item that finds no free place on any track is listed
// behind the drill-down of the nearest named ticket on the same worker, and drawn only as a tick.
export interface Ticket { s: Span; track: number; x: number; w: number; labelAt: 'in' | 'right' | 'left'; extra: Span[] }
export function layoutTickets(xs: Span[], toPx: (ms: number) => number, laneW: number, measure: (t: string) => number, rank: (s: Span) => number, maxTracks = 4): { tickets: Ticket[]; ticks: Span[]; tracks: number } {
  const order = [...xs].sort((a, b) => rank(a) - rank(b) || b.end - a.end)
  const busy: [number, number][][] = Array.from({ length: maxTracks }, () => [])
  const busyTime: [number, number][][] = Array.from({ length: maxTracks }, () => [])
  const tickets: Ticket[] = [], excess: Span[] = []
  const RESERVE = 30, GAP = 6, LAMP = 16
  for (const s of order) {
    const x = toPx(s.start), w = Math.max(6, toPx(s.end) - x)
    const lw = measure(s.work.label) + LAMP + 12
    // where the label can go: inside when it fits, else beside the mark (right first, then left)
    type Opt = [Ticket['labelAt'], number, number]
    const beside: Opt[] = [['right', x, x + w + 4 + lw - LAMP + RESERVE], ['left', x - 4 - lw + LAMP - RESERVE, x + w]]
    const options: Opt[] = w >= lw ? [['in', x, x + w + RESERVE]] : beside.filter(([k, a, b]) => k === 'right' ? b - RESERVE <= laneW + 1 : a >= 0)
    let placed = false
    for (let t = 0; t < maxTracks && !placed; t++) {
      if (!busyTime[t]!.every(([p, q]) => s.end <= p || s.start >= q)) continue
      const o = options.find(([, a, b]) => busy[t]!.every(([p, q]) => b + GAP <= p || a >= q + GAP))
      if (!o) continue
      busy[t]!.push([o[1], o[2]]); busyTime[t]!.push([s.start, s.end])
      tickets.push({ s, track: t, x, w, labelAt: o[0], extra: [] })
      placed = true
    }
    if (!placed) excess.push(s)
  }
  for (const e of excess) {
    const mid = (e.start + e.end) / 2
    const near = tickets.filter(t => t.s.worker === e.worker).sort((p, q) => Math.abs((p.s.start + p.s.end) / 2 - mid) - Math.abs((q.s.start + q.s.end) / 2 - mid))[0]
    near?.extra.push(e)
  }
  const used = tickets.reduce((m, t) => Math.max(m, t.track + 1), 1)
  return { tickets, ticks: excess, tracks: used }
}

// ---- summaries and the vertical budget ----
// Summary rule: on one worker, consecutive spans of one group (a recurring task's runs, or one project's ordinary
// requests) that are too narrow at this scale to carry their own label, and whose gaps are at most GAP_PX apart,
// become one summary span when there are at least MIN_MEMBERS of them. A span wide enough for its label stays alone.
export const SUMMARY_GAP_PX = 40, SUMMARY_MIN = 3
export function summarize(xs: Span[], toPx: (ms: number) => number, measure: (t: string) => number): Span[] {
  const out: Span[] = []
  const groups = new Map<string, Span[]>()
  for (const s of xs) {
    const narrow = !!s.work.group && toPx(s.end) - toPx(s.start) < measure(s.work.label) + 28
    if (!narrow) { out.push(s); continue }
    const k = `${s.worker}|${s.work.group}`
    groups.set(k, [...(groups.get(k) ?? []), s])
  }
  const hhmm = (ms: number) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
  const flush = (chain: Span[]) => {
    if (chain.length < SUMMARY_MIN) { out.push(...chain); return }
    const first = chain[0]!, w = first.work
    const cycles = chain.map(c => c.work.cycle).filter((n): n is number => n !== undefined)
    const known = w.task && cycles.length === chain.length
    const lo = Math.min(...cycles), hi = Math.max(...cycles)
    const label = known
      ? `${w.groupName} · サイクル ${lo === hi ? lo : `${lo}–${hi}`}（${chain.length} 件）`
      : `${w.groupName} · ${chain.length} 件 ${hhmm(first.start)}–${hhmm(Math.max(...chain.map(c => c.end)))}`
    const open = chain.some(c => c.open)
    const last = chain[chain.length - 1]!
    const state: BarState = open ? 'running' : chain.some(c => c.state === 'interrupted') ? 'interrupted' : last.state
    out.push({ work: { key: `sum:${w.group}`, label, color: w.color, kind: w.kind, task: w.task, href: '', group: w.group, groupName: w.groupName }, worker: first.worker, start: first.start, end: Math.max(...chain.map(c => c.end)), open, state, attempts: chain.flatMap(c => c.attempts), members: chain })
  }
  for (const g of groups.values()) {
    g.sort((a, b) => a.start - b.start)
    let chain: Span[] = [], end = 0
    for (const s of g) {
      if (chain.length && toPx(s.start) - toPx(end) > SUMMARY_GAP_PX) { flush(chain); chain = [] }
      chain.push(s); end = Math.max(chain.length === 1 ? 0 : end, s.end)
    }
    flush(chain)
  }
  return out
}
// The vertical budget of the timetable is shared among the shown nodes: a pitch (px per track) and the most
// tracks a row may use. Few nodes: taller tickets and up to 8 tracks; three or more: today's 36 px and 4 tracks.
export function rowBudget(nodes: number): { pitch: number; maxTracks: number; font: number } {
  const pitch = nodes <= 1 ? 46 : nodes === 2 ? 42 : 36
  const maxTracks = nodes >= 3 ? 4 : Math.min(8, Math.floor(640 / Math.max(1, nodes) / pitch))
  return { pitch, maxTracks, font: nodes <= 1 ? 15 : nodes === 2 ? 14.5 : 13.5 }
}

// ---- execution profiles in plain words ----
const profEntries = (p: TaskProfiles | null | undefined): [string, string][] => {
  const out: [string, string][] = []
  if (p?.support) out.push(['support', p.support])
  for (const [k, v] of Object.entries(p?.projects ?? {})) if (v) out.push([k, v])
  return out
}
export const profilesWords = (p: TaskProfiles | null | undefined): string => {
  const e = profEntries(p)
  return e.length ? e.map(([k, v]) => k === 'support' ? `計画・指揮: ${v}` : `${k}: ${v}`).join(' / ') : 'ワークフローの既定'
}
export const sameProfiles = (a: TaskProfiles | null | undefined, b: TaskProfiles | null | undefined): boolean => JSON.stringify(profEntries(a).sort()) === JSON.stringify(profEntries(b).sort())
// The cycle in flight (the open one) keeps the profiles it was claimed with: said only when they differ from the task's now.
export function inFlightProfiles(t: RecurringTask): { n: number; words: string } | null {
  if (t.open_cycle == null) return null
  const c = t.cycles.find(x => x.n === t.open_cycle)
  if (!c || !('profiles' in c) || sameProfiles(c.profiles, t.profiles)) return null
  return { n: c.n, words: profilesWords(c.profiles) }
}
