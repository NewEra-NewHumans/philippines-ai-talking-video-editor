import { describe, it, expect } from 'vitest';
import {
  defaultQikou, coerceQikou, estimateNoiseFloorDb, sensitivityToThresholdDb,
  effectiveSilenceParams, detectSubtitleGaps, mergeSegments, analyzeQikou,
  framesToSec, secToFrames, rippleMapTime, rippleRemapCues, rippleRemapItems, rippleClips,
} from '../src/lib/qikou';
import type { Cue } from '../src/lib/types';

describe('气口 defaults (reference panel)', () => {
  it('defaults are 0.80s / 0.15s / 65% / subtitle sync on', () => {
    const q = defaultQikou();
    expect(q.minPauseSec).toBe(0.8);
    expect(q.breathingPaddingSec).toBe(0.15);
    expect(q.noiseSensitivity).toBe(65);
    expect(q.syncSubtitleGaps).toBe(true);
  });
  it('coerce clamps and fills missing fields', () => {
    const q = coerceQikou({ minPauseSec: 99, noiseSensitivity: -5 });
    expect(q.minPauseSec).toBe(3);
    expect(q.noiseSensitivity).toBe(0);
    expect(q.breathingPaddingSec).toBe(0.15);
    expect(coerceQikou(null).minPauseSec).toBe(0.8);
  });
});

describe('noise-floor threshold mapping', () => {
  it('sensitivity raises threshold above the floor', () => {
    const floor = -50;
    expect(sensitivityToThresholdDb(floor, 0)).toBeCloseTo(-47, 0);
    expect(sensitivityToThresholdDb(floor, 65)).toBeGreaterThan(sensitivityToThresholdDb(floor, 0));
    expect(sensitivityToThresholdDb(floor, 100)).toBe(-32); // v0.5.3 cap
  });
  it('threshold is clamped to a sane absolute range', () => {
    expect(sensitivityToThresholdDb(-20, 100)).toBe(-32); // v0.5.3 cap
    expect(sensitivityToThresholdDb(-90, 0)).toBe(-62);
  });
  it('estimates noise floor from quiet windows', () => {
    const sr = 16000;
    const s = new Float32Array(sr * 4);
    // 2s speech (loud), 2s fan noise at ~-46 dBFS
    for (let i = 0; i < sr * 2; i++) s[i] = 0.4 * Math.sin(i / 8);
    for (let i = sr * 2; i < sr * 4; i++) s[i] = 0.005 * Math.sin(i / 3);
    const floor = estimateNoiseFloorDb(s, sr);
    expect(floor).toBeLessThan(-35);
    expect(floor).toBeGreaterThan(-60);
  });
  it('effective params: simple sliders vs DaVinci overrides', () => {
    const q = defaultQikou();
    const p = effectiveSilenceParams(q, -50);
    expect(p.minSilence).toBe(0.8);
    expect(p.prePadding).toBe(0.15);
    expect(p.postPadding).toBe(0.15);
    expect(p.thresholdDb).toBe(sensitivityToThresholdDb(-50, 65));
    const dv = effectiveSilenceParams(
      { ...q, davinciEnabled: true, thresholdDbOverride: -40, preRollFrames: 6, postRollFrames: 9, fps: 30 }, -50);
    expect(dv.thresholdDb).toBe(-40);
    expect(dv.prePadding).toBeCloseTo(0.2);  // 6 frames @30fps
    expect(dv.postPadding).toBeCloseTo(0.3); // 9 frames @30fps
  });
  it('frame padding conversion', () => {
    expect(framesToSec(15, 30)).toBe(0.5);
    expect(secToFrames(0.5, 30)).toBe(15);
    expect(framesToSec(12, 24)).toBe(0.5);
  });
});

