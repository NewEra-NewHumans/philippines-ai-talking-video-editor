import { describe, expect, it } from 'vitest';
import { detectSilence } from '../src/lib/silence';
import { analyzeQikou, defaultQikou, sensitivityToThresholdDb } from '../src/lib/qikou';
import { analyzeSpeech, recommendQikou } from '../src/lib/adaptive';
import { cuesToSrt, parseSrt } from '../src/lib/srt';
import { TITLE_LIBRARY, TITLE_STYLES, searchTitles, fillTitleTopic } from '../src/lib/titles';
import { BGM_TRACKS, bgmEnvelope, renderBgmSamples, validateBgmFile } from '../src/lib/bgm';
import {
  buildKeptSegments, cueAtTime, downsampleMono, enabledSegments,
  nextKeptStart, sourceToExportTime, totalDuration, wordsFromCues,
} from '../src/lib/cuts';
import { exportCanvasSize, pickExportFormat } from '../src/lib/exportFormat';
import { parseProject } from '../src/lib/storage';

/** 合成语音样本：响段（0.5 振幅正弦）与静音段交替。 */
function synth(parts: [number, boolean][], sampleRate = 16000): Float32Array {
  const total = parts.reduce((a, [s]) => a + s, 0);
  const out = new Float32Array(Math.floor(total * sampleRate));
  let offset = 0;
  for (const [sec, loud] of parts) {
    const n = Math.floor(sec * sampleRate);
    if (loud) {
      for (let i = 0; i < n; i++) out[offset + i] = 0.5 * Math.sin((2 * Math.PI * 200 * i) / sampleRate);
    }
    offset += n;
  }
  return out;
}

describe('气口检测（移植自桌面 silence/qikou）', () => {
  it('detectSilence 找出长静音并保留语音段', () => {
    const samples = synth([[1, true], [1.5, false], [1, true]]);
    const { silence, kept } = detectSilence(samples, 16000, {
      thresholdDb: -38, minSilence: 0.55, prePadding: 0.15, postPadding: 0.15,
    });
    expect(silence.length).toBe(1);
    expect(silence[0].start).toBeGreaterThan(1.0);
    expect(silence[0].end).toBeLessThan(2.5);
    expect(kept.length).toBe(2);
  });

  it('analyzeQikou 剪后时长变短且不误剪全片', () => {
    const samples = synth([[2, true], [2, false], [2, true]]);
    const a = analyzeQikou(samples, 16000, defaultQikou());
    expect(a.durationSec).toBeCloseTo(6, 0);
    expect(a.keptSec).toBeLessThan(5);
    expect(a.keptSec).toBeGreaterThan(3.5);
    expect(a.overcut).toBe(false);
  });

  it('灵敏度阈值有上限保护（不把正常语音当静音）', () => {
    expect(sensitivityToThresholdDb(-30, 100)).toBeLessThanOrEqual(-32);
    expect(sensitivityToThresholdDb(-90, 0)).toBeGreaterThanOrEqual(-62);
  });

  it('自适应：快语速推荐更短最小停顿', () => {
    const fast = Array.from({ length: 60 }, (_, i) => ({
      word: 'salita', start: i * 0.25, end: i * 0.25 + 0.22,
    }));
    const rec = recommendQikou(analyzeSpeech(fast));
    expect(rec.minPauseSec).toBeLessThan(0.8);
    expect(rec.reasons).toContain('fast-pace');
  });
});

describe('剪切清单（cuts）', () => {
  it('buildKeptSegments 由静音段生成保留段', () => {
    const kept = buildKeptSegments([{ start: 2, end: 3.5 }, { start: 6, end: 7 }], 10);
    expect(kept).toEqual([
      { start: 0, end: 2, enabled: true },
      { start: 3.5, end: 6, enabled: true },
      { start: 7, end: 10, enabled: true },
    ]);
    expect(totalDuration(enabledSegments(kept))).toBeCloseTo(7.5);
  });

  it('逐段开关后时长与时间映射正确', () => {
    const segs = buildKeptSegments([{ start: 2, end: 3 }], 5);
    segs[0].enabled = false;
    const kept = enabledSegments(segs);
    expect(totalDuration(kept)).toBe(2);
    expect(sourceToExportTime(4, kept)).toBe(1);
    expect(sourceToExportTime(1, kept)).toBeNull(); // 被关掉的段
    expect(sourceToExportTime(2.5, kept)).toBeNull(); // 静音段
  });

  it('预览跳剪 nextKeptStart', () => {
    const kept = [{ start: 0, end: 2 }, { start: 3.5, end: 6 }];
    expect(nextKeptStart(1, kept)).toBeNull();
    expect(nextKeptStart(2.5, kept)).toBe(3.5);
    expect(nextKeptStart(7, kept)).toBeNull();
  });

  it('downsampleMono 48k→16k 长度约 1/3', () => {
    const out = downsampleMono(new Float32Array(48000).fill(0.5), 48000, 16000);
    expect(out.length).toBe(16000);
    expect(out[0]).toBeCloseTo(0.5);
  });

  it('cueAtTime 与 wordsFromCues 估算', () => {
    const cues = [{ id: '1', start: 1, end: 3, text: 'mahal ka ni Jesus' }];
    expect(cueAtTime(cues, 2)?.text).toContain('Jesus');
    expect(cueAtTime(cues, 5)).toBeNull();
    const words = wordsFromCues(cues);
    expect(words.length).toBe(4);
    expect(words[0].start).toBe(1);
    expect(words[3].end).toBeCloseTo(3);
  });
});

