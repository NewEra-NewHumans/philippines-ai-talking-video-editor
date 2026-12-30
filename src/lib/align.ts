import type { Cue, WordTiming } from './types';
import { tFor, type UiLang } from './i18n';

/**
 * v0.7.0 功能3「字幕对齐保障」核心模块（纯函数，无副作用）。
 *
 * 覆盖：词级对齐校验（auditCues）、防扎堆修复（fixCues）、
 * 能量法语音起始点检测（speechOnsets）、整体偏移估计与校正
 * （estimateOffset / applyOffset）、导出前体检报告（alignReport）。
 *
 * 符号约定（重要）：estimateOffset 返回的 offsetSec 是「应加到字幕时间上
 * 的校正量」，即 correctedStart = cue.start + offsetSec。
 * 例：字幕整体比说话晚 0.4s（cue.start = onset + 0.4）时，
 * offsetSec ≈ -0.4，把它传给 applyOffset 即可把字幕提前对齐。
 */

/** 相邻字幕间隔小于此值视为扎堆（crowded）。 */
export const ALIGN_MIN_GAP_SEC = 0.12;
/** 单条字幕时长上限，超过视为过长（too-long）。 */
export const ALIGN_MAX_DUR_SEC = 5;
/** 单条字幕时长下限，低于视为过短（too-short）。 */
export const ALIGN_MIN_DUR_SEC = 0.4;

const EPS = 1e-9;
const WORD_EPS = 1e-6;

export interface AlignIssue {
  cueId: string;
  kind: 'overlap' | 'crowded' | 'too-long' | 'too-short' | 'empty' | 'word-outside' | 'unsorted';
  detail: string;
}

export interface AuditResult {
  count: number;
  overlaps: number;
  crowded: number;
  tooLong: number;
  tooShort: number;
  issues: AlignIssue[];
  /** 0-100，100 为无任何问题。按问题权重相对字幕条数扣分。 */
  score: number;
}

/** App.tsx 集成用的别名，与 AuditResult 相同。 */
export type AlignAudit = AuditResult;

export interface FixCuesOptions {
  /** 相邻字幕最小间隔（秒），默认 0.12（与 audit 的 crowded 阈值一致）。 */
  minGap?: number;
  /** 单条最短时长（秒），默认 0.4。 */
  minDur?: number;
  /** 单条最长时长（秒），默认 5，超过按 words / 文本切分。 */
  maxDur?: number;
  /** 视频总时长（秒）；给出时丢弃起点已超出总时长的字幕并截断 end。 */
  totalSec?: number;
}

export interface SpeechOnsetOptions {
  /** 能量阈值（dBFS，RMS），默认 -40。高于此值视为有声。 */
  thresholdDb?: number;
  /** onset 前需连续低于阈值的最短时长（秒），默认 0.25。 */
  minGapSec?: number;
}

export interface OffsetEstimate {
  /** 应加到字幕时间上的校正量（秒），见文件头符号约定。无匹配时为 0。 */
  offsetSec: number;
  /** 找到 |onset - cue.start| < 1.2s 的字幕条数。 */
  matched: number;
  /** matched / 字幕总数，0-1。 */
  confidence: number;
}

export interface AlignReport {
  audit: AuditResult;
  /** 未提供 onsets（或为空）时为 null。 */
  offset: OffsetEstimate | null;
  summary: {
    overlaps: number;
    crowded: number;
    /** 校正量（秒），无 onsets 时为 0。 */
    offsetSec: number;
    score: number;
  };
}

const fmtSec = (s: number) => `${s.toFixed(2)}s`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const finiteOr = (v: number | undefined, fallback: number) =>
  v !== undefined && Number.isFinite(v) ? v : fallback;

function cloneCue(cue: Cue): Cue {
  return {
    ...cue,
    words: cue.words ? cue.words.map((w) => ({ ...w })) : undefined,
  };
}