describe('subtitle-gap cut detection', () => {
  const cues: Cue[] = [
    { id: '1', start: 1, end: 3, text: 'a' },
    { id: '2', start: 5, end: 7, text: 'b' },
    { id: '3', start: 7.4, end: 9, text: 'c' },
  ];
  it('finds gaps longer than threshold, shrunk by padding', () => {
    const gaps = detectSubtitleGaps(cues, 0.8, 0.15, 12);
    // 0→1 (1s), 3→5 (2s), 9→12 (3s); 7→7.4 too short
    expect(gaps.length).toBe(3);
    expect(gaps[1].start).toBeCloseTo(3.15);
    expect(gaps[1].end).toBeCloseTo(4.85);
  });
  it('no cues → no gaps', () => {
    expect(detectSubtitleGaps([], 0.8, 0.15, 12)).toEqual([]);
  });
  it('mergeSegments merges overlaps', () => {
    expect(mergeSegments([{ start: 3, end: 5 }, { start: 1, end: 3.5 }, { start: 8, end: 9 }]))
      .toEqual([{ start: 1, end: 5 }, { start: 8, end: 9 }]);
  });
});

describe('analyzeQikou end-to-end (synthetic audio)', () => {
  it('cuts a long pause and reports saved time', () => {
    const sr = 16000;
    const s = new Float32Array(sr * 8);
    const fill = (a: number, b: number) => {
      for (let i = a * sr; i < b * sr; i++) s[i] = 0.4 * Math.sin(2 * Math.PI * 220 * i / sr);
    };
    fill(0, 3); fill(5, 8); // 2s pause
    const r = analyzeQikou(s, sr, defaultQikou());
    expect(r.silence.length).toBe(1);
    expect(r.savedSec).toBeGreaterThan(1.4);
    expect(r.savedSec).toBeLessThan(2.1);
    expect(r.kept.length).toBe(2);
  });
  it('subtitle sync adds cue-gap cuts even when audio is not silent', () => {
    const sr = 16000;
    const s = new Float32Array(sr * 10).map((_, i) => 0.3 * Math.sin(i / 7)); // continuous
    const cues: Cue[] = [
      { id: '1', start: 0.5, end: 2, text: 'a' },
      { id: '2', start: 6, end: 8, text: 'b' },
    ];
    const withSync = analyzeQikou(s, sr, defaultQikou(), cues);
    const without = analyzeQikou(s, sr, { ...defaultQikou(), syncSubtitleGaps: false }, cues);
    expect(withSync.silence.length).toBeGreaterThan(without.silence.length);
    expect(withSync.savedSec).toBeGreaterThan(3);
  });
});

describe('ripple remapping', () => {
  const kept = [{ start: 0, end: 3 }, { start: 5, end: 8 }];
  it('maps source times to ripple timeline times', () => {
    expect(rippleMapTime(1, kept)).toBe(1);
    expect(rippleMapTime(4, kept)).toBe(3);   // inside cut → cut point
    expect(rippleMapTime(6, kept)).toBe(4);   // shifted earlier by 2s
    expect(rippleMapTime(8, kept)).toBe(6);
  });
  it('remaps cues and drops fully-cut cues', () => {
    const cues: Cue[] = [
      { id: '1', start: 1, end: 2, text: 'kept' },
      { id: '2', start: 3.5, end: 4.5, text: 'cut' },
      { id: '3', start: 6, end: 7, text: 'shifted', words: [{ word: 'x', start: 6.2, end: 6.5 }] },
    ];
    const out = rippleRemapCues(cues, kept);
    expect(out.map(c => c.id)).toEqual(['1', '3']);
    expect(out[1].start).toBe(4);
    expect(out[1].words?.[0].start).toBeCloseTo(4.2);
  });
  it('remaps timeline items (sounds/stickers)', () => {
    const out = rippleRemapItems([{ start: 6, end: 9, name: 's' }], kept);
    expect(out[0].start).toBe(4);
    expect(out[0].end).toBe(6);
  });
  it('ripple clips intersect existing clips with kept', () => {
    const clips = [{ id: 'c1', name: 'v', in: 0, out: 8, transition: 'Fade', transitionDur: 0.4 }];
    const out = rippleClips(clips, kept);
    expect(out.length).toBe(2);
    expect(out[0]).toMatchObject({ in: 0, out: 3, transition: 'Fade' });
    expect(out[1]).toMatchObject({ in: 5, out: 8 });
  });
});