describe('SRT 导入/导出', () => {
  it('往返一致且毫秒进位正确', () => {
    const cues = [
      { id: 'a', start: 0.5, end: 2.25, text: 'Kumusta ka?' },
      { id: 'b', start: 61.9999, end: 64, text: 'Mahal ka ng Diyos' },
    ];
    const srt = cuesToSrt(cues);
    expect(srt).toContain('00:01:02,000'); // 61.9999 进位，不出现 ,1000
    expect(srt).not.toContain(',1000');
    const back = parseSrt(srt);
    expect(back.length).toBe(2);
    expect(back[0].start).toBeCloseTo(0.5);
    expect(back[1].text).toBe('Mahal ka ng Diyos');
  });

  it('解析容忍 CRLF 与毫秒位数不足', () => {
    const back = parseSrt('1\r\n00:00:01,5 --> 00:00:03,25\r\nHello\r\n');
    expect(back[0].start).toBeCloseTo(1.5);
    expect(back[0].end).toBeCloseTo(3.25);
  });
});

describe('标题库（移植自桌面 titles）', () => {
  it('328 条文案 + 16 种花字样式', () => {
    expect(TITLE_LIBRARY.length).toBe(328);
    expect(TITLE_STYLES.length).toBe(16);
    const decorations = new Set(TITLE_STYLES.map(s => s.decoration));
    expect(decorations.has('banner')).toBe(true);
    expect(decorations.has('plain')).toBe(true); // 描边简约
  });

  it('搜索与分类过滤、{topic} 填充', () => {
    const hits = searchTitles('panalangin');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every(h => /panalangin|祷告|prayer/i.test(`${h.text} ${h.category} ${h.type}`))).toBe(true);
    const prayer = searchTitles('', '祷告');
    expect(prayer.length).toBe(41);
    expect(fillTitleTopic('Ipanalangin ang {topic}!', 'iyong pamilya'))
      .toBe('Ipanalangin ang iyong pamilya!');
  });
});

describe('BGM（移植自桌面 viral/bgm）', () => {
  it('14 首合成曲目，样本非静音且有界', () => {
    expect(BGM_TRACKS.length).toBe(14);
    const samples = renderBgmSamples(BGM_TRACKS[0], 4, 22050, false);
    expect(samples.length).toBe(4 * 22050);
    const peak = Math.max(...samples.map(v => Math.abs(v)));
    expect(peak).toBeGreaterThan(0.05);
    expect(peak).toBeLessThanOrEqual(0.9);
  });

  it('包络淡入淡出与文件校验', () => {
    expect(bgmEnvelope(0, 60)).toBe(0);
    expect(bgmEnvelope(30, 60)).toBe(1);
    expect(bgmEnvelope(59, 60)).toBeCloseTo(0.5);
    expect(validateBgmFile('song.mp3', 1024).ok).toBe(true);
    expect(validateBgmFile('song.exe', 1024).ok).toBe(false);
    expect(validateBgmFile('song.mp3', 60 * 1024 * 1024).ok).toBe(false);
  });
});

describe('导出格式选择', () => {
  it('优先 MP4，其次 WebM，都不支持返回 null', () => {
    expect(pickExportFormat(() => true)?.ext).toBe('mp4');
    expect(pickExportFormat(m => m.startsWith('video/webm'))?.ext).toBe('webm');
    expect(pickExportFormat(() => false)).toBeNull();
    expect(pickExportFormat(null)).toBeNull();
    expect(pickExportFormat(() => { throw new Error('x'); })).toBeNull();
  });

  it('画布尺寸封顶且偶数', () => {
    expect(exportCanvasSize(1080, 1920)).toEqual({ width: 720, height: 1280 });
    expect(exportCanvasSize(1920, 1080)).toEqual({ width: 1280, height: 720 });
    expect(exportCanvasSize(640, 480)).toEqual({ width: 640, height: 480 });
  });
});

describe('本地保存解析', () => {
  it('损坏数据回退默认，合法数据保留', () => {
    expect(parseProject(null).cues).toEqual([]);
    expect(parseProject('{坏了').titleText).toBe('');
    const ok = parseProject(JSON.stringify({
      cues: [{ id: 'x', start: 1, end: 2, text: 'hi' }, { bad: true }],
      titleText: '标题', bgmVolume: 9,
    }));
    expect(ok.cues.length).toBe(1);
    expect(ok.titleText).toBe('标题');
    expect(ok.bgmVolume).toBe(1); // 钳制
  });
});
