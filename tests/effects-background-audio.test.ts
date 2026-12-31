import { describe, it, expect } from 'vitest';
import {
  defaultFilter, applyFilterPreset, filterCss, fadeAlpha, defaultBeauty, beautyActive,
  TEMPLATES, applyTemplate, newSticker, stickerActiveAt, stickerEntrance, type TemplateState,
} from '../src/lib/effects';
import {
  hexToRgb, chromaAlpha, applyChromaKey, applyMaskAlpha,
  smoothCenters, computeCrop, reframeKeyframes,
} from '../src/lib/background';
import {
  defaultAudioFx, audioParams, measureRmsDb, normalizationGainDb, duckGain, dbToGain,
} from '../src/lib/audioFx';

describe('chroma key alpha', () => {
  const green = hexToRgb('#00b140');
  it('key color is transparent, skin tone is opaque', () => {
    expect(chromaAlpha(0, 177, 64, green, 0.32, 0.18)).toBe(0);
    expect(chromaAlpha(220, 170, 140, green, 0.32, 0.18)).toBe(255);
  });
  it('feather gives partial alpha between tolerance and tolerance+feather', () => {
    const a = chromaAlpha(60, 170, 90, green, 0.1, 0.4);
    expect(a).toBeGreaterThan(0); expect(a).toBeLessThan(255);
  });
  it('applyChromaKey clears green pixels and suppresses spill', () => {
    const data = new Uint8ClampedArray([
      0, 177, 64, 255,     // pure key
      200, 210, 180, 255,  // greenish fringe
      220, 170, 140, 255,  // skin
    ]);
    applyChromaKey(data, '#00b140', 0.3, 0.15, 0.8);
    expect(data[3]).toBe(0);
    expect(data[11]).toBe(255);
    expect(data[5]).toBeLessThan(210); // green channel pulled down
  });
  it('mask alpha applies person probability', () => {
    const data = new Uint8ClampedArray([10, 20, 30, 255, 10, 20, 30, 255]);
    applyMaskAlpha(data, new Float32Array([1, 0]), 2, 1, 2, 1);
    expect(data[3]).toBe(255); expect(data[7]).toBe(0);
  });
});

describe('auto reframe crop + smoothing', () => {
  it('crop for 9:16 from 16:9 source is narrow and clamped', () => {
    const crop = computeCrop(1920, 1080, 9 / 16, { cx: 0.9, cy: 0.5 }, 1);
    expect(crop.h).toBe(1);
    expect(crop.w).toBeCloseTo((9 / 16) / (16 / 9), 3);
    expect(crop.x + crop.w).toBeLessThanOrEqual(1);
    expect(crop.x).toBeGreaterThan(0.4); // follows subject right
  });
  it('strength 0 keeps centered crop', () => {
    const crop = computeCrop(1920, 1080, 9 / 16, { cx: 0.95, cy: 0.5 }, 0);
    expect(crop.x).toBeCloseTo((1 - crop.w) / 2, 2);
  });
  it('smoothing dampens jitter', () => {
    const raw = [
      { time: 0, cx: 0.5, cy: 0.4 }, { time: 1, cx: 0.9, cy: 0.4 },
      { time: 2, cx: 0.5, cy: 0.4 }, { time: 3, cx: 0.9, cy: 0.4 },
    ];
    const sm = smoothCenters(raw, 0.35);
    const rawJump = Math.abs(raw[1].cx - raw[0].cx);
    const smJump = Math.abs(sm[1].cx - sm[0].cx);
    expect(smJump).toBeLessThan(rawJump);
  });
  it('reframe keyframes shift opposite the subject and zoom in', () => {
    const kfs = reframeKeyframes([{ time: 0, cx: 0.75, cy: 0.38 }], 1920, 1080, 9 / 16, 1);
    expect(kfs[0].x).toBeLessThan(0);
    expect(kfs[0].scale).toBeGreaterThan(1);
    expect(kfs[0].scale).toBeLessThanOrEqual(1.6);
  });
});

