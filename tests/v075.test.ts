import { describe, it, expect } from 'vitest';
import { detectRetakes, wordsFromCuesForRetake, keptAfterRetakes } from '../src/lib/retake';
import { measureCutSmoothness, snapBoundariesToValley } from '../src/lib/cutSmooth';
import { buildMp4ExportCommand, encoderArgs, estimateEtaSec } from '../src/lib/exportMp4';
import { defaultRecipe, coerceRecipe } from '../src/lib/batch';
import { defaultAudioFx, measureNoiseStats, buildDenoiseFilterChain } from '../src/lib/audioFx';
import { estimatePaceFromEnergy } from '../src/lib/adaptive';
import { buildReviewSegments, reviewIndexAt, nextKeptStart, setVerdict, reviewSummary, keptFromRemoved, REVIEW_SPEEDS } from '../src/lib/review';
import type { WordTiming } from '../src/lib/types';

/** Build word timings from sentences: each word 0.32 s, 0.08 gap,
 *  0.7 s between sentences. */
function wordsFromSentences(sentences: string[]): WordTiming[] {
  const out: WordTiming[] = [];
  let t = 0;
  for (const sent of sentences) {
    for (const w of sent.split(' ')) {
      out.push({ word: w, start: t, end: t + 0.32 });
      t += 0.4;
    }
    t += 0.3;
  }
  return out;
}

/* Synthetic transcript with 5 planted retakes among normal sentences:
 *  1 duplicate sentence, 2 sentence-start stutter, 3 mid-sentence
 *  restart, 4 overlap restart, 5 duplicate sentence again.
 * Normal sentences include intentional repetition ("amen amen" inside
 * a sentence, repeated opening "ang Diyos ay" across complete
 * sentences) which must NOT be flagged. */
const SAMPLE = [
  'Magandang umaga sa inyong lahat.',
  'Ang Diyos ay nagmamahal sa atin.',          // 1a duplicate
  'Ang Diyos ay nagmamahal sa atin.',          // 1b keep
  'Ang Diyos ay mabuti at tapat.',             // normal: same opening, complete sentence
  'Salamat salamat sa biyaya ng Panginoon.',   // 2 start stutter (extra "Salamat")
  'Ngayon ay pag-uusapan natin ang pananampalataya.',
  'Ang pananampalataya ay',                    // 3a abandoned
  'Ang pananampalataya ay nagbibigay ng lakas sa atin.',
  'Huwag kayong matakot sapagkat kasama ninyo ang Diyos.',
  'Ang biyaya ay sapat',                       // 4a overlap attempt (tail repeated)
  'ay sapat para sa bawat araw.',              // 4b restart from tail
  'Purihin ang Panginoon amen amen.',          // intentional repetition, mid-sentence
  'Magtiwala kayo sa Kanya.',                  // 5a duplicate
  'Magtiwala kayo sa Kanya.',                  // 5b keep
  'Pagpalain kayo ng Diyos.',
];

describe('v0.7.5 retake detection (synthetic, 5 planted)', () => {
  const found = detectRetakes(wordsFromSentences(SAMPLE));
  it('detects the planted retakes with low false positives', () => {
    // Report for the acceptance note: planted 5.
    console.log('retake candidates:', found.map(f => `${f.kind} "${f.deleteText}" -> "${f.keepText}"`));
    expect(found.length).toBeGreaterThanOrEqual(4);
    expect(found.length).toBeLessThanOrEqual(6); // <=1 false positive tolerated
    const kinds = found.map(f => f.kind);
    expect(kinds).toContain('duplicate-sentence');
    expect(kinds).toContain('start-repeat');
    expect(kinds).toContain('restart');
  });
  it('does not flag intentional mid-sentence repetition', () => {
    expect(found.some(f => f.deleteText.toLowerCase().includes('amen'))).toBe(false);
  });
  it('keptAfterRetakes removes only chosen ranges', () => {
    const kept = keptAfterRetakes([{ start: 2, end: 3 }], 10);
    expect(kept).toEqual([{ start: 0, end: 2 }, { start: 3, end: 10 }]);
  });
  it('wordsFromCuesForRetake interpolates when no word timings', () => {
    const { words, interpolated } = wordsFromCuesForRetake([
      { id: '1', start: 0, end: 2, text: 'ang Diyos ay mabuti' },
    ]);
    expect(interpolated).toBe(true);
    expect(words).toHaveLength(4);
    expect(words[3].end).toBeCloseTo(2);
  });
});

