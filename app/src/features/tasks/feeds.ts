// The long-task dashboard's data (big_long_task p7, fixes/longtask_board p1), without any drawing:
// signaller (found through WFE's service directory) for tasks, cycles, words and plans; WFE for
// delegations, attempts in a window, the queue, workers, observations and names. Each feed is read on
// its own and announces itself when it arrives (`version`), so tasks are shown as soon as signaller
// answers while attempts and history finish independently. A failed feed keeps its last good data and
// says so (`feeds`). The run/stop flag and the profile edit are signaller writes made from here.
import { apiBase } from '../../api.ts'
import {
  addDays, merge, runKey, setPerson, setProjects, splitKey, stalled, initialViewStart, SPAN_DAYS, DAY,
  type Attempt, type AttemptsPage, type Attention, type Delegation, type Observation, type Overview, type Plan, type QueuedJob, type RecurringTask, type TaskProfiles, type TaskWord, type Worker,
} from '../../clusterModel.ts'
import { Store } from '../../shell/services.ts'

export const POLL_MS = 20_000
const OVERVIEW_MS = 5_000 // signaller's overview never waits on WFE (fixes/longtask_board p1)
const LIVE_OVERLAP_MS = 120_000
export type FeedName = 'signaller' | 'attempts' | 'workers' | 'history'
export interface FeedState { ok: boolean | null; at: number | null; error: string | null }
export interface TaskLive { plan: Plan | null; attention: Attention[]; running: Attempt[]; queued: QueuedJob[]; obs: Observation[] }

export async function getJson<T>(url: string, ms = 15_000): Promise<T> {
  const c = new AbortController()
  const timer = setTimeout(() => c.abort(), ms)
  try {
    const r = await fetch(url, { cache: 'no-store', signal: c.signal })
    if (!r.ok) throw new Error(`${r.status} ${r.statusText} from ${new URL(url).pathname}`)
    return await r.json() as T
  } catch (e) {
    throw new Error(c.signal.aborted ? `no answer within ${ms / 1000} s from ${new URL(url).pathname}` : (e as Error).message)
  } finally { clearTimeout(timer) }
}
async function pool<T>(items: T[], n: number, f: (x: T) => Promise<void>) {
  const q = [...items]
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) await f(q.shift()!) }))
}

export class DashboardFeeds {
  readonly version = new Store(0)
  wfe = ''
  signaller: string | null = null
  person: string | null = null
  overview: Overview | null = null
  plans = new Map<string, Plan>()
  fullCycles = new Map<string, RecurringTask['cycles']>()
  delegations = new Map<string, Delegation[]>()
  private settledDelegations = new Set<string>()
  observations = new Map<string, { o: Observation; at: number }>()
  workers: Worker[] = []
  attempts = new Map<string, { a: Attempt; seen: string }>()
  queued: QueuedJob[] = []
  observed: number | null = null
  covered: { from: number; to: number } | null = null
  gaps: { from: number; to: number; error: string }[] = []
  feeds: Record<FeedName, FeedState> = { signaller: { ok: null, at: null, error: null }, attempts: { ok: null, at: null, error: null }, workers: { ok: null, at: null, error: null }, history: { ok: null, at: null, error: null } }
  names: { projects: Map<string, string>; workflows: Map<string, string> } | null = null
  wordsOf = new Map<string, TaskWord[]>()
  profOf = new Map<string, TaskProfiles | null>()
  // Detail's seven-day window; Simple's window start is asked of its view.
  viewStart = initialViewStart(Date.now())
  simpleStart: () => number = () => Date.now()
  private needFrom: number | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private busy = false
  private again = false
  private dead = false

  emit() { this.version.set(this.version.get() + 1) }
  ok(f: FeedName) { this.feeds[f] = { ok: true, at: Date.now(), error: null } }
  private fail(f: FeedName, e: unknown) { this.feeds[f] = { ...this.feeds[f], ok: false, error: (e as Error).message ?? String(e) } }

  start() {
    this.dead = false
    document.addEventListener('visibilitychange', this.onVisibility)
    void this.refresh()
  }
  destroy() {
    this.dead = true
    this.stop()
    document.removeEventListener('visibilitychange', this.onVisibility)
  }
  private onVisibility = () => { if (document.visibilityState === 'visible') void this.refresh(); else this.stop() }
  private stop() { if (this.timer) clearTimeout(this.timer); this.timer = null }
  private schedule() { this.stop(); if (!this.dead && document.visibilityState === 'visible') this.timer = setTimeout(() => void this.refresh(), POLL_MS) }

  // History before `from` is wanted (a window moved back).
  wantHistory(from: number) {
    if (this.covered && this.covered.from <= from) return
    if (this.needFrom !== null && this.needFrom <= from) return
    this.needFrom = from
    queueMicrotask(() => void this.refresh())
  }
  moveDetail(days: number) { this.viewStart = addDays(this.viewStart, days); void this.refresh() }
  detailNow() { this.viewStart = initialViewStart(Date.now()); void this.refresh() }
  retry() { this.gaps = []; void this.refresh() }

