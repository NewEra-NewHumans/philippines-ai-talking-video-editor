import { describe, expect, it } from 'vitest';
import {
  alignReport, applyOffset, auditCues, estimateOffset, fixCues, speechOnsets,
} from '../src/lib/align';
import type { Cue } from '../src/lib/types';

const cue = (id: string, start: number, end: number, text: string, words?: Cue['words']): Cue =>
  ({ id, start, end, text, words });

/** 合成音频：静音底 + 指定区间填 0.5 幅值方波（RMS 0.5，远高于 -40dB 阈值）。 */
function synthAudio(sampleRate: number, totalSec: number, bursts: Array<[number, number]>): Float32Array {
  const samples = new Float32Array(Math.round(sampleRate * totalSec));
  for (const [from, to] of bursts) {
    for (let i = Math.round(from * sampleRate); i < Math.round(to * sampleRate); i++) {
      samples[i] = i % 2 === 0 ? 0.5 : -0.5;
    }
  }
  return samples;
}

describe('auditCues 体检', () => {
  it('完美字幕 score=100 无问题', () => {
    const audit = auditCues([cue('a', 0, 2, 'hello'), cue('b', 2.5, 4.5, 'world')]);
    expect(audit).toMatchObject({ count: 2, overlaps: 0, crowded: 0, tooLong: 0, tooShort: 0, score: 100 });
    expect(audit.issues).toHaveLength(0);
  });

  it('检出重叠/扎堆/过长/过短/空/词越界/未排序', () => {
    const audit = auditCues([
      cue('a', 0, 2, 'first'),
      cue('b', 1.5, 3, 'overlap with a'),
      cue('c', 3.05, 3.3, 'crowded and short'),
      cue('d', 4, 10, 'too long cue here'),
      cue('e', 11, 12, '   '),
      cue('f', 13, 14, 'word outside', [{ word: 'word', start: 12.5, end: 14.5 }]),
      cue('g', 12.5, 13.2, 'unsorted'),
    ]);
    const kinds = audit.issues.map((i) => i.kind);
    expect(audit.overlaps).toBeGreaterThanOrEqual(1);
    expect(audit.crowded).toBeGreaterThanOrEqual(1);
    expect(audit.tooLong).toBe(1);
    expect(audit.tooShort).toBe(1);
    expect(kinds).toContain('empty');
    expect(kinds).toContain('word-outside');
    expect(kinds).toContain('unsorted');
    expect(audit.score).toBeLessThan(100);
    expect(audit.score).toBeGreaterThanOrEqual(0);
  });

  it('end 超出 totalSec 计 too-long', () => {
    const audit = auditCues([cue('a', 8, 10.5, 'beyond')], 10);
    expect(audit.tooLong).toBe(1);
  });
});

