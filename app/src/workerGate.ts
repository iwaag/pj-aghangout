// Accepting new runs, per worker PC (worker_gate p1; WFE docs/workers.md *Accepting new runs*): one chip per
// remote worker with its contact state and a switch 「受付中」/「受付停止」. Closed, the PC starts no run it has
// not worked on yet; runs it already worked on go on, and new ones wait queued. The coordinator's host (`local`)
// has no gate and gets no chip. Shown on the top page (under お知らせ) and on the long-task dashboard.
//
// A press posts `POST api/workers/<id>/gate` to WFE (same origin, no token, like the person's other writes),
// then reads `api/workers` again. The dashboard hands in the `workers` feed it already reads (`set`); the top
// page lets the row read it with the lobby's refresh (`load`). The row itself is
// features/workers/WorkerGates.tsx (refactor_aghangout p2); this module keeps the shared words.

export interface Gate { accepting: boolean; since: string; by: string; reason: string | null }
export interface GateWorker {
  id: string; label?: string; local?: boolean; state: string
  gate?: Gate | null; accepting?: boolean
  queued?: { id: number; note: string | null }[]
}
const CLOSED_NOTE = 'closed to new runs'
// Jobs that wait only because the worker is closed.
export const waitingForGate = (w: GateWorker): number => (w.queued ?? []).filter(q => q.note?.includes(CLOSED_NOTE)).length
export const isAccepting = (w: GateWorker): boolean => w.accepting ?? w.gate?.accepting ?? true
const CONTACT: Record<string, string> = { available: '接続中', unavailable: '応答なし', unknown: '未接続' }