/** 把 words 时间 clamp 到 cue 区间内并按 start 排序；空词丢弃，全空返回 undefined。 */
function clampWords(cue: Cue): WordTiming[] | undefined {
  if (!cue.words) return undefined;
  const out = cue.words
    .filter((w) => w.word.trim().length > 0)
    .map((w) => {
      const start = clamp(finiteOr(w.start, cue.start), cue.start, cue.end);
      const end = clamp(finiteOr(w.end, start), start, cue.end);
      return { ...w, start, end };
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);
  return out.length > 0 ? out : undefined;
}

/**
 * 字幕体检：重叠 / 扎堆 / 过长 / 过短 / 空 / 词时间越界 / 未排序。
 *
 * - overlap：按时间排序后，下一条 start < 本条 end（同屏两条）。
 * - crowded：与下一条间隔在 [0, 0.12s)，或与非相邻字幕同屏（三条以上扎堆）。
 *   与 overlap 分开计数，单纯两条重叠只计 overlap 不重复计 crowded。
 * - too-long：时长 > 5s；若给了 totalSec 且 end 超出总时长，也计 too-long。
 * - too-short：时长 < 0.4s（含 end <= start）。
 * - word-outside：任一 word 时间落在 cue 区间外（每条最多报一条）。
 * - unsorted：输入顺序中 start 小于前一条 start。
 * score：100 起扣，权重 overlap/empty=1，其余=0.5，按条数比例折算后取整。
 */
export function auditCues(cues: Cue[], totalSec?: number, lang: UiLang = 'zh-CN'): AuditResult {
  const t = tFor(lang);
  const issues: AlignIssue[] = [];
  const hasTotal = totalSec !== undefined && Number.isFinite(totalSec) && totalSec > 0;

  cues.forEach((cue, i) => {
    if (i > 0 && cue.start < cues[i - 1].start - EPS) {
      issues.push({
        cueId: cue.id,
        kind: 'unsorted',
        detail: t('alignDetailUnsorted', { start: fmtSec(cue.start), prev: fmtSec(cues[i - 1].start) }),
      });
    }
    if (!cue.text || cue.text.trim().length === 0) {
      issues.push({ cueId: cue.id, kind: 'empty', detail: t('alignDetailEmpty') });
    }
    const dur = cue.end - cue.start;
    const beyondTotal = hasTotal && cue.end > (totalSec as number) + EPS;
    if (dur > ALIGN_MAX_DUR_SEC + EPS || beyondTotal) {
      const parts: string[] = [];
      if (dur > ALIGN_MAX_DUR_SEC + EPS) parts.push(t('alignDetailTooLong', { dur: fmtSec(dur), max: fmtSec(ALIGN_MAX_DUR_SEC) }));
      if (beyondTotal) parts.push(t('alignDetailBeyondTotal', { end: fmtSec(cue.end), total: fmtSec(totalSec as number) }));
      issues.push({ cueId: cue.id, kind: 'too-long', detail: parts.join('；') });
    }
    if (dur < ALIGN_MIN_DUR_SEC - EPS) {
      issues.push({
        cueId: cue.id,
        kind: 'too-short',
        detail: t('alignDetailTooShort', { dur: fmtSec(dur), min: fmtSec(ALIGN_MIN_DUR_SEC) }),
      });
    }
    if (cue.words && cue.words.length > 0) {
      const outside = cue.words.filter(
        (w) => w.start < cue.start - WORD_EPS || w.end > cue.end + WORD_EPS || w.end < w.start - WORD_EPS,
      );
      if (outside.length > 0) {
        issues.push({
          cueId: cue.id,
          kind: 'word-outside',
          detail: t('alignDetailWordOutside', { n: outside.length, start: fmtSec(cue.start), end: fmtSec(cue.end) }),
        });
      }
    }
  });

  // 重叠 / 扎堆按时间顺序判定，与输入顺序无关（顺序问题已单独报 unsorted）。
  const sorted = [...cues].sort((a, b) => a.start - b.start || a.end - b.end);
  const crowdedIds = new Set<string>();
  for (let i = 0; i + 1 < sorted.length; i++) {
    const cur = sorted[i];
    const next = sorted[i + 1];
    const gap = next.start - cur.end;
    if (gap < -EPS) {
      issues.push({
        cueId: cur.id,
        kind: 'overlap',
        detail: t('alignDetailOverlap', { id: next.id, sec: fmtSec(-gap) }),
      });
    } else if (gap < ALIGN_MIN_GAP_SEC - EPS) {
      crowdedIds.add(cur.id);
      issues.push({
        cueId: cur.id,
        kind: 'crowded',
        detail: t('alignDetailGap', { id: next.id, sec: fmtSec(gap), min: fmtSec(ALIGN_MIN_GAP_SEC) }),
      });
    }
  }
  // 三条以上同屏：与非相邻字幕仍重叠（相邻重叠已计 overlap，这里补 crowded）。
  for (let i = 0; i < sorted.length; i++) {
    if (crowdedIds.has(sorted[i].id)) continue;
    for (let j = i + 2; j < sorted.length; j++) {
      if (sorted[j].start >= sorted[i].end - EPS) break;
      crowdedIds.add(sorted[i].id);
      issues.push({
        cueId: sorted[i].id,
        kind: 'crowded',
        detail: t('alignDetailCrowded', { id: sorted[j].id }),
      });
      break;
    }
  }

  const countKind = (kind: AlignIssue['kind']) => issues.filter((x) => x.kind === kind).length;
  const weights: Record<AlignIssue['kind'], number> = {
    overlap: 1,
    empty: 1,
    crowded: 0.5,
    'too-long': 0.5,
    'too-short': 0.5,
    'word-outside': 0.5,
    unsorted: 0.5,
  };
  const penalty = issues.reduce((sum, x) => sum + weights[x.kind], 0);
  const score =
    cues.length === 0 ? 100 : clamp(Math.round(100 - (100 * penalty) / cues.length), 0, 100);

  return {
    count: cues.length,
    overlaps: countKind('overlap'),
    crowded: countKind('crowded'),
    tooLong: countKind('too-long'),
    tooShort: countKind('too-short'),
    issues,
    score,
  };
}

/** 过长字幕按 words 分组切分：每组词时间跨度 <= maxDur，文本优先用原文 token 切片保标点。 */
function splitByWords(cue: Cue, words: WordTiming[], minGap: number, minDur: number, maxDur: number): Cue[] {
  const sortedWords = [...words]
    .filter((w) => w.word.trim().length > 0)
    .sort((a, b) => a.start - b.start || a.end - b.end)
    .map((w) => {
      const start = clamp(finiteOr(w.start, cue.start), cue.start, cue.end);
      const end = clamp(finiteOr(w.end, start), start, cue.end);
      return { ...w, start, end };
    });

  const groups: WordTiming[][] = [];
  let group: WordTiming[] = [];
  for (const w of sortedWords) {
    if (group.length > 0 && w.end - group[0].start > maxDur + EPS) {
      groups.push(group);
      group = [];
    }
    group.push(w);
  }
  if (group.length > 0) groups.push(group);

  const tokens = cue.text.trim().split(/\s+/).filter(Boolean);
  const useTokens = tokens.length === sortedWords.length;
  let tokenIdx = 0;

  return groups.map((g, i) => {
    const firstStart = g[0].start;
    const lastEnd = g[g.length - 1].end;
    const nextFirstStart = i + 1 < groups.length ? groups[i + 1][0].start : undefined;

    let end: number;
    if (nextFirstStart !== undefined) {
      end = Math.min(lastEnd, nextFirstStart - minGap);
    } else {
      // 最后一片尽量保留原 end，但不超过 maxDur。
      end = clamp(cue.end, lastEnd, firstStart + maxDur);
    }
    let start = i === 0 ? Math.min(cue.start, firstStart) : firstStart;
    if (end - start > maxDur) start = firstStart;
    if (end - start > maxDur) end = start + maxDur;
    end = Math.max(end, Math.min(start + minDur, start + maxDur));

    const text = useTokens
      ? tokens.slice(tokenIdx, tokenIdx + g.length).join(' ')
      : g.map((w) => w.word).join(' ');
    tokenIdx += g.length;

    return {
      ...cue,
      id: i === 0 ? cue.id : `${cue.id}#${i + 1}`,
      start,
      end,
      text,
      words: g.map((w) => ({ ...w })),
    };
  });
}

/** 过长字幕无 words 时按文本均分切分（按字符数均衡分组，时间等距、片间留 minGap）。 */
function splitByText(cue: Cue, minGap: number, minDur: number, maxDur: number): Cue[] {
  const dur = cue.end - cue.start;
  const trimmed = cue.text.trim();
  const bySpace = trimmed.split(/\s+/).filter(Boolean);
  const tokens = bySpace.length > 1 ? bySpace : Array.from(trimmed);
  const joiner = bySpace.length > 1 ? ' ' : '';
  if (tokens.length <= 1) {
    // 单个字符/词无法再切：截断到 maxDur，保文本不丢。
    return [{ ...cue, end: cue.start + maxDur, words: undefined }];
  }

  const needed = Math.ceil((dur + minGap) / (maxDur + minGap));
  const n = Math.min(Math.max(2, needed), tokens.length);

  // 按字符数均衡把 token 分成 n 组，每组非空。
  const groups: string[][] = [];
  let idx = 0;
  let remainingChars = tokens.reduce((s, t) => s + t.length + 1, 0);
  for (let p = 0; p < n - 1; p++) {
    const target = remainingChars / (n - p);
    const group: string[] = [];
    let len = 0;
    while (idx < tokens.length - (n - p - 1) && (group.length === 0 || len < target)) {
      group.push(tokens[idx]);
      len += tokens[idx].length + 1;
      idx++;
    }
    remainingChars -= len;
    groups.push(group);
  }
  groups.push(tokens.slice(idx));

  const slot = (dur + minGap) / n;
  return groups.map((g, i) => {
    const start = cue.start + i * slot;
    let end = i + 1 < n ? start + slot - minGap : cue.end;
    end = Math.min(end, start + maxDur);
    end = Math.max(end, start + minDur);
    return {
      ...cue,
      id: i === 0 ? cue.id : `${cue.id}#${i + 1}`,
      start,
      end,
      text: g.join(joiner),
      words: undefined,
    };
  });
}

function splitLongCue(cue: Cue, minGap: number, minDur: number, maxDur: number): Cue[] {
  if (cue.end - cue.start <= maxDur + EPS) return [cue];
  const words = cue.words?.filter((w) => w.word.trim().length > 0);
  return words && words.length > 0
    ? splitByWords(cue, words, minGap, minDur, maxDur)
    : splitByText(cue, minGap, minDur, maxDur);
}

/**
 * 修复字幕对齐问题，纯函数（不修改输入，返回新数组/新对象）：
 * 排序、去空、过长切分、重叠截断前条 end、保证最小间隔、
 * 过短延长（优先不侵入下一条）、words 时间 clamp 到 cue 内。
 *
 * 间隔冲突的取舍：优先截断前条 end（保住下一条 start 与说话对齐）；
 * 若截断会让前条短于 minDur（如多条同起点扎堆），则把当前条整体后推，
 * 保证每条时长 >= minDur 且间隔 >= minGap，不丢文本。
 * 默认参数下修复结果 auditCues 应为零问题（totalSec 挤压到放不下时除外）。
 */
export function fixCues(cues: Cue[], opts: FixCuesOptions = {}): Cue[] {
  const minGap = Math.max(0, finiteOr(opts.minGap, ALIGN_MIN_GAP_SEC));
  const minDur = Math.max(0.01, finiteOr(opts.minDur, ALIGN_MIN_DUR_SEC));
  const maxDur = Math.max(minDur, finiteOr(opts.maxDur, ALIGN_MAX_DUR_SEC));
  const totalSec =
    opts.totalSec !== undefined && Number.isFinite(opts.totalSec) && opts.totalSec > 0
      ? opts.totalSec
      : undefined;

  // 1) 克隆、去空、时间消毒、排序。
  const cleaned = cues
    .filter((c) => c.text && c.text.trim().length > 0)
    .map((c) => {
      const cue = cloneCue(c);
      cue.text = cue.text.trim();
      cue.start = Math.max(0, finiteOr(cue.start, 0));
      cue.end = finiteOr(cue.end, cue.start + minDur);
      if (cue.end <= cue.start) cue.end = cue.start + minDur;
      return cue;
    })
    .sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id));

  // 2) 过长切分（按 words 分组，无 words 按文本均分），切分后重新排序。
  const split = cleaned
    .flatMap((cue) => splitLongCue(cue, minGap, minDur, maxDur))
    .sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id));

  // 3) 顺序放置：过短先延长 end；与前条冲突时截断前条或后推当前条。
  const placed: Cue[] = [];
  for (const cue of split) {
    if (cue.end - cue.start < minDur) cue.end = cue.start + minDur;
    const prev = placed[placed.length - 1];
    if (prev && cue.start < prev.end + minGap - EPS) {
      const truncatedPrevEnd = cue.start - minGap;
      if (truncatedPrevEnd - prev.start >= minDur - EPS) {
        prev.end = truncatedPrevEnd;
      } else {
        const delta = prev.end + minGap - cue.start;
        cue.start += delta;
        cue.end += delta;
        if (cue.words) {
          cue.words = cue.words.map((w) => ({ ...w, start: w.start + delta, end: w.end + delta }));
        }
      }
    }
    placed.push(cue);
  }

  // 4) 总时长约束：丢弃起点已超出的，截断 end；被截得过短时尽量前移 start。
  let result = placed;
  if (totalSec !== undefined) {
    result = [];
    for (const cue of placed) {
      if (cue.start >= totalSec - EPS) continue;
      if (cue.end > totalSec) cue.end = totalSec;
      if (cue.end - cue.start < minDur) {
        const prev = result[result.length - 1];
        const earliest = prev ? prev.end + minGap : 0;
        const shiftedStart = totalSec - minDur;
        if (shiftedStart >= earliest - EPS) cue.start = Math.max(earliest, shiftedStart);
      }
      result.push(cue);
    }
  }

  // 5) words clamp 到各自 cue 区间内。
  for (const cue of result) cue.words = clampWords(cue);
  return result;
}

