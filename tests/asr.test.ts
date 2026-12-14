import { describe, it, expect } from 'vitest';
import { encodeWav16k, parseCloudResponse, languageMode, LANGUAGE_MODES } from '../src/lib/asr';
import {
  segmentsToCues, isLowConfidence, detectFillers, detectRepeats, detectLongPauses,
  protectSentenceEndings, mergeCues, splitCue, offsetCues,
} from '../src/lib/transcript';
import type { AsrSegment, AsrWord, Transcript } from '../src/lib/asr';

const w = (word: string, start: number, end: number, probability = 0.95): AsrWord => ({ word, start, end, probability });
const seg = (words: AsrWord[], extra: Partial<AsrSegment> = {}): AsrSegment => ({
  start: words[0]?.start ?? 0, end: words[words.length - 1]?.end ?? 0,
  text: words.map(x => x.word).join(' '), words, ...extra,
});

describe('language modes', () => {
  it('maps Tagalog to tl, PH English to en, Taglish to auto + bilingual prompt', () => {
    expect(languageMode('tagalog').whisperLang).toBe('tl');
    expect(languageMode('ph-english').whisperLang).toBe('en');
    const taglish = languageMode('taglish');
    expect(taglish.whisperLang).toBeNull();
    expect(taglish.prompt).toContain('Kumusta');
    expect(taglish.prompt).toContain('welcome');
  });
  it('marks Cebuano/Ilocano/Hiligaynon experimental with no forced language', () => {
    for (const id of ['cebuano', 'ilocano', 'hiligaynon']) {
      const m = languageMode(id);
      expect(m.experimental).toBe(true);
      expect(m.whisperLang).toBeNull();
      expect(m.note.toLowerCase()).toContain('experimental');
    }
    expect(LANGUAGE_MODES.length).toBe(7);
  });
});

describe('WAV encoder', () => {
  it('writes a valid 16kHz mono PCM header and resamples', () => {
    const sr = 48000, samples = new Float32Array(sr).map((_, i) => 0.5 * Math.sin(i / 20)); // 1s @48k
    const wav = encodeWav16k(samples, sr);
    const dv = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const tag = (o: number) => String.fromCharCode(...wav.slice(o, o + 4));
    expect(tag(0)).toBe('RIFF'); expect(tag(8)).toBe('WAVE'); expect(tag(36)).toBe('data');
    expect(dv.getUint16(22, true)).toBe(1);        // mono
    expect(dv.getUint32(24, true)).toBe(16000);    // sample rate
    expect(dv.getUint16(34, true)).toBe(16);       // bits
    expect(dv.getUint32(40, true)).toBe(16000 * 2); // 1s of 16-bit samples
    expect(wav.length).toBe(44 + 32000);
  });
});

describe('cloud response parsing', () => {
  const fixture = {
    text: 'Kumusta kayo, welcome to my channel!',
    language: 'tl', duration: 4.2,
    words: [w('Kumusta', 0, 0.5, 0.9), w('kayo,', 0.5, 1.0, 0.8), w('welcome', 1.4, 1.9), w('channel!', 3.2, 4.0)],
    segments: [
      { start: 0, end: 1.1, text: 'Kumusta kayo,', avg_logprob: -0.25, no_speech_prob: 0.02 },
      { start: 1.3, end: 4.2, text: 'welcome to my channel!', avg_logprob: -1.4, no_speech_prob: 0.05 },
    ],
  };
  it('parses verbose_json segments, words, language and scores', () => {
    const t = parseCloudResponse(fixture, 'whisper-1');
    expect(t.language).toBe('tl');
    expect(t.segments.length).toBe(2);
    expect(t.words.length).toBe(4);
    expect(t.segments[0].words.map(x => x.word)).toEqual(['Kumusta', 'kayo,']);
    expect(t.segments[1].avgLogprob).toBe(-1.4);
    expect(t.provider).toBe('cloud');
  });
  it('throws on empty/invalid responses instead of faking a transcript', () => {
    expect(() => parseCloudResponse(null, 'whisper-1')).toThrow();
    expect(() => parseCloudResponse({ text: '' }, 'whisper-1')).toThrow();
  });
});

describe('cue splitting', () => {
  it('splits on sentence punctuation and keeps word timings', () => {
    const cues = segmentsToCues([seg([
      w('Kumusta', 0, 0.5), w('kayo!', 0.5, 1.0), w('Welcome', 1.2, 1.7), w('guys.', 1.7, 2.1),
    ])]);
    expect(cues.length).toBe(2);
    expect(cues[0].text).toBe('Kumusta kayo!');
    expect(cues[0].words?.length).toBe(2);
    expect(cues[1].start).toBeCloseTo(1.2);
  });
  it('splits on long pause gaps and max characters', () => {
    const gapCues = segmentsToCues([seg([w('Hello', 0, 0.4), w('there', 0.4, 0.8), w('again', 2.5, 2.9)])]);
    expect(gapCues.length).toBe(2);
    const longWords = Array.from({ length: 20 }, (_, i) => w('salita', i * 0.3, i * 0.3 + 0.25));
    const charCues = segmentsToCues([seg(longWords)], { maxChars: 42, maxDuration: 99, pauseGap: 99 });
    expect(charCues.length).toBeGreaterThan(1);
    expect(charCues.every(c => c.text.length <= 50)).toBe(true);
  });
  it('falls back to sentence split with distributed timing when no words', () => {
    const cues = segmentsToCues([{ start: 0, end: 6, text: 'Una ito. Pangalawa ito!', words: [] }]);
    expect(cues.length).toBe(2);
    expect(cues[1].end).toBeLessThanOrEqual(6);
  });
});

