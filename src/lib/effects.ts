/**
 * Templates, filters, beauty (basic retouch) and stickers — pure logic.
 * Preview uses CSS filters; export uses the same values via canvas ctx.filter,
 * so what you see is (approximately) what burns into the WebM.
 */
import type { StickerItem } from './types';
import { uid } from './types';

export interface FilterSettings {
  brightness: number;   // 0.5..1.5, 1 = neutral
  contrast: number;     // 0.5..1.5
  saturation: number;   // 0..2
  temperature: number;  // -50..50 (warm + / cool -), approximated with sepia+hue
  sharpness: number;    // -50..50 (negative = blur; positive = contrast micro-boost approx)
  vignette: number;     // 0..1
  fadeIn: number;       // seconds
  fadeOut: number;      // seconds
  preset: string;
}
export const defaultFilter = (): FilterSettings => ({
  brightness: 1, contrast: 1, saturation: 1, temperature: 0, sharpness: 0,
  vignette: 0, fadeIn: 0, fadeOut: 0, preset: 'none',
});
export const FILTER_PRESETS: Record<string, Partial<FilterSettings>> = {
  none: {},
  clean: { brightness: 1.06, contrast: 1.05, saturation: 1.05, temperature: 4 },
  vivid: { brightness: 1.03, contrast: 1.12, saturation: 1.35, temperature: 6 },
  warm: { brightness: 1.05, contrast: 1.02, saturation: 1.12, temperature: 28 },
  cool: { brightness: 1.02, contrast: 1.06, saturation: 0.95, temperature: -28 },
  mono: { brightness: 1.02, contrast: 1.15, saturation: 0 },
  cinematic: { brightness: 0.98, contrast: 1.18, saturation: 0.88, temperature: -8, vignette: 0.45 },
  soft: { brightness: 1.08, contrast: 0.94, saturation: 1.05, temperature: 12, sharpness: -18 },
};
export function applyFilterPreset(f: FilterSettings, preset: string): FilterSettings {
  return { ...defaultFilter(), fadeIn: f.fadeIn, fadeOut: f.fadeOut, ...(FILTER_PRESETS[preset] || {}), preset };
}

/** Fade alpha (0..1) at timeline time t for a clip/project of length total. */
export function fadeAlpha(f: FilterSettings, t: number, total: number): number {
  let a = 1;
  if (f.fadeIn > 0) a = Math.min(a, Math.max(0, t / f.fadeIn));
  if (f.fadeOut > 0 && total > 0) a = Math.min(a, Math.max(0, (total - t) / f.fadeOut));
  return Math.min(1, Math.max(0, a));
}

/** CSS/canvas filter string shared by preview and export. */
export function filterCss(f: FilterSettings): string {
  const parts = [
    `brightness(${f.brightness.toFixed(3)})`,
    `contrast(${(f.contrast + Math.max(0, f.sharpness) / 250).toFixed(3)})`,
    `saturate(${f.saturation.toFixed(3)})`,
  ];
  if (f.temperature > 0) parts.push(`sepia(${(f.temperature / 160).toFixed(3)})`);
  if (f.temperature < 0) parts.push(`hue-rotate(${(f.temperature / 4).toFixed(1)}deg)`);
  if (f.sharpness < 0) parts.push(`blur(${(-f.sharpness / 25).toFixed(2)}px)`);
  return parts.join(' ');
}

export interface BeautySettings {
  smoothing: number;  // 0..1 skin smoothing (blur-blend)
  brighten: number;   // 0..1
  warm: number;       // 0..1 warm tone
  glow: number;       // 0..1 soft glow
  enabled: boolean;   // before/after toggle
}
export const defaultBeauty = (): BeautySettings => ({
  smoothing: 0, brighten: 0, warm: 0, glow: 0, enabled: true,
});
export const beautyActive = (b: BeautySettings) =>
  b.enabled && (b.smoothing > 0 || b.brighten > 0 || b.warm > 0 || b.glow > 0);
