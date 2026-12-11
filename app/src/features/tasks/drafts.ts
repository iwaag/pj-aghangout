// What the person is doing to each task, keyed by task id and shared by Simple and Detail
// (design.md *The dashboard*): the instruction being written and the receipt of its send (kept in
// this browser until signaller has it, so a retry or a reload is the same submission), the profile
// edit, the run flag's flip, and which of the task's disclosures are open. None of it is a recorded
// fact: the words, profiles and flag are signaller's once it answers.
import { fmtTime, sameDay, taskName, type RecurringTask, type TaskProfiles, type TaskWord } from '../../clusterModel.ts'
import { Store, useStore } from '../../shell/services.ts'
import type { DashboardFeeds } from './feeds.ts'

type Note = { text: string; bad: boolean; at: number; refused?: boolean }
export interface TaskEdits {
  words: string
  receipt: { words: string; receipt: string } | null
  wordsBusy: boolean
  wordsNote: Note | null
  wordsOpen: boolean
  prof: { support: string; projects: [string, string][] } | null
  profBusy: boolean
  profNote: Note | null
  profOpen: boolean
  flagBusy: boolean
  flagNote: (Note & { detail: string }) | null
}
const EMPTY: TaskEdits = { words: '', receipt: null, wordsBusy: false, wordsNote: null, wordsOpen: false, prof: null, profBusy: false, profNote: null, profOpen: false, flagBusy: false, flagNote: null }

// ---- kept in this browser: the words and their receipt -------------------------------------------
const KEY = (id: string) => `aghangout.taskwords.${id}`
function kept(id: string): Pick<TaskEdits, 'words' | 'receipt'> {
  try { const v = localStorage.getItem(KEY(id)); if (v) return JSON.parse(v) as Pick<TaskEdits, 'words' | 'receipt'> } catch { /* not remembered */ }
  return { words: '', receipt: null }
}
function keep(id: string, e: TaskEdits) {
  try { if (e.words || e.receipt) localStorage.setItem(KEY(id), JSON.stringify({ words: e.words, receipt: e.receipt })); else localStorage.removeItem(KEY(id)) } catch { /* not remembered */ }
}

const store = new Store<Record<string, TaskEdits>>({})
export function edits(id: string): TaskEdits {
  const cur = store.get()[id]
  if (cur) return cur
  const k = kept(id)
  return { ...EMPTY, ...k, wordsOpen: !!k.words }
}
export function patch(id: string, p: Partial<TaskEdits>) {
  const next = { ...edits(id), ...p }
  store.set({ ...store.get(), [id]: next })
  if ('words' in p || 'receipt' in p) keep(id, next)
}
export function useEdits(id: string): TaskEdits { useStore(store); return edits(id) }

const person = (f: DashboardFeeds, t: RecurringTask) => f.person ?? t.person ?? 'owner'

// ---- words to the task (signaller `POST api/recurring/<task>/words`) ----------------------------
// A cycle in flight is not changed: the words go into the next cycle's request.
export async function sendWords(f: DashboardFeeds, t: RecurringTask) {
  const e = edits(t.id)
  const words = e.words.trim()
  if (!f.signaller || !words || e.wordsBusy) return
  // one receipt per submission: the same words after a failure are the same submission
  const rc = e.receipt && e.receipt.words === words ? e.receipt : { words, receipt: `aghangout-${t.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` }
  patch(t.id, { receipt: rc, wordsBusy: true, wordsNote: null })
  try {
    const r = await fetch(new URL(`api/recurring/${encodeURIComponent(t.id)}/words`, f.signaller).toString(), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ words, by: person(f, t), source: 'aghangout long-task dashboard', receipt: rc.receipt }),
    })
    const d = await r.json().catch(() => ({})) as TaskWord & { applies_from?: number; error?: string }
    if (!r.ok) throw Object.assign(new Error(r.status === 409 ? 'このタスクは終了しているため、要望を受け付けられません' : d.error ?? `${r.status} ${r.statusText}`), { refused: r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429 })
    const cur = f.wordsOf.get(t.id) ?? []
    if (!cur.some(w => w.receipt === rc.receipt)) f.wordsOf.set(t.id, [...cur, { id: d.id, words, by: d.by, source: d.source ?? 'aghangout long-task dashboard', receipt: rc.receipt, given: d.given ?? new Date().toISOString(), applied_from: null }])
    // Only what was sent is cleared: words added while it was on its way stay.
    const now = edits(t.id).words
    patch(t.id, { words: now.trim() === words ? '' : now, receipt: null, wordsBusy: false, wordsNote: { text: d.applies_from != null ? `送りました。サイクル ${d.applies_from} から反映されます` : '送りました。次のサイクルから反映されます', bad: false, at: Date.now() } })
    f.emit()
  } catch (err) {
    const refused = !!(err as { refused?: boolean }).refused
    patch(t.id, { wordsBusy: false, wordsNote: { text: refused ? `送れません：${(err as Error).message}（再試行では解決しません。入力は残してあります）` : `送れませんでした（入力は残してあります）：${(err as Error).message}`, bad: true, refused, at: Date.now() } })
  }
}