describe('v0.7.5 cut smoothing', () => {
  const sr = 48000;
  // Loud unrelated tones either side of a cut: hard splice jumps hard.
  const samples = new Float32Array(sr * 4);
  for (let i = 0; i < samples.length; i++) {
    const t = i / sr;
    samples[i] = t < 2 ? 0.8 * Math.sin(2 * Math.PI * 220 * t)
      : 0.8 * Math.cos(2 * Math.PI * 330 * t);
  }
  const kept = [{ start: 0.5, end: 1.9 }, { start: 2.1, end: 3.5 }];
  it('30ms fades collapse the join jump', () => {
    const m = measureCutSmoothness(samples, sr, kept, 30);
    console.log('join jump hard vs faded:', m.hardJump, m.fadedJump);
    expect(m.joins).toBe(1);
    expect(m.fadedJump).toBeLessThan(m.hardJump * 0.25);
    expect(m.fadedJump).toBeLessThan(0.05);
  });
  it('snap moves a boundary to a quiet valley, never inside a word', () => {
    const s2 = new Float32Array(sr * 3).fill(0.5);
    // quiet valley at 1.45-1.55
    for (let i = Math.floor(1.45 * sr); i < 1.55 * sr; i++) s2[i] = 0.001;
    const snapped = snapBoundariesToValley(
      [{ start: 0, end: 1.35 }, { start: 1.65, end: 3 }], s2, sr,
      { words: [{ word: 'mabuti', start: 1.6, end: 1.9 }] });
    expect(snapped[0].end).toBeGreaterThan(1.35);
    expect(snapped[0].end).toBeLessThan(1.6);
    expect(snapped[1].start).toBeLessThanOrEqual(1.57); // valley before the word, not inside it
  });
});

describe('v0.7.5 fast MP4 export', () => {
  const base = {
    input: '/tmp/in.mp4', aspect: '9:16' as const, resolution: '720p' as const,
    assToken: null, audioFx: defaultAudioFx(), extraInputs: [], placements: [],
    totalSec: 10, output: '/tmp/out.mp4',
  };
  it('CPU default is veryfast (not medium), joins have afades', () => {
    const args = buildMp4ExportCommand({
      ...base,
      clips: [
        { id: 'a', name: '', in: 0, out: 4, transition: 'None', transitionDur: 0 },
        { id: 'b', name: '', in: 5, out: 10, transition: 'None', transitionDur: 0 },
      ],
    });
    const joined = args.join(' ');
    expect(joined).toContain('-preset veryfast');
    expect(joined).not.toContain('medium');
    expect(joined).toContain('afade=t=out');
    expect(joined).toContain('afade=t=in');
  });
  it('hardware encoders map to their fast settings', () => {
    expect(encoderArgs('h264_nvenc')).toContain('h264_nvenc');
    expect(encoderArgs('h264_qsv')).toContain('h264_qsv');
    expect(encoderArgs('h264_videotoolbox')).toContain('h264_videotoolbox');
    const args = buildMp4ExportCommand({
      ...base, encoder: 'h264_nvenc',
      clips: [{ id: 'a', name: '', in: 0, out: 5, transition: 'None', transitionDur: 0 }],
    });
    expect(args.join(' ')).toContain('h264_nvenc');
  });
  it('stream-copy fast path when nothing changes', () => {
    const args = buildMp4ExportCommand({
      ...base, sourceW: 720, sourceH: 1280, sourceDuration: 10,
      // v0.7.7: 音量稳定 default-on is a change; off restores stream-copy
      audioFx: { ...defaultAudioFx(), volumeStabilize: false },
      clips: [{ id: 'a', name: '', in: 0, out: 10, transition: 'None', transitionDur: 0 }],
    });
    expect(args.join(' ')).toContain('-c copy');
    expect(args.join(' ')).not.toContain('libx264');
  });
  it('scale skipped when source already target size', () => {
    const args = buildMp4ExportCommand({
      ...base, sourceW: 720, sourceH: 1280, sourceDuration: 20,
      clips: [{ id: 'a', name: '', in: 0, out: 5, transition: 'None', transitionDur: 0 }],
    });
    expect(args.join(' ')).not.toContain('scale=');
  });
  it('ETA estimate', () => {
    expect(estimateEtaSec(10, 50)).toBeCloseTo(10);
    expect(estimateEtaSec(10, 0)).toBeNull();
    expect(estimateEtaSec(10, 100)).toBe(0);
  });
});

