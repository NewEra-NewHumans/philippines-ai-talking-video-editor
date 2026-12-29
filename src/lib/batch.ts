/**
 * Batch editing core — pure, unit-tested logic:
 * recipe shape + coercion, named-preset (de)serialization, output naming,
 * the per-item queue state machine, overall progress and report CSV/JSON.
 * The actual media pipeline (decode → silence → ASR → WebM export) lives in
 * App.tsx + lib/batchExport.ts and drives these transitions sequentially.
 */
import { PRESETS, type Segment, type SilenceParams } from './silence';
import type { Aspect } from './types';
import { uid } from './types';
import { defaultQikou, coerceQikou, type QikouSettings } from './qikou';

export type SilenceMode = 'gentle' | 'standard' | 'aggressive' | 'custom' | 'none';
export type BatchResolution = '480p' | '720p' | '1080p';
export type BatchStatus =
  | 'waiting' | 'analyzing' | 'recognizing' | 'exporting'
  | 'done' | 'failed' | 'cancelled';

export interface BatchRecipe {
  silenceMode: SilenceMode;
  silence: SilenceParams;          // used when silenceMode === 'custom' (kept in sync otherwise)
  aspect: Aspect;
  subtitlesEnabled: boolean;
  subSize: number;
  subColor: string;
  subBottom: number;
  asrEnabled: boolean;
  asrProvider: 'local' | 'cloud';
  asrLanguageMode: string;         // LanguageModeId from lib/asr
  asrModel: string;                // local model or cloud model, per provider
  zoom: number;                    // 1 | 1.1 | 1.15 | 1.2
  resolution: BatchResolution;
  format: 'mp4' | 'webm';          // v0.7.5: desktop FFmpeg MP4 (default) or browser WebM
  namingPattern: string;           // supports {name}
  qikou: QikouSettings;            // 气口 settings used when silenceMode === 'custom'
}

export const DEFAULT_NAMING = '{name}_剪辑版';
export const ZOOM_PRESETS = [1, 1.1, 1.15, 1.2];

export function defaultRecipe(partial?: Partial<BatchRecipe>): BatchRecipe {
  return coerceRecipe({
    silenceMode: 'standard',
    silence: { ...PRESETS.standard },
    aspect: '9:16',
    subtitlesEnabled: true,
    subSize: 36,
    subColor: '#ffe600',
    subBottom: 12,
    asrEnabled: false,
    asrProvider: 'local',
    asrLanguageMode: 'taglish',
    asrModel: 'whisper-1',
    zoom: 1,
    resolution: '720p',
    format: 'mp4',
    namingPattern: DEFAULT_NAMING,
    qikou: defaultQikou(),
    ...partial,
  });
}

const num = (v: unknown, fallback: number, min: number, max: number) => {
  const n = typeof v === 'number' ? v : Number(v);
  return isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;

/** Validate/clamp an untrusted recipe object (localStorage, preset JSON). */
export function coerceRecipe(raw: any): BatchRecipe {
  const r = raw && typeof raw === 'object' ? raw : {};
  const silenceMode = oneOf<SilenceMode>(r.silenceMode, ['gentle', 'standard', 'aggressive', 'custom', 'none'], 'standard');
  const base = silenceMode === 'custom' || silenceMode === 'none'
    ? PRESETS.standard : PRESETS[silenceMode];
  const s = r.silence && typeof r.silence === 'object' ? r.silence : {};
  const zoomRaw = num(r.zoom, 1, 1, 1.6);
  const zoom = ZOOM_PRESETS.reduce((best, z) => (Math.abs(z - zoomRaw) < Math.abs(best - zoomRaw) ? z : best), 1);
  return {
    silenceMode,
    silence: {
      thresholdDb: num(s.thresholdDb, base.thresholdDb, -60, -20),
      minSilence: num(s.minSilence, base.minSilence, 0.15, 2),
      prePadding: num(s.prePadding, base.prePadding, 0, 0.6),
      postPadding: num(s.postPadding, base.postPadding, 0, 0.6),
    },
    aspect: oneOf<Aspect>(r.aspect, ['9:16', '16:9', '1:1'], '9:16'),
    subtitlesEnabled: r.subtitlesEnabled !== false,
    subSize: Math.round(num(r.subSize, 36, 16, 52)),
    subColor: typeof r.subColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.subColor) ? r.subColor : '#ffe600',
    subBottom: Math.round(num(r.subBottom, 12, 2, 45)),
    asrEnabled: r.asrEnabled === true,
    asrProvider: oneOf(r.asrProvider, ['local', 'cloud'] as const, 'local'),
    asrLanguageMode: typeof r.asrLanguageMode === 'string' && r.asrLanguageMode ? r.asrLanguageMode : 'taglish',
    asrModel: typeof r.asrModel === 'string' && r.asrModel ? r.asrModel : 'whisper-1',
    zoom,
    resolution: oneOf<BatchResolution>(r.resolution, ['480p', '720p', '1080p'], '720p'),
    format: oneOf(r.format, ['mp4', 'webm'] as const, 'mp4'),
    namingPattern: typeof r.namingPattern === 'string' && r.namingPattern.trim() ? r.namingPattern : DEFAULT_NAMING,
    qikou: coerceQikou(r.qikou),
  };
}

