import { describe, it, expect } from 'vitest';
import {
  analyzeQikou, defaultQikou, QIKOU_PRESETS, sensitivityToThresholdDb,
  rippleRemapCues, cuesSourceToTimeline, rippleClips,
} from '../src/lib/qikou';
import { generateDynamicZoom, zoomScaleAt } from '../src/lib/zoom';
import type { Clip, Cue } from '../src/lib/types';

const clip = (inn: number, out: number): Clip =>
  ({ id: `${inn}-${out}`, name: 'v', in: inn, out, transition: 'None', transitionDur: 0.4 });
const cue = (start: number, end: number, text = 'x'): Cue => ({ id: text, start, end, text });

describe('v0.5.3 气口 threshold safety (loud/BGM finished videos)', () => {
  it('threshold never exceeds -32 dB even with high noise floor', () => {
    // Maria's videos: floor estimate -37..-30 dB → old cap gave -20..-18 dB
    // and classified speech as silence (would cut 13–97%).
    expect(sensitivityToThresholdDb(-30.6, 65)).toBe(-32);
    expect(sensitivityToThresholdDb(-20, 100)).toBe(-32);
    expect(sensitivityToThresholdDb(-50, 65)).toBeCloseTo(-33.4, 0);
  });
  it('strong preset is 0.35s / 0.08s padding', () => {
    expect(QIKOU_PRESETS.strong.minPauseSec).toBe(0.35);
    expect(QIKOU_PRESETS.strong.breathingPaddingSec).toBe(0.08);
  });
  it('analysis reports kept duration and overcut flag', () => {
    const sr = 16000; const s = new Float32Array(sr * 10);
    for (let i = 0; i < sr * 2; i++) s[i] = 0.4 * Math.sin(i / 8);
    const r = analyzeQikou(s, sr, defaultQikou());
    expect(r.durationSec).toBeCloseTo(10);
    expect(r.keptSec).toBeLessThan(4);
    expect(r.overcut).toBe(true);
  });
});

describe('v0.5.3 subtitle alignment after cuts', () => {
  const kept = [{ start: 0, end: 3 }, { start: 5, end: 8 }]; // cut 3–5
  it('cue after cut shifts earlier by cut length', () => {
    const [c] = rippleRemapCues([cue(6, 7, 'after')], kept);
    expect(c.start).toBe(4); expect(c.end).toBe(5);
  });
  it('second cut on timeline cues (timeline→source→ripple) stays aligned', () => {
    // After first cut cue at timeline 4–5 (=source 6–7). Second analysis
    // kept (source) 0–3,5–6.5,7.5–8 → cue source 6–7 maps to 4–4.5.
    const kept2 = [{ start: 0, end: 3 }, { start: 5, end: 6.5 }, { start: 7.5, end: 8 }];
    const [c] = rippleRemapCues([cue(6, 7, 'x')], kept2);
    expect(c.start).toBeCloseTo(4); expect(c.end).toBeCloseTo(4.5);
  });
  it('ASR/SRT cues arriving after cuts convert to timeline times', () => {
    const clips = rippleClips([clip(0, 10)], kept);
    const out = cuesSourceToTimeline([cue(1, 2, 'a'), cue(3.5, 4.5, 'cut'), cue(6, 7, 'b')], clips);
    expect(out.map(c => c.text)).toEqual(['a', 'b']); // fully-cut cue dropped
    expect(out[1].start).toBe(4);
  });
  it('karaoke word times remap with cue', () => {
    const c: Cue = { id: 'k', start: 6, end: 7, text: 'hi there',
      words: [{ word: 'hi', start: 6, end: 6.4 }, { word: 'there', start: 6.5, end: 7 }] };
    const [r] = rippleRemapCues([c], kept);
    expect(r.words![0].start).toBe(4); expect(r.words![1].end).toBe(5);
  });
});

describe('v0.5.3 dynamic zoom', () => {
  const peaks = Array.from({ length: 800 }, (_, i) => (i === 400 ? 1 : 0.3));
  it('generates slow push + emphasis that returns to base', () => {
    const kfs = generateDynamicZoom(peaks, 60, { intensity: 1 });
    expect(kfs.length).toBeGreaterThan(8);
    expect(kfs.every(k => k.source === 'dynzoom')).toBe(true);
    expect(Math.max(...kfs.map(k => k.scale))).toBeCloseTo(1.15, 2);
    expect(zoomScaleAt(kfs, 30)).toBeGreaterThan(1.1); // emphasis at peak t=30
    expect(zoomScaleAt(kfs, 59)).toBeLessThan(1.09);   // back near base/slow
    expect(zoomScaleAt(kfs, 3)).toBeGreaterThan(1.0);  // slow push visible
  });
  it('intensity scales the push', () => {
    const soft = generateDynamicZoom(peaks, 60, { intensity: 0.5 });
    expect(Math.max(...soft.map(k => k.scale))).toBeCloseTo(1.075, 2);
  });
});