describe('v0.7.5 batch MP4 recipe', () => {
  it('format defaults mp4 and coerces', () => {
    expect(defaultRecipe().format).toBe('mp4');
    expect(coerceRecipe({ format: 'webm' }).format).toBe('webm');
    expect(coerceRecipe({ format: 'avi' }).format).toBe('mp4');
    expect(coerceRecipe({}).format).toBe('mp4');
  });
});

describe('v0.7.5 denoise stats + chain allowlist shape', () => {
  it('measureNoiseStats separates noise floor from voice', () => {
    const sr = 48000;
    const samples = new Float32Array(sr * 2);
    for (let i = 0; i < samples.length; i++) {
      const t = i / sr;
      samples[i] = (t % 1 < 0.5 ? 0.5 : 0.01) * Math.sin(2 * Math.PI * 200 * t);
    }
    const st = measureNoiseStats(samples, sr);
    expect(st.noiseDb).toBeLessThan(-30);
    expect(st.loudDb).toBeGreaterThan(-15);
  });
  it('export chain uses only allowlisted filter names', () => {
    const chain = buildDenoiseFilterChain({
      ...defaultAudioFx(), enabled: true, normalize: true, humNotch: 60,
      denoiseLevel: 'strong', denoiseStrength: 88,
    });
    const allow = new Set(['highpass', 'bandreject', 'afftdn', 'agate',
      'equalizer', 'acompressor', 'loudnorm', 'speechnorm', 'alimiter', 'aresample', 'volume']);
    for (const part of chain.split(',')) {
      expect(allow.has(part.split('=')[0])).toBe(true);
    }
    expect(chain).toContain('afftdn');
  });
});

describe('v0.7.5 adaptive energy estimate', () => {
  it('estimates onsets/pauses from energy alone', () => {
    const sr = 16000;
    const samples = new Float32Array(sr * 10);
    // syllable bursts: 0.15s loud / 0.1s quiet, with a 1s pause at 5s
    for (let i = 0; i < samples.length; i++) {
      const t = i / sr;
      const inPause = t > 5 && t < 6;
      const burst = (t % 0.25) < 0.15;
      samples[i] = !inPause && burst ? 0.4 * Math.sin(2 * Math.PI * 180 * t) : 0.002;
    }
    const est = estimatePaceFromEnergy(samples, sr);
    expect(est.onsetsPerMin).toBeGreaterThan(100);
    expect(est.voicedRatio).toBeGreaterThan(0.3);
    expect(est.pauseCount).toBeGreaterThanOrEqual(1);
  });
});

describe('v0.7.5 review （审片） logic', () => {
  it('speeds, segments, verdicts, next-kept', () => {
    expect([...REVIEW_SPEEDS]).toEqual([0.5, 1, 1.5, 2, 4]);
    let segs = buildReviewSegments([{ start: 0, end: 2 }, { start: 3, end: 5 }]);
    expect(reviewIndexAt(segs, 1)).toBe(0);
    expect(reviewIndexAt(segs, 2.5)).toBe(-1);
    expect(nextKeptStart(segs, 2.5)).toBe(3);
    expect(nextKeptStart(segs, 1)).toBeNull();
    segs = setVerdict(segs, 0, 'pass');
    segs = setVerdict(segs, 1, 'fail');
    const sum = reviewSummary(segs);
    expect(sum).toMatchObject({ total: 2, pass: 1, fail: 1, pending: 0, allPassed: false });
    expect(keptFromRemoved([{ start: 2, end: 3 }], 5))
      .toEqual([{ start: 0, end: 2 }, { start: 3, end: 5 }]);
  });
});
