// Insertable clauses for a long task's manifest (big_long_task p3). Each
// inserts visible English text the person can edit like any other line; the
// label and note are for the person (Japanese). The owner's stated preference
// (catalog braindumps/episodes/note-20261201) is the first and the last two.
export interface Clause { id: string; label: string; note: string; section: string; text: string }

export const SECTIONS = ['Outcome', 'Decide on the spot', 'Bring back to me', 'Stop for me'] as const

export const CLAUSES: Clause[] = [
  { id: 'decide-reversible', section: 'Decide on the spot', label: '戻せる細部は現場で決める',
    note: '質問で止まらず、作業者か ponderer が決めて進める',
    text: '- Decide reversible details yourselves (the worker, or ponderer for the plan) and keep going; record the choice and the reason where the result is reported instead of asking me.' },
  { id: 'choose-candidate', section: 'Decide on the spot', label: '候補は現場で1つ選ぶ',
    note: '候補を比べて選び、比較できる形で残す',
    text: '- When several candidates are possible, try them where it is cheap and reversible, choose one, and leave me a comparison I can check afterwards.' },
  { id: 'alternatives-first', section: 'Bring back to me', label: '選ぶ前に候補を見せる',
    note: '人間が選びたい場合（「今回は候補は自分で選びたい」）',
    text: '- Before choosing between alternatives that change the outcome, bring them back to me with their trade-offs and let me choose.' },
  { id: 'batch-questions', section: 'Bring back to me', label: '質問はまとめて',
    note: '待つ間も他の進められる作業は続ける',
    text: '- Collect questions for me at a natural review point instead of one at a time, and continue other work that does not depend on the answer.' },
  { id: 'human-only', section: 'Stop for me', label: '人間しかできない操作では止まる',
    note: '認証・購入・物理的な操作など',
    text: '- Stop and ask me when the next step needs an operation only a person can do (credentials, payments, physical access, accounts).' },
  { id: 'irreversible-delete', section: 'Stop for me', label: '不可逆な削除の前に止まる',
    note: 'クラスタやデータの取り返しのつかない削除',
    text: '- Stop and ask me before any irreversible deletion, especially of cluster nodes, volumes, repositories or data that has no copy.' },
]

// A first skeleton when the draft is empty.
export const SKELETON = `# Manifest\n\n## Outcome\n\n- \n\n## Decide on the spot\n\n## Bring back to me\n\n## Stop for me\n`

// Insert a clause under its section heading (at the section's end), else at the end.
export function insertClause(text: string, c: Clause): string {
  const ls = text.split('\n')
  const head = ls.findIndex(l => /^#{2,3}\s/.test(l) && l.replace(/^#+\s*/, '').trim().toLowerCase() === c.section.toLowerCase())
  if (head < 0) return `${text.replace(/\n*$/, '')}\n\n## ${c.section}\n\n${c.text}\n`
  let end = ls.length
  for (let i = head + 1; i < ls.length; i++) if (/^#{1,3}\s/.test(ls[i]!)) { end = i; break }
  // after the section's last nonblank line
  let at = end
  while (at > head + 1 && !ls[at - 1]!.trim()) at--
  const out = [...ls.slice(0, at), ...(at === head + 1 ? [''] : []), c.text, ...(end === at ? [''] : []), ...ls.slice(at)]
  return out.join('\n')
}
