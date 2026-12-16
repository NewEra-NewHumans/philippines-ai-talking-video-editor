export type Aspect = '9:16' | '16:9' | '1:1';
export interface Clip { id: string; name: string; in: number; out: number; transition: string; transitionDur: number; }
export interface WordTiming { word: string; start: number; end: number; probability?: number; }
/** Cue times are SOURCE times. words/lowConfidence are set for ASR-generated cues. */
export interface Cue { id: string; start: number; end: number; text: string; words?: WordTiming[]; lowConfidence?: boolean; style?: 'viral' | 'emphasis' | 'normal'; }
/** B-roll insertion on the timeline (split = 上情景下人物, full = 全屏, card = 圆角卡片画框). */
export interface BrollItem {
  id: string; start: number; end: number;
  layout: 'split' | 'full' | 'card';
  assetId: string; theme: string; label: string;
  imageUrl: string;           // '' = render built-in scene asset by assetId
  prompt: string;             // English AI image prompt for this point
  lineText: string;           // subtitle line that triggered it
  source: 'builtin' | 'user' | 'ai';
}
export interface Keyframe { id: string; time: number; scale: number; x: number; y: number; source?: string; }
export interface StickerItem { id: string; defId: string; glyph: string; imageUrl: string; start: number; end: number; x: number; y: number; scale: number; rotation: number; animation: 'none' | 'pop' | 'fade' | 'slide-up' | 'bounce'; }
export interface SoundItem { id: string; name: string; url: string; duration: number; format: string; category: string; keywords: string; favorite: boolean; source?: 'builtin' | 'user'; mood?: string; }
export interface SoundPlacement { id: string; soundId: string; name: string; start: number; volume: number; fadeIn: number; fadeOut: number; loop?: boolean; duck?: boolean; }
/** On-screen title （标题花字）: style template + text, timeline times. */
export interface TitleItem {
  id: string; text: string; styleId: string;
  start: number; end: number;      // timeline seconds
  yPct: number;                    // vertical center, % of frame height
  scale: number;                   // size multiplier 0.5–1.6
  source: 'generated' | 'library' | 'manual';
  titleType?: string;
}
export interface MediaItem { id: string; name: string; url: string; kind: 'image' | 'video'; category: string; keywords: string; }
export interface ProjectMeta { id: string; name: string; createdAt: number; updatedAt: number; thumbnail: string; duration: number; }
export const uid = () => Math.random().toString(36).slice(2, 10);
export const fmt = (s: number) => { if (!isFinite(s) || s < 0) s = 0; const m = Math.floor(s / 60), ss = Math.floor(s % 60), cs = Math.floor((s % 1) * 100); return `${String(m).padStart(2,'0')}:${String(ss).padStart(2,'0')}.${String(cs).padStart(2,'0')}`; };