/** Extra CSS filter contributed by beauty (preview). */
export function beautyCss(b: BeautySettings): string {
  if (!beautyActive(b)) return '';
  const parts: string[] = [];
  if (b.brighten > 0) parts.push(`brightness(${(1 + b.brighten * 0.18).toFixed(3)})`);
  if (b.warm > 0) parts.push(`sepia(${(b.warm * 0.22).toFixed(3)}) saturate(${(1 + b.warm * 0.12).toFixed(3)})`);
  if (b.glow > 0) parts.push(`drop-shadow(0 0 ${(b.glow * 18).toFixed(1)}px rgba(255,240,220,${(b.glow * 0.55).toFixed(2)}))`);
  return parts.join(' ');
}

/* ---------------- stickers ---------------- */
export interface StickerDef { id: string; glyph: string; labelKey: string; badge?: boolean; }
export const STICKER_LIBRARY: StickerDef[] = [
  { id: 'arrow', glyph: '➡️', labelKey: 'stkArrow' },
  { id: 'circle', glyph: '⭕', labelKey: 'stkCircle' },
  { id: 'star', glyph: '⭐', labelKey: 'stkStar' },
  { id: 'heart', glyph: '❤️', labelKey: 'stkHeart' },
  { id: 'like', glyph: '👍', labelKey: 'stkLike', badge: true },
  { id: 'subscribe', glyph: '🔔', labelKey: 'stkSubscribe', badge: true },
  { id: 'bubble', glyph: '💬', labelKey: 'stkBubble' },
  { id: 'fire', glyph: '🔥', labelKey: 'stkFire' },
  { id: 'check', glyph: '✅', labelKey: 'stkCheck' },
  { id: 'point', glyph: '👉', labelKey: 'stkPoint' },
];
export type StickerAnimation = 'none' | 'pop' | 'fade' | 'slide-up' | 'bounce';
export function newSticker(defId: string, start: number, imageUrl = ''): StickerItem {
  const def = STICKER_LIBRARY.find(d => d.id === defId);
  return {
    id: uid(), defId, glyph: def?.glyph || '⭐', imageUrl,
    start, end: start + 3, x: 78, y: 18, scale: 1, rotation: 0, animation: 'pop',
  };
}
export const stickerActiveAt = (s: StickerItem, t: number) => t >= s.start && t <= s.end;
/** Entrance animation transform at time t: {scaleMul, opacity, dyPct}. Pure. */
export function stickerEntrance(s: StickerItem, t: number): { scaleMul: number; opacity: number; dyPct: number } {
  const dur = 0.45;
  const p = Math.min(1, Math.max(0, (t - s.start) / dur));
  switch (s.animation) {
    case 'pop': return { scaleMul: p < 1 ? 0.4 + 0.75 * p - 0.15 * p * p : 1, opacity: p, dyPct: 0 };
    case 'fade': return { scaleMul: 1, opacity: p, dyPct: 0 };
    case 'slide-up': return { scaleMul: 1, opacity: p, dyPct: (1 - p) * 6 };
    case 'bounce': return { scaleMul: 1, opacity: 1, dyPct: p < 1 ? -Math.abs(Math.sin(p * Math.PI * 2)) * 3 * (1 - p) : 0 };
    default: return { scaleMul: 1, opacity: 1, dyPct: 0 };
  }
}

