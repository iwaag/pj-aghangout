// The look: Tsukuroi (繕い電脳, "Mended Net"), the only one. Its stylesheet is
// src/tsukuroi.css; this file holds what the code needs of it — the seam
// colour per speaker, the seals.

// Seam colour = the speaker (Tsukuroi guide.md *Palette*). The three beyond
// Front and Forge are the guide's choice; a participant without one gets a
// neutral thread.
const SEAM: Record<string, string> = { front: '#ff6fae', forge: '#5bd48a', archsage: '#e8a33d', autolab: '#5aa9e6', ponderer: '#a58bff' }
const NEUTRAL = '#b9aebf'

export const seamOf = (workspace: string): string => SEAM[workspace] ?? NEUTRAL
// Hanko (v3): one ink kanji per participant; the printed name always sits beside it.
const SEAL: Record<string, string> = { front: '前', forge: '鍛', archsage: '賢', autolab: '検', ponderer: '考' }
export const PERSON_SEAL = '君'
export const sealChar = (workspace: string, name: string): string => SEAL[workspace] ?? [...name][0] ?? '・'
// The person's own seam: the counter's colour (guide.md: a project may give the user one, only one).
export const personSeam = (): string => '#ff6fae'
export const shared = (): string => SEAM.ponderer!
