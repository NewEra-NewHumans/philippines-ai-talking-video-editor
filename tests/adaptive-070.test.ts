import { describe, it, expect } from 'vitest';
import {
  countSyllables, analyzeSpeech, analyzeTone, recommendQikou, applyAdaptive,
  ADAPTIVE_LIMITS, type SpeechWord, type ToneAnalysis,
} from '../src/lib/adaptive';
import { defaultQikou } from '../src/lib/qikou';
// Synthetic streams matching Maria's three benchmark videos' measured pace
// (benchmark JSONs are local-only and not in the repo).

/** Synthetic word stream: fixed word length, intra/sentence gaps. */
function stream(opts: {
  count: number; wordSec: number; intraGap: number;
  sentenceGap: number; every: number;
}): SpeechWord[] {
  const words: SpeechWord[] = [];
  let t = 0;
  for (let i = 0; i < opts.count; i++) {
    const sentenceEnd = (i + 1) % opts.every === 0;
    words.push({
      word: sentenceEnd ? 'salita.' : 'salita',
      start: t, end: t + opts.wordSec,
    });
    t += opts.wordSec + (sentenceEnd ? opts.sentenceGap : opts.intraGap);
  }
  return words;
}
const fastWords = () => stream({ count: 60, wordSec: 0.25, intraGap: 0.02, sentenceGap: 0.3, every: 10 });
const slowWords = () => stream({ count: 60, wordSec: 0.6, intraGap: 0.15, sentenceGap: 0.9, every: 10 });
const normalWords = () => stream({ count: 60, wordSec: 0.35, intraGap: 0.05, sentenceGap: 0.5, every: 10 });

function sine(amp: number, sec: number, sampleRate = 16000): Float32Array {
  const s = new Float32Array(Math.floor(sec * sampleRate));
  for (let i = 0; i < s.length; i++) s[i] = amp * Math.sin((2 * Math.PI * 200 * i) / sampleRate);
  return s;
}
const tone = (intensity: ToneAnalysis['intensity']): ToneAnalysis => ({
  meanDb: -18, dynamicRangeDb: 12, sentenceEndDropDb: 3, intensity,
});

describe('countSyllables (Filipino/English vowel groups)', () => {
  it('counts Tagalog vowel groups', () => {
    expect(countSyllables('mahal')).toBe(2);
    expect(countSyllables('nakakagulat')).toBe(5);
    expect(countSyllables('kaguluhan')).toBe(4);
    expect(countSyllables('siya')).toBe(2);
    expect(countSyllables('pamilya')).toBe(3);
    expect(countSyllables('mag-reklam')).toBe(3);
    expect(countSyllables('habíamos')).toBeGreaterThanOrEqual(3); // accents folded
  });
  it('handles hidden-syllable spellings and English fallbacks', () => {
    expect(countSyllables('mga')).toBe(2);   // ma-nga
    expect(countSyllables('ng')).toBe(1);    // nang
    expect(countSyllables('make')).toBe(1);  // silent -e
    expect(countSyllables('table')).toBe(2); // -le keeps it
    expect(countSyllables('happy')).toBe(2); // y as vowel
    expect(countSyllables('yes')).toBe(1);
    expect(countSyllables('beautiful')).toBe(3);
  });
  it('returns 0 for empty / punctuation / pure numbers', () => {
    expect(countSyllables('')).toBe(0);
    expect(countSyllables('...')).toBe(0);
    expect(countSyllables('2027')).toBe(0);
    expect(countSyllables('hmm')).toBe(1);
  });
});