/**
 * 能量法语音起始点检测：50ms 窗口 RMS，连续低于阈值 >= minGapSec 后
 * 转为高于阈值的窗口起点即为一个 onset（秒）。
 * 注意：文件开头即有声、前面没有足够静音时不报 onset（按上述定义），
 * 偏移估计用中位数，缺首个 onset 不影响整体判断。
 */
export function speechOnsets(
  samples: Float32Array,
  sampleRate: number,
  opts: SpeechOnsetOptions = {},
): number[] {
  if (!samples || samples.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) return [];
  const thresholdDb = finiteOr(opts.thresholdDb, -40);
  const minGapSec = Math.max(0, finiteOr(opts.minGapSec, 0.25));
  const threshold = Math.pow(10, thresholdDb / 20);
  const winSize = Math.max(1, Math.round(sampleRate * 0.05));

  const onsets: number[] = [];
  let lowRunSec = 0;
  let prevHigh = false;
  for (let offset = 0; offset < samples.length; offset += winSize) {
    const count = Math.min(winSize, samples.length - offset);
    let sumSq = 0;
    for (let i = offset; i < offset + count; i++) sumSq += samples[i] * samples[i];
    const rms = Math.sqrt(sumSq / count);
    const high = rms > threshold;
    if (high) {
      if (!prevHigh && lowRunSec >= minGapSec - EPS) onsets.push(offset / sampleRate);
      lowRunSec = 0;
    } else {
      lowRunSec += count / sampleRate;
    }
    prevHigh = high;
  }
  return onsets;
}

