/**
 * v0.7.0 功能1「背景音乐库」核心模块 — 纯本地，零联网。
 *
 * - 内置曲目仍在 viral.ts（BGM_TRACKS 程序合成）；本模块管情绪分类、
 *   用户自有音乐的本地库（IndexedDB 存 Blob，不上传任何服务器），
 *   以及 BGM 铺底的纯函数：淡入淡出包络、循环分段、人声避让增益。
 * - 纯函数不碰 DOM，可在 node 下单测；IndexedDB 不可用时 list 返回 []、
 *   其余操作抛中英双语明确错误（UI 可直接展示）。
 */
import type { SoundPlacement } from './types';
import { uid } from './types';
import { duckGain } from './audioFx';

/* ---------------- 情绪分类 ---------------- */
export interface BgmMood { id: string; labelZh: string; labelEn: string; labelFil: string; }
export const BGM_MOODS: BgmMood[] = [
  { id: 'calm', labelZh: '宁静', labelEn: 'Calm', labelFil: 'Mahinahon' },
  { id: 'inspire', labelZh: '励志', labelEn: 'Inspiring', labelFil: 'Nakaka-inspire' },
  { id: 'warm', labelZh: '温暖', labelEn: 'Warm', labelFil: 'Mainit' },
  { id: 'solemn', labelZh: '庄重', labelEn: 'Solemn', labelFil: 'Mataimtim' },
  { id: 'joy', labelZh: '喜乐', labelEn: 'Joyful', labelFil: 'Masaya' },
  { id: 'night', labelZh: '夜晚', labelEn: 'Night', labelFil: 'Gabi' },
  { id: 'hope', labelZh: '希望', labelEn: 'Hopeful', labelFil: 'Umaasa' },
  { id: 'prayer', labelZh: '祷告', labelEn: 'Prayer', labelFil: 'Panalangin' },
];

/* ---------------- 用户音乐元数据 ---------------- */
/** category 存情绪 id（BGM_MOODS 之一）；format 大写扩展名如 'MP3'；duration 秒，0=未知。 */
export interface UserBgmMeta {
  id: string;
  name: string;
  duration: number;
  format: string;
  category: string;
  keywords: string;
  favorite: boolean;
  createdAt: number; // epoch ms
}

/* ---------------- 文件校验（纯函数） ---------------- */
export const BGM_MAX_BYTES = 50 * 1024 * 1024; // 50MB
export const BGM_FORMATS = ['mp3', 'wav', 'm4a', 'aac', 'ogg'] as const;

export interface BgmFileValidation {
  ok: boolean;
  /** 大写扩展名，如 'MP3'；校验失败时为 undefined。 */
  format?: string;
  /** 失败原因（中英双语，可直接展示）；成功时为 undefined。 */
  reason?: string;
}

/** 校验文件名扩展名 + 大小。纯函数，不读文件内容。 */
export function validateBgmFile(name: string, size: number): BgmFileValidation {
  const trimmed = (name || '').trim();
  const dot = trimmed.lastIndexOf('.');
  const ext = dot > 0 ? trimmed.slice(dot + 1).toLowerCase() : '';
  if (!ext || !(BGM_FORMATS as readonly string[]).includes(ext)) {
    return {
      ok: false,
      reason: `不支持的音频格式，仅支持 ${BGM_FORMATS.join('/')} / Unsupported audio format, only ${BGM_FORMATS.join('/')} allowed`,
    };
  }
  if (!isFinite(size) || size <= 0) {
    return { ok: false, reason: '文件为空或大小无效 / File is empty or has an invalid size' };
  }
  if (size > BGM_MAX_BYTES) {
    return {
      ok: false,
      reason: `文件超过 50MB 上限（当前 ${(size / 1024 / 1024).toFixed(1)}MB）/ File exceeds the 50MB limit (${(size / 1024 / 1024).toFixed(1)}MB)`,
    };
  }
  return { ok: true, format: ext.toUpperCase() };
}

/* ---------------- IndexedDB 本地库 ---------------- */
export const BGM_DB_NAME = 'ph-bgm-library';
export const BGM_DB_STORE = 'tracks';
const DB_VERSION = 1;

interface StoredTrack { meta: UserBgmMeta; blob: Blob; }

const idbUnavailable = () => new Error(
  '本地音乐库不可用：此环境不支持 IndexedDB / Local BGM library unavailable: IndexedDB is not supported in this environment',
);