describe('analyzeSpeech pace + pause profile', () => {
  it('fast stream: high wpm, pace fast', () => {
    const a = analyzeSpeech(fastWords());
    expect(a.wordCount).toBe(60);
    expect(a.wpm).toBeGreaterThan(200);
    expect(a.pace).toBe('fast');
    expect(a.syllablesPerSec).toBeGreaterThan(8); // salita = 3 syllables
    expect(a.charsPerSec).toBeGreaterThan(15);
  });
  it('slow stream: low wpm, pace slow', () => {
    const a = analyzeSpeech(slowWords());
    expect(a.wpm).toBeLessThan(100);
    expect(a.pace).toBe('slow');
  });
  it('normal stream sits near the 150 wpm anchor', () => {
    const a = analyzeSpeech(normalWords());
    expect(a.wpm).toBeGreaterThan(135);
    expect(a.wpm).toBeLessThan(165);
    expect(a.pace).toBe('normal');
  });
  it('separates sentence pauses from intra-sentence pauses', () => {
    const words: SpeechWord[] = [
      { word: 'isa', start: 0, end: 0.3 },
      { word: 'tapos.', start: 0.4, end: 0.7 },
      { word: 'ulit', start: 1.3, end: 1.6 },
      { word: 'na?', start: 1.7, end: 2.0 },
      { word: 'sige', start: 2.9, end: 3.2 },
    ];
    const a = analyzeSpeech(words);
    expect(a.intraPauseMedian).toBeCloseTo(0.1);
    expect(a.sentencePauseMedian).toBeCloseTo(0.75); // median of 0.6, 0.9
    expect(a.pauseMedian).toBeCloseTo(0.35);
    expect(a.pauseP90).toBeGreaterThan(a.pauseMedian);
    expect(a.spanSec).toBeCloseTo(3.2);
    expect(a.speakingSec).toBeCloseTo(1.5);
  });
  it('wpm excludes sentence pauses (voiced duration only)', () => {
    // Same words/articulation, only the sentence break differs.
    const tight = analyzeSpeech(stream({ count: 20, wordSec: 0.4, intraGap: 0, sentenceGap: 0.2, every: 10 }));
    const dramatic = analyzeSpeech(stream({ count: 20, wordSec: 0.4, intraGap: 0, sentenceGap: 4, every: 10 }));
    expect(dramatic.wpm).toBeCloseTo(tight.wpm);
    expect(dramatic.spanSec).toBeGreaterThan(tight.spanSec);
  });
  it('no words -> zero values, pace normal', () => {
    const a = analyzeSpeech([]);
    expect(a.wordCount).toBe(0);
    expect(a.wpm).toBe(0);
    expect(a.speakingSec).toBe(0);
    expect(a.pauseMedian).toBe(0);
    expect(a.pace).toBe('normal');
  });
});

describe('analyzeTone', () => {
  it('classifies soft / normal / strong by level', () => {
    expect(analyzeTone(sine(0.03, 2), 16000).intensity).toBe('soft');
    expect(analyzeTone(sine(0.2, 2), 16000).intensity).toBe('normal');
    expect(analyzeTone(sine(0.6, 2), 16000).intensity).toBe('strong');
    expect(analyzeTone(sine(0.6, 2), 16000).meanDb)
      .toBeGreaterThan(analyzeTone(sine(0.03, 2), 16000).meanDb + 15);
  });
  it('dynamic range is p90-p10 of 50 ms windows', () => {
    const flat = analyzeTone(sine(0.3, 2), 16000);
    expect(flat.dynamicRangeDb).toBeLessThan(2);
    const sr = 16000;
    const mixed = new Float32Array(sr * 2);
    mixed.set(sine(0.5, 1, sr), 0);
    mixed.set(sine(0.005, 1, sr), sr);
    expect(analyzeTone(mixed, sr).dynamicRangeDb).toBeGreaterThan(25);
  });
  it('sentence-end drop: quiet sentence tail vs mid-sentence level', () => {
    const sr = 16000;
    const s = sine(0.4, 3, sr);
    s.set(sine(0.02, 0.2, sr), Math.floor(1.8 * sr)); // last 200 ms of "tapos."
    const words: SpeechWord[] = [
      { word: 'salita', start: 0, end: 1 },
      { word: 'pa', start: 1, end: 1.5 },
      { word: 'tapos.', start: 1.5, end: 2 },
    ];
    const t = analyzeTone(s, sr, words);
    expect(t.sentenceEndDropDb).toBeGreaterThan(15);
    expect(analyzeTone(s, sr).sentenceEndDropDb).toBe(0); // no words
  });
  it('empty samples -> silence floor, soft', () => {
    const t = analyzeTone(new Float32Array(0), 16000);
    expect(t.meanDb).toBe(-90);
    expect(t.dynamicRangeDb).toBe(0);
    expect(t.intensity).toBe('soft');
  });
});

