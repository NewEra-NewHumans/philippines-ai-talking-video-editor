/**
 * 剪辑气口设置（停顿与杂音切除）— 气口 (pause/filler-gap) removal settings
 * replicating Maria's reference panel, integrated with lib/silence.ts.
 *
 * Simple sliders: minimum pause threshold (s), breathing padding (s),
 * ambient-noise sensitivity (%) mapped to a noise-floor-relative dB
 * threshold, and subtitle-gap sync. The collapsible 达芬奇精细 (DaVinci
 * fine) section overrides with an explicit dB threshold + frame padding.
 * Applying cuts is ripple-aligned: later clips/subtitles/sounds/stickers
 * shift earlier, as ONE undoable action.
 */
import { detectSilence, type Segment, type SilenceParams } from './silence';
import { snapBoundariesToValley } from './cutSmooth';
import type { Clip, Cue } from './types';
import { uid } from './types';

export interface QikouSettings {
  minPauseSec: number;        // 最小停顿阈值, default 0.80
  breathingPaddingSec: number;// 前后呼吸留白, default 0.15
  noiseSensitivity: number;   // 环境底噪过滤灵敏度 %, default 65
  syncSubtitleGaps: boolean;  // 同步剪除字幕间长空白停顿, default on
  // 达芬奇精细 (null = not set, simple sliders rule)
  davinciEnabled: boolean;
  thresholdDbOverride: number | null;
  preRollFrames: number | null;
  postRollFrames: number | null;
  minClipFrames: number | null;
  fps: number;                // project fps for frame conversion
}
export const defaultQikou = (): QikouSettings => ({
  minPauseSec: 0.8,
  breathingPaddingSec: 0.15,
  noiseSensitivity: 65,
  syncSubtitleGaps: true,
  davinciEnabled: false,
  thresholdDbOverride: null,
  preRollFrames: null,
  postRollFrames: null,
  minClipFrames: null,
  fps: 30,
});
export function coerceQikou(raw: any): QikouSettings {
  const d = defaultQikou();
  if (!raw || typeof raw !== 'object') return d;
  const num = (v: any, fb: number, lo: number, hi: number) =>
    typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb;
  const numOrNull = (v: any, lo: number, hi: number) =>
    typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null;
  return {
    minPauseSec: num(raw.minPauseSec, d.minPauseSec, 0.1, 3),
    breathingPaddingSec: num(raw.breathingPaddingSec, d.breathingPaddingSec, 0, 0.6),
    noiseSensitivity: Math.round(num(raw.noiseSensitivity, d.noiseSensitivity, 0, 100)),
    syncSubtitleGaps: raw.syncSubtitleGaps !== false,
    davinciEnabled: raw.davinciEnabled === true,
    thresholdDbOverride: numOrNull(raw.thresholdDbOverride, -70, -10),
    preRollFrames: numOrNull(raw.preRollFrames, 0, 120),
    postRollFrames: numOrNull(raw.postRollFrames, 0, 120),
    minClipFrames: numOrNull(raw.minClipFrames, 0, 300),
    fps: num(raw.fps, d.fps, 12, 120),
  };
}

export const framesToSec = (frames: number, fps: number) => frames / Math.max(1, fps);
export const secToFrames = (sec: number, fps: number) => Math.round(sec * Math.max(1, fps));

/**
 * Estimate the ambient noise floor (dBFS) from the quietest RMS windows:
 * the 10th percentile of 50 ms window levels. Pure.
 */
export function estimateNoiseFloorDb(samples: Float32Array, sampleRate: number): number {
  const win = Math.max(1, Math.floor(sampleRate * 0.05));
  const levels: number[] = [];
  for (let i = 0; i < samples.length; i += win) {
    let sum = 0; const n = Math.min(win, samples.length - i);
    for (let j = 0; j < n; j++) sum += samples[i + j] * samples[i + j];
    const rms = Math.sqrt(sum / n);
    levels.push(rms <= 0 ? -90 : Math.max(-90, 20 * Math.log10(rms)));
  }
  if (!levels.length) return -60;
  levels.sort((a, b) => a - b);
  return levels[Math.min(levels.length - 1, Math.floor(levels.length * 0.1))];
}

/**
 * Sensitivity % → silence threshold dB relative to the noise floor.
 * 0% sits just above the floor (+3 dB, only true silence counts);
 * 100% raises it +24 dB so fan/hum noise also counts as cuttable 气口.
 * Clamped to a sane absolute range. Pure.
 */
