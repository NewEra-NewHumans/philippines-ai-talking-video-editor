/**
 * Sanitize untrusted project JSON (imported file / localStorage autosave).
 * Imported projects may come from other people: never trust array sizes,
 * numbers, colors or URLs. Remote sticker image URLs are stripped so an
 * imported project cannot phone home (tracking pixel / SSRF in browser mode);
 * only blob:/data: images created in this session survive.
 */
import type { Aspect, BrollItem, Clip, Cue, Keyframe, SoundPlacement, StickerItem, TitleItem } from './types';
import { uid } from './types';

const MAX_ITEMS = 5000;
const num = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const str = (v: unknown, max = 500): string => (typeof v === 'string' ? v.slice(0, max) : '');
const arr = (v: unknown): any[] => (Array.isArray(v) ? v.slice(0, MAX_ITEMS) : []);
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

export interface SanitizedEditable {
  clips: Clip[]; cues: Cue[]; keyframes: Keyframe[]; placements: SoundPlacement[];
  stickers: StickerItem[]; broll: BrollItem[]; titles: TitleItem[]; subStyle: 'viral' | 'emphasis' | 'custom';
  cardFrame: boolean; cardColor: string;
  aspect: Aspect; subSize: number; subColor: string;
  subBottom: number; highlight: string; cuesTimeline: boolean;
  filter: Record<string, unknown>; beauty: Record<string, unknown>;
  audioFx: Record<string, unknown>; background: Record<string, unknown>;
  qikou: unknown;
}

/** Keep only numeric/boolean/string scalar fields of a settings object. */
function scalars(v: unknown): Record<string, unknown> {
  if (!isObj(v)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v).slice(0, 100)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (typeof val === 'number' && Number.isFinite(val)) out[k] = Math.min(1000, Math.max(-1000, val));
    else if (typeof val === 'boolean') out[k] = val;
    // Strings only for known enum/color keys (numeric fields must stay numeric,
    // otherwise e.g. filterCss .toFixed() crashes on imported projects).
    else if (typeof val === 'string' && ['mode', 'replacement', 'voicePreset', 'preset'].includes(k))
      out[k] = val.slice(0, 40);
    else if (typeof val === 'string' && ['keyColor', 'bgColor'].includes(k)
        && /^#[0-9a-fA-F]{6}$/.test(val)) out[k] = val;
  }
  return out;
}