describe('recommendQikou direction + clamps', () => {
  it('fast talker gets shorter minPause and tighter padding than slow', () => {
    const fast = recommendQikou(analyzeSpeech(fastWords()));
    const slow = recommendQikou(analyzeSpeech(slowWords()));
    const normal = recommendQikou(analyzeSpeech(normalWords()));
    expect(fast.minPauseSec).toBeLessThan(normal.minPauseSec);
    expect(normal.minPauseSec).toBeLessThan(slow.minPauseSec);
    expect(fast.breathingPaddingSec).toBeLessThan(slow.breathingPaddingSec);
    expect(fast.reasons).toContain('fast-pace');
    expect(slow.reasons).toContain('slow-pace');
    expect(slow.reasons).toContain('long-sentence-pauses');
    // sentence protection always leaves sentence breaks more room
    expect(fast.sentenceProtectSec).toBeGreaterThanOrEqual(fast.minPauseSec);
    expect(slow.sentenceProtectSec).toBeGreaterThanOrEqual(slow.minPauseSec);
  });
  it('normal pace reproduces roughly the current defaults', () => {
    const rec = recommendQikou(analyzeSpeech(normalWords()));
    expect(rec.minPauseSec).toBeCloseTo(0.8, 1);
    expect(rec.breathingPaddingSec).toBeCloseTo(0.15, 1);
    expect(rec.noiseSensitivity).toBe(65);
    expect(rec.reasons).toContain('normal-pace');
  });
  it('extreme paces stay inside the clamps', () => {
    const sprint = recommendQikou(analyzeSpeech(
      stream({ count: 100, wordSec: 0.1, intraGap: 0, sentenceGap: 0.1, every: 10 })));
    const crawl = recommendQikou(analyzeSpeech(
      stream({ count: 20, wordSec: 1.2, intraGap: 0.6, sentenceGap: 2, every: 5 })));
    for (const rec of [sprint, crawl]) {
      expect(rec.minPauseSec).toBeGreaterThanOrEqual(ADAPTIVE_LIMITS.minPauseSec.lo);
      expect(rec.minPauseSec).toBeLessThanOrEqual(ADAPTIVE_LIMITS.minPauseSec.hi);
      expect(rec.breathingPaddingSec).toBeGreaterThanOrEqual(ADAPTIVE_LIMITS.breathingPaddingSec.lo);
      expect(rec.breathingPaddingSec).toBeLessThanOrEqual(ADAPTIVE_LIMITS.breathingPaddingSec.hi);
      expect(rec.sentenceProtectSec).toBeGreaterThanOrEqual(ADAPTIVE_LIMITS.sentenceProtectSec.lo);
      expect(rec.sentenceProtectSec).toBeLessThanOrEqual(ADAPTIVE_LIMITS.sentenceProtectSec.hi);
    }
    expect(sprint.breathingPaddingSec).toBe(0.08); // fast floor
    expect(crawl.minPauseSec).toBe(1.2);           // slow ceiling
    expect(crawl.breathingPaddingSec).toBe(0.25);
  });
  it('strong tone lowers sensitivity, soft tone raises it', () => {
    const speech = analyzeSpeech(normalWords());
    const strong = recommendQikou(speech, tone('strong'));
    const normal = recommendQikou(speech, tone('normal'));
    const soft = recommendQikou(speech, tone('soft'));
    expect(strong.noiseSensitivity).toBeLessThan(normal.noiseSensitivity);
    expect(soft.noiseSensitivity).toBeGreaterThan(normal.noiseSensitivity);
    expect(strong.reasons).toContain('strong-tone');
    expect(soft.reasons).toContain('soft-tone');
    expect(recommendQikou(speech).noiseSensitivity).toBe(65); // no tone data
  });
  it('no speech data -> plain defaults with reason code', () => {
    const rec = recommendQikou(analyzeSpeech([]));
    expect(rec.minPauseSec).toBe(0.8);
    expect(rec.breathingPaddingSec).toBe(0.15);
    expect(rec.noiseSensitivity).toBe(65);
    expect(rec.reasons).toContain('no-speech-data');
  });
});

describe('applyAdaptive', () => {
  it('overrides the three sliders, preserves sync + DaVinci settings', () => {
    const base = {
      ...defaultQikou(),
      syncSubtitleGaps: false,
      davinciEnabled: true,
      thresholdDbOverride: -40,
      preRollFrames: 6,
      postRollFrames: 9,
      minClipFrames: 12,
      fps: 25,
    };
    const rec = recommendQikou(analyzeSpeech(fastWords()), tone('strong'));
    const next = applyAdaptive(base, rec);
    expect(next.minPauseSec).toBe(rec.minPauseSec);
    expect(next.breathingPaddingSec).toBe(rec.breathingPaddingSec);
    expect(next.noiseSensitivity).toBe(rec.noiseSensitivity);
    expect(next.syncSubtitleGaps).toBe(false);
    expect(next.davinciEnabled).toBe(true);
    expect(next.thresholdDbOverride).toBe(-40);
    expect(next.preRollFrames).toBe(6);
    expect(next.postRollFrames).toBe(9);
    expect(next.minClipFrames).toBe(12);
    expect(next.fps).toBe(25);
    expect(base.minPauseSec).toBe(0.8); // base untouched
  });
});

