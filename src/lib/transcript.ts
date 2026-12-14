/**
 * Transcript → subtitles + review-first editing suggestions.
 * All heuristics are labeled as suggestions in the UI and never auto-applied.
 * Pure functions — unit tested.
 */
import type { AsrSegment, AsrWord, Transcript } from './asr';
import type { Cue } from './types';
import { uid } from './types';
import type { Segment } from './silence';

export interface CueOptions { maxChars?: number; maxDuration?: number; pauseGap?: number; }

/** Low-confidence heuristic from provider scores. Thresholds are deliberately review-friendly. */
export function isLowConfidence(seg: Pick<AsrSegment, 'avgLogprob' | 'noSpeechProb' | 'words'>): boolean {
  if (typeof seg.avgLogprob === 'number' && seg.avgLogprob < -0.9) return true;
  if (typeof seg.noSpeechProb === 'number' && seg.noSpeechProb > 0.6) return true;
  const probs = (seg.words || []).map(w => w.probability).filter((p): p is number => typeof p === 'number');
  if (probs.length && probs.reduce((a, b) => a + b, 0) / probs.length < 0.55) return true;
  return false;
}

const SENTENCE_END = /[.!?…]["'”’)]?$/;

/**
 * Split transcript segments into subtitle cues by sentence punctuation,
 * pause gaps, max characters and max duration. Word timings are retained
 * per cue for karaoke highlighting. Cue times are SOURCE times.
 */
export function segmentsToCues(segments: AsrSegment[], opts: CueOptions = {}): Cue[] {
  const maxChars = opts.maxChars ?? 42;
  const maxDuration = opts.maxDuration ?? 4.5;
  const pauseGap = opts.pauseGap ?? 0.7;
  const cues: Cue[] = [];

  for (const seg of segments) {
    const low = isLowConfidence(seg);
    if (seg.words && seg.words.length) {
      let cur: AsrWord[] = [];
      const flush = () => {
        if (!cur.length) return;
        cues.push({
          id: uid(), start: cur[0].start, end: Math.max(cur[cur.length - 1].end, cur[0].start + 0.4),
          text: cur.map(w => w.word).join(' ').replace(/\s+([,.!?…])/g, '$1'),
          words: [...cur], lowConfidence: low,
        });
        cur = [];
      };
      seg.words.forEach((w, i) => {
        const prev = seg.words[i - 1];
        const gap = prev ? w.start - prev.end : 0;
        const curChars = cur.map(x => x.word).join(' ').length;
        const curDur = cur.length ? w.end - cur[0].start : 0;
        if (cur.length && (gap > pauseGap || curChars + w.word.length + 1 > maxChars || curDur > maxDuration)) flush();
        cur.push(w);
        if (SENTENCE_END.test(w.word)) flush();
      });
      flush();
    } else if (seg.text.trim()) {
      // No word timings: split by sentences, distribute time by character share.
      const parts = seg.text.trim().split(/(?<=[.!?…])\s+/).filter(Boolean);
      const totalChars = parts.reduce((a, p) => a + p.length, 0) || 1;
      let t = seg.start;
      for (const part of parts) {
        const dur = Math.max(0.5, (seg.end - seg.start) * (part.length / totalChars));
        cues.push({ id: uid(), start: t, end: Math.min(seg.end, t + dur), text: part, lowConfidence: low });
        t += dur;
      }
    }
  }
  return cues.sort((a, b) => a.start - b.start);
}

export function mergeCues(cues: Cue[], id: string): Cue[] {
  const sorted = [...cues].sort((a, b) => a.start - b.start);
  const i = sorted.findIndex(c => c.id === id);
  if (i < 0 || i >= sorted.length - 1) return cues;
  const a = sorted[i], b = sorted[i + 1];
  const merged: Cue = {
    ...a, end: b.end, text: `${a.text} ${b.text}`.trim(),
    words: [...(a.words || []), ...(b.words || [])],
    lowConfidence: a.lowConfidence || b.lowConfidence,
  };
  return [...sorted.slice(0, i), merged, ...sorted.slice(i + 2)];
}

export function splitCue(cues: Cue[], id: string): Cue[] {
  const cue = cues.find(c => c.id === id);
  if (!cue) return cues;
  let left: Cue, right: Cue;
  if (cue.words && cue.words.length >= 2) {
    const mid = Math.floor(cue.words.length / 2);
    const lw = cue.words.slice(0, mid), rw = cue.words.slice(mid);
    left = { ...cue, end: lw[lw.length - 1].end, text: lw.map(w => w.word).join(' '), words: lw };
    right = { ...cue, id: uid(), start: rw[0].start, text: rw.map(w => w.word).join(' '), words: rw };
  } else {
    const words = cue.text.split(/\s+/).filter(Boolean);
    if (words.length < 2) return cues;
    const mid = Math.floor(words.length / 2), midT = (cue.start + cue.end) / 2;
    left = { ...cue, end: midT, text: words.slice(0, mid).join(' ') };
    right = { ...cue, id: uid(), start: midT, text: words.slice(mid).join(' ') };
  }
  return cues.flatMap(c => c.id === id ? [left, right] : [c]).sort((a, b) => a.start - b.start);
}

export const offsetCues = (cues: Cue[], offset: number): Cue[] =>
  cues.map(c => ({ ...c, start: Math.max(0, c.start + offset), end: Math.max(0.1, c.end + offset),
    words: c.words?.map(w => ({ ...w, start: Math.max(0, w.start + offset), end: Math.max(0.05, w.end + offset) })) }));

/* ---------------- Review-first editing suggestions ---------------- */

export interface Suggestion {
  id: string;
  kind: 'filler' | 'repeat' | 'long-pause';
  start: number; end: number;      // SOURCE time range proposed for cutting
  text: string;
  reason: string;
}

/** EN + TL filler words. Several (like, ano, eh, parang) are often meaningful — suggestions only. */
export const FILLER_WORDS = new Set([
  'uh', 'um', 'umm', 'uhm', 'er', 'erm', 'ah', 'hmm', 'like',
  'ano', 'parang', 'kumbaga', 'diba', 'eh', 'ba', 'naman', 'kasi', 'tapos',
]);
export const FILLER_PHRASES = ['you know', 'i mean', 'alam mo', 'alam mo yun', 'di ba'];

const norm = (w: string) => w.toLowerCase().replace(/[^a-zñ-]/gi, '');

export function detectFillers(words: AsrWord[]): Suggestion[] {
  const out: Suggestion[] = [];
  const used = new Set<number>();
  // phrases first
  for (const phrase of FILLER_PHRASES) {
    const parts = phrase.split(' ');
    for (let i = 0; i + parts.length <= words.length; i++) {
      if (parts.every((p, j) => norm(words[i + j].word) === p)) {
        out.push({ id: uid(), kind: 'filler', start: words[i].start, end: words[i + parts.length - 1].end,
          text: words.slice(i, i + parts.length).map(w => w.word).join(' '),
          reason: `Possible filler phrase “${phrase}” — check context before cutting.` });
        parts.forEach((_, j) => used.add(i + j));
      }
    }
  }
  words.forEach((w, i) => {
    if (used.has(i)) return;
    if (FILLER_WORDS.has(norm(w.word))) {
      out.push({ id: uid(), kind: 'filler', start: w.start, end: w.end, text: w.word,
        reason: `Possible filler word “${norm(w.word)}” — often meaningful in Taglish, review first.` });
    }
  });
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Repeated-phrase heuristic: the same 1–3 word sequence spoken twice in a row
 * (stutter / restart). Suggests cutting the FIRST occurrence. Tagalog
 * reduplication (araw-araw, sama-sama) is one token and is not flagged.
 */
export function detectRepeats(words: AsrWord[]): Suggestion[] {
  const out: Suggestion[] = [];
  const n = words.map(w => norm(w.word));
  let i = 0;
  while (i < words.length) {
    let matched = 0;
    for (const len of [3, 2, 1]) {
      if (i + len * 2 > words.length) continue;
      const a = n.slice(i, i + len).join(' '), b = n.slice(i + len, i + len * 2).join(' ');
      const gap = words[i + len].start - words[i + len - 1].end;
      if (a && a === b && gap < 1.2) { matched = len; break; }
    }
    if (matched) {
      out.push({ id: uid(), kind: 'repeat', start: words[i].start, end: words[i + matched - 1].end,
        text: words.slice(i, i + matched).map(w => w.word).join(' '),
        reason: 'Same words repeated immediately — likely a restart. Suggests cutting the first take.' });
      i += matched * 2;
    } else i++;
  }
  return out;
}

/** Long pauses from transcript segment gaps, merged with silence-analysis segments when available. */
export function detectLongPauses(transcript: Transcript, silence: Segment[] = [], minGap = 1.2): Suggestion[] {
  const ranges: Segment[] = [];
  const segs = [...transcript.segments].sort((a, b) => a.start - b.start);
  for (let i = 0; i < segs.length - 1; i++) {
    const gap = { start: segs[i].end, end: segs[i + 1].start };
    if (gap.end - gap.start >= minGap) ranges.push(gap);
  }
  for (const s of silence) if (s.end - s.start >= minGap) ranges.push({ ...s });
  ranges.sort((a, b) => a.start - b.start);
  const merged: Segment[] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end + 0.05) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  return merged.map(r => ({ id: uid(), kind: 'long-pause' as const, start: r.start, end: r.end,
    text: `${(r.end - r.start).toFixed(1)}s pause`,
    reason: 'Long pause between sentences. Keep some breath — consider trimming, not removing entirely.' }));
}

/**
 * Sentence-ending protection for the silence module: never let a silence cut
 * start within `protectSec` after a transcript segment ends, so sentence
 * endings and the following breath survive.
 */
export function protectSentenceEndings(silence: Segment[], segments: AsrSegment[], protectSec = 0.35): Segment[] {
  const ends = segments.map(s => s.end);
  return silence
    .map(s => {
      let start = s.start;
      for (const e of ends) if (start >= e - 0.05 && start < e + protectSec) start = e + protectSec;
      return { start, end: s.end };
    })
    .filter(s => s.end - s.start > 0.03);
}

export function buildSuggestions(transcript: Transcript, silence: Segment[] = []): Suggestion[] {
  return [
    ...detectFillers(transcript.words),
    ...detectRepeats(transcript.words),
    ...detectLongPauses(transcript, silence),
  ].sort((a, b) => a.start - b.start);
}
