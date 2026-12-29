/**
 * 审片预览 (review preview) — v0.7.5.
 *
 * One-click review mode: plays the CUT result (skipping removed
 * segments, including not-yet-applied draft 气口 cuts and ticked retake
 * candidates), with 0.5/1/1.5/2/4× speed, per-segment 通过/不通过
 * verdicts (a failed segment jumps back to the editor at that spot),
 * undo of the last cut, and 连播 (play the next batch item) when
 * reviewing from the batch queue. Timeline shows clip + subtitle
 * segment blocks with the current segment highlighted.
 *
 * This module is the pure state logic; App.tsx wires playback.
 */
import type { Segment } from './silence';

export const REVIEW_SPEEDS = [0.5, 1, 1.5, 2, 4] as const;
export type ReviewSpeed = (typeof REVIEW_SPEEDS)[number];
export type Verdict = 'pass' | 'fail' | 'pending';

export interface ReviewSegment extends Segment {
  index: number;
  verdict: Verdict;
}

/** Build review segments from kept ranges (source times). Pure. */
export function buildReviewSegments(kept: Segment[]): ReviewSegment[] {
  return [...kept]
    .filter(k => k.end - k.start > 0.03)
    .sort((a, b) => a.start - b.start)
    .map((k, index) => ({ start: k.start, end: k.end, index, verdict: 'pending' as Verdict }));
}

/** Index of the review segment containing source time t (-1 if in a cut). */
export function reviewIndexAt(segments: ReviewSegment[], t: number): number {
  return segments.findIndex(s => t >= s.start - 0.001 && t < s.end);
}

/**
 * If source time t sits inside a removed range, where to jump to
 * (start of the next kept segment); null when already in kept material
 * or past the end. Pure.
 */
export function nextKeptStart(segments: Segment[], t: number): number | null {
  const sorted = [...segments].sort((a, b) => a.start - b.start);
  for (const s of sorted) {
    if (t < s.start - 0.02) return s.start;
    if (t >= s.start - 0.02 && t < s.end) return null;
  }
  return null;
}

export function setVerdict(
  segments: ReviewSegment[], index: number, verdict: Verdict,
): ReviewSegment[] {
  return segments.map(s => (s.index === index ? { ...s, verdict } : s));
}

export function reviewSummary(segments: ReviewSegment[]): {
  total: number; pass: number; fail: number; pending: number; allPassed: boolean;
} {
  const pass = segments.filter(s => s.verdict === 'pass').length;
  const fail = segments.filter(s => s.verdict === 'fail').length;
  return {
    total: segments.length, pass, fail,
    pending: segments.length - pass - fail,
    allPassed: segments.length > 0 && pass === segments.length,
  };
}

/** Kept ranges = complement of removed ranges within [0, duration]. Pure. */
export function keptFromRemoved(removed: Segment[], duration: number): Segment[] {
  const sorted = [...removed]
    .filter(r => r.end > r.start)
    .sort((a, b) => a.start - b.start);
  const kept: Segment[] = [];
  let cur = 0;
  for (const r of sorted) {
    if (r.start > cur + 0.03) kept.push({ start: cur, end: Math.min(r.start, duration) });
    cur = Math.max(cur, r.end);
  }
  if (cur < duration - 0.03) kept.push({ start: cur, end: duration });
  return kept.filter(k => k.end - k.start > 0.03);
}