describe('fixCues 修复', () => {
  it('重叠/扎堆修复后 audit 归零，且不修改输入', () => {
    const input = [
      cue('a', 0, 2, 'first line'),
      cue('b', 1.5, 3.5, 'second line'),
      cue('c', 3.55, 5, 'third line'),
    ];
    const snapshot = JSON.parse(JSON.stringify(input));
    const before = auditCues(input);
    expect(before.overlaps).toBe(1);
    expect(before.crowded).toBe(1);

    const fixed = fixCues(input);
    const after = auditCues(fixed);
    expect(after.overlaps).toBe(0);
    expect(after.crowded).toBe(0);
    expect(after.issues).toHaveLength(0);
    expect(after.score).toBe(100);
    // 截断前条 end、保住后条 start 与说话对齐
    expect(fixed[1].start).toBe(1.5);
    expect(fixed[0].end).toBeCloseTo(1.38, 6);
    expect(input).toEqual(snapshot);
  });

  it('多条同起点扎堆时后推展开，不丢文本，audit 归零', () => {
    const fixed = fixCues([
      cue('a', 1, 2, 'aaa'),
      cue('b', 1, 2, 'bbb'),
      cue('c', 1, 2, 'ccc'),
    ]);
    expect(fixed.map((c) => c.text)).toEqual(['aaa', 'bbb', 'ccc']);
    expect(auditCues(fixed).issues).toHaveLength(0);
    for (let i = 1; i < fixed.length; i++) {
      expect(fixed[i].start - fixed[i - 1].end).toBeGreaterThanOrEqual(0.12 - 1e-9);
    }
  });

  it('排序 + 去空 + 过短延长不侵入下一条', () => {
    const fixed = fixCues([
      cue('b', 3, 3.2, 'short'),
      cue('empty', 1, 2, '  '),
      cue('a', 0, 2, 'first'),
      cue('c', 5, 7, 'last'),
    ]);
    expect(fixed.map((c) => c.id)).toEqual(['a', 'b', 'c']);
    expect(fixed[1].end - fixed[1].start).toBeGreaterThanOrEqual(0.4 - 1e-9);
    expect(fixed[1].end).toBeLessThanOrEqual(fixed[2].start - 0.12 + 1e-9);
    expect(auditCues(fixed).issues).toHaveLength(0);
  });

  it('长字幕按 words 切分：每片 <=5s、文本与词不丢、audit 归零', () => {
    const words = Array.from({ length: 24 }, (_, i) => ({
      word: `w${i}`, start: i * 0.5, end: i * 0.5 + 0.45,
    }));
    const long = cue('long', 0, 12, words.map((w) => w.word).join(' '), words);
    expect(auditCues([long]).tooLong).toBe(1);

    const fixed = fixCues([long]);
    expect(fixed.length).toBeGreaterThanOrEqual(3);
    for (const piece of fixed) {
      expect(piece.end - piece.start).toBeLessThanOrEqual(5 + 1e-9);
      expect(piece.end - piece.start).toBeGreaterThanOrEqual(0.4 - 1e-9);
      for (const w of piece.words ?? []) {
        expect(w.start).toBeGreaterThanOrEqual(piece.start - 1e-9);
        expect(w.end).toBeLessThanOrEqual(piece.end + 1e-9);
      }
    }
    expect(fixed.map((c) => c.text).join(' ')).toBe(long.text);
    expect(fixed.flatMap((c) => c.words ?? [])).toHaveLength(24);
    expect(fixed[0].id).toBe('long');
    expect(auditCues(fixed).issues).toHaveLength(0);
  });

  it('长字幕无 words 按文本均分切分，token 不丢', () => {
    const text = 'ang panalangin ay susi sa pusong payapa at buhay na may pag asa araw araw';
    const fixed = fixCues([cue('long', 0, 12, text)]);
    expect(fixed.length).toBeGreaterThanOrEqual(3);
    for (const piece of fixed) expect(piece.end - piece.start).toBeLessThanOrEqual(5 + 1e-9);
    expect(fixed.map((c) => c.text).join(' ')).toBe(text);
    expect(auditCues(fixed).issues).toHaveLength(0);
  });

  it('words 时间 clamp 到 cue 内', () => {
    const input = [cue('a', 1, 2, 'hello world', [
      { word: 'hello', start: 0.5, end: 1.4 },
      { word: 'world', start: 1.6, end: 2.8 },
    ])];
    expect(auditCues(input).issues.map((i) => i.kind)).toContain('word-outside');
    const fixed = fixCues(input);
    expect(fixed[0].words).toEqual([
      { word: 'hello', start: 1, end: 1.4 },
      { word: 'world', start: 1.6, end: 2 },
    ]);
    expect(auditCues(fixed).issues).toHaveLength(0);
    // 输入未被改动
    expect(input[0].words?.[0].start).toBe(0.5);
  });

  it('totalSec 截断 end 并丢弃起点超出的字幕', () => {
    const fixed = fixCues([
      cue('a', 8, 9.5, 'inside'),
      cue('b', 9.8, 11, 'partially beyond'),
      cue('c', 12, 13, 'fully beyond'),
    ], { totalSec: 10 });
    expect(fixed.map((c) => c.id)).toEqual(['a', 'b']);
    expect(fixed[1].end).toBeLessThanOrEqual(10);
    expect(auditCues(fixed, 10).tooLong).toBe(0);
  });
});

