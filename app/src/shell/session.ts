// Per-tab memory (sessionStorage): where a list was, how far a page was read.
// It survives storage being blocked by not remembering.
export function session<T>(key: string, value?: T): T | null {
  try {
    if (value === undefined) { const v = sessionStorage.getItem(`aghangout.${key}`); return v === null ? null : JSON.parse(v) as T }
    if (value === null) sessionStorage.removeItem(`aghangout.${key}`)
    else sessionStorage.setItem(`aghangout.${key}`, JSON.stringify(value))
  } catch { /* not remembered */ }
  return null
}
