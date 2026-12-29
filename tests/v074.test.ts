/**
 * v0.7.4: manual 气口 panel must show 应用裁切 next to the sliders with a
 * live timeline preview. Maria could not find the apply button in v0.7.3
 * (it sat below the fold at the panel footer) and saw no timeline change.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { analyzeQikou, defaultQikou, qikouPreview } from '../src/lib/qikou';
import { STRINGS } from '../src/lib/i18n';

/** Synthetic track mirroring the acceptance video: speech with pauses
 *  3.7–5.2s and 11.3–13.3s in a 20.6s clip. */
function acceptanceSamples() {
  const sr = 16000;
  const samples = new Float32Array(Math.round(20.6 * sr));
  const speech = (a: number, b: number) => {
    for (let i = Math.round(a * sr); i < Math.round(b * sr); i++) {
      samples[i] = 0.25 * Math.sin(2 * Math.PI * 180 * (i / sr))
        + 0.08 * Math.sin(2 * Math.PI * 90 * (i / sr));
    }
  };
  speech(0, 3.7); speech(5.2, 11.3); speech(13.3, 20.6);
  return { samples, sr };
}

describe('v0.7.4 manual qikou preview numbers', () => {
  it('threshold 1.4s / padding 0.35s cuts both pauses; 1.65s (Maria screenshot) only the 2.0s one', () => {
    const { samples, sr } = acceptanceSamples();
    const at165 = analyzeQikou(samples, sr, {
      ...defaultQikou(), minPauseSec: 1.65, breathingPaddingSec: 0.35, noiseSensitivity: 71,
    });
    expect(qikouPreview(at165)!.cutCount).toBe(1); // 1.5s pause is under a 1.65s threshold
    const r = analyzeQikou(samples, sr, {
      ...defaultQikou(), minPauseSec: 1.4, breathingPaddingSec: 0.35, noiseSensitivity: 71,
    });
    const prev = qikouPreview(r)!;
    expect(prev.cutCount).toBe(2);
    // 1.5s + 2.0s pauses minus 0.35s padding kept on both sides of each cut
    expect(prev.savedSec).toBeGreaterThan(1.8);
    expect(prev.savedSec).toBeLessThan(3.6);
    expect(prev.keptSec).toBeCloseTo(prev.durationSec - prev.savedSec, 1);
  });

  it('raising threshold to 2.5s removes all marks (preview follows slider)', () => {
    const { samples, sr } = acceptanceSamples();
    const r = analyzeQikou(samples, sr, {
      ...defaultQikou(), minPauseSec: 2.5, breathingPaddingSec: 0.35, noiseSensitivity: 71,
    });
    expect(qikouPreview(r)!.cutCount).toBe(0);
  });
});

describe('v0.7.4 应用裁切 visibility contract', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

  it('apply button uses Maria wording in all three languages', () => {
    expect(STRINGS.qikouApply.zh).toBe('应用裁切');
    expect(STRINGS.qikouApply.en).toBe('Apply cuts');
    expect(STRINGS.qikouApply.fil).toBe('Ilapat ang hiwa');
  });

  it('sticky apply bar sits inside the manual panel right after presets', () => {
    const presets = app.indexOf("qikouPresetStrong')}</button>)}</div>\n              {/* v0.7.4");
    const bar = app.indexOf('qikou-apply-bar');
    const syncSubs = app.indexOf('qikouSyncSubs', bar);
    expect(presets).toBeGreaterThan(-1);
    expect(bar).toBeGreaterThan(presets);
    expect(syncSubs).toBeGreaterThan(bar);
    expect(css).toContain('.qikou-apply-bar{position:sticky');
    expect(css).toContain('.qikou-apply-dirty');
  });

  it('preview decode is cached and failures are surfaced, not silent', () => {
    expect(app).toContain('qikouDecodeCache');
    expect(app).toContain('setQikouPreviewError(true)');
  });
});
