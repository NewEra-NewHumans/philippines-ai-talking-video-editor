/**
 * 自适应气口 (adaptive pause removal) — v0.7.0 core module.
 *
 * Idea: measure how the speaker actually talks (pace from ASR word
 * timestamps, tone from the waveform) and derive 气口 settings from it
 * instead of one fixed preset for everybody:
 *   - fast talker  -> shorter minimum pause + tighter breathing padding
 *                     (their natural gaps are short; a 0.8 s threshold
 *                     would miss most of them and 0.15 s padding would
 *                     leave the cut sounding loose)
 *   - slow talker  -> longer minimum pause + wider padding (their
 *                     deliberate pauses are part of the delivery and
 *                     must not be chopped into a rushed staccato)
 *   - sentence-boundary pauses are tracked separately from intra-
 *     sentence hesitations and get an explicit protection floor
 *     (sentenceProtectSec), because cutting a sentence break as hard
 *     as a mid-sentence "um…" gap sounds wrong.
 *
 * Everything here is pure (words / samples in, numbers out) so the UI
 * can preview the recommendation and the user can still override the
 * sliders afterwards. Reasons are returned as stable codes, not text,
 * so the UI localizes them (zh-CN / en / tl).
 */
import { coerceQikou, type QikouSettings } from './qikou';

export interface SpeechWord {
  word: string;
  start: number; // seconds, source time
  end: number;   // seconds, source time
}

export type Pace = 'slow' | 'normal' | 'fast';
export type ToneIntensity = 'soft' | 'normal' | 'strong';

export interface SpeechAnalysis {
  wordCount: number;
  speakingSec: number;        // sum of word durations (end-start)
  spanSec: number;            // first word start -> last word end
  /**
   * Words per minute over the *voiced* duration: speakingSec plus
   * intra-sentence pauses only. Sentence-boundary pauses are excluded
   * on purpose — they are rhetoric/breathing, not articulation speed,
   * and including them would make a speaker with long dramatic breaks
   * look "slow" and earn an over-long minPause.
   */
  wpm: number;
  syllablesPerSec: number;    // over the same voiced duration as wpm
  charsPerSec: number;        // letters+digits over voiced duration
  pauseMedian: number;        // all inter-word gaps (s)
  pauseP90: number;
  sentencePauseMedian: number;// gaps after . ! ? … (s)
  intraPauseMedian: number;   // gaps inside a sentence (s)
  pace: Pace;
}

export interface ToneAnalysis {
  meanDb: number;             // overall RMS level, dBFS (-90 = silence)
  dynamicRangeDb: number;     // p90 - p10 of 50 ms window RMS levels
  /**
   * How much quieter sentence endings get: RMS of non-final words
   * minus RMS of the last <=200 ms of sentence-final words, in dB.
   * Positive = voice drops at sentence ends (trailing off / final
   * lowering); 0 when there are no usable sentence-final words.
   */
  sentenceEndDropDb: number;
  intensity: ToneIntensity;
}

/** Stable reason codes for UI localization — never display raw. */
export type AdaptiveReasonCode =
  | 'fast-pace'
  | 'normal-pace'
  | 'slow-pace'
  | 'strong-tone'
  | 'soft-tone'
  | 'long-sentence-pauses'
  | 'no-speech-data';

export interface QikouRecommendation {
  minPauseSec: number;        // clamp 0.30..1.20
  breathingPaddingSec: number;// clamp 0.08..0.25
  noiseSensitivity: number;   // % 0..100
  /**
   * Protection floor for sentence-boundary pauses: a sentence break
   * shorter than this should be kept (or at most trimmed down to it),
   * even if it exceeds minPauseSec. Always >= minPauseSec. Not part
   * of QikouSettings yet — the caller decides how to apply it.
   */
  sentenceProtectSec: number;
  reasons: AdaptiveReasonCode[];
}

/** Reference pace the existing defaults (0.80 s / 0.15 s / 65%) suit. */
export const BASE_WPM = 150;
export const PACE_SLOW_WPM = 120;  // below -> slow
export const PACE_FAST_WPM = 170;  // above -> fast
export const ADAPTIVE_LIMITS = {
  minPauseSec: { lo: 0.3, hi: 1.2 },
  breathingPaddingSec: { lo: 0.08, hi: 0.25 },
  sentenceProtectSec: { lo: 0.4, hi: 1.8 },
} as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;
const finite = (v: unknown): v is number => typeof v === 'number' && isFinite(v);