/**
 * 估计字幕整体偏移：每条 cue.start 找最近 onset，差值 onset - start
 * 在 |差| < 1.2s 内才计入，取中位数作为校正量 offsetSec
 * （应加到字幕时间上，见文件头符号约定；字幕晚 0.4s 时约为 -0.4）。
 * 无匹配时 offsetSec=0、confidence=0。
 */
export function estimateOffset(cues: Cue[], onsets: number[]): OffsetEstimate {
  const sortedOnsets = [...onsets].filter(Number.isFinite).sort((a, b) => a - b);
  if (cues.length === 0 || sortedOnsets.length === 0) {
    return { offsetSec: 0, matched: 0, confidence: 0 };
  }
  const diffs: number[] = [];
  for (const cue of cues) {
    if (!Number.isFinite(cue.start)) continue;
    // 二分找最近 onset。
    let lo = 0;
    let hi = sortedOnsets.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sortedOnsets[mid] < cue.start) lo = mid + 1;
      else hi = mid;
    }
    let best: number | undefined;
    for (const idx of [lo - 1, lo]) {
      if (idx < 0 || idx >= sortedOnsets.length) continue;
      const diff = sortedOnsets[idx] - cue.start;
      if (best === undefined || Math.abs(diff) < Math.abs(best)) best = diff;
    }
    if (best !== undefined && Math.abs(best) < 1.2) diffs.push(best);
  }
  if (diffs.length === 0) return { offsetSec: 0, matched: 0, confidence: 0 };
  diffs.sort((a, b) => a - b);
  const mid = diffs.length >> 1;
  const offsetSec = diffs.length % 2 === 1 ? diffs[mid] : (diffs[mid - 1] + diffs[mid]) / 2;
  return { offsetSec, matched: diffs.length, confidence: diffs.length / cues.length };
}

