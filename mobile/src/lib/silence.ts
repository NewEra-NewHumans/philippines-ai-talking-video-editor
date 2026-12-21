// 移动端移植：源自桌面版 src/lib/silence.ts（纯逻辑，未改算法）。
export interface SilenceParams { thresholdDb: number; minSilence: number; prePadding: number; postPadding: number; }
export interface Segment { start: number; end: number; }
export const PRESETS: Record<string, SilenceParams & { label: string; desc: string }> = {
  gentle: { label: 'Gentle Mode', desc: 'Keeps natural breath and speaking rhythm; only long gaps are cut.', thresholdDb: -42, minSilence: 0.9, prePadding: 0.25, postPadding: 0.25 },
  standard: { label: 'Standard Mode', desc: 'Removes clear blank gaps and long pauses.', thresholdDb: -38, minSilence: 0.55, prePadding: 0.15, postPadding: 0.15 },
  aggressive: { label: 'Aggressive Mode', desc: 'Compresses pauses hard while protecting sentence endings with padding.', thresholdDb: -34, minSilence: 0.32, prePadding: 0.07, postPadding: 0.1 },
};
/** RMS-window silence detection on mono samples. Pure function — unit tested. */
export function detectSilence(samples: Float32Array, sampleRate: number, p: SilenceParams): { silence: Segment[]; kept: Segment[] } {
  const win = Math.max(1, Math.floor(sampleRate * 0.02)); // 20 ms windows
  const thresh = Math.pow(10, p.thresholdDb / 20);
  const silent: boolean[] = [];
  for (let i = 0; i < samples.length; i += win) {
    let sum = 0; const n = Math.min(win, samples.length - i);
    for (let j = 0; j < n; j++) sum += samples[i + j] * samples[i + j];
    silent.push(Math.sqrt(sum / n) < thresh);
  }
  const dur = samples.length / sampleRate;
  const raw: Segment[] = []; let start = -1;
  silent.forEach((s, i) => { if (s && start < 0) start = i; if (!s && start >= 0) { raw.push({ start: start * 0.02, end: i * 0.02 }); start = -1; } });
  if (start >= 0) raw.push({ start: start * 0.02, end: dur });
  // shrink each silence by padding (keep pre/post roll of speech), drop short ones
  const silence = raw.filter(s => s.end - s.start >= p.minSilence)
    .map(s => ({ start: Math.min(s.end, s.start + p.postPadding), end: Math.max(s.start, s.end - p.prePadding) }))
    .filter(s => s.end - s.start > 0.03);
  const kept: Segment[] = []; let cur = 0;
  for (const s of silence) { if (s.start > cur) kept.push({ start: cur, end: s.start }); cur = Math.max(cur, s.end); }
  if (cur < dur) kept.push({ start: cur, end: dur });
  return { silence, kept: kept.filter(k => k.end - k.start > 0.05) };
}
export function waveformPeaks(samples: Float32Array, buckets = 800): number[] {
  const peaks: number[] = []; const per = Math.max(1, Math.floor(samples.length / buckets));
  for (let i = 0; i < samples.length; i += per) { let m = 0; for (let j = i; j < Math.min(i + per, samples.length); j++) m = Math.max(m, Math.abs(samples[j])); peaks.push(m); }
  return peaks;
}