export function sensitivityToThresholdDb(noiseFloorDb: number, sensitivityPct: number): number {
  const s = Math.min(100, Math.max(0, sensitivityPct)) / 100;
  const db = noiseFloorDb + 3 + s * 21;
  // Cap at -32 dB: on loud finished videos (BGM/compressed, noise floor
  // estimate -37..-30 dB) the old -18 cap classified normal speech as
  // silence and would cut most of the video (measured on Maria's 3 videos).
  return Math.round(Math.min(-32, Math.max(-62, db)) * 10) / 10;
}

/** Effective silence-detection params for the current settings. Pure. */
export function effectiveSilenceParams(q: QikouSettings, noiseFloorDb: number): SilenceParams {
  const davinci = q.davinciEnabled;
  const thresholdDb = davinci && q.thresholdDbOverride !== null
    ? q.thresholdDbOverride
    : sensitivityToThresholdDb(noiseFloorDb, q.noiseSensitivity);
  // detectSilence shrinks a silence by postPadding at its start (keeps speech
  // after the previous sentence = post-roll) and prePadding at its end
  // (keeps speech before the next sentence = pre-roll).
  const postPadding = davinci && q.postRollFrames !== null
    ? framesToSec(q.postRollFrames, q.fps) : q.breathingPaddingSec;
  const prePadding = davinci && q.preRollFrames !== null
    ? framesToSec(q.preRollFrames, q.fps) : q.breathingPaddingSec;
  return { thresholdDb, minSilence: q.minPauseSec, prePadding, postPadding };
}

/**
 * Long gaps between subtitle cues (source times) that should also be cut:
 * gap longer than minPause, shrunk by breathing padding on both sides.
 * Pure.
 */
export function detectSubtitleGaps(cues: Cue[], minPauseSec: number,
  paddingSec: number, duration: number): Segment[] {
  if (!cues.length) return [];
  const sorted = [...cues].sort((a, b) => a.start - b.start);
  const gaps: Segment[] = [];
  const add = (from: number, to: number) => {
    if (to - from > minPauseSec) {
      const start = from + paddingSec, end = to - paddingSec;
      if (end - start > 0.03) gaps.push({ start, end });
    }
  };
  add(0, sorted[0].start);
  for (let i = 0; i < sorted.length - 1; i++) add(sorted[i].end, sorted[i + 1].start);
  add(sorted[sorted.length - 1].end, duration);
  return gaps;
}

/** Merge overlapping/adjacent segments. Pure. */
export function mergeSegments(segs: Segment[]): Segment[] {
  const sorted = [...segs].filter(s => s.end > s.start).sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end + 0.001) last.end = Math.max(last.end, s.end);
    else out.push({ ...s });
  }
  return out;
}

export interface QikouAnalysis {
  silence: Segment[];       // segments to cut (source times)
  kept: Segment[];          // segments that remain (source times)
  noiseFloorDb: number;
  thresholdDb: number;
  savedSec: number;
  durationSec: number;
  keptSec: number;          // duration after cut
  overcut: boolean;         // saved >40% — likely threshold too high (BGM/loud)
}
/** One-click 气口 presets. Strong = visibly tighter for raw talking-head. */
export const QIKOU_PRESETS: Record<string, Partial<QikouSettings>> = {
  gentle: { minPauseSec: 1.0, breathingPaddingSec: 0.2, noiseSensitivity: 50 },
  standard: { minPauseSec: 0.8, breathingPaddingSec: 0.15, noiseSensitivity: 65 },
  strong: { minPauseSec: 0.35, breathingPaddingSec: 0.08, noiseSensitivity: 75 },
};
/**
 * Full 气口 analysis: RMS silence detection with noise-floor-relative
 * threshold, optionally merged with subtitle-gap cuts. Pure (samples in).
 */