/** Percentile with linear interpolation; 0 for an empty list. Pure. */
function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = clamp(p, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}
const median = (values: number[]) => percentile(values, 0.5);

/** Does this token end a sentence? (. ! ? … optionally + closing quote/bracket) */
export function isSentenceEnd(word: string): boolean {
  return /[.!?…]+["'”’)\]]*$/.test(word.trim());
}

/**
 * Estimate syllables in one word from vowel groups, tuned for
 * Filipino (Tagalog/Taglish) with English fallbacks:
 *   - each run of aeiou (accents folded: á->a, í->i, …) is one syllable
 *     ("mahal" 2, "nakakagulat" 5, "kaguluhan" 4, "beautiful" 3)
 *   - "y" counts only as a vowel sound: after a consonant and not
 *     before a vowel ("happy" 2, "my" 1; but "siya" 2, "pamilya" 3,
 *     "yes" 1, "boy" 1)
 *   - English silent final -e is dropped ("make" 1, but "table" 2)
 *   - common Filipino spellings whose letters hide syllables:
 *     "mga" = ma-nga (2), "ng" = nang (1)
 *   - any other alphabetic token counts at least 1 ("hmm" 1);
 *     empty / punctuation / pure numbers count 0 (spoken form of a
 *     number is unknowable from the token alone).
 * It is an estimate for pace (syllables/sec), not a dictionary.
 */
export function countSyllables(word: string): number {
  if (!word) return 0;
  const folded = word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // strip accent marks (á -> a)
    .replace(/ñ/g, 'n');
  const letters = folded.replace(/[^a-z]/g, '');
  if (!letters) return 0;
  if (letters === 'mga') return 2;
  if (letters === 'ng') return 1;

  const isVowel = (c: string) => 'aeiou'.includes(c);
  let count = 0;
  let inVowelGroup = false;
  for (let i = 0; i < letters.length; i++) {
    const c = letters[i];
    if (isVowel(c)) {
      if (!inVowelGroup) count++;
      inVowelGroup = true;
    } else {
      inVowelGroup = false;
      if (
        c === 'y' && i > 0 && !isVowel(letters[i - 1]) && letters[i - 1] !== 'y' &&
        (i === letters.length - 1 || !isVowel(letters[i + 1]))
      ) count++;
    }
  }
  // English silent -e: "make"/"please" lose one, "-le" after a
  // consonant keeps it ("table"/"people"), "the" already counts 1.
  if (
    letters.endsWith('e') && count > 1 && !isVowel(letters[letters.length - 2]) &&
    !(letters.endsWith('le') && letters.length > 2 && !isVowel(letters[letters.length - 3]))
  ) count--;
  return Math.max(1, count);
}

const emptySpeech = (): SpeechAnalysis => ({
  wordCount: 0, speakingSec: 0, spanSec: 0, wpm: 0,
  syllablesPerSec: 0, charsPerSec: 0,
  pauseMedian: 0, pauseP90: 0, sentencePauseMedian: 0, intraPauseMedian: 0,
  pace: 'normal',
});

/**
 * Pace + pause profile from ASR word timestamps. Pure.
 *
 * Note on real Whisper output: word timestamps are usually contiguous
 * inside a sentence, so intraPauseMedian is often exactly 0 and the
 * measurable pauses concentrate at sentence boundaries — that is a
 * property of the transcript, not proof the speaker never hesitates.
 * wpm therefore rests mostly on word durations (see SpeechAnalysis).
 */
export function analyzeSpeech(words: SpeechWord[]): SpeechAnalysis {
  const clean = (words ?? [])
    .filter(w => w && typeof w.word === 'string' && w.word.trim() !== '' &&
      finite(w.start) && finite(w.end))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  if (!clean.length) return emptySpeech();

  const speakingSec = clean.reduce((a, w) => a + Math.max(0, w.end - w.start), 0);
  const spanSec = Math.max(0, clean[clean.length - 1].end - clean[0].start);

  const gaps: number[] = [];
  const sentenceGaps: number[] = [];
  const intraGaps: number[] = [];
  for (let i = 0; i < clean.length - 1; i++) {
    const gap = Math.max(0, clean[i + 1].start - clean[i].end);
    gaps.push(gap);
    (isSentenceEnd(clean[i].word) ? sentenceGaps : intraGaps).push(gap);
  }
  const intraPauseSec = intraGaps.reduce((a, g) => a + g, 0);
  const voicedSec = speakingSec + intraPauseSec;

  const syllables = clean.reduce((a, w) => a + countSyllables(w.word), 0);
  const chars = clean.reduce(
    (a, w) => a + (w.word.match(/[\p{L}\p{N}]/gu)?.length ?? 0), 0);
  const wpm = voicedSec > 0 ? (clean.length / voicedSec) * 60 : 0;

  return {
    wordCount: clean.length,
    speakingSec,
    spanSec,
    wpm,
    syllablesPerSec: voicedSec > 0 ? syllables / voicedSec : 0,
    charsPerSec: voicedSec > 0 ? chars / voicedSec : 0,
    pauseMedian: median(gaps),
    pauseP90: percentile(gaps, 0.9),
    sentencePauseMedian: median(sentenceGaps),
    intraPauseMedian: median(intraGaps),
    pace: wpm > 0 && wpm < PACE_SLOW_WPM ? 'slow'
      : wpm > PACE_FAST_WPM ? 'fast' : 'normal',
  };
}

const DB_FLOOR = -90;
const rmsDb = (sumSquares: number, count: number): number => {
  if (count <= 0) return DB_FLOOR;
  const rms = Math.sqrt(sumSquares / count);
  return rms <= 0 ? DB_FLOOR : Math.max(DB_FLOOR, 20 * Math.log10(rms));
};

/** RMS dBFS over a set of [startSec, endSec] ranges; null if no samples. */
function rangesDb(samples: Float32Array, sampleRate: number,
  ranges: Array<[number, number]>): number | null {
  let sum = 0;
  let count = 0;
  for (const [from, to] of ranges) {
    const a = clamp(Math.floor(from * sampleRate), 0, samples.length);
    const b = clamp(Math.ceil(to * sampleRate), 0, samples.length);
    for (let i = a; i < b; i++) { sum += samples[i] * samples[i]; count++; }
  }
  return count ? rmsDb(sum, count) : null;
}

/**
 * Tone profile from mono samples. Pure.
 * Levels are 50 ms window RMS in dBFS (same window as qikou's noise
 * floor estimate); dynamicRangeDb = p90 - p10 of those windows, so a
 * recording with long true-silence stretches shows a wide range —
 * intensity therefore keys mainly on mean level and only uses a wide
 * dynamic range as supporting evidence for 'strong'.
 */
export function analyzeTone(
  samples: Float32Array,
  sampleRate: number,
  words?: SpeechWord[],
): ToneAnalysis {
  if (!samples?.length || !finite(sampleRate) || sampleRate <= 0) {
    return { meanDb: DB_FLOOR, dynamicRangeDb: 0, sentenceEndDropDb: 0, intensity: 'soft' };
  }
  const win = Math.max(1, Math.floor(sampleRate * 0.05));
  const levels: number[] = [];
  let totalSquares = 0;
  for (let i = 0; i < samples.length; i += win) {
    const n = Math.min(win, samples.length - i);
    let sum = 0;
    for (let j = 0; j < n; j++) sum += samples[i + j] * samples[i + j];
    totalSquares += sum;
    levels.push(rmsDb(sum, n));
  }
  const meanDb = rmsDb(totalSquares, samples.length);
  const dynamicRangeDb = Math.max(0, percentile(levels, 0.9) - percentile(levels, 0.1));

  let sentenceEndDropDb = 0;
  const clean = (words ?? []).filter(w => w && typeof w.word === 'string' &&
    finite(w.start) && finite(w.end) && w.end > w.start);
  const finalWords = clean.filter(w => isSentenceEnd(w.word));
  const midWords = clean.filter(w => !isSentenceEnd(w.word));
  if (finalWords.length && midWords.length) {
    const tailDb = rangesDb(samples, sampleRate,
      finalWords.map(w => [Math.max(w.start, w.end - 0.2), w.end] as [number, number]));
    const midDb = rangesDb(samples, sampleRate,
      midWords.map(w => [w.start, w.end] as [number, number]));
    if (tailDb !== null && midDb !== null) sentenceEndDropDb = midDb - tailDb;
  }

  const intensity: ToneIntensity =
    meanDb <= -30 || (meanDb <= -26 && dynamicRangeDb < 15) ? 'soft'
    : meanDb >= -12 || (meanDb >= -18 && dynamicRangeDb >= 20) ? 'strong'
    : 'normal';
  return { meanDb, dynamicRangeDb, sentenceEndDropDb, intensity };
}

/**
 * Recommend 气口 settings from a speech profile (+ optional tone).
 *
 * Rules (all anchored on the current defaults at BASE_WPM = 150):
 *   minPauseSec         = clamp(0.80 * 150/wpm, 0.30, 1.20)
 *   breathingPaddingSec = clamp(0.15 * 150/wpm, 0.08, 0.25)
 *     i.e. inverse pace scaling: ~200 wpm -> 0.60 s / 0.11 s,
 *     ~100 wpm -> 1.20 s / 0.23 s.
 *   noiseSensitivity    = 65, -8 for strong tone (emphatic delivery:
 *     don't mistake the charged pause after a stressed phrase for
 *     cuttable noise), +8 for soft tone (quiet speech sits closer to
 *     the noise floor, so be a bit more willing to call a gap 气口).
 *   sentenceProtectSec  = clamp(max(minPause*1.3,
 *     sentencePauseMedian*1.1), 0.40, 1.80) — sentence breaks keep
 *     at least ~30% more room than an intra-sentence gap, and if the
 *     speaker's own sentence breaks are long, respect that habit.
 * No usable speech data -> the plain defaults + 'no-speech-data'.
 */
export function recommendQikou(
  speech: SpeechAnalysis,
  tone?: ToneAnalysis | null,
): QikouRecommendation {
  const reasons: AdaptiveReasonCode[] = [];
  const wpm = speech && finite(speech.wpm) ? speech.wpm : 0;

  if (!speech || speech.wordCount <= 0 || wpm <= 0) {
    reasons.push('no-speech-data');
    if (tone?.intensity === 'strong') reasons.push('strong-tone');
    if (tone?.intensity === 'soft') reasons.push('soft-tone');
    return {
      minPauseSec: 0.8,
      breathingPaddingSec: 0.15,
      noiseSensitivity: tone?.intensity === 'strong' ? 57
        : tone?.intensity === 'soft' ? 73 : 65,
      sentenceProtectSec: round2(clamp(0.8 * 1.3,
        ADAPTIVE_LIMITS.sentenceProtectSec.lo, ADAPTIVE_LIMITS.sentenceProtectSec.hi)),
      reasons,
    };
  }

  const scale = BASE_WPM / wpm;
  const minPauseSec = round2(clamp(0.8 * scale,
    ADAPTIVE_LIMITS.minPauseSec.lo, ADAPTIVE_LIMITS.minPauseSec.hi));
  const breathingPaddingSec = round2(clamp(0.15 * scale,
    ADAPTIVE_LIMITS.breathingPaddingSec.lo, ADAPTIVE_LIMITS.breathingPaddingSec.hi));

  reasons.push(speech.pace === 'fast' ? 'fast-pace'
    : speech.pace === 'slow' ? 'slow-pace' : 'normal-pace');

  let noiseSensitivity = 65;
  if (tone?.intensity === 'strong') { noiseSensitivity -= 8; reasons.push('strong-tone'); }
  if (tone?.intensity === 'soft') { noiseSensitivity += 8; reasons.push('soft-tone'); }

  const sentenceMedian = finite(speech.sentencePauseMedian)
    ? Math.max(0, speech.sentencePauseMedian) : 0;
  if (sentenceMedian >= 0.6) reasons.push('long-sentence-pauses');
  const sentenceProtectSec = round2(clamp(
    Math.max(minPauseSec * 1.3, sentenceMedian * 1.1),
    ADAPTIVE_LIMITS.sentenceProtectSec.lo, ADAPTIVE_LIMITS.sentenceProtectSec.hi));

  return {
    minPauseSec,
    breathingPaddingSec,
    noiseSensitivity: clamp(Math.round(noiseSensitivity), 0, 100),
    sentenceProtectSec,
    reasons,
  };
}

/**
 * Apply a recommendation on top of the user's current settings.
 * Only the three adaptive sliders change; syncSubtitleGaps and every
 * 达芬奇精细 (DaVinci) field — including fps — are preserved as-is.
 * sentenceProtectSec has no QikouSettings field yet and is not stored.
 */
export function applyAdaptive(base: QikouSettings, rec: QikouRecommendation): QikouSettings {
  return coerceQikou({
    ...base,
    minPauseSec: finite(rec?.minPauseSec) ? rec.minPauseSec : base.minPauseSec,
    breathingPaddingSec: finite(rec?.breathingPaddingSec)
      ? rec.breathingPaddingSec : base.breathingPaddingSec,
    noiseSensitivity: finite(rec?.noiseSensitivity)
      ? rec.noiseSensitivity : base.noiseSensitivity,
  });
}

/**
 * Rough pace estimate from audio energy alone (no transcript).
 * Counts syllable-like energy onsets (20 ms windows rising >8 dB over
 * the local floor while voiced) per voiced minute. This is a coarse
 * fallback — accuracy is roughly ±30% and the UI must label it as an
 * estimate; the ASR-based analyzeSpeech() is the real measurement.
 */
export interface EnergyPaceEstimate {
  onsetsPerMin: number;   // syllable-like onsets per voiced minute
  voicedRatio: number;    // 0..1 fraction of windows classified voiced
  pauseCount: number;     // gaps >= 0.4 s between voiced runs
  pauseMedianSec: number;
  pace: Pace;
}
export function estimatePaceFromEnergy(samples: Float32Array, sampleRate: number): EnergyPaceEstimate {
  const empty: EnergyPaceEstimate = { onsetsPerMin: 0, voicedRatio: 0, pauseCount: 0, pauseMedianSec: 0, pace: 'normal' };
  if (!samples?.length || !finite(sampleRate) || sampleRate <= 0) return empty;
  const win = Math.max(1, Math.floor(sampleRate * 0.02));
  const levels: number[] = [];
  for (let i = 0; i < samples.length; i += win) {
    const n = Math.min(win, samples.length - i);
    let sum = 0;
    for (let j = 0; j < n; j++) sum += samples[i + j] * samples[i + j];
    levels.push(rmsDb(sum, n));
  }
  if (levels.length < 50) return empty;
  const floor = percentile(levels, 0.1);
  const thresh = floor + 12;
  const voiced = levels.map(l => l > thresh);
  const voicedCount = voiced.filter(Boolean).length;
  if (!voicedCount) return empty;
  // Onsets: voiced window whose level jumped >=6 dB vs 60 ms earlier,
  // at most one per 120 ms (syllables are rarely faster).
  let onsets = 0; let lastOnset = -10;
  for (let i = 3; i < levels.length; i++) {
    if (voiced[i] && levels[i] - levels[i - 3] >= 6 && i - lastOnset >= 6) {
      onsets++; lastOnset = i;
    }
  }
  const voicedMin = (voicedCount * 0.02) / 60;
  const onsetsPerMin = voicedMin > 0 ? onsets / voicedMin : 0;
  // Pauses between voiced runs
  const pauses: number[] = [];
  let run = 0; let seenVoiced = false;
  for (const v of voiced) {
    if (v) { if (seenVoiced && run * 0.02 >= 0.4) pauses.push(run * 0.02); run = 0; seenVoiced = true; }
    else if (seenVoiced) run++;
  }
  return {
    onsetsPerMin: Math.round(onsetsPerMin),
    voicedRatio: Math.round((voicedCount / levels.length) * 100) / 100,
    pauseCount: pauses.length,
    pauseMedianSec: Math.round(median(pauses) * 100) / 100,
    // ~4.2 onsets/sec ≈ 150 wpm at ~1.7 syllables/word (Taglish average)
    pace: onsetsPerMin > 0 && onsetsPerMin < 200 ? 'slow'
      : onsetsPerMin > 290 ? 'fast' : 'normal',
  };
}
