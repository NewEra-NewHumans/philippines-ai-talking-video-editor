import { describe, it, expect } from 'vitest';
import {
  defaultRecipe, coerceRecipe, recipeSilenceParams, applyNaming, exportSize,
  serializePresets, parsePresets, upsertPreset, newBatchItem, transitionItem,
  overallProgress, reportCsv, reportJson, keptDuration,
} from '../src/lib/batch';
import { STRINGS, translate } from '../src/lib/i18n';

describe('batch queue state machine', () => {
  it('walks waiting → analyzing → recognizing → exporting → done', () => {
    let i = newBatchItem('a.mp4', 60);
    expect(i.status).toBe('waiting');
    i = transitionItem(i, { type: 'startAnalyze' });
    i = transitionItem(i, { type: 'progress', pct: 15 });
    i = transitionItem(i, { type: 'startRecognize' });
    i = transitionItem(i, { type: 'startExport' });
    i = transitionItem(i, { type: 'progress', pct: 80 });
    expect(i.progress).toBe(80);
    i = transitionItem(i, { type: 'complete', outputName: 'a_剪辑版.webm', outputDuration: 45, savedSec: 15, subtitleCount: 12 });
    expect(i.status).toBe('done'); expect(i.progress).toBe(100); expect(i.savedSec).toBe(15);
  });
  it('ignores invalid transitions (late progress cannot resurrect cancelled)', () => {
    let i = newBatchItem('a.mp4');
    i = transitionItem(i, { type: 'complete', outputName: 'x', outputDuration: 1, savedSec: 0, subtitleCount: 0 });
    expect(i.status).toBe('waiting'); // complete from waiting is invalid
    i = transitionItem(i, { type: 'startAnalyze' });
    i = transitionItem(i, { type: 'cancel' });
    i = transitionItem(i, { type: 'progress', pct: 50 });
    expect(i.status).toBe('cancelled');
    i = transitionItem(i, { type: 'retry' });
    expect(i.status).toBe('waiting'); expect(i.progress).toBe(0);
  });
  it('fail keeps error, reset clears result, progress is monotonic', () => {
    let i = transitionItem(newBatchItem('b.mp4'), { type: 'startAnalyze' });
    i = transitionItem(i, { type: 'progress', pct: 40 });
    i = transitionItem(i, { type: 'progress', pct: 10 });
    expect(i.progress).toBe(40);
    i = transitionItem(i, { type: 'fail', error: 'boom' });
    expect(i.status).toBe('failed'); expect(i.error).toBe('boom');
    i = transitionItem(i, { type: 'reset' });
    expect(i.status).toBe('waiting'); expect(i.error).toBe('');
  });
  it('overall progress counts finished items as 100', () => {
    const done = { ...newBatchItem('a'), status: 'done' as const, progress: 100 };
    const half = { ...newBatchItem('b'), status: 'exporting' as const, progress: 50 };
    expect(overallProgress([done, half])).toBe(75);
    expect(overallProgress([])).toBe(0);
  });
});