/**
 * 把校正量 offsetSec 加到所有字幕（及 words）时间上，纯函数。
 * 结果 clamp >= 0；贴近 0 被截断的字幕时长可能缩短，可再过一遍 fixCues。
 */
export function applyOffset(cues: Cue[], offsetSec: number): Cue[] {
  const offset = finiteOr(offsetSec, 0);
  return cues.map((cue) => {
    const start = Math.max(0, cue.start + offset);
    const end = Math.max(start, cue.end + offset);
    const words = cue.words
      ? cue.words.map((w) => {
          const wStart = Math.max(0, w.start + offset);
          return { ...w, start: wStart, end: Math.max(wStart, w.end + offset) };
        })
      : undefined;
    return { ...cue, start, end, words };
  });
}

/**
 * 导出前体检报告：audit + （有 onsets 时的）偏移估计 + UI 摘要。
 * summary.score 为 audit 分数；偏移单独以 offsetSec 呈现，
 * UI 可在 |offsetSec| 明显（如 > 0.15s）且 confidence 足够时提示一键校正。
 */
export function alignReport(cues: Cue[], onsets?: number[], totalSec?: number): AlignReport {
  const audit = auditCues(cues, totalSec);
  const offset = onsets && onsets.length > 0 ? estimateOffset(cues, onsets) : null;
  return {
    audit,
    offset,
    summary: {
      overlaps: audit.overlaps,
      crowded: audit.crowded,
      offsetSec: offset ? offset.offsetSec : 0,
      score: audit.score,
    },
  };
}