export function analyzeQikou(samples: Float32Array, sampleRate: number,
  q: QikouSettings, cues: Cue[] = [], words?: { word: string; start: number; end: number }[]): QikouAnalysis {
  const duration = samples.length / sampleRate;
  const noiseFloorDb = estimateNoiseFloorDb(samples, sampleRate);
  const params = effectiveSilenceParams(q, noiseFloorDb);
  const base = detectSilence(samples, sampleRate, params);
  let silence = base.silence;
  if (q.syncSubtitleGaps && cues.length) {
    const pad = q.davinciEnabled && q.preRollFrames !== null
      ? framesToSec(q.preRollFrames, q.fps) : q.breathingPaddingSec;
    silence = mergeSegments([...silence, ...detectSubtitleGaps(cues, q.minPauseSec, pad, duration)]);
  }
  const kept: Segment[] = [];
  let cur = 0;
  for (const s of silence) {
    if (s.start > cur) kept.push({ start: cur, end: s.start });
    cur = Math.max(cur, s.end);
  }
  if (cur < duration) kept.push({ start: cur, end: duration });
  const minClipSec = q.davinciEnabled && q.minClipFrames !== null
    ? framesToSec(q.minClipFrames, q.fps) : 0.05;
  const keptRaw = kept.filter(k => k.end - k.start >= Math.max(0.05, minClipSec));
  // v0.7.5: snap cut points to energy valleys / word edges so joins do
  // not land mid-breath or mid-word （卡顿不连贯）.
  const cueWords = words?.length ? words : cues.flatMap(c => c.words || []);
  const keptFiltered = snapBoundariesToValley(keptRaw, samples, sampleRate,
    { words: cueWords.length ? cueWords : undefined });
  const keptDur = keptFiltered.reduce((a, k) => a + k.end - k.start, 0);
  const savedSec = Math.max(0, duration - keptDur);
  return {
    silence, kept: keptFiltered, noiseFloorDb,
    thresholdDb: params.thresholdDb, savedSec,
    durationSec: duration, keptSec: keptDur,
    overcut: duration > 0 && savedSec / duration > 0.4,
  };
}

/* ---------------- ripple alignment ---------------- */
/**
 * Map a source time to its new timeline time after cutting everything not
 * in `kept`. Times inside a cut clamp to the cut point. Pure.
 */
export function rippleMapTime(t: number, kept: Segment[]): number {
  let acc = 0;
  for (const k of kept) {
    if (t < k.start) return acc;
    if (t <= k.end) return acc + (t - k.start);
    acc += k.end - k.start;
  }
  return acc;
}
/** Remap cues (and karaoke words) to ripple-aligned timeline times; drop fully-cut cues. */
export function rippleRemapCues(cues: Cue[], kept: Segment[]): Cue[] {
  const out: Cue[] = [];
  for (const c of cues) {
    const start = rippleMapTime(c.start, kept);
    const end = rippleMapTime(c.end, kept);
    if (end - start < 0.05) continue; // fully inside a cut
    out.push({
      ...c, start, end,
      words: c.words?.map(w => ({ ...w, start: rippleMapTime(w.start, kept), end: rippleMapTime(w.end, kept) })),
    });
  }
  return out;
}
/** Remap timeline items (sound placements, stickers) that carry start[/end]. */
export function rippleRemapItems<T extends { start: number; end?: number }>(items: T[], kept: Segment[]): T[] {
  return items.map(it => ({
    ...it,
    start: rippleMapTime(it.start, kept),
    ...(it.end !== undefined ? { end: Math.max(rippleMapTime(it.start, kept) + 0.1, rippleMapTime(it.end, kept)) } : {}),
  }));
}
/** New clip list: existing clips intersected with kept segments (source times). */
export function rippleClips(clips: Clip[], kept: Segment[]): Clip[] {
  const next: Clip[] = [];
  for (const c of clips) for (const k of kept) {
    const a = Math.max(c.in, k.start), b = Math.min(c.out, k.end);
    if (b - a > 0.05) next.push({ ...c, id: uid(), in: a, out: b });
  }
  return next;
}

/** Source time → timeline time given current clips; null if cut out. Pure. */
export function sourceToTimelineTime(t: number, clips: Clip[]): number | null {
  let acc = 0;
  for (const c of clips) {
    if (t >= c.in && t <= c.out) return acc + (t - c.in);
    acc += c.out - c.in;
  }
  return null;
}
/**
 * Convert source-time cues (fresh ASR / imported SRT) to timeline times
 * for the CURRENT clip list, dropping cues in cut-out ranges. Use whenever
 * cues arrive after cuts already exist, so preview/export/SRT all align.
 */
export function cuesSourceToTimeline(cues: Cue[], clips: Clip[]): Cue[] {
  const kept = clips.map(c => ({ start: c.in, end: c.out }));
  // rippleMapTime over clip ranges in order = timeline mapping (clips are
  // normally source-ordered; reordered clips keep cue order by source).
  return rippleRemapCues(cues, kept);
}

/** Live preview summary shown while dragging 气口 parameters (v0.7.3). Pure. */
export interface QikouPreview {
  cutCount: number; savedSec: number; keptSec: number; durationSec: number;
  overcut: boolean; hasCuts: boolean;
}
export function qikouPreview(a: QikouAnalysis | null): QikouPreview | null {
  if (!a) return null;
  return {
    cutCount: a.silence.length,
    savedSec: Math.round(a.savedSec * 10) / 10,
    keptSec: a.keptSec,
    durationSec: a.durationSec,
    overcut: a.overcut,
    hasCuts: a.silence.length > 0,
  };
}
