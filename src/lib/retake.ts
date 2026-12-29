/**
 * 重说删除 (retake removal) — v0.7.5.
 *
 * Detects spoken retakes from ASR word timings (or subtitle cues):
 *   - duplicate-sentence : the same sentence said twice in a row
 *   - restart            : speaker starts a sentence, abandons it halfway
 *                          and starts the same sentence again
 *   - start-repeat       : sentence-start stutter ("ang ang Diyos…")
 *   - overlap-restart    : first attempt overlaps the restart (the restart
 *                          begins with the tail of the abandoned attempt
 *                          repeated, e.g. "…ay nagmama— ay nagmamahal")
 * Every candidate is a *suggestion*: the UI lists them with timecodes and
 * delete/keep text side by side, the user ticks which to remove, and only
 * then are cuts applied (one undoable action). Nothing is auto-deleted,
 * because intentional repetition (emphasis, "amen amen", choruses) is
 * common in talking-head / preaching delivery.
 *
 * Pure logic — unit tested with a synthetic transcript that plants
 * 5 retakes among normal sentences (tests/v075.test.ts).
 */
import { uid, type Cue, type WordTiming } from './types';
import type { Segment } from './silence';

export type RetakeKind = 'duplicate-sentence' | 'restart' | 'start-repeat' | 'overlap-restart';

export interface RetakeCandidate {
  id: string;
  kind: RetakeKind;
  /** Source-time range proposed for deletion (the FIRST take). */
  start: number;
  end: number;
  /** Text of the take proposed for deletion. */
  deleteText: string;
  /** Text of the take that stays (the restart / second take). */
  keepText: string;
  confidence: 'high' | 'medium';
}

/** Normalize a token for comparison: lowercase, fold accents, strip punct. */
export function normToken(w: string): string {
  return w.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ñ/g, 'n').replace(/[^a-z0-9-]/g, '');
}

