import { describe, it, expect } from 'vitest';
import {
  tileForLatLng, tilesForArea, tileUrl, isOsmTileUrl, MAX_DOWNLOAD_TILES,
  buildDispatchQueue, transitionDispatch, currentDispatchStep,
  accelerationMagnitude, initialFallState, updateFallDetector, type MotionSample,
} from './features';
import type { Guardian } from './types';

describe('offline map tiles', () => {
  it('computes the slippy tile for Delhi at z15', () => {
    // Known OSM tile for central Delhi (28.6139, 77.2090) at zoom 15.
    expect(tileForLatLng(28.6139, 77.209, 15)).toEqual({ x: 23411, y: 13663 });
    expect(tileUrl(15, 23411, 13663)).toBe('https://tile.openstreetmap.org/15/23411/13663.png');
  });

  it('builds a bounded, de-duplicated area set across zooms 13-16', () => {
    const tiles = tilesForArea(28.6139, 77.209);
    expect(tiles.length).toBe(4 * 49); // 7x7 grid x 4 zooms
    expect(tiles.length).toBeLessThanOrEqual(MAX_DOWNLOAD_TILES);
    expect(new Set(tiles.map((t) => t.url)).size).toBe(tiles.length);
    expect(new Set(tiles.map((t) => t.z))).toEqual(new Set([13, 14, 15, 16]));
    // Centre tile of each zoom is included.
    for (const z of [13, 14, 15, 16]) {
      const c = tileForLatLng(28.6139, 77.209, z);
      expect(tiles.some((t) => t.z === z && t.x === c.x && t.y === c.y)).toBe(true);
    }
  });

  it('caps the download and clamps/wraps at map edges', () => {
    expect(tilesForArea(28.6, 77.2, [16], 20).length).toBeLessThanOrEqual(MAX_DOWNLOAD_TILES);
    const edge = tilesForArea(85, 179.999, [13], 3);
    const n = 2 ** 13;
    for (const t of edge) {
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.x).toBeLessThan(n);
      expect(t.y).toBeGreaterThanOrEqual(0);
      expect(t.y).toBeLessThan(n);
    }
  });

  it('recognises OSM tile URLs only', () => {
    expect(isOsmTileUrl('https://tile.openstreetmap.org/15/1/2.png')).toBe(true);
    expect(isOsmTileUrl('https://a.tile.openstreetmap.org/15/1/2.png')).toBe(true);
    expect(isOsmTileUrl('https://tile.openstreetmap.org/15/1/2.jpg')).toBe(false);
    expect(isOsmTileUrl('https://example.com/15/1/2.png')).toBe(false);
    expect(isOsmTileUrl('not a url')).toBe(false);
  });
});

const guardian = (id: string, priority: number, extra: Partial<Guardian> = {}): Guardian => ({
  id, name: id, relation: 'Mother', phone: '9876543210', priority, sharing: true, ...extra,
});

describe('Iris dispatch sequence', () => {
  it('orders by priority, skips revoked/non-sharing, first is next', () => {
    const steps = buildDispatchQueue([
      guardian('c', 3), guardian('a', 1), guardian('b', 2),
      guardian('revoked', 0, { sharing: false }),
      guardian('gone', 0, { status: 'revoked' }),
    ], 1000);
    expect(steps.map((s) => s.guardianId)).toEqual(['a', 'b', 'c']);
    expect(steps.map((s) => s.state)).toEqual(['next', 'queued', 'queued']);
    expect(currentDispatchStep(steps)?.guardianId).toBe('a');
  });

  it('no-answer advances to the next guardian', () => {
    let steps = buildDispatchQueue([guardian('a', 1), guardian('b', 2), guardian('c', 3)], 0);
    steps = transitionDispatch(steps, 'a', 'calling', 1);
    expect(currentDispatchStep(steps)?.state).toBe('calling');
    steps = transitionDispatch(steps, 'a', 'no-answer', 2);
    expect(steps.map((s) => s.state)).toEqual(['no-answer', 'next', 'queued']);
    expect(currentDispatchStep(steps)?.guardianId).toBe('b');
    steps = transitionDispatch(steps, 'b', 'fallback', 3);
    expect(steps.map((s) => s.state)).toEqual(['no-answer', 'fallback', 'next']);
    steps = transitionDispatch(steps, 'c', 'no-answer', 4);
    expect(currentDispatchStep(steps)).toBeNull(); // sequence exhausted
  });

  it('acknowledged ends the sequence; unknown guardian is a no-op', () => {
    let steps = buildDispatchQueue([guardian('a', 1), guardian('b', 2)], 0);
    steps = transitionDispatch(steps, 'a', 'acknowledged', 1);
    expect(currentDispatchStep(steps)).toBeNull();
    expect(transitionDispatch(steps, 'nobody', 'no-answer', 2)).toEqual(steps);
    expect(buildDispatchQueue([], 0)).toEqual([]);
    expect(currentDispatchStep(undefined)).toBeNull();
  });
});

const sample = (mag: number, at: number): MotionSample => ({ x: 0, y: 0, z: mag, at });

describe('fall / impact detection', () => {
  it('magnitude of resting phone is gravity', () => {
    expect(accelerationMagnitude({ x: 0, y: 0, z: 9.8 })).toBeCloseTo(9.8);
  });

  it('free fall followed by impact triggers', () => {
    let s = initialFallState();
    let r = updateFallDetector(s, sample(9.8, 0)); s = r.state;
    expect(r.triggered).toBe(false);
    r = updateFallDetector(s, sample(1.5, 100)); s = r.state; // free fall
    expect(r.triggered).toBe(false);
    r = updateFallDetector(s, sample(26, 450)); // impact 350 ms later
    expect(r.triggered).toBe(true);
  });

  it('normal handling and a soft landing do not trigger', () => {
    let s = initialFallState();
    for (const [mag, at] of [[9.8, 0], [12, 100], [8, 200], [14, 300], [9.8, 400]] as const) {
      const r = updateFallDetector(s, sample(mag, at)); s = r.state;
      expect(r.triggered).toBe(false);
    }
    // Free fall but caught softly, and impact long after the window.
    let r = updateFallDetector(s, sample(2, 1000)); s = r.state;
    r = updateFallDetector(s, sample(15, 1300)); s = r.state;
    expect(r.triggered).toBe(false);
    r = updateFallDetector(s, sample(2, 5000)); s = r.state;
    r = updateFallDetector(s, sample(26, 8000));
    expect(r.triggered).toBe(false);
  });

  it('hard impact alone triggers, with a 60s cooldown', () => {
    let s = initialFallState();
    let r = updateFallDetector(s, sample(40, 10_000)); s = r.state;
    expect(r.triggered).toBe(true);
    r = updateFallDetector(s, sample(40, 11_000)); s = r.state;
    expect(r.triggered).toBe(false); // cooldown
    r = updateFallDetector(s, sample(40, 71_000));
    expect(r.triggered).toBe(true);
  });
});
