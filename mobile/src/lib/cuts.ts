/**
 * 移动端剪切清单纯逻辑：保留段开关、时长统计、时间映射、音频降采样、
 * 由字幕估算词时间（供自适应气口用）。全部纯函数，可单测。
 */
import type { Cue } from './types';
import type { Segment } from './silence';
import { mergeSegments } from './qikou';
import type { SpeechWord } from './adaptive';

export interface KeptSegment extends Segment { enabled: boolean; }

/** 由要剪掉的静音段生成保留段清单（默认全部启用）。纯函数。 */
export function buildKeptSegments(silence: Segment[], duration: number): KeptSegment[] {
  if (!isFinite(duration) || duration <= 0) return [];
  const cuts = mergeSegments(silence
    .map(s => ({ start: Math.max(0, s.start), end: Math.min(duration, s.end) }))
    .filter(s => s.end > s.start));
  const kept: KeptSegment[] = [];
  let cur = 0;
  for (const c of cuts) {
    if (c.start > cur) kept.push({ start: cur, end: c.start, enabled: true });
    cur = Math.max(cur, c.end);
  }
  if (cur < duration) kept.push({ start: cur, end: duration, enabled: true });
  return kept.filter(k => k.end - k.start > 0.03);
}

export const enabledSegments = (segs: KeptSegment[]): Segment[] =>
  segs.filter(s => s.enabled).map(s => ({ start: s.start, end: s.end }));

export const totalDuration = (segs: Segment[]): number =>
  segs.reduce((a, s) => a + Math.max(0, s.end - s.start), 0);

/** 原视频时间 → 导出成片时间；落在剪掉区域返回 null。纯函数。 */
export function sourceToExportTime(t: number, kept: Segment[]): number | null {
  let acc = 0;
  for (const k of kept) {
    if (t >= k.start && t <= k.end) return acc + (t - k.start);
    acc += k.end - k.start;
  }
  return null;
}

/** 预览跳剪：t 落在剪掉区域时返回下一个保留段起点，否则 null。纯函数。 */
export function nextKeptStart(t: number, kept: Segment[]): number | null {
  for (const k of kept) {
    if (t >= k.start && t < k.end) return null; // 正在保留段内
    if (t < k.start) return k.start;
  }
  return null; // 已过最后一个保留段
}

/** 当前时间命中的字幕（原视频时间）。纯函数。 */
export function cueAtTime(cues: Cue[], t: number): Cue | null {
  return cues.find(c => t >= c.start && t < c.end) ?? null;
}

/**
 * 单声道降采样（块平均）：气口检测不需要 48kHz，降到 16kHz 大幅省内存/算力，
 * RMS 静音判定结果与全采样率基本一致。纯函数。
 */
export function downsampleMono(samples: Float32Array, fromRate: number, toRate = 16000): Float32Array {
  if (!samples.length || fromRate <= toRate) return samples;
  const ratio = fromRate / toRate;
  const outLen = Math.floor(samples.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const a = Math.floor(i * ratio);
    const b = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = a; j < b; j++) sum += samples[j];
    out[i] = sum / Math.max(1, b - a);
  }
  return out;
}

/** 多声道混单声道。纯函数（输入为各声道样本）。 */
export function mixToMono(channels: Float32Array[]): Float32Array {
  if (!channels.length) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  const len = Math.min(...channels.map(c => c.length));
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    let sum = 0;
    for (const ch of channels) sum += ch[i];
    out[i] = sum / channels.length;
  }
  return out;
}

/**
 * 无 ASR 词时间时，由字幕条按词数均分估算词时间，供自适应气口估语速。
 * 这是估算（界面会明说），不是识别结果。纯函数。
 */
export function wordsFromCues(cues: Cue[]): SpeechWord[] {
  const words: SpeechWord[] = [];
  for (const cue of cues) {
    if (cue.words?.length) {
      for (const w of cue.words) words.push({ word: w.word, start: w.start, end: w.end });
      continue;
    }
    const parts = cue.text.split(/\s+/).filter(Boolean);
    if (!parts.length || cue.end <= cue.start) continue;
    const step = (cue.end - cue.start) / parts.length;
    parts.forEach((word, i) => words.push({
      word, start: cue.start + i * step, end: cue.start + (i + 1) * step,
    }));
  }
  return words.sort((a, b) => a.start - b.start);
}
