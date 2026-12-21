// 移动端移植：源自桌面版 src/lib/srt.ts，并修复两处边界：
// 1) 毫秒进位（1.9999s 原实现会写出 ,1000）；2) 毫秒位数不足 3 位时按位补齐解析（,5 = 500ms）。
import type { Cue } from './types';
import { uid } from './types';

const ts = (s: number) => {
  const totalMs = Math.max(0, Math.round(s * 1000));
  const h = Math.floor(totalMs / 3600000);
  const m = Math.floor((totalMs % 3600000) / 60000);
  const sec = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
};
const parseTs = (t: string) => {
  const m = t.trim().match(/(\d+):(\d+):(\d+)[,.](\d{1,3})/);
  if (!m) return 0;
  const ms = Number(m[4].padEnd(3, '0'));
  return +m[1] * 3600 + +m[2] * 60 + +m[3] + ms / 1000;
};
export function cuesToSrt(cues: Cue[]): string {
  return [...cues].sort((a, b) => a.start - b.start)
    .map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(Math.max(c.end, c.start))}\n${c.text}\n`)
    .join('\n');
}
export function parseSrt(text: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of text.replace(/\r/g, '').split(/\n\n+/)) {
    const lines = block.split('\n').filter(l => l.trim() !== '');
    const ti = lines.findIndex(l => l.includes('-->'));
    if (ti < 0) continue;
    const [a, b] = lines[ti].split('-->');
    const body = lines.slice(ti + 1).join('\n').trim();
    if (!body) continue;
    const start = parseTs(a);
    const end = Math.max(parseTs(b), start);
    cues.push({ id: uid(), start, end, text: body });
  }
  return cues.sort((x, y) => x.start - y.start);
}