/* ---------------- templates ---------------- */
export interface TemplateDef {
  id: string; nameKey: string; descKey: string; icon: string;
  subColor: string; subSize: number; subBottom: number; highlight: string;
  filterPreset: string; beauty: Partial<BeautySettings>;
  transition: string; zoom: number;               // emphasis zoom keyframe scale
  stickerDefId: string | null; soundCue: string | null; // sound category cue (placed if library has one)
  aspect: '9:16' | '16:9' | '1:1';
}
export const TEMPLATES: TemplateDef[] = [
  { id: 'clean', nameKey: 'tplCleanName', descKey: 'tplCleanDesc', icon: '🌿', subColor: '#ffffff', subSize: 28, subBottom: 12, highlight: '', filterPreset: 'clean', beauty: { smoothing: 0.25, brighten: 0.2 }, transition: 'Fade', zoom: 1.1, stickerDefId: null, soundCue: null, aspect: '9:16' },
  { id: 'big-subs', nameKey: 'tplBigName', descKey: 'tplBigDesc', icon: '🔥', subColor: '#ffe600', subSize: 44, subBottom: 16, highlight: '', filterPreset: 'vivid', beauty: { smoothing: 0.3, brighten: 0.25, glow: 0.2 }, transition: 'Zoom', zoom: 1.2, stickerDefId: 'fire', soundCue: 'Pop', aspect: '9:16' },
  { id: 'sermon', nameKey: 'tplSermonName', descKey: 'tplSermonDesc', icon: '🕊️', subColor: '#ffffff', subSize: 30, subBottom: 10, highlight: '', filterPreset: 'warm', beauty: { smoothing: 0.2, warm: 0.3 }, transition: 'Cinematic', zoom: 1.1, stickerDefId: null, soundCue: null, aspect: '16:9' },
  { id: 'commerce', nameKey: 'tplCommerceName', descKey: 'tplCommerceDesc', icon: '🛍️', subColor: '#ff7ac0', subSize: 38, subBottom: 18, highlight: '', filterPreset: 'vivid', beauty: { smoothing: 0.45, brighten: 0.35, glow: 0.3 }, transition: 'Flash', zoom: 1.15, stickerDefId: 'like', soundCue: 'Notification', aspect: '9:16' },
  { id: 'news', nameKey: 'tplNewsName', descKey: 'tplNewsDesc', icon: '📰', subColor: '#ffffff', subSize: 26, subBottom: 8, highlight: '', filterPreset: 'cool', beauty: { smoothing: 0.15 }, transition: 'Slide', zoom: 1, stickerDefId: null, soundCue: null, aspect: '16:9' },
  { id: 'emotion', nameKey: 'tplEmotionName', descKey: 'tplEmotionDesc', icon: '💛', subColor: '#ffe9c9', subSize: 32, subBottom: 14, highlight: '', filterPreset: 'soft', beauty: { smoothing: 0.4, warm: 0.4, glow: 0.35 }, transition: 'Fade', zoom: 1.1, stickerDefId: 'heart', soundCue: 'Emotional', aspect: '9:16' },
];

export interface TemplateState {
  subColor: string; subSize: number; subBottom: number; highlight: string;
  aspect: '9:16' | '16:9' | '1:1';
  filter: FilterSettings; beauty: BeautySettings;
  clips: { transition: string }[];
  keyframes: { id: string; time: number; scale: number; x: number; y: number }[];
  stickers: StickerItem[];
}
/**
 * One-click template application (pure): subtitle style, filter, beauty,
 * transition on every clip, an emphasis-zoom keyframe pair at the playhead,
 * and the template sticker. Everything stays editable afterwards.
 */
export function applyTemplate<T extends TemplateState>(state: T, templateId: string, playhead: number): T {
  const tpl = TEMPLATES.find(x => x.id === templateId);
  if (!tpl) return state;
  const keyframes = tpl.zoom > 1
    ? [...state.keyframes.filter(k => Math.abs(k.time - playhead) > 0.05 && Math.abs(k.time - (playhead + 0.6)) > 0.05),
       { id: uid(), time: playhead, scale: tpl.zoom, x: 0, y: 0 },
       { id: uid(), time: playhead + 0.6, scale: 1, x: 0, y: 0 }]
    : state.keyframes;
  const stickers = tpl.stickerDefId
    ? [...state.stickers, newSticker(tpl.stickerDefId, playhead)]
    : state.stickers;
  return {
    ...state,
    subColor: tpl.subColor, subSize: tpl.subSize, subBottom: tpl.subBottom, highlight: tpl.highlight,
    aspect: tpl.aspect,
    filter: applyFilterPreset(state.filter, tpl.filterPreset),
    beauty: { ...defaultBeauty(), ...tpl.beauty, enabled: true },
    clips: state.clips.map(c => ({ ...c, transition: tpl.transition })),
    keyframes, stickers,
  };
}