describe('speechOnsets + 偏移估计校正', () => {
  const sampleRate = 16000;
  const bursts: Array<[number, number]> = [[1, 1.8], [3, 3.8], [5, 5.8]];

  it('合成音频检出语音起始点', () => {
    const onsets = speechOnsets(synthAudio(sampleRate, 8, bursts), sampleRate);
    expect(onsets).toHaveLength(3);
    expect(onsets[0]).toBeCloseTo(1, 1);
    expect(onsets[1]).toBeCloseTo(3, 1);
    expect(onsets[2]).toBeCloseTo(5, 1);
  });

  it('静音无 onset；间隔短于 minGap 的连读只报一个 onset', () => {
    expect(speechOnsets(new Float32Array(sampleRate * 2), sampleRate)).toEqual([]);
    const merged = speechOnsets(
      synthAudio(sampleRate, 4, [[1, 1.8], [1.9, 2.7]]), sampleRate, { minGapSec: 0.25 },
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]).toBeCloseTo(1, 1);
  });

  it('字幕整体晚 0.4s 应估出约 -0.4 校正量（offsetSec 加到字幕上）', () => {
    const onsets = speechOnsets(synthAudio(sampleRate, 8, bursts), sampleRate);
    const lateCues = bursts.map(([from], i) =>
      cue(`c${i}`, from + 0.4, from + 1.4, `line ${i}`, [
        { word: 'line', start: from + 0.4, end: from + 0.9 },
      ]));
    const est = estimateOffset(lateCues, onsets);
    expect(est.matched).toBe(3);
    expect(est.confidence).toBe(1);
    expect(est.offsetSec).toBeCloseTo(-0.4, 1);

    const corrected = applyOffset(lateCues, est.offsetSec);
    corrected.forEach((c, i) => {
      expect(c.start).toBeCloseTo(bursts[i][0], 1);
      expect(c.words?.[0].start).toBeCloseTo(bursts[i][0], 1);
    });
    // 纯函数：原字幕不变
    expect(lateCues[0].start).toBeCloseTo(1.4, 6);
  });

  it('无匹配 onset 时 offset=0 confidence=0；中位数抗离群', () => {
    const far = [cue('a', 20, 21, 'far away')];
    expect(estimateOffset(far, [1, 3, 5])).toEqual({ offsetSec: 0, matched: 0, confidence: 0 });
    expect(estimateOffset([], [1])).toEqual({ offsetSec: 0, matched: 0, confidence: 0 });

    const cues = [
      cue('a', 1.4, 2.4, 'a'), cue('b', 3.4, 4.4, 'b'),
      cue('c', 5.4, 6.4, 'c'), cue('d', 6.1, 7.1, 'outlier near 5.8 onset'),
    ];
    const est = estimateOffset(cues, [1, 3, 5]);
    expect(est.offsetSec).toBeCloseTo(-0.4, 6);
    expect(est.confidence).toBe(1);
  });

  it('applyOffset 平移 words 且 clamp >= 0', () => {
    const out = applyOffset([
      cue('a', 0.1, 0.9, 'early', [{ word: 'early', start: 0.1, end: 0.9 }]),
    ], -0.4);
    expect(out[0].start).toBe(0);
    expect(out[0].end).toBeCloseTo(0.5, 6);
    expect(out[0].words?.[0].start).toBe(0);
    expect(out[0].words?.[0].end).toBeCloseTo(0.5, 6);
  });
});

describe('alignReport 导出前体检', () => {
  it('汇总 overlaps/crowded/offsetSec/score；无 onsets 时 offset 为 null', () => {
    const cues = [cue('a', 1.4, 3.6, 'first'), cue('b', 3.4, 5.4, 'second')];
    const report = alignReport(cues, [1, 3, 5]);
    expect(report.summary.overlaps).toBe(1);
    expect(report.summary.offsetSec).toBeCloseTo(-0.4, 6);
    expect(report.summary.score).toBe(report.audit.score);
    expect(report.offset?.confidence).toBe(1);

    const noAudio = alignReport(cues);
    expect(noAudio.offset).toBeNull();
    expect(noAudio.summary.offsetSec).toBe(0);
    expect(alignReport(cues, []).offset).toBeNull();
  });
});
