// What every destination shares: WFE's API client, WFE's home, the served
// release, and the listing (participants, the person, attachment limits),
// read at start and again by the lobby's poll.
import { useSyncExternalStore } from 'react'
import { apiBase, HttpApi, type Api, type Listing } from '../api.ts'

export class Store<T> {
  private listeners = new Set<() => void>()
  constructor(private value: T) {}
  get = (): T => this.value
  set(v: T) { if (v === this.value) return; this.value = v; for (const l of [...this.listeners]) l() }
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l) } }
}
export function useStore<T>(s: Store<T>): T { return useSyncExternalStore(s.subscribe, s.get) }

export interface ListingState { listing: Listing | null; error: string | null; openChallenges: number | null }

export const services = {
  api: null as unknown as Api,
  home: '/wfe/',
  release: null as string | null,
  gallery: null as string | null,
  listing: new Store<ListingState>({ listing: null, error: null, openChallenges: null }),
}

// The gallery (project `gallery`, a LAN view of the curator's assets) is a
// project service on port 8811 of the host serving this page; `config.json`
// may name `galleryUrl` instead.
export function galleryUrl(): string {
  return services.gallery ?? `${location.protocol}//${location.hostname}:8811/`
}

export async function readListing() {
  const s = services.listing.get()
  let listing = s.listing, error: string | null = null, openChallenges = s.openChallenges
  try { listing = await services.api.list({ limit: 1 }) } catch (e) { error = (e as Error).message }
  try { openChallenges = (await services.api.challenges({ state: 'open', limit: 1 })).counts.open } catch { openChallenges = null }
  services.listing.set({ listing, error, openChallenges })
}

// The served release: RELEASE.json beside index.html, written by the deploy
// script; absent in development and on the fixture.
async function readRelease() {
  try {
    const r = await fetch(new URL('RELEASE.json', location.href), { cache: 'no-store' })
    if (!r.ok) return
    const c = await r.json() as { commit?: unknown }
    if (typeof c.commit === 'string' && /^[0-9a-f]{7,40}$/i.test(c.commit)) services.release = c.commit.slice(0, 7)
  } catch { /* no release file: no release shown */ }
}

export async function startServices() {
  const base = await apiBase()
  services.api = new HttpApi(base)
  services.home = base
  try {
    const c = await (await fetch(new URL('config.json', location.href), { cache: 'no-store' })).json() as { galleryUrl?: unknown }
    if (typeof c.galleryUrl === 'string' && c.galleryUrl) services.gallery = new URL(c.galleryUrl, location.href).toString()
  } catch { /* default */ }
  await Promise.all([readRelease(), readListing()])
}