  async refresh() {
    if (this.dead) return
    if (this.busy) { this.again = true; return }
    this.busy = true
    this.again = false
    this.stop()
    try {
      if (!this.wfe) this.wfe = await apiBase()
      if (!this.person) { try { this.person = (await getJson<{ person: string | null }>(this.api('api/conversations?limit=1'))).person; setPerson(this.person) } catch { /* the task's person is used */ } }
      const each = (p: Promise<void>) => p.then(() => { if (!this.dead) this.emit() })
      await Promise.all([each(this.readTasks()), each(this.readWorkers()), each(this.readAttempts()), this.readNames()])
      await this.readDetails()
    } finally {
      this.busy = false
      if (!this.dead) { this.emit(); if (this.again) void this.refresh(); else this.schedule() }
    }
  }
  api(path: string) { return new URL(path, this.wfe).toString() }
  private async readTasks() {
    try {
      if (!this.signaller) {
        const s = await getJson<{ services: { project: string; service: string; url: string | null; status: string }[] }>(this.api('api/services?project=signaller'))
        const sch = s.services.find(x => x.service === 'schedule' && x.url)
        if (!sch?.url) throw new Error('WFE’s service directory names no running signaller schedule service')
        this.signaller = sch.url
      }
      // signaller answers its overview at once (it never waits on WFE): the tasks are shown as soon as they arrive.
      const ov = await getJson<Overview>(new URL('api/overview', this.signaller).toString(), OVERVIEW_MS)
      for (const t of ov.tasks) { const had = this.fullCycles.get(t.id); if (had && had.length > t.cycles.length) t.cycles = had }
      this.overview = ov
      this.ok('signaller')
      if (!this.dead) this.emit()
      // The overview carries recent cycles only; each task's page record has them all (progression, attribution).
      await pool(ov.tasks, 3, async t => {
        const had = this.fullCycles.get(t.id)
        if (had && t.state === 'ended') { t.cycles = had; return }
        try {
          const d = await getJson<RecurringTask>(new URL(`api/recurring/${encodeURIComponent(t.id)}`, this.signaller!).toString())
          this.fullCycles.set(t.id, d.cycles); t.cycles = d.cycles
          if (Array.isArray(d.words)) this.wordsOf.set(t.id, d.words)
          if ('profiles' in d) { t.profiles = d.profiles; this.profOf.delete(t.id) }
        } catch { if (had) t.cycles = had }
      })
    } catch (e) { this.fail('signaller', e); this.signaller = this.feeds.signaller.at ? this.signaller : null }
  }
  // Short names for ordinary requests: WFE's project and workflow names (read once).
  private async readNames() {
    if (this.names) return
    try {
      const [p, w] = await Promise.all([
        getJson<{ projects: { id: string; name?: string }[] }>(this.api('api/projects')),
        getJson<{ shared?: { id: string; name?: string }[]; projects: { project: string; workflows: { id: string; name?: string }[] }[] }>(this.api('api/workflows'))])
      const wf = new Map(w.projects.flatMap(x => x.workflows.map(f => [`${x.project}/${f.id}`, f.name || f.id] as [string, string])))
      for (const f of w.shared ?? []) if (f.name) for (const x of w.projects) if (!wf.has(`${x.project}/${f.id}`)) wf.set(`${x.project}/${f.id}`, f.name)
      setProjects(p.projects.map(x => x.id)); this.names = { projects: new Map(p.projects.map(x => [x.id, x.name || x.id])), workflows: wf }
    } catch { /* identifiers stand in for names */ }
  }
  // The workers read again now (after a gate change), announced to the page.
  async rereadWorkers(): Promise<Worker[] | null> { await this.readWorkers(); this.emit(); return this.feeds.workers.ok ? this.workers : null }
  private async readWorkers() {
    try { this.workers = (await getJson<{ workers: Worker[] }>(this.api('api/workers'))).workers; this.ok('workers') } catch (e) { this.fail('workers', e) }
  }
  private async window(from: number, to: number): Promise<{ observed: string; queued: QueuedJob[] | undefined; pages: AttemptsPage[] }> {
    const pages: AttemptsPage[] = []
    let after: string | null = null
    do {
      const q = new URLSearchParams({ from: new Date(from).toISOString(), to: new Date(to).toISOString(), limit: '500' })
      if (after) q.set('after', after)
      const p: AttemptsPage = await getJson<AttemptsPage>(this.api(`api/attempts?${q}`))
      pages.push(p)
      after = p.next
    } while (after && pages.length < 50)
    return { observed: pages[0]!.observed, queued: pages[0]!.queued, pages }
  }
  // Completed history by window; the live part from the last observation (with an overlap) to now.
  private async readAttempts() {
    const now = Date.now()
    const viewEnd = this.viewStart + SPAN_DAYS * DAY
    const need = Math.min(this.viewStart, this.needFrom ?? Infinity, this.simpleStart())
    if (!this.covered || need < this.covered.from) {
      const from = need, to = this.covered ? this.covered.from : Math.min(viewEnd, now) + 60_000
      try {
        const w = await this.window(from, to)
        w.pages.forEach(p => merge(this.attempts, p))
        this.gaps = this.gaps.filter(g => !(g.from >= from && g.to <= to))
        if (!this.covered) { this.covered = { from, to: Date.parse(w.observed) }; this.queued = w.queued ?? []; this.observed = Date.parse(w.observed); this.ok('attempts') }
        else this.covered.from = from
        this.ok('history')
      } catch (e) {
        this.fail('history', e)
        this.gaps = [...this.gaps.filter(g => g.from !== from), { from, to, error: (e as Error).message }]
        if (!this.covered) { this.fail('attempts', e); return }
      }
      if (this.feeds.attempts.at && this.feeds.attempts.at > now - 1000) return
    }
    try {
      const w = await this.window(this.covered!.to - LIVE_OVERLAP_MS, Date.now() + 60_000)
      w.pages.forEach(p => merge(this.attempts, p))
      this.queued = w.queued ?? []
      this.observed = Date.parse(w.observed)
      this.covered!.to = this.observed
      this.ok('attempts')
    } catch (e) { this.fail('attempts', e) }
  }
  // Delegations of every cycle (a settled cycle's once), the open cycles' plans, and observations of the runs
  // that might be stalled.
  private async readDetails() {
    const ov = this.overview
    if (!ov) return
    const jobs: (() => Promise<void>)[] = []
    for (const t of ov.tasks) for (const c of t.cycles) {
      if (!c.run || this.settledDelegations.has(c.run)) continue
      const k = splitKey(c.run)
      if (!k) continue
      jobs.push(async () => {
        try {
          const d = await getJson<{ delegations: Delegation[] }>(this.api(`api/workspaces/${k[0]}/runs/${k[1]}/${k[2]}/delegations`))
          this.delegations.set(c.run!, d.delegations)
          if (c.state === 'ended') this.settledDelegations.add(c.run!)
        } catch { /* attribution unknown for this cycle; its runs show without a task */ }
      })
    }
    const candidates = new Set<string>()
    for (const t of ov.tasks) {
      if (t.state !== 'active' || t.open_cycle === null) continue
      const open = t.cycles.find(c => c.n === t.open_cycle)
      if (open?.run && this.signaller) {
        const run = open.run
        jobs.push(async () => { try { this.plans.set(run, await getJson<Plan>(new URL(`api/tasks/${run}`, this.signaller!).toString())) } catch { this.plans.delete(run) } })
        const resp = t.live?.waiting?.responsible
        if (!t.live?.attempt_open && (!resp || resp === 'none')) candidates.add(run)
      }
      for (const w of t.work) if (w.child && !['settled', 'closed'].includes(w.state)) candidates.add(w.child)
    }
    for (const k of [...this.observations.keys()]) if (!candidates.has(k)) this.observations.delete(k)
    for (const run of candidates) {
      const k = splitKey(run)
      if (!k) continue
      jobs.push(async () => {
        try {
          const o = await getJson<{ runs: Observation[]; observedAt: string }>(this.api(`api/observe?workspace=${encodeURIComponent(k[0])}&run=${encodeURIComponent(`${k[1]}/${k[2]}`)}`))
          const r = o.runs.find(x => x.identity?.workflow === k[1] && x.identity?.run === k[2])
          if (r) this.observations.set(run, { o: r, at: Date.parse(o.observedAt) || Date.now() })
        } catch { this.observations.delete(run) }
      })
    }
    await pool(jobs, 4, f => f())
  }

