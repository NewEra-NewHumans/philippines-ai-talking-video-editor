/**
 * Dynamic zoom (动态缩放) generation for AI Quick Edit.
 * Slow push-in per sentence-ish segment + emphasis push at loud peaks,
 * always returning toward base so the frame never stays zoomed.
 * Pure — unit tested. Times are SOURCE times; caller maps to timeline.
 */
import type { Keyframe } from './types';
import { uid } from './types';

export interface DynZoomOptions {
  intensity: number;   // 0.5 subtle … 1 normal … 1.5 strong
  segmentSec?: number; // slow-push segment length, default 6
  baseScale?: number;  // default 1
}
/**
 * peaks: waveform peaks (0..1) evenly spaced over `duration` seconds.
 * Returns keyframes (source='dynzoom') sorted by time:
 *  - every segment: base → base+0.08*intensity slow push, then reset
 *  - loud peaks (>82% of max, ≥4s apart): push to base+0.15*intensity
 *    over 0.4s, hold ~0.8s, ease back over 0.6s.
 */
export function generateDynamicZoom(peaks: number[], duration: number,
  opts: DynZoomOptions): Keyframe[] {
  if (!peaks.length || duration <= 0) return [];
  const inten = Math.min(2, Math.max(0.2, opts.intensity || 1));
  const seg = opts.segmentSec ?? 6;
  const base = opts.baseScale ?? 1;
  const slow = base + 0.08 * inten;
  const emph = base + 0.15 * inten;
  const kf = (time: number, scale: number): Keyframe =>
    ({ id: uid(), time: Math.max(0, Math.min(duration, time)), scale, x: 0, y: 0, source: 'dynzoom' });
  const out: Keyframe[] = [kf(0, base)];
  for (let s = 0; s < duration; s += seg) {
    const end = Math.min(duration, s + seg);
    if (end - s > 1.5) out.push(kf(end - 0.3, slow));
    if (end < duration) out.push(kf(end, base));
  }
  const maxP = Math.max(...peaks, 0.001);
  let lastEmph = -10;
  peaks.forEach((p, i) => {
    const t = (i / peaks.length) * duration;
    if (p > maxP * 0.82 && t - lastEmph >= 4 && t > 0.5 && t < duration - 1.5) {
      lastEmph = t;
      out.push(kf(t - 0.4, base), kf(t, emph), kf(t + 0.8, emph), kf(t + 1.4, base));
    }
  });
  // sort + dedupe near-identical times (keep later = emphasis wins)
  out.sort((a, b) => a.time - b.time);
  const dedup: Keyframe[] = [];
  for (const k of out) {
    const prev = dedup[dedup.length - 1];
    if (prev && k.time - prev.time < 0.005) dedup[dedup.length - 1] = k;
    else dedup.push(k);
  }
  return dedup;
}
/** Interpolate scale at time t (smoothstep) — mirrors App preview/export. */
export function zoomScaleAt(kfs: Keyframe[], t: number): number {
  const s = [...kfs].sort((a, b) => a.time - b.time);
  if (!s.length) return 1;
  if (t <= s[0].time) return s[0].scale;
  if (t >= s[s.length - 1].time) return s[s.length - 1].scale;
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i], b = s[i + 1];
    if (t >= a.time && t <= b.time) {
      const p = (t - a.time) / Math.max(0.001, b.time - a.time);
      const e = p * p * (3 - 2 * p);
      return a.scale + (b.scale - a.scale) * e;
    }
  }
  return 1;
}