export function sanitizeEditable(raw: unknown): SanitizedEditable {
  const r = isObj(raw) ? raw : {};
  const clips: Clip[] = arr(r.clips).filter(isObj).map(c => ({
    id: str(c.id, 64) || uid(), name: str(c.name, 300),
    in: num(c.in, 0, 0, 86400), out: num(c.out, 0, 0, 86400),
    transition: str(c.transition, 40) || 'None',
    transitionDur: num(c.transitionDur, 0.4, 0, 5),
  }));
  const cues: Cue[] = arr(r.cues).filter(isObj).map(c => ({
    id: str(c.id, 64) || uid(),
    start: num(c.start, 0, 0, 86400), end: num(c.end, 0, 0, 86400),
    text: str(c.text, 2000),
    lowConfidence: c.lowConfidence === true,
    style: (['viral', 'emphasis', 'normal'].includes(c.style) ? c.style : undefined) as Cue['style'],
    words: Array.isArray(c.words) ? c.words.slice(0, 200).filter(isObj).map(w => ({
      word: str(w.word, 100), start: num(w.start, 0, 0, 86400), end: num(w.end, 0, 0, 86400),
      probability: typeof w.probability === 'number' ? num(w.probability, 0, 0, 1) : undefined,
    })) : undefined,
  }));
  const keyframes: Keyframe[] = arr(r.keyframes).filter(isObj).map(k => ({
    id: str(k.id, 64) || uid(), time: num(k.time, 0, 0, 86400),
    scale: num(k.scale, 1, 0.1, 5), x: num(k.x, 0, -2000, 2000), y: num(k.y, 0, -2000, 2000),
    source: str(k.source, 40) || undefined,
  }));
  const placements: SoundPlacement[] = arr(r.placements).filter(isObj).map(p => ({
    id: str(p.id, 64) || uid(), soundId: str(p.soundId, 64), name: str(p.name, 300),
    start: num(p.start, 0, 0, 86400), volume: num(p.volume, 0.8, 0, 2),
    fadeIn: num(p.fadeIn, 0.1, 0, 10), fadeOut: num(p.fadeOut, 0.2, 0, 10),
    loop: p.loop === true, duck: p.duck === true,
  }));
  const stickers: StickerItem[] = arr(r.stickers).filter(isObj).map(s => {
    const url = typeof s.imageUrl === 'string' ? s.imageUrl : '';
    return {
      id: str(s.id, 64) || uid(), defId: str(s.defId, 64), glyph: str(s.glyph, 16) || '⭐',
      // Strip remote URLs from imported projects (no phone-home).
      imageUrl: url.startsWith('blob:') || url.startsWith('data:image/') ? url.slice(0, 2_000_000) : '',
      start: num(s.start, 0, 0, 86400), end: num(s.end, 0, 0, 86400),
      x: num(s.x, 0, -2000, 4000), y: num(s.y, 0, -2000, 4000),
      scale: num(s.scale, 1, 0.05, 10), rotation: num(s.rotation, 0, -360, 360),
      animation: (['none', 'pop', 'fade', 'slide-up', 'bounce'].includes(s.animation)
        ? s.animation : 'none') as StickerItem['animation'],
    };
  });
  const broll: BrollItem[] = arr(r.broll).filter(isObj).map(b => {
    const url = typeof b.imageUrl === 'string' ? b.imageUrl : '';
    return {
      id: str(b.id, 64) || uid(),
      start: num(b.start, 0, 0, 86400), end: num(b.end, 0, 0, 86400),
      layout: (['split', 'full', 'card'].includes(b.layout) ? b.layout : 'split') as BrollItem['layout'],
      assetId: str(b.assetId, 64), theme: str(b.theme, 40), label: str(b.label, 120),
      // Strip remote URLs from imported projects (no phone-home); built-in
      // scene assets render from assetId, generated images are data: URLs.
      imageUrl: url.startsWith('blob:') || url.startsWith('data:image/') ? url.slice(0, 4_000_000) : '',
      prompt: str(b.prompt, 1000), lineText: str(b.lineText, 500),
      source: (['builtin', 'user', 'ai'].includes(b.source) ? b.source : 'builtin') as BrollItem['source'],
    };
  });
  const titles: TitleItem[] = arr(r.titles).filter(isObj).map(ti => ({
    id: str(ti.id, 64) || uid(), text: str(ti.text, 300), styleId: str(ti.styleId, 64),
    start: num(ti.start, 0, 0, 86400), end: num(ti.end, 0, 0, 86400),
    yPct: num(ti.yPct, 16, 2, 92), scale: num(ti.scale, 1, 0.4, 2),
    source: (['generated', 'library', 'manual'].includes(ti.source) ? ti.source : 'manual') as TitleItem['source'],
    titleType: str(ti.titleType, 40) || undefined,
  }));
  const background = scalars(r.background);
  background.bgImageUrl = ''; // object URLs don't survive import anyway
  return {
    clips, cues, keyframes, placements, stickers, broll, titles,
    subStyle: (['viral', 'emphasis', 'custom'].includes(r.subStyle) ? r.subStyle : 'custom') as 'viral' | 'emphasis' | 'custom',
    cardFrame: r.cardFrame === true,
    cardColor: typeof r.cardColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.cardColor) ? r.cardColor : '#f6c9d4',
    aspect: (['9:16', '16:9', '1:1'].includes(r.aspect) ? r.aspect : '9:16') as Aspect,
    subSize: Math.round(num(r.subSize, 30, 10, 80)),
    subColor: typeof r.subColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.subColor) ? r.subColor : '#ffffff',
    subBottom: Math.round(num(r.subBottom, 12, 0, 60)),
    highlight: str(r.highlight, 100),
    cuesTimeline: r.cuesTimeline === true,
    filter: scalars(r.filter), beauty: scalars(r.beauty),
    audioFx: scalars(r.audioFx), background,
    qikou: r.qikou,
  };
}