describe('templates / filters / stickers', () => {
  const baseState = (): TemplateState => ({
    subColor: '#fff', subSize: 20, subBottom: 5, highlight: '', aspect: '16:9',
    filter: defaultFilter(), beauty: defaultBeauty(),
    clips: [{ transition: 'None' }, { transition: 'None' }],
    keyframes: [], stickers: [],
  });
  it('has at least 6 templates including sermon + commerce', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(6);
    expect(TEMPLATES.map(t => t.id)).toContain('sermon');
    expect(TEMPLATES.map(t => t.id)).toContain('commerce');
  });
  it('applying big-subs sets subtitle style, transition, zoom, sticker', () => {
    const out = applyTemplate(baseState(), 'big-subs', 2);
    expect(out.subSize).toBe(44);
    expect(out.subColor).toBe('#ffe600');
    expect(out.aspect).toBe('9:16');
    expect(out.clips.every(c => c.transition === 'Zoom')).toBe(true);
    expect(out.keyframes.some(k => k.scale === 1.2)).toBe(true);
    expect(out.stickers.length).toBe(1);
    expect(out.filter.preset).toBe('vivid');
  });
  it('unknown template is a no-op', () => {
    const s = baseState();
    expect(applyTemplate(s, 'nope', 0)).toBe(s);
  });
  it('filter presets + css + fade', () => {
    const f = applyFilterPreset(defaultFilter(), 'cinematic');
    expect(f.vignette).toBeGreaterThan(0);
    expect(filterCss(f)).toContain('contrast(');
    const fade = { ...defaultFilter(), fadeIn: 2, fadeOut: 2 };
    expect(fadeAlpha(fade, 0, 10)).toBe(0);
    expect(fadeAlpha(fade, 1, 10)).toBe(0.5);
    expect(fadeAlpha(fade, 5, 10)).toBe(1);
    expect(fadeAlpha(fade, 10, 10)).toBe(0);
  });
  it('beauty active only when enabled and non-zero', () => {
    expect(beautyActive(defaultBeauty())).toBe(false);
    expect(beautyActive({ ...defaultBeauty(), smoothing: 0.5 })).toBe(true);
    expect(beautyActive({ ...defaultBeauty(), smoothing: 0.5, enabled: false })).toBe(false);
  });
  it('sticker timing + entrance animation', () => {
    const st = { ...newSticker('star', 2), end: 5 };
    expect(stickerActiveAt(st, 1.9)).toBe(false);
    expect(stickerActiveAt(st, 3)).toBe(true);
    expect(stickerActiveAt(st, 5.1)).toBe(false);
    const early = stickerEntrance(st, 2.05);
    const settled = stickerEntrance(st, 3);
    expect(early.opacity).toBeLessThan(settled.opacity);
    expect(settled).toEqual({ scaleMul: 1, opacity: 1, dyPct: 0 });
  });
});

describe('audio param mapping', () => {
  it('noise reduction raises gate threshold and deepens floor', () => {
    const low = audioParams({ ...defaultAudioFx(), noiseReduction: 0 });
    const high = audioParams({ ...defaultAudioFx(), noiseReduction: 1 });
    expect(high.gateThresholdDb).toBeGreaterThan(low.gateThresholdDb);
    expect(high.gateFloorGain).toBeLessThan(low.gateFloorGain);
    expect(high.shelfCutDb).toBeLessThan(low.shelfCutDb);
  });
  it('hum notch + highpass + EQ presets map through', () => {
    const p = audioParams({ ...defaultAudioFx(), humNotch: 50, highPass: true, voicePreset: 'broadcast' });
    expect(p.notchHz).toBe(50);
    expect(p.highPassHz).toBe(100); // v0.7.3: standard level maps high-pass to 100Hz
    expect(p.eq.length).toBe(4);
    expect(audioParams({ ...defaultAudioFx(), humNotch: 0 }).notchHz).toBeNull();
  });
  it('compressor amount maps to threshold/ratio', () => {
    const p = audioParams({ ...defaultAudioFx(), compressor: 1 });
    expect(p.compRatio).toBe(5); // v0.7.7 gentler
    expect(p.compThresholdDb).toBe(-28); // v0.7.7
  });
  it('loudness measure + normalization gain clamp', () => {
    const quiet = new Float32Array(16000).fill(0.01); // ≈ -40 dBFS RMS
    expect(measureRmsDb(quiet)).toBeCloseTo(-40, 0);
    expect(normalizationGainDb(quiet, -16)).toBe(18); // clamped
    const loud = new Float32Array(16000).fill(0.5);
    expect(normalizationGainDb(loud, -16)).toBeLessThan(0);
    expect(dbToGain(0)).toBe(1);
    expect(duckGain(1)).toBeCloseTo(0.25);
    expect(duckGain(0)).toBe(1);
  });
});