function getIndexedDB(): IDBFactory | null {
  const factory = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  return factory && typeof factory.open === 'function' ? factory : null;
}

function openDb(): Promise<IDBDatabase> {
  const factory = getIndexedDB();
  if (!factory) return Promise.reject(idbUnavailable());
  return new Promise((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try {
      req = factory.open(BGM_DB_NAME, DB_VERSION);
    } catch (e) {
      reject(e instanceof Error ? e : idbUnavailable());
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(BGM_DB_STORE)) db.createObjectStore(BGM_DB_STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? idbUnavailable());
    req.onblocked = () => reject(new Error(
      '本地音乐库被其他页面占用，请关闭后重试 / Local BGM library is blocked by another page, close it and retry',
    ));
  });
}

/** 跑一个事务并等它真正提交后才 resolve；用完关连接，避免阻塞版本升级。 */
async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(BGM_DB_STORE, mode);
      let result: T | undefined;
      let request: IDBRequest<T> | void;
      try {
        request = run(tx.objectStore(BGM_DB_STORE));
      } catch (e) {
        reject(e);
        return;
      }
      if (request) {
        request.onsuccess = () => { result = request.result; };
        request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
      }
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    });
  } finally {
    db.close();
  }
}

const stripAudioExt = (name: string) =>
  name.replace(/\.(mp3|wav|m4a|aac|ogg)$/i, '').trim();

/**
 * 把用户音频存进本地库，返回完整元数据。文件先过 validateBgmFile；
 * Blob 无文件名时用 meta.name + meta.format 拼名校验（两者缺一会明确报错）。
 * 默认 category='warm'（与上传 UI 默认一致），format 归一为大写扩展名。
 */
export async function saveUserBgm(
  file: File | Blob,
  meta: Partial<UserBgmMeta> = {},
): Promise<UserBgmMeta> {
  const fileName = (file as File).name
    || (meta.name && meta.format ? `${stripAudioExt(meta.name)}.${meta.format}` : meta.name || '');
  const validation = validateBgmFile(fileName, file.size);
  if (!validation.ok) throw new Error(validation.reason);
  if (!getIndexedDB()) throw idbUnavailable();

  const full: UserBgmMeta = {
    id: meta.id?.trim() || `bgm-user-${uid()}${uid()}`,
    name: stripAudioExt(meta.name || fileName) || '未命名音乐 / Untitled',
    duration: isFinite(meta.duration ?? NaN) && (meta.duration as number) > 0 ? meta.duration as number : 0,
    format: validation.format as string,
    category: meta.category?.trim() || 'warm',
    keywords: meta.keywords ?? '',
    favorite: meta.favorite === true,
    createdAt: isFinite(meta.createdAt ?? NaN) && (meta.createdAt as number) > 0
      ? meta.createdAt as number : Date.now(),
  };
  const record: StoredTrack = { meta: full, blob: file };
  await withStore('readwrite', store => store.put(record, full.id));
  return { ...full };
}

/**
 * 列出本地库全部曲目（按加入时间升序），url 为 createObjectURL 生成，
 * 调用方负责在不再使用时 URL.revokeObjectURL。IndexedDB 不可用返回 []，
 * 内置曲目不受影响；其他数据库错误照常抛出。
 */
export async function listUserBgm(): Promise<{ meta: UserBgmMeta; url: string }[]> {
  if (!getIndexedDB()) return [];
  const records = await withStore<StoredTrack[]>('readonly', store => store.getAll());
  return (records ?? [])
    .filter((r): r is StoredTrack => !!r && !!r.meta && typeof r.meta.id === 'string' && !!r.blob)
    .sort((a, b) => (a.meta.createdAt || 0) - (b.meta.createdAt || 0))
    .map(r => ({
      meta: { ...r.meta },
      url: typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(r.blob) : '',
    }));
}

/** 删除一条（不存在也视为成功，幂等）。IndexedDB 不可用抛错。 */
export async function deleteUserBgm(id: string): Promise<void> {
  if (!getIndexedDB()) throw idbUnavailable();
  await withStore('readwrite', store => store.delete(id));
}

/**
 * 更新元数据（收藏/分类/关键词等），id 不可改，返回更新后的 meta。
 * 记录不存在或 IndexedDB 不可用时抛中英双语明确错误。
 */
