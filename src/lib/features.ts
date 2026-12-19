// SafeNet standout features: offline map tiles, Iris dispatch sequence,
// fall/impact detection. Pure logic here is unit-tested; browser helpers
// (Cache Storage) are thin wrappers used by the UI + service worker.
import type { DispatchStep, Guardian } from './types';

// ---------------------------------------------------------------------------
// Offline maps (OpenStreetMap tiles)
// ---------------------------------------------------------------------------

/** Cache Storage bucket shared by the service worker and the download UI. */
export const TILE_CACHE_NAME = 'safenet-tiles-v1';
/** Hard cap on cached tiles; the service worker evicts oldest-first. */
export const MAX_CACHED_TILES = 800;
/** Zooms downloaded for "current area" (bounded, user-initiated). */
export const OFFLINE_ZOOMS = [13, 14, 15, 16] as const;
/** Tiles either side of the centre tile at each zoom (7x7 grid per zoom). */
export const OFFLINE_TILE_RADIUS = 3;
/** Absolute cap for one download, whatever the caller asks for. */
export const MAX_DOWNLOAD_TILES = 220;

export interface TileRef { z: number; x: number; y: number; url: string }

export function tileUrl(z: number, x: number, y: number): string {
  return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
}

/** Slippy-map tile containing a lat/lng at a zoom level. */
export function tileForLatLng(lat: number, lng: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (clampedLat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return {
    x: ((x % n) + n) % n,
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

/**
 * Bounded tile set around a centre point. X wraps at the antimeridian,
 * Y clamps at the poles, duplicates are removed and the result is capped
 * at MAX_DOWNLOAD_TILES so a download can never become a bulk scrape
 * (OpenStreetMap tile usage policy).
 */
export function tilesForArea(
  lat: number,
  lng: number,
  zooms: readonly number[] = OFFLINE_ZOOMS,
  radius: number = OFFLINE_TILE_RADIUS,
  maxTiles: number = MAX_DOWNLOAD_TILES,
): TileRef[] {
  const out: TileRef[] = [];
  const seen = new Set<string>();
  for (const z of zooms) {
    const n = 2 ** z;
    const centre = tileForLatLng(lat, lng, z);
    // Centre-out order so the cap, if hit, drops the outer ring first.
    const offsets: [number, number][] = [];
    for (let dy = -radius; dy <= radius; dy++)
      for (let dx = -radius; dx <= radius; dx++) offsets.push([dx, dy]);
    offsets.sort((a, b) => Math.max(Math.abs(a[0]), Math.abs(a[1])) - Math.max(Math.abs(b[0]), Math.abs(b[1])));
    for (const [dx, dy] of offsets) {
      const x = (((centre.x + dx) % n) + n) % n;
      const y = centre.y + dy;
      if (y < 0 || y >= n) continue;
      const key = `${z}/${x}/${y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ z, x, y, url: tileUrl(z, x, y) });
      if (out.length >= maxTiles) return out;
    }
  }
  return out;
}

/** True for OSM tile URLs (canonical host or a/b/c subdomains). */
export function isOsmTileUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return /(^|\.)tile\.openstreetmap\.org$/.test(u.hostname) && /^\/\d+\/\d+\/\d+\.png$/.test(u.pathname);
  } catch {
    return false;
  }
}

export interface TileCacheStats { count: number; bytes: number }

export async function tileCacheStats(): Promise<TileCacheStats> {
  if (typeof caches === 'undefined') return { count: 0, bytes: 0 };
  try {
    const cache = await caches.open(TILE_CACHE_NAME);
    const keys = await cache.keys();
    let bytes = 0;
    for (const req of keys) {
      const res = await cache.match(req);
      if (res) bytes += (await res.clone().blob()).size;
    }
    return { count: keys.length, bytes };
  } catch {
    return { count: 0, bytes: 0 };
  }
}

export async function clearTileCache(): Promise<void> {
  if (typeof caches === 'undefined') return;
  await caches.delete(TILE_CACHE_NAME);
}

export interface TileDownloadResult { saved: number; failed: number; total: number }

/**
 * Download tiles into the shared tile cache with small concurrency.
 * Only ever called from an explicit user tap, with the bounded tile set
 * from tilesForArea(). Failures (offline mid-download, OSM hiccup) are
 * counted, not hidden.
 */
export async function downloadTiles(
  tiles: TileRef[],
  onProgress?: (done: number, total: number) => void,
): Promise<TileDownloadResult> {
  const cache = await caches.open(TILE_CACHE_NAME);
  let saved = 0;
  let failed = 0;
  let index = 0;
  const worker = async () => {
    while (index < tiles.length) {
      const tile = tiles[index++];
      try {
        if (await cache.match(tile.url)) {
          saved++;
        } else {
          const res = await fetch(tile.url, { mode: 'cors' });
          if (!res.ok) throw new Error(`tile ${res.status}`);
          await cache.put(tile.url, res.clone());
          saved++;
        }
      } catch {
        failed++;
      }
      onProgress?.(saved + failed, tiles.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, tiles.length) }, worker));
  // Respect the cache cap even after a manual download.
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_CACHED_TILES; i++) await cache.delete(keys[i]);
  return { saved, failed, total: tiles.length };
}

// ---------------------------------------------------------------------------
// Iris auto-call dispatch sequence
// ---------------------------------------------------------------------------
// The sequence is queued for real (incident_events `dispatch_requested`
// records + audit). Until a telephony provider is activated the UI is
// explicit that no call is connected automatically: the user taps
// Call/WhatsApp/SMS, and "no answer" advances the sequence to the next
// guardian. A provider worker later consumes the same queue records.

/** Build the dispatch sequence in guardian priority order. */
export function buildDispatchQueue(guardians: Guardian[], now: number = Date.now()): DispatchStep[] {
  return [...guardians]
    .filter((g) => g.sharing !== false && g.status !== 'revoked')
    .sort((a, b) => a.priority - b.priority)
    .map((g, i) => ({
      guardianId: g.id,
      guardianRemoteId: g.remoteId,
      name: g.name,
      phone: g.phone,
      priority: g.priority,
      state: i === 0 ? ('next' as const) : ('queued' as const),
      updatedAt: now,
    }));
}

export type DispatchOutcome = 'calling' | 'no-answer' | 'fallback' | 'acknowledged';

/**
 * Advance the sequence. `calling` marks a manual/provider call attempt;
 * `no-answer` and `fallback` (WhatsApp/SMS sent instead) move the "next"
 * pointer to the following queued guardian; `acknowledged` ends the
 * sequence (remaining steps stay queued but are no longer current).
 */
export function transitionDispatch(
  steps: DispatchStep[],
  guardianId: string,
  outcome: DispatchOutcome,
  now: number = Date.now(),
): DispatchStep[] {
  const idx = steps.findIndex((s) => s.guardianId === guardianId);
  if (idx < 0) return steps;
  const next = steps.map((s, i) => (i === idx ? { ...s, state: outcome, updatedAt: now } : s));
  if (outcome === 'no-answer' || outcome === 'fallback') {
    const upcoming = next.findIndex((s, i) => i > idx && s.state === 'queued');
    if (upcoming >= 0) next[upcoming] = { ...next[upcoming], state: 'next', updatedAt: now };
  }
  return next;
}

/** The step Iris/the user should act on now, if any. */
export function currentDispatchStep(steps: DispatchStep[] | undefined): DispatchStep | null {
  if (!steps?.length) return null;
  if (steps.some((s) => s.state === 'acknowledged')) return null;
  return steps.find((s) => s.state === 'calling' || s.state === 'next') ?? null;
}

export const dispatchStateLabel = (state: DispatchStep['state']): string =>
  ({
    queued: 'Queued',
    next: 'Next to call',
    calling: 'Calling…',
    'no-answer': 'No answer',
    fallback: 'WhatsApp/SMS fallback sent',
    acknowledged: 'Responded',
  })[state];

// ---------------------------------------------------------------------------
// Fall / impact detection (DeviceMotion)
// ---------------------------------------------------------------------------

export interface MotionSample { x: number; y: number; z: number; at: number }

export const accelerationMagnitude = (s: { x: number; y: number; z: number }): number =>
  Math.sqrt(s.x * s.x + s.y * s.y + s.z * s.z);

/** Below this (m/s², gravity included) the phone is roughly in free fall. */
export const FREEFALL_THRESHOLD = 4;
/** Impact after a free fall that counts as a fall. */
export const FALL_IMPACT_THRESHOLD = 22;
/** A very hard impact counts even without a detected free fall (crash/shove). */
export const HARD_IMPACT_THRESHOLD = 35;
/** Free fall must be followed by impact within this window. */
export const FALL_WINDOW_MS = 1500;

export interface FallDetectorState { freefallAt: number | null; lastTriggerAt: number | null }

export const initialFallState = (): FallDetectorState => ({ freefallAt: null, lastTriggerAt: null });

/**
 * Pure fall state machine. Normal handling (walking, pocket, putting the
 * phone down) stays near 9.8 m/s² and never triggers; a drop shows
 * free fall then a sharp impact; a crash-level impact triggers alone.
 * A 60 s cooldown stops one fall firing repeatedly.
 */
export function updateFallDetector(
  state: FallDetectorState,
  sample: MotionSample,
): { state: FallDetectorState; triggered: boolean } {
  const mag = accelerationMagnitude(sample);
  let { freefallAt } = state;
  if (mag < FREEFALL_THRESHOLD) freefallAt = sample.at;
  const cooledDown = state.lastTriggerAt === null || sample.at - state.lastTriggerAt > 60_000;
  const fallImpact =
    freefallAt !== null && sample.at - freefallAt <= FALL_WINDOW_MS && mag >= FALL_IMPACT_THRESHOLD;
  const hardImpact = mag >= HARD_IMPACT_THRESHOLD;
  if (cooledDown && (fallImpact || hardImpact)) {
    return { state: { freefallAt: null, lastTriggerAt: sample.at }, triggered: true };
  }
  if (freefallAt !== null && sample.at - freefallAt > FALL_WINDOW_MS) freefallAt = null;
  return { state: { freefallAt, lastTriggerAt: state.lastTriggerAt }, triggered: false };
}
