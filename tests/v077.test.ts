/**
 * v0.7.7 regression: 声音忽高忽低 (pumping) after 气口 cuts.
 * Root causes measured 2026-12-31 on a 6-sentence synthetic sample
 * (sentence RMS -30..-16 dB, pause noise -40 dB) + test film A:
 *  - WebAudio preview expander threshold -38 dBFS (standard) sat inside
 *    quiet speech: sentence spread 13.6 -> 17.1 dB (strong: 37.5 dB).
 *  - Single-pass loudnorm is dynamic: identical-level sentences got
 *    +15.3 vs +9.6 dB depending on history; export spread stayed 6.8 dB.
 *  - Cut-only / batch export had no leveling at all (spread 13.6 dB).
 * Fix: gentler gate/comp, speechnorm sentence leveling (音量稳定,
 * default on) in denoise + stabilize-only + batch chains, slow AGC in
 * preview, A/B loudness align. Measured after: denoise spread 2.9 dB,
 * stabilize-only 4.1 dB, pause noise -62 / -36 dB.
 */
import { describe, it, expect } from 'vitest';
import {
  audioParams, buildDenoiseFilterChain, buildVoiceFilterChain,
  coerceAudioFx, defaultAudioFx, denoiseParams, gateGainForDb,
  agcGainDbFor, abAlignGainDb, measureNoiseStats,
} from '../src/lib/audioFx';
import { buildMp4ExportCommand } from '../src/lib/exportMp4';
import { STRINGS } from '../src/lib/i18n';

describe('v0.7.7 volume stabilize defaults + coerce', () => {
  it('defaults on, old projects get it, explicit false stays off', () => {
    expect(defaultAudioFx().volumeStabilize).toBe(true);
    expect(coerceAudioFx({ enabled: true }).volumeStabilize).toBe(true);
    expect(coerceAudioFx({ volumeStabilize: false }).volumeStabilize).toBe(false);
  });
});

describe('v0.7.7 gentler gate/comp (no pumping)', () => {
  it('preview gate threshold is below quiet speech at standard', () => {
    const p = audioParams({ ...defaultAudioFx(), enabled: true });
    expect(p.gateThresholdDb).toBeLessThanOrEqual(-44);
    // quiet sentence at -30 dB RMS must pass essentially untouched
    expect(gateGainForDb(-30, p.gateThresholdDb, p.gateFloorGain)).toBeGreaterThan(0.9);
    expect(p.compAttack).toBeGreaterThanOrEqual(0.02);
    expect(p.compRelease).toBeGreaterThanOrEqual(0.35);
    expect(p.compRatio).toBeLessThanOrEqual(3);
  });
  it('ffmpeg gate/comp are gentler than v0.7.6', () => {
    const p = denoiseParams({ denoiseLevel: 'standard', denoiseStrength: 60, targetLoudnessDb: -16 });
    expect(20 * Math.log10(p.gateThreshold)).toBeLessThan(-36);
    expect(p.gateRatio).toBeLessThanOrEqual(3.2);
    expect(p.compRatio).toBeLessThanOrEqual(3);
    const chain = buildDenoiseFilterChain({ ...defaultAudioFx(), enabled: true, humNotch: 60 });
    expect(chain).toContain('attack=20:release=350');
    expect(chain).toContain('attack=30:release=400');
    expect(chain).toContain('makeup=1');
    expect(chain).not.toContain('loudnorm');
    expect(chain).toContain('speechnorm=e=12');
  });
  it('stabilize off + normalize off = no leveling filter', () => {
    const chain = buildDenoiseFilterChain({
      ...defaultAudioFx(), enabled: true, volumeStabilize: false, normalize: false,
    });
    expect(chain).not.toContain('speechnorm');
  });
});

describe('v0.7.7 voice chain for export/batch', () => {
  it('stabilize-only chain levels without full denoise', () => {
    const chain = buildVoiceFilterChain(defaultAudioFx());
    expect(chain).toContain('speechnorm=e=8');
    expect(chain).toContain('afftdn=nr=8');
    expect(chain).not.toContain('agate');
  });
  it('both off = plain resample; denoise on = full chain', () => {
    expect(buildVoiceFilterChain({ ...defaultAudioFx(), volumeStabilize: false }))
      .toBe('aresample=48000');
    expect(buildVoiceFilterChain({ ...defaultAudioFx(), enabled: true }))
      .toContain('afftdn=nr=');
  });
  it('MP4 export includes leveling by default and stream-copy only when off', () => {
    const base = {
      input: 'in.mp4', clips: [{ id: 'a', name: '', in: 0, out: 10, transition: 'None', transitionDur: 0 }],
      aspect: '9:16' as const, resolution: '720p' as const, assToken: null,
      placements: [], extraInputs: [], totalSec: 10, output: 'out.mp4',
      sourceW: 720, sourceH: 1280, sourceDuration: 10,
    };
    const on = buildMp4ExportCommand({ ...base, audioFx: defaultAudioFx() }).join(' ');
    expect(on).toContain('speechnorm');
    expect(on).not.toContain('-c copy');
    const off = buildMp4ExportCommand({
      ...base, audioFx: { ...defaultAudioFx(), volumeStabilize: false },
    }).join(' ');
    expect(off).toContain('copy');
  });
});

describe('v0.7.7 AGC / A-B align / spread measure', () => {
  it('agc gain clamps and targets', () => {
    expect(agcGainDbFor(-29, -19)).toBe(10);
    expect(agcGainDbFor(-9, -19)).toBe(-10);
    expect(agcGainDbFor(-40, -20)).toBe(12);
    expect(agcGainDbFor(-21, -19)).toBe(2);
    expect(agcGainDbFor(NaN, -19)).toBe(0);
  });
  it('ab align clamps to ±12 dB', () => {
    expect(abAlignGainDb(-30, -18)).toBe(12);
    expect(abAlignGainDb(-18, -30)).toBe(-12);
    expect(abAlignGainDb(-24, -19)).toBe(5);
  });
  it('spreadDb measures per-second active level range', () => {
    const sr = 16000;
    const samples = new Float32Array(sr * 6);
    const levels = [0.03, 0.2, 0.05, 0.3, 0.04, 0.15];
    levels.forEach((amp, sec) => {
      for (let i = 0; i < sr; i++)
        samples[sec * sr + i] = amp * Math.sin(2 * Math.PI * 200 * i / sr);
    });
    const st = measureNoiseStats(samples, sr);
    expect(st.spreadDb).toBeGreaterThan(8);
  });
  it('stabilize strings exist in all three languages', () => {
    for (const k of ['volumeStabilize', 'volumeStabilizeNote', 'volumeSpread'] as const) {
      expect(STRINGS[k].zh).toBeTruthy();
      expect(STRINGS[k].en).toBeTruthy();
      expect(STRINGS[k].fil).toBeTruthy();
    }
  });
});
