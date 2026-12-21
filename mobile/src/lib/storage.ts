/**
 * 项目状态本地保存（localStorage）：只存字幕/标题/剪切设置/BGM 选择，
 * 不存视频本体（视频文件需每次重新导入，界面明说）。纯本地、不上传。
 */
import type { Cue } from './types';
import { coerceQikou, defaultQikou, type QikouSettings } from './qikou';
import type { KeptSegment } from './cuts';

export interface ProjectState {
  cues: Cue[];
  qikou: QikouSettings;
  segments: KeptSegment[];
  titleText: string;
  titleStyleId: string;
  titleYPct: number;
  bgmId: string;
  bgmEnabled: boolean;
  bgmVolume: number;
}

export const STORAGE_KEY = 'ph-mobile-project-v1';

export const defaultProject = (): ProjectState => ({
  cues: [],
  qikou: defaultQikou(),
  segments: [],
  titleText: '',
  titleStyleId: 'blue-banner-yellow',
  titleYPct: 14,
  bgmId: 'bgm-piano-calm',
  bgmEnabled: false,
  bgmVolume: 0.16,
});

const num = (v: unknown, fb: number, lo: number, hi: number) =>
  typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb;

/** 解析保存的 JSON，任何字段损坏都回退默认值，绝不抛错。纯函数。 */
export function parseProject(raw: string | null): ProjectState {
  const d = defaultProject();
  if (!raw) return d;
  let obj: any;
  try { obj = JSON.parse(raw); } catch { return d; }
  if (!obj || typeof obj !== 'object') return d;
  const cues: Cue[] = Array.isArray(obj.cues)
    ? obj.cues.filter((c: any) => c && typeof c.text === 'string'
        && isFinite(c.start) && isFinite(c.end))
        .map((c: any) => ({
          id: typeof c.id === 'string' ? c.id : Math.random().toString(36).slice(2, 10),
          start: Math.max(0, c.start), end: Math.max(c.start, c.end), text: c.text,
        }))
    : [];
  const segments: KeptSegment[] = Array.isArray(obj.segments)
    ? obj.segments.filter((s: any) => s && isFinite(s.start) && isFinite(s.end) && s.end > s.start)
        .map((s: any) => ({ start: Math.max(0, s.start), end: s.end, enabled: s.enabled !== false }))
    : [];
  return {
    cues,
    qikou: coerceQikou(obj.qikou),
    segments,
    titleText: typeof obj.titleText === 'string' ? obj.titleText.slice(0, 200) : '',
    titleStyleId: typeof obj.titleStyleId === 'string' ? obj.titleStyleId : d.titleStyleId,
    titleYPct: num(obj.titleYPct, d.titleYPct, 4, 60),
    bgmId: typeof obj.bgmId === 'string' ? obj.bgmId : d.bgmId,
    bgmEnabled: obj.bgmEnabled === true,
    bgmVolume: num(obj.bgmVolume, d.bgmVolume, 0, 1),
  };
}

export function loadProject(): ProjectState {
  try { return parseProject(globalThis.localStorage?.getItem(STORAGE_KEY) ?? null); }
  catch { return defaultProject(); }
}

export function saveProject(state: ProjectState): void {
  try { globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch { /* 存储满/不可用时静默：不影响剪辑本身 */ }
}
