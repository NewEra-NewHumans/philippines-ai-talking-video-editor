// 移动端基础类型：源自桌面版 src/lib/types.ts（只保留移动端用到的子集）。
export interface WordTiming { word: string; start: number; end: number; probability?: number; }
/** Cue times are SOURCE times（原视频时间）。 */
export interface Cue {
  id: string; start: number; end: number; text: string;
  words?: WordTiming[]; lowConfidence?: boolean;
  style?: 'viral' | 'emphasis' | 'normal';
}
export interface Clip { id: string; name: string; in: number; out: number; transition: string; transitionDur: number; }
export const uid = () => Math.random().toString(36).slice(2, 10);
export const fmt = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60), ss = Math.floor(s % 60), cs = Math.floor((s % 1) * 100);
  return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
};