  // ---- derived ----
  allAttempts(): Attempt[] { return [...this.attempts.values()].map(x => x.a) }
  profilesOf(t: RecurringTask): TaskProfiles | null { return this.profOf.has(t.id) ? this.profOf.get(t.id)! : t.profiles ?? null }
  taskLive(t: RecurringTask, all: Attempt[], now: number): TaskLive {
    const open = t.cycles.find(c => c.n === t.open_cycle)
    const plan = open?.run ? this.plans.get(open.run) ?? null : null
    const mine = new Set<string>([...(open?.run ? [open.run] : []), ...t.work.map(w => w.child).filter((x): x is string => !!x)])
    const running = all.filter(a => !a.ended && mine.has(runKey(a.workspace, a.workflow, a.run)))
    const queued = this.queued.filter(j => mine.has(runKey(j.workspace, j.workflow, j.run)))
    const attention: Attention[] = [], obs: Observation[] = []
    if (t.state === 'active' && t.open_cycle !== null) for (const k of mine) {
      const ob = this.observations.get(k)
      if (ob) obs.push(ob.o)
      const wake = plan?.waits?.find(w => w.check_at)?.check_at ?? null
      const s = ob ? stalled(ob.o, ob.at, now, wake) : null
      if (s) attention.push(s)
    }
    return { plan, attention, running, queued, obs }
  }
  // The task as signaller answered a write (the run flag): kept until the next overview.
  replaceTask(t: RecurringTask) {
    const ov = this.overview
    const i = ov ? ov.tasks.findIndex(x => x.id === t.id) : -1
    if (ov && i >= 0 && Array.isArray(t.cycles)) { this.fullCycles.set(t.id, t.cycles); ov.tasks[i] = t; this.emit() }
  }
}
