/**
 * 切口平滑 (cut smoothing) — v0.7.5, fixes "剪辑卡顿不连贯".
 *
 * Three layers, all pure / unit-tested:
 *  1. snapBoundariesToValley — move each interior cut boundary to the
 *     quietest 10 ms window within ±windowSec, and never inside a spoken
 *     word (word timings, when available, clamp the boundary to the word
 *     edge + a small breath). Cutting at an energy valley instead of
 *     mid-breath/mid-word is what removes the audible "jump".
 *  2. renderKeptWithFades — splice kept segments with a 20–40 ms
 *     raised-cosine fade at every join (used to MEASURE the improvement;
 *     the real export applies the same fades via FFmpeg afade per clip
 *     and via a gain envelope in the WebM recorder).
 *  3. maxJoinJump — largest absolute sample-to-sample discontinuity at
 *     the joins, before vs after fading (the acceptance number).
 */
import type { Segment } from './silence';
import type { WordTiming } from './types';

export const CUT_FADE_MS = 30;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** RMS dBFS of samples[a..b). */
function rmsDb(samples: Float32Array, a: number, b: number): number {
  if (b <= a) return -90;
  let sum = 0;
  for (let i = a; i < b; i++) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / (b - a));
  return rms <= 0 ? -90 : Math.max(-90, 20 * Math.log10(rms));
}

/**
 * Snap interior boundaries of kept segments to nearby energy valleys.
 * The first segment start and last segment end are left alone (they are
 * the programme edges). A boundary only moves when the valley is at
 * least 3 dB quieter than the original point, so already-good cuts and
 * existing timing expectations stay put. Word timings clamp movement:
 * a cut may not land inside a word.
 */
export function snapBoundariesToValley(
  kept: Segment[],
  samples: Float32Array,
  sampleRate: number,
  opts: { windowSec?: number; words?: WordTiming[] } = {},
): Segment[] {
  if (kept.length < 2 || !samples.length || sampleRate <= 0) return kept.map(k => ({ ...k }));
  const win = opts.windowSec ?? 0.12;
  const winSamples = Math.max(1, Math.floor(sampleRate * 0.01)); // 10 ms
  const words = (opts.words || []).filter(w => isFinite(w.start) && isFinite(w.end));
  const out = kept.map(k => ({ ...k }));

  const snapOne = (t: number, loBound: number, hiBound: number): number => {
    const lo = Math.max(loBound, t - win, 0);
    const hi = Math.min(hiBound, t + win, samples.length / sampleRate);
    if (hi <= lo) return t;
    const baseDb = rmsDb(samples,
      Math.floor(t * sampleRate), Math.floor(t * sampleRate) + winSamples);
    let bestT = t; let bestDb = baseDb;
    for (let s = lo; s <= hi; s += 0.01) {
      const a = Math.floor(s * sampleRate);
      const db = rmsDb(samples, a, Math.min(samples.length, a + winSamples));
      if (db < bestDb) { bestDb = db; bestT = s; }
    }
    let snapped = bestDb <= baseDb - 3 ? bestT : t;
    // Never cut inside a word: push to the nearer word edge (+30 ms breath
    // on the kept side is handled by the caller's padding; here we only
    // guarantee the boundary is outside the word itself).
    for (const w of words) {
      if (snapped > w.start + 0.02 && snapped < w.end - 0.02) {
        snapped = (snapped - w.start) < (w.end - snapped)
          ? Math.max(loBound, w.start - 0.03)
          : Math.min(hiBound, w.end + 0.03);
      }
    }
    return clamp(snapped, loBound, hiBound);
  };

  for (let i = 0; i < out.length - 1; i++) {
    const endT = out[i].end;
    const startT = out[i + 1].start;
    // The removed gap is [endT, startT]; boundaries may move inside it
    // (and a little into the kept side) but must keep order + min length.
    const newEnd = snapOne(endT, out[i].start + 0.1, startT - 0.02);
    const newStart = snapOne(startT, newEnd + 0.02, out[i + 1].end - 0.1);
    out[i].end = newEnd;
    out[i + 1].start = Math.max(newStart, newEnd + 0.02);
  }
  return out.filter(k => k.end - k.start > 0.03);
}

/**
 * Splice kept segments into one buffer. With fadeMs > 0 each segment
 * gets a raised-cosine fade-in/out of that length (except programme
 * start/end keep a shorter 5 ms anti-click fade), so joins crossfade
 * through near-zero instead of stepping between two unrelated samples.
 */
export function renderKeptWithFades(
  samples: Float32Array, sampleRate: number, kept: Segment[], fadeMs = CUT_FADE_MS,
): Float32Array {
  const parts = kept.map(k => {
    const a = clamp(Math.floor(k.start * sampleRate), 0, samples.length);
    const b = clamp(Math.ceil(k.end * sampleRate), a, samples.length);
    return samples.slice(a, b);
  });
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Float32Array(total);
  let pos = 0;
  parts.forEach((p, idx) => {
    out.set(p, pos);
    const fade = Math.min(
      Math.floor(sampleRate * fadeMs / 1000), Math.floor(p.length / 2));
    const edgeFade = Math.min(Math.floor(sampleRate * 0.005), Math.floor(p.length / 2));
    const fadeIn = idx === 0 ? edgeFade : fade;
    const fadeOut = idx === parts.length - 1 ? edgeFade : fade;
    for (let i = 0; i < fadeIn; i++) {
      const g = 0.5 - 0.5 * Math.cos(Math.PI * i / Math.max(1, fadeIn));
      out[pos + i] *= g;
    }
    for (let i = 0; i < fadeOut; i++) {
      const g = 0.5 - 0.5 * Math.cos(Math.PI * i / Math.max(1, fadeOut));
      out[pos + p.length - 1 - i] *= g;
    }
    pos += p.length;
  });
  return out;
}

/** Output-sample indices where kept segments join in the spliced buffer. */
export function joinIndices(sampleRate: number, kept: Segment[]): number[] {
  const joins: number[] = [];
  let acc = 0;
  kept.forEach((k, i) => {
    acc += Math.max(0, Math.ceil(k.end * sampleRate) - Math.floor(k.start * sampleRate));
    if (i < kept.length - 1) joins.push(acc);
  });
  return joins;
}

/**
 * Largest absolute jump between consecutive samples AT the joins.
 * A hard splice between two loud unrelated samples can jump ~1.0+
 * (audible click / 卡顿）; with 30 ms fades both sides approach zero
 * and the jump collapses to the fade slope.
 */
export function maxJoinJump(buffer: Float32Array, joins: number[]): number {
  let max = 0;
  for (const j of joins) {
    if (j > 0 && j < buffer.length) {
      max = Math.max(max, Math.abs(buffer[j] - buffer[j - 1]));
    }
  }
  return max;
}

/** Before/after join-jump measurement for a set of kept segments. Pure. */
export function measureCutSmoothness(
  samples: Float32Array, sampleRate: number, kept: Segment[], fadeMs = CUT_FADE_MS,
): { hardJump: number; fadedJump: number; joins: number } {
  const joins = joinIndices(sampleRate, kept);
  const hard = renderKeptWithFades(samples, sampleRate, kept, 0);
  const faded = renderKeptWithFades(samples, sampleRate, kept, fadeMs);
  return {
    hardJump: maxJoinJump(hard, joins),
    fadedJump: maxJoinJump(faded, joins),
    joins: joins.length,
  };
}