const SENT_END = /[.!?…]["'”’)]?$/;
const isSentEnd = (w: string) => SENT_END.test(w.trim());

interface Tok { raw: string; norm: string; start: number; end: number; sentEnd: boolean }

function toToks(words: WordTiming[]): Tok[] {
  return words
    .filter(w => w && typeof w.word === 'string' && w.word.trim()
      && isFinite(w.start) && isFinite(w.end))
    .map(w => ({
      raw: w.word.trim(), norm: normToken(w.word),
      start: w.start, end: Math.max(w.end, w.start), sentEnd: isSentEnd(w.word),
    }))
    .filter(t => t.norm.length > 0)
    .sort((a, b) => a.start - b.start);
}

const textOf = (toks: Tok[], a: number, b: number) =>
  toks.slice(a, b).map(t => t.raw).join(' ').replace(/\s+([,.!?…])/g, '$1');

/** Length of the common prefix of toks[i..] and toks[j..]. */
function commonPrefix(toks: Tok[], i: number, j: number, max: number): number {
  let n = 0;
  while (n < max && i + n < toks.length && j + n < toks.length
    && toks[i + n].norm === toks[j + n].norm) n++;
  return n;
}

/**
 * Detect retakes from word timings. Conservative by design: a candidate
 * needs at least a 3-token match (or a full repeated sentence / a clear
 * sentence-start stutter), the two takes must be close in time, and
 * overlapping candidates are de-duplicated keeping the longest deletion.
 */
export function detectRetakes(words: WordTiming[]): RetakeCandidate[] {
  const toks = toToks(words);
  const out: RetakeCandidate[] = [];
  if (toks.length < 3) return out;

  const push = (kind: RetakeKind, delA: number, delB: number,
    keepA: number, keepB: number, confidence: 'high' | 'medium') => {
    if (delB <= delA || keepB <= keepA) return;
    out.push({
      id: uid(), kind,
      start: toks[delA].start, end: toks[delB - 1].end,
      deleteText: textOf(toks, delA, delB),
      keepText: textOf(toks, keepA, keepB),
      confidence,
    });
  };

  let i = 0;
  while (i < toks.length) {
    let consumed = 0;

    /* 1) Sentence-start stutter: same token 2–4× in a row at a sentence
       start (previous token ended a sentence, or stream start, or a
       >0.6 s pause before it). Single repeated words mid-sentence are
       left alone (emphasis / Tagalog particles). */
    const atStart = i === 0 || toks[i - 1].sentEnd
      || toks[i].start - toks[i - 1].end > 0.6;
    if (atStart && toks[i].norm.length >= 2) {
      let run = 1;
      while (i + run < toks.length && toks[i + run].norm === toks[i].norm
        && toks[i + run].start - toks[i + run - 1].end < 1.0) run++;
      if (run >= 2 && i + run < toks.length) {
        // delete the extra copies, keep the last one + what follows
        push('start-repeat', i, i + run - 1, i + run - 1,
          Math.min(toks.length, i + run + 4), run >= 3 ? 'high' : 'medium');
        consumed = run;
      }
    }

    /* 2) Restart / duplicate: a later position j (within the next
       16 tokens / 6 s) repeats the opening of the attempt at i.
       The first attempt must NOT be a complete sentence that simply
       happens to share an opening with the next sentence — unless the
       whole sentence is repeated (duplicate-sentence). */
    if (!consumed) {
      let best: { j: number; match: number } | null = null;
      for (let j = i + 2; j < Math.min(toks.length, i + 17); j++) {
        if (toks[j].start - toks[i].start > 8) break;
        if (toks[j].norm !== toks[i].norm) continue;
        const match = commonPrefix(toks, i, j, 24);
        if (match < 3) continue;
        const attemptLen = j - i;
        // The restart must repeat (almost) the whole abandoned attempt,
        // or repeat a long opening verbatim.
        if (match >= attemptLen - 1 || match >= 6) {
          if (!best || match > best.match) best = { j, match };
        }
      }
      if (best) {
        const { j, match } = best;
        const attemptLen = j - i;
        const firstComplete = toks[j - 1].sentEnd;
        const gap = toks[j].start - toks[j - 1].end;
        if (gap < 3.0) {
          if (firstComplete && match >= attemptLen) {
            // Whole sentence said again — delete the first take.
            push('duplicate-sentence', i, j, j, j + attemptLen, 'high');
            consumed = j - i;
          } else if (!firstComplete) {
            // Abandoned mid-sentence, restarted from the top.
            push('restart', i, j, j,
              Math.min(toks.length, j + Math.max(match, attemptLen) + 3),
              match >= attemptLen ? 'high' : 'medium');
            consumed = j - i;
          }
        }
      }
    }

    /* 3) Overlap restart: the tail of the abandoned attempt is repeated
       as the head of the restart ("…ay nagmama ay nagmamahal sa atin").
       Pattern: toks[k..j) == toks[j..j+(j-k)) with k>i, no sentence end
       inside, and the attempt before k is part of the same sentence. */
    if (!consumed && i + 4 < toks.length) {
      outer:
      for (let j = i + 3; j < Math.min(toks.length, i + 14); j++) {
        if (toks[j - 1].sentEnd) continue;
        // The whole abandoned attempt must be one unfinished sentence:
        // a sentence end inside it means this is normal speech, not a
        // restart (guards against matching a tail phrase sentences later).
        if (toks.slice(i, j).some(tk => tk.sentEnd)) continue;
        for (let len = Math.min(4, j - i - 1); len >= 2; len--) {
          const k = j - len;
          if (commonPrefix(toks, k, j, len) === len
            && toks[j].start - toks[j - 1].end < 2.0
            && j + len < toks.length
            && toks[j + len].norm !== toks[k].norm) {
            push('overlap-restart', i, j, j,
              Math.min(toks.length, j + len + 3), 'medium');
            consumed = j - i;
            break outer;
          }
        }
      }
    }

    i += consumed > 0 ? consumed : 1;
  }

  // De-duplicate overlaps: keep the candidate deleting the most time.
  const sorted = out.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const kept: RetakeCandidate[] = [];
  for (const c of sorted) {
    if (kept.some(k => c.start < k.end && c.end > k.start)) continue;
    kept.push(c);
  }
  return kept.sort((a, b) => a.start - b.start);
}

/**
 * Words for retake detection from subtitle cues. Uses real word timings
 * when cues carry them; otherwise distributes each cue's text over its
 * time range (lower precision — the UI labels this).
 */
export function wordsFromCuesForRetake(cues: Cue[]): { words: WordTiming[]; interpolated: boolean } {
  const withWords = cues.filter(c => c.words && c.words.length);
  if (withWords.length >= Math.max(1, cues.length / 2)) {
    return { words: withWords.flatMap(c => c.words || []), interpolated: false };
  }
  const words: WordTiming[] = [];
  for (const c of [...cues].sort((a, b) => a.start - b.start)) {
    const parts = c.text.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) continue;
    const dur = Math.max(0.2, c.end - c.start);
    parts.forEach((p, idx) => {
      words.push({
        word: p,
        start: c.start + (dur * idx) / parts.length,
        end: c.start + (dur * (idx + 1)) / parts.length,
      });
    });
  }
  return { words, interpolated: true };
}

/** Kept segments after removing the chosen retake ranges from [0, dur]. Pure. */
export function keptAfterRetakes(cuts: Segment[], duration: number): Segment[] {
  const sorted = [...cuts].filter(c => c.end > c.start).sort((a, b) => a.start - b.start);
  const kept: Segment[] = [];
  let cur = 0;
  for (const c of sorted) {
    if (c.start > cur + 0.03) kept.push({ start: cur, end: Math.min(c.start, duration) });
    cur = Math.max(cur, c.end);
  }
  if (cur < duration - 0.03) kept.push({ start: cur, end: duration });
  return kept.filter(k => k.end - k.start > 0.03);
}