describe('batch recipe + presets + naming', () => {
  it('defaults: standard silence, 9:16, {name}_剪辑版, zoom 100%', () => {
    const r = defaultRecipe();
    expect(r.silenceMode).toBe('standard');
    expect(r.namingPattern).toBe('{name}_剪辑版');
    expect(r.zoom).toBe(1);
    expect(recipeSilenceParams(r)?.minSilence).toBeCloseTo(0.55);
    expect(recipeSilenceParams({ ...r, silenceMode: 'none' })).toBeNull();
  });
  it('coerces untrusted recipe values', () => {
    const r = coerceRecipe({ aspect: 'bogus', zoom: 1.13, subColor: 'red', resolution: '4k', silence: { thresholdDb: 99 } });
    expect(r.aspect).toBe('9:16');
    expect(r.zoom).toBe(1.15); // snapped to nearest preset
    expect(r.subColor).toBe('#ffe600');
    expect(r.resolution).toBe('720p');
    expect(r.silence.thresholdDb).toBe(-20); // clamped
  });
  it('preset serialization round-trips and upsert replaces by name', () => {
    let presets = upsertPreset([], '竖屏标准', defaultRecipe({ zoom: 1.1 }));
    presets = upsertPreset(presets, '竖屏标准', defaultRecipe({ zoom: 1.2 }));
    expect(presets.length).toBe(1);
    const back = parsePresets(serializePresets(presets));
    expect(back[0].name).toBe('竖屏标准');
    expect(back[0].recipe.zoom).toBe(1.2);
    expect(parsePresets('not json')).toEqual([]);
    expect(parsePresets(null)).toEqual([]);
  });
  it('naming pattern replaces {name}, strips ext, sanitizes', () => {
    expect(applyNaming('{name}_剪辑版', 'talk01.mp4')).toBe('talk01_剪辑版.webm');
    expect(applyNaming('{name}_final', 'a/b:c.mov', 'srt')).toBe('a_b_c_final.srt');
    expect(applyNaming('', 'x.webm')).toBe('x_剪辑版.webm');
    expect(applyNaming('prefix', 'x.mp4')).toBe('prefix_x.webm');
  });
  it('export sizes per aspect/resolution', () => {
    expect(exportSize('9:16', '720p')).toEqual([720, 1280]);
    expect(exportSize('16:9', '1080p')).toEqual([1920, 1080]);
    expect(exportSize('1:1', '480p')).toEqual([480, 480]);
    expect(keptDuration([{ start: 0, end: 2 }, { start: 3, end: 5.5 }])).toBe(4.5);
  });
});

describe('batch report CSV/JSON', () => {
  const items = [
    { ...newBatchItem('a,"quoted".mp4', 60), status: 'done' as const, progress: 100, outputName: 'a_剪辑版.webm', outputDuration: 45.25, savedSec: 14.75, subtitleCount: 9 },
    { ...newBatchItem('b.mp4', 30), status: 'failed' as const, error: 'decode failed' },
  ];
  it('CSV escapes quotes/commas and includes results', () => {
    const csv = reportCsv(items);
    expect(csv).toContain('name,status,original_duration_sec');
    expect(csv).toContain('"a,""quoted"".mp4",done,60,45.25,14.75,9');
    expect(csv).toContain('b.mp4,failed,30');
    expect(csv).toContain('decode failed');
  });
  it('JSON report has counts and rows', () => {
    const j = JSON.parse(reportJson(items, '2026-12-14T00:00:00Z'));
    expect(j.total).toBe(2); expect(j.done).toBe(1); expect(j.failed).toBe(1);
    expect(j.items[0].subtitleCount).toBe(9);
    expect(j.items[1].outputDurationSec).toBeNull();
  });
});

describe('i18n dictionary completeness', () => {
  it('every key has non-empty zh and en', () => {
    for (const [key, v] of Object.entries(STRINGS)) {
      expect(v.zh.length, `${key}.zh`).toBeGreaterThan(0);
      expect(v.en.length, `${key}.en`).toBeGreaterThan(0);
    }
  });
  it('zh strings contain Chinese (except proper-noun-only labels)', () => {
    const properNounOnly = new Set(['langEn', 'langFil', 'appNameSub', 'deviceCpu', 'deviceCuda']) // langFil='Tagalog' (v0.7.6);
    for (const [key, v] of Object.entries(STRINGS)) {
      if (properNounOnly.has(key)) continue;
      expect(/[\u4e00-\u9fff]/.test(v.zh), `${key} zh should contain Chinese: ${v.zh}`).toBe(true);
    }
  });
  it('interpolates dynamic values in both languages', () => {
    expect(translate('zh-CN', 'foundSilences', { n: 3 })).toContain('3');
    expect(translate('en', 'foundSilences', { n: 3 })).toContain('3');
    expect(translate('zh-CN', 'batchQueueDone', { done: 2, failed: 1, cancelled: 0 })).toContain('完成 2');
    expect(translate('zh-CN', 'appName')).toBe('菲律宾AI真人口播剪辑');
  });
});