// ---- execution profiles (signaller `POST api/recurring/<task>/profiles`) -------------------------
export function profileDraft(f: DashboardFeeds, t: RecurringTask): { support: string; projects: [string, string][] } {
  const e = edits(t.id)
  if (e.prof) return e.prof
  const cur = f.profilesOf(t)
  const projs = new Set<string>([...Object.keys(cur?.projects ?? {}), ...t.work.map(w => w.recipient.split('/')[0]!).filter(Boolean)])
  return { support: cur?.support ?? '', projects: [...projs].map(k => [k, cur?.projects?.[k] ?? ''] as [string, string]) }
}
export async function sendProfiles(f: DashboardFeeds, t: RecurringTask, clear: boolean) {
  if (!f.signaller || edits(t.id).profBusy) return
  const d = profileDraft(f, t)
  const projects = Object.fromEntries(d.projects.filter(p => p[1]))
  const profiles: TaskProfiles | null = clear ? null : { ...(d.support ? { support: d.support } : {}), ...(Object.keys(projects).length ? { projects } : {}) }
  const body = clear || (profiles && (profiles.support || profiles.projects)) ? profiles : null
  patch(t.id, { profBusy: true, profNote: null })
  try {
    const r = await fetch(new URL(`api/recurring/${encodeURIComponent(t.id)}/profiles`, f.signaller).toString(), {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ profiles: body, by: person(f, t) }),
    })
    const txt = await r.text(); let j: { error?: string; detail?: unknown; profiles?: TaskProfiles | null; applies_from?: number } = {}
    try { j = JSON.parse(txt) } catch { /* not JSON */ }
    if (!r.ok) throw Object.assign(new Error(j.error ?? (typeof j.detail === 'string' ? j.detail : txt.slice(0, 200)) ?? `HTTP ${r.status}`), { refused: r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429 })
    f.profOf.set(t.id, 'profiles' in j ? (j.profiles ?? null) : body)
    patch(t.id, { prof: null, profBusy: false, profNote: { text: `${body ? '設定しました' : '既定に戻しました'}。${j.applies_from != null ? `サイクル ${j.applies_from} から` : '次のサイクルから'}反映されます。`, bad: false, at: Date.now() } })
    f.emit()
  } catch (err) {
    // The entered values stay in the editor (`prof` is not reset); the reason is said beside it.
    const refused = !!(err as { refused?: boolean }).refused
    patch(t.id, { profBusy: false, profOpen: true, profNote: { text: refused ? `設定できません：${(err as Error).message}（再試行では解決しません。入力は残してあります）` : `設定できませんでした（入力は残してあります）：${(err as Error).message}`, bad: true, refused, at: Date.now() } })
  }
}

// ---- the run/stop flag (big_long_task p8, signaller `POST api/recurring/<task>/run`) -------------
export async function setRun(f: DashboardFeeds, t: RecurringTask, on: boolean) {
  if (!f.signaller || edits(t.id).flagBusy) return
  const fin = on ? t.run?.finish_proposed : null
  if (fin && !confirm(`ponderer はこのタスクの終了を提案しています:\n${fin}\n\n実行にすると、提案どおりタスクが終了します（取り消せません）。よろしいですか？`)) return
  patch(t.id, { flagBusy: true })
  try {
    const r = await fetch(new URL(`api/recurring/${encodeURIComponent(t.id)}/run`, f.signaller).toString(), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ on, by: person(f, t), confirm_finish: !!fin, reason: 'long-task dashboard switch' }),
    })
    const d = await r.json().catch(() => ({})) as RecurringTask & { effect?: string; changed?: boolean; error?: string }
    if (!r.ok) throw new Error(d.error ?? `${r.status} ${r.statusText}`)
    f.replaceTask(d)
    patch(t.id, { flagBusy: false, flagNote: { text: `${fmtTime(Date.now(), false)} ${on ? '実行' : '停止'}${d.changed === false ? '（変更なし）' : 'にしました'}: ${effectWords(d, on)}`, detail: d.effect ?? '', bad: false, at: Date.now() } })
    setTimeout(() => void f.refresh(), 7000) // a due cycle is claimed on signaller's next tick (5 s)
  } catch (err) {
    patch(t.id, { flagBusy: false, flagNote: { text: `切り替えられませんでした：${(err as Error).message}`, detail: '', bad: true, at: Date.now() } })
  }
}
// The flip's effect in the owner's words, from the task as signaller answered it.
function effectWords(t: RecurringTask, on: boolean): string {
  const nx = t.next, now = Date.now()
  if (t.state === 'ended') return 'ponderer の提案どおりタスクを終了しました'
  if (!on) return t.open_cycle !== null ? `cycle ${t.open_cycle} は最後まで進みます。その後の cycle は発行しません` : '次の cycle は発行しません'
  if (t.open_cycle !== null) return `cycle ${t.open_cycle} の後、次の cycle を予定どおり発行します`
  if (nx?.kind === 'now') return `cycle ${nx.cycle ?? 1} をすぐに始めます`
  if (nx?.kind === 'time' && nx.at) return Date.parse(nx.at) <= now ? `cycle ${nx.cycle} の予定時刻を過ぎているので、まもなく発行します` : `cycle ${nx.cycle} を ${fmtTime(nx.at, !sameDay(nx.at, now))} に発行します`
  if (nx?.kind === 'free') return `cycle ${nx.cycle} を空き次第、発行します`
  if (nx?.kind === 'event') return `きっかけが来たら cycle ${nx.cycle} を発行します`
  if (nx?.kind === 'decision') return `判断待ちのままです: ${nx.text ?? ''}`
  return t.run?.then ?? '予定どおり進みます'
}
export { taskName }