describe('benchmark pace: synthetic streams at measured rates', () => {
  const cases = [
    { name: 'video1-like', words: stream({ count: 300, wordSec: 0.30, intraGap: 0.04, sentenceGap: 0.35, every: 10 }), pace: 'fast' },
    { name: 'video2-like', words: stream({ count: 300, wordSec: 0.33, intraGap: 0.05, sentenceGap: 0.45, every: 10 }), pace: 'normal' },
    { name: 'video3-like', words: stream({ count: 300, wordSec: 0.34, intraGap: 0.05, sentenceGap: 0.5, every: 10 }), pace: 'normal' },
  ] as const;
  for (const c of cases) {
    const words = c.words;
    const speech = analyzeSpeech(words);
    const rec = recommendQikou(speech);
    it(`${c.name}: ${speech.wpm.toFixed(1)} wpm, ${speech.syllablesPerSec.toFixed(2)} syl/s, ` +
      `sentencePauseMedian ${speech.sentencePauseMedian.toFixed(2)}s -> ` +
      `minPause ${rec.minPauseSec}s, padding ${rec.breathingPaddingSec}s, ` +
      `sensitivity ${rec.noiseSensitivity}, protect ${rec.sentenceProtectSec}s [${rec.reasons.join(',')}]`, () => {
      console.log(
        `[adaptive benchmark] ${c.name}: words=${speech.wordCount} ` +
        `wpm=${speech.wpm.toFixed(1)} pace=${speech.pace} ` +
        `syl/s=${speech.syllablesPerSec.toFixed(2)} chars/s=${speech.charsPerSec.toFixed(2)} ` +
        `pauseMed=${speech.pauseMedian.toFixed(3)} pauseP90=${speech.pauseP90.toFixed(3)} ` +
        `sentenceMed=${speech.sentencePauseMedian.toFixed(3)} intraMed=${speech.intraPauseMedian.toFixed(3)} ` +
        `-> minPause=${rec.minPauseSec} padding=${rec.breathingPaddingSec} ` +
        `sensitivity=${rec.noiseSensitivity} protect=${rec.sentenceProtectSec} reasons=${rec.reasons.join(',')}`);
      expect(speech.wordCount).toBeGreaterThan(250);
      expect(speech.wpm).toBeGreaterThan(120);
      expect(speech.wpm).toBeLessThan(200);
      expect(speech.pace).toBe(c.pace);
      expect(speech.syllablesPerSec).toBeGreaterThan(3.5);
      expect(speech.syllablesPerSec).toBeLessThan(9.5); // synthetic 3-syl words
      expect(speech.charsPerSec).toBeGreaterThan(9);
      expect(speech.charsPerSec).toBeLessThan(19);
      // Whisper word times are contiguous intra-sentence; the real
      // pauses show up at sentence boundaries.
      expect(speech.sentencePauseMedian).toBeGreaterThan(speech.intraPauseMedian);
      expect(speech.sentencePauseMedian).toBeGreaterThan(0.15);
      expect(speech.sentencePauseMedian).toBeLessThan(0.8);
      expect(rec.minPauseSec).toBeGreaterThanOrEqual(ADAPTIVE_LIMITS.minPauseSec.lo);
      expect(rec.minPauseSec).toBeLessThanOrEqual(ADAPTIVE_LIMITS.minPauseSec.hi);
      expect(rec.breathingPaddingSec).toBeGreaterThanOrEqual(ADAPTIVE_LIMITS.breathingPaddingSec.lo);
      expect(rec.breathingPaddingSec).toBeLessThanOrEqual(ADAPTIVE_LIMITS.breathingPaddingSec.hi);
      expect(rec.sentenceProtectSec).toBeGreaterThanOrEqual(rec.minPauseSec);
      expect(rec.reasons.length).toBeGreaterThanOrEqual(1);
    });
  }
});