describe('confidence flagging', () => {
  it('flags low avg_logprob, high no_speech_prob, and low word probability', () => {
    expect(isLowConfidence({ avgLogprob: -1.4, words: [] })).toBe(true);
    expect(isLowConfidence({ noSpeechProb: 0.8, words: [] })).toBe(true);
    expect(isLowConfidence({ words: [w('a', 0, 1, 0.3), w('b', 1, 2, 0.4)] })).toBe(true);
    expect(isLowConfidence({ avgLogprob: -0.2, noSpeechProb: 0.05, words: [w('a', 0, 1, 0.95)] })).toBe(false);
  });
  it('propagates the flag onto generated cues', () => {
    const cues = segmentsToCues([seg([w('Mahina', 0, 0.5), w('ito.', 0.5, 1)], { avgLogprob: -1.8 })]);
    expect(cues[0].lowConfidence).toBe(true);
  });
});

describe('filler + repeat suggestions', () => {
  const words = [
    w('Kumusta', 0, 0.5), w('kayo,', 0.5, 1), w('um,', 1.2, 1.4), w('today', 1.6, 2),
    w('ang', 2.1, 2.3), w('ang', 2.35, 2.55), w('sikreto', 2.6, 3.1),
    w('alam', 3.4, 3.7), w('mo', 3.7, 3.9), w('parang', 4.1, 4.5), w('dali', 4.6, 5),
  ];
  it('detects EN+TL fillers and phrases as suggestions', () => {
    const f = detectFillers(words);
    const texts = f.map(x => x.text.toLowerCase());
    expect(texts).toContain('um,');
    expect(texts).toContain('alam mo');
    expect(texts).toContain('parang');
    expect(f.every(x => x.kind === 'filler')).toBe(true);
  });
  it('detects immediate repeats and proposes cutting the first take', () => {
    const r = detectRepeats(words);
    expect(r.length).toBe(1);
    expect(r[0].text).toBe('ang');
    expect(r[0].start).toBeCloseTo(2.1);
  });
  it('does not flag Tagalog reduplication as a repeat', () => {
    expect(detectRepeats([w('araw-araw', 0, 0.6), w('sama-sama', 0.7, 1.3)]).length).toBe(0);
  });
});

describe('long pauses + sentence-ending protection', () => {
  const transcript: Transcript = {
    text: 'Isa. Dalawa.', language: 'tl', duration: 8, provider: 'local', model: 'tiny',
    words: [], segments: [
      { start: 0, end: 2, text: 'Isa.', words: [] },
      { start: 5, end: 8, text: 'Dalawa.', words: [] },
    ],
  };
  it('finds segment-gap pauses and merges silence ranges', () => {
    const p = detectLongPauses(transcript, [{ start: 2.1, end: 4.9 }]);
    expect(p.length).toBe(1);
    expect(p[0].kind).toBe('long-pause');
    expect(p[0].end - p[0].start).toBeGreaterThan(2.5);
  });
  it('keeps 0.35s after a sentence end out of the silence cut', () => {
    const adjusted = protectSentenceEndings([{ start: 2.05, end: 4.8 }], transcript.segments, 0.35);
    expect(adjusted[0].start).toBeCloseTo(2.35);
    expect(adjusted[0].end).toBeCloseTo(4.8);
  });
});

describe('cue merge / split / offset', () => {
  const cues = segmentsToCues([seg([w('Kumusta', 0, 0.5), w('kayo!', 0.5, 1), w('Welcome', 1.2, 1.7), w('guys.', 1.7, 2.1)])]);
  it('merges with the next cue and splits back by words', () => {
    const merged = mergeCues(cues, cues[0].id);
    expect(merged.length).toBe(1);
    expect(merged[0].text).toContain('Welcome');
    const split = splitCue(merged, merged[0].id);
    expect(split.length).toBe(2);
    expect(split[0].words?.length).toBe(2);
  });
  it('offsets cue and word times together, clamped at zero', () => {
    const shifted = offsetCues(cues, 0.5);
    expect(shifted[0].start).toBeCloseTo(0.5);
    expect(shifted[0].words?.[0].start).toBeCloseTo(0.5);
    expect(offsetCues(cues, -5)[0].start).toBe(0);
  });
});

import sample from '../samples/asr-sample-taglish.transcript.json';
import { buildSuggestions } from '../src/lib/transcript';

describe('real local-ASR sample transcript (tiny model, dev VM)', () => {
  const t = sample.transcript as unknown as Transcript;
  it('has word timestamps and detected language from the actual sidecar run', () => {
    expect(t.provider).toBe('local');
    expect(t.words.length).toBeGreaterThan(25);
    expect(t.language).toBe('en');
    expect(t.text).toContain('Kumusta kayo');
  });
  it('suggestion pipeline finds the planted filler and repeat', () => {
    const sug = buildSuggestions(t);
    expect(sug.some(x => x.kind === 'filler' && x.text.toLowerCase().startsWith('um'))).toBe(true);
    expect(sug.some(x => x.kind === 'repeat' && x.text === 'ang')).toBe(true);
  });
  it('generates cues from the real segments', () => {
    const cues = segmentsToCues(t.segments);
    expect(cues.length).toBeGreaterThanOrEqual(3);
    expect(cues[0].words?.length).toBeGreaterThan(0);
  });
});