/** Silence params a recipe actually runs with (null = no silence removal). */
export function recipeSilenceParams(recipe: BatchRecipe): SilenceParams | null {
  if (recipe.silenceMode === 'none') return null;
  if (recipe.silenceMode === 'custom') return { ...recipe.silence };
  const p = PRESETS[recipe.silenceMode];
  return { thresholdDb: p.thresholdDb, minSilence: p.minSilence, prePadding: p.prePadding, postPadding: p.postPadding };
}

/** Canvas size for aspect + resolution (even dimensions for encoders). */
export function exportSize(aspect: Aspect, resolution: BatchResolution): [number, number] {
  const short = resolution === '1080p' ? 1080 : resolution === '480p' ? 480 : 720;
  if (aspect === '1:1') return [short, short];
  const long = Math.round((short * 16) / 9 / 2) * 2;
  return aspect === '9:16' ? [short, long] : [long, short];
}

/** Output file name from a pattern. {name} = original base name (no ext). */
export function applyNaming(pattern: string, fileName: string, ext = 'webm'): string {
  const base = fileName.replace(/\.[^.]+$/, '') || 'video';
  const pat = pattern && pattern.trim() ? pattern : DEFAULT_NAMING;
  let name = pat.includes('{name}') ? pat.split('{name}').join(base) : `${pat}_${base}`;
  name = name.replace(/[\\/:*?"<>|]/g, '_').trim() || base;
  const cleanExt = ext.replace(/^\./, '');
  if (!name.toLowerCase().endsWith(`.${cleanExt.toLowerCase()}`)) name = `${name}.${cleanExt}`;
  return name;
}

/* ---------------- named presets (localStorage) ---------------- */
export interface NamedPreset { id: string; name: string; recipe: BatchRecipe; createdAt: number; }
export const BATCH_PRESETS_KEY = 'ph-batch-presets';

export function serializePresets(presets: NamedPreset[]): string {
  return JSON.stringify(presets.map(p => ({ id: p.id, name: p.name, createdAt: p.createdAt, recipe: coerceRecipe(p.recipe) })));
}
export function parsePresets(json: string | null | undefined): NamedPreset[] {
  if (!json) return [];
  try {
    const arr = JSON.parse(json);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(p => p && typeof p.name === 'string' && p.name.trim())
      .map(p => ({
        id: typeof p.id === 'string' && p.id ? p.id : uid(),
        name: p.name.trim(),
        createdAt: typeof p.createdAt === 'number' ? p.createdAt : Date.now(),
        recipe: coerceRecipe(p.recipe),
      }));
  } catch { return []; }
}
export function upsertPreset(presets: NamedPreset[], name: string, recipe: BatchRecipe): NamedPreset[] {
  const trimmed = name.trim();
  const existing = presets.find(p => p.name === trimmed);
  const entry: NamedPreset = {
    id: existing?.id || uid(), name: trimmed,
    createdAt: existing?.createdAt || Date.now(), recipe: coerceRecipe(recipe),
  };
  return [entry, ...presets.filter(p => p.name !== trimmed)];
}

/* ---------------- queue state machine ---------------- */
export interface BatchItemState {
  id: string;
  name: string;
  duration: number;               // original seconds (0 until probed)
  status: BatchStatus;
  progress: number;               // 0..100 within the item
  selected: boolean;
  error: string;
  outputName: string;
  outputDuration: number | null;
  savedSec: number | null;
  subtitleCount: number | null;
}

export const newBatchItem = (name: string, duration = 0): BatchItemState => ({
  id: uid(), name, duration, status: 'waiting', progress: 0, selected: true,
  error: '', outputName: '', outputDuration: null, savedSec: null, subtitleCount: null,
});

export type BatchEvent =
  | { type: 'startAnalyze' }
  | { type: 'startRecognize' }
  | { type: 'startExport' }
  | { type: 'progress'; pct: number }
  | { type: 'complete'; outputName: string; outputDuration: number; savedSec: number; subtitleCount: number }
  | { type: 'fail'; error: string }
  | { type: 'cancel' }
  | { type: 'retry' }
  | { type: 'reset' };

const ACTIVE: BatchStatus[] = ['analyzing', 'recognizing', 'exporting'];
export const isActiveStatus = (s: BatchStatus) => ACTIVE.includes(s);

/**
 * Pure transition. Invalid transitions return the item unchanged, so a late
 * progress callback can never resurrect a cancelled/finished item.
 */
export function transitionItem(item: BatchItemState, ev: BatchEvent): BatchItemState {
  switch (ev.type) {
    case 'startAnalyze':
      if (item.status !== 'waiting') return item;
      return { ...item, status: 'analyzing', progress: Math.max(item.progress, 2), error: '' };
    case 'startRecognize':
      if (item.status !== 'analyzing') return item;
      return { ...item, status: 'recognizing', progress: Math.max(item.progress, 15) };
    case 'startExport':
      if (item.status !== 'analyzing' && item.status !== 'recognizing') return item;
      return { ...item, status: 'exporting', progress: Math.max(item.progress, 45) };
    case 'progress':
      if (!isActiveStatus(item.status)) return item;
      return { ...item, progress: Math.min(99, Math.max(item.progress, Math.round(ev.pct))) };
    case 'complete':
      if (!isActiveStatus(item.status)) return item;
      return {
        ...item, status: 'done', progress: 100, error: '',
        outputName: ev.outputName, outputDuration: ev.outputDuration,
        savedSec: ev.savedSec, subtitleCount: ev.subtitleCount,
      };
    case 'fail':
      if (!isActiveStatus(item.status) && item.status !== 'waiting') return item;
      return { ...item, status: 'failed', error: ev.error };
    case 'cancel':
      if (item.status === 'done' || item.status === 'failed' || item.status === 'cancelled') return item;
      return { ...item, status: 'cancelled', error: '' };
    case 'retry':
      if (item.status !== 'failed' && item.status !== 'cancelled') return item;
      return { ...item, status: 'waiting', progress: 0, error: '' };
    case 'reset':
      if (isActiveStatus(item.status)) return item;
      return { ...item, status: 'waiting', progress: 0, error: '', outputName: '', outputDuration: null, savedSec: null, subtitleCount: null };
    default:
      return item;
  }
}

/** Overall queue progress 0..100 (finished/failed/cancelled count as 100). */
export function overallProgress(items: Pick<BatchItemState, 'status' | 'progress'>[]): number {
  if (!items.length) return 0;
  const sum = items.reduce((a, i) =>
    a + (i.status === 'done' || i.status === 'failed' || i.status === 'cancelled' ? 100 : i.progress), 0);
  return Math.round(sum / items.length);
}

export const keptDuration = (kept: Segment[]) => kept.reduce((a, k) => a + Math.max(0, k.end - k.start), 0);

/* ---------------- completion report ---------------- */
export interface ReportRow {
  name: string;
  status: BatchStatus;
  originalDurationSec: number;
  outputDurationSec: number | null;
  savedSec: number | null;
  subtitleCount: number | null;
  outputName: string;
  error: string;
}
export function reportRows(items: BatchItemState[]): ReportRow[] {
  const r2 = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
  return items.map(i => ({
    name: i.name, status: i.status,
    originalDurationSec: Math.round(i.duration * 100) / 100,
    outputDurationSec: r2(i.outputDuration), savedSec: r2(i.savedSec),
    subtitleCount: i.subtitleCount, outputName: i.outputName, error: i.error,
  }));
}
const csvCell = (v: string | number | null) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function reportCsv(items: BatchItemState[]): string {
  const head = 'name,status,original_duration_sec,output_duration_sec,saved_sec,subtitle_count,output_name,error';
  const lines = reportRows(items).map(r => [
    r.name, r.status, r.originalDurationSec, r.outputDurationSec,
    r.savedSec, r.subtitleCount, r.outputName, r.error,
  ].map(csvCell).join(','));
  return [head, ...lines].join('\n') + '\n';
}
export function reportJson(items: BatchItemState[], generatedAt = new Date().toISOString()): string {
  const rows = reportRows(items);
  return JSON.stringify({
    generatedAt,
    total: rows.length,
    done: rows.filter(r => r.status === 'done').length,
    failed: rows.filter(r => r.status === 'failed').length,
    cancelled: rows.filter(r => r.status === 'cancelled').length,
    items: rows,
  }, null, 2);
}