export async function updateUserBgm(
  id: string,
  patch: Partial<UserBgmMeta>,
): Promise<UserBgmMeta> {
  if (!getIndexedDB()) throw idbUnavailable();
  const existing = await withStore<StoredTrack | undefined>('readonly', store => store.get(id));
  if (!existing || !existing.meta) {
    throw new Error(`本地音乐库中未找到该曲目 / Track not found in local BGM library: ${id}`);
  }
  const meta: UserBgmMeta = { ...existing.meta, ...patch, id: existing.meta.id };
  await withStore('readwrite', store => store.put({ meta, blob: existing.blob }, id));
  return { ...meta };
}

/* ---------------- BGM 铺底纯函数 ---------------- */
export interface BgmPlacementOptions {
  volume?: number;   // 0..1，默认 0.16（与 VIRAL_RECIPE.bgmVolume 一致）
  fadeIn?: number;   // 秒，默认 1
  fadeOut?: number;  // 秒，默认 2
  duck?: boolean;    // 人声避让，默认 true
}

const clamp01 = (v: number, fallback: number) =>
  isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;
const nonNeg = (v: number | undefined, fallback: number) =>
  v !== undefined && isFinite(v) ? Math.max(0, v) : fallback;

/** 生成一条从 0 秒开始、循环铺满全片的 BGM placement。 */
export function makeBgmPlacement(
  soundId: string,
  name: string,
  opts: BgmPlacementOptions = {},
): SoundPlacement {
  return {
    id: uid(),
    soundId,
    name,
    start: 0,
    volume: clamp01(opts.volume ?? NaN, 0.16),
    fadeIn: nonNeg(opts.fadeIn, 1),
    fadeOut: nonNeg(opts.fadeOut, 2),
    loop: true,
    duck: opts.duck !== false,
  };
}

/**
 * 淡入淡出包络 0..1：t 为时间轴秒，淡入从 pl.start 起算，
 * 淡出在 totalSec 之前 fadeOut 秒开始、到片尾归零。
 * t 在 [start, totalSec) 之外为 0；淡入淡出重叠时取较小者。
 */
export function placementEnvelope(pl: SoundPlacement, t: number, totalSec: number): number {
  if (!isFinite(t) || !isFinite(totalSec) || totalSec <= 0) return 0;
  const start = nonNeg(pl.start, 0);
  if (t < start || t >= totalSec) return 0;
  const fadeIn = nonNeg(pl.fadeIn, 0);
  const fadeOut = nonNeg(pl.fadeOut, 0);
  const inGain = fadeIn > 0 ? (t - start) / fadeIn : 1;
  const outGain = fadeOut > 0 ? (totalSec - t) / fadeOut : 1;
  return Math.min(1, Math.max(0, Math.min(inGain, outGain)));
}

export interface LoopSegment {
  start: number;  // 时间轴秒
  end: number;    // 时间轴秒（不含）
  offset: number; // 曲目内起始偏移秒（每轮循环从头播，为 0）
}

const round6 = (v: number) => Math.round(v * 1e6) / 1e6;

/**
 * 把曲目从 pl.start 铺到片尾的分段：loop=true 时一轮轮重复、最后一轮截断；
 * loop 非 true 时只播一轮（截断到片尾）。trackDur/totalSec 无效返回 []。
 */
export function loopSegments(
  pl: SoundPlacement,
  trackDur: number,
  totalSec: number,
): LoopSegment[] {
  if (!isFinite(trackDur) || !isFinite(totalSec) || trackDur <= 0 || totalSec <= 0) return [];
  const start = nonNeg(pl.start, 0);
  if (start >= totalSec) return [];
  const segments: LoopSegment[] = [];
  let cursor = start;
  while (cursor < totalSec - 1e-9) {
    const end = Math.min(totalSec, cursor + trackDur);
    segments.push({ start: round6(cursor), end: round6(end), offset: 0 });
    if (pl.loop !== true) break;
    cursor = end;
  }
  return segments;
}

/**
 * t 时刻 BGM 实际增益 = volume × 包络 × 人声避让。
 * 避让仅在 pl.duck 且 voiceActive 时生效，系数复用 audioFx.duckGain
 * （amount 0..1 → 增益 1..0.25），与预览/导出现有行为一致。
 */
export function bgmGainAt(
  pl: SoundPlacement,
  t: number,
  totalSec: number,
  duckAmount: number,
  voiceActive: boolean,
): number {
  const duck = pl.duck && voiceActive ? duckGain(clamp01(duckAmount, 0)) : 1;
  return clamp01(pl.volume, 0) * placementEnvelope(pl, t, totalSec) * duck;
}
