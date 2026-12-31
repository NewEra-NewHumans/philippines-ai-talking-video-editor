import { describe, it, expect } from 'vitest';
import {
  classifyDrop, coerceDenoise, defaultDenoise, denoiseParams,
  effectiveStrength, isDirty, isVideoFile,
} from '../src/lib/denoise';
import { STRINGS } from '../src/lib/i18n';

describe('mobile denoise (v0.7.3)', () => {
  it('stronger level maps to stronger gate/high-pass', () => {
    const light = denoiseParams({ ...defaultDenoise(), enabled: true, level: 'light', strength: 30 });
    const strong = denoiseParams({ ...defaultDenoise(), enabled: true, level: 'strong', strength: 90 });
    expect(strong.gateThresholdDb).toBeGreaterThan(light.gateThresholdDb);
    expect(strong.gateFloorGain).toBeLessThan(light.gateFloorGain);
    expect(strong.highPassHz).toBeGreaterThan(light.highPassHz);
    expect(effectiveStrength({ ...defaultDenoise(), enabled: true, level: 'strong', strength: 90 }))
      .toBeGreaterThan(effectiveStrength({ ...defaultDenoise(), enabled: true, level: 'light', strength: 30 }));
  });
  it('coerce tolerates junk and defaults off', () => {
    expect(defaultDenoise().enabled).toBe(false);
    expect(coerceDenoise(null).level).toBe('standard');
    expect(coerceDenoise({ level: 'bogus', strength: 999 }).strength).toBe(100);
  });
  it('drop validation + draft dirty', () => {
    expect(isVideoFile('a.mp4')).toBe(true);
    expect(isVideoFile('a.txt', 'text/plain')).toBe(false);
    const { videos, rejected } = classifyDrop([
      { name: 'x.mov', type: '' }, { name: 'y.png', type: 'image/png' },
    ]);
    expect(videos).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(isDirty({ a: 1 }, { a: 1 })).toBe(false);
    expect(isDirty({ a: 2 }, { a: 1 })).toBe(true);
  });
  it('v0.7.7 volume stabilize defaults on, gate below quiet speech', () => {
    expect(defaultDenoise().volumeStabilize).toBe(true);
    expect(coerceDenoise({}).volumeStabilize).toBe(true);
    expect(coerceDenoise({ volumeStabilize: false }).volumeStabilize).toBe(false);
    const std = denoiseParams(defaultDenoise());
    expect(std.gateThresholdDb).toBeLessThanOrEqual(-44);
    for (const k of ['volumeStabilize', 'volumeStabilizeNote'] as const) {
      expect(STRINGS[k].zh.length).toBeGreaterThan(0);
      expect(STRINGS[k].en.length).toBeGreaterThan(0);
      expect(STRINGS[k].fil.length).toBeGreaterThan(0);
    }
  });
  it('v0.7.3 keys exist in zh/en/fil', () => {
    for (const k of ['dropNotVideo', 'denoiseTitle', 'denoiseNote', 'denoiseApply',
      'qikouApply', 'draftDirty', 'exportDiffNote'] as const) {
      expect(STRINGS[k].zh.length).toBeGreaterThan(0);
      expect(STRINGS[k].en.length).toBeGreaterThan(0);
      expect(STRINGS[k].fil.length).toBeGreaterThan(0);
    }
  });
});
