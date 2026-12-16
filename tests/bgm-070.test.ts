import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BGM_MOODS, BGM_MAX_BYTES, validateBgmFile,
  saveUserBgm, listUserBgm, deleteUserBgm, updateUserBgm,
  makeBgmPlacement, placementEnvelope, loopSegments, bgmGainAt,
} from '../src/lib/bgm';
import type { SoundPlacement } from '../src/lib/types';

const pl = (patch: Partial<SoundPlacement> = {}): SoundPlacement => ({
  id: 'p1', soundId: 's1', name: 'pad', start: 0, volume: 0.16,
  fadeIn: 1, fadeOut: 2, loop: true, duck: true, ...patch,
});

describe('v0.7 BGM moods', () => {
  it('has the 8 required moods with zh/en labels, unique ids', () => {
    const byId = Object.fromEntries(BGM_MOODS.map(m => [m.id, m]));
    const required: Record<string, string> = {
      calm: '宁静', inspire: '励志', warm: '温暖', solemn: '庄重',
      joy: '喜乐', night: '夜晚', hope: '希望', prayer: '祷告',
    };
    for (const [id, zh] of Object.entries(required)) {
      expect(byId[id]?.labelZh).toBe(zh);
      expect(byId[id]?.labelEn.length).toBeGreaterThan(0);
    }
    expect(new Set(BGM_MOODS.map(m => m.id)).size).toBe(BGM_MOODS.length);
  });
});

describe('v0.7 validateBgmFile', () => {
  it('accepts mp3/wav/m4a/aac/ogg case-insensitively, format uppercased', () => {
    for (const name of ['a.mp3', 'b.WAV', 'c.M4a', 'd.aac', 'e.OGG', 'my.song.mp3']) {
      const v = validateBgmFile(name, 1024);
      expect(v.ok, name).toBe(true);
      expect(v.format).toBe(name.split('.').pop()!.toUpperCase());
      expect(v.reason).toBeUndefined();
    }
  });
  it('accepts exactly 50MB, rejects over the limit with a clear reason', () => {
    expect(BGM_MAX_BYTES).toBe(50 * 1024 * 1024);
    expect(validateBgmFile('a.mp3', BGM_MAX_BYTES).ok).toBe(true);
    const over = validateBgmFile('a.mp3', BGM_MAX_BYTES + 1);
    expect(over.ok).toBe(false);
    expect(over.reason).toContain('50MB');
  });
  it('rejects bad/missing extension, empty name, empty/invalid size', () => {
    for (const [name, size] of [
      ['a.flac', 1024], ['a.mp4', 1024], ['noext', 1024], ['.mp3', 1024], ['', 1024],
      ['a.mp3', 0], ['a.mp3', -1], ['a.mp3', NaN], ['a.mp3', Infinity],
    ] as [string, number][]) {
      const v = validateBgmFile(name, size);
      expect(v.ok, `${name}/${size}`).toBe(false);
      expect(v.reason?.length).toBeGreaterThan(0);
    }
  });
});

describe('v0.7 makeBgmPlacement', () => {
  it('defaults: start 0, loop, duck on, volume 0.16, fadeIn 1 / fadeOut 2', () => {
    const p = makeBgmPlacement('snd-1', '钢琴·宁静祷告');
    expect(p).toMatchObject({
      soundId: 'snd-1', name: '钢琴·宁静祷告', start: 0,
      volume: 0.16, fadeIn: 1, fadeOut: 2, loop: true, duck: true,
    });
    expect(p.id.length).toBeGreaterThan(0);
    expect(makeBgmPlacement('snd-1', 'x').id).not.toBe(p.id);
  });
  it('honours opts and clamps out-of-range values', () => {
    expect(makeBgmPlacement('s', 'n', { volume: 0.3, fadeIn: 0.5, fadeOut: 3, duck: false }))
      .toMatchObject({ volume: 0.3, fadeIn: 0.5, fadeOut: 3, duck: false, loop: true, start: 0 });
    expect(makeBgmPlacement('s', 'n', { volume: 2 }).volume).toBe(1);
    expect(makeBgmPlacement('s', 'n', { volume: -1 }).volume).toBe(0);
    expect(makeBgmPlacement('s', 'n', { volume: NaN }).volume).toBe(0.16);
    expect(makeBgmPlacement('s', 'n', { fadeIn: -2, fadeOut: Infinity }))
      .toMatchObject({ fadeIn: 0, fadeOut: 2 });
  });
});

describe('v0.7 placementEnvelope', () => {
  it('fades in from start, plateaus, fades out before totalSec', () => {
    const p = pl(); // fadeIn 1, fadeOut 2, total 10
    expect(placementEnvelope(p, 0, 10)).toBe(0);
    expect(placementEnvelope(p, 0.5, 10)).toBeCloseTo(0.5);
    expect(placementEnvelope(p, 1, 10)).toBe(1);
    expect(placementEnvelope(p, 5, 10)).toBe(1);
    expect(placementEnvelope(p, 8, 10)).toBe(1);      // fade-out starts at 8
    expect(placementEnvelope(p, 9, 10)).toBeCloseTo(0.5);
    expect(placementEnvelope(p, 9.9, 10)).toBeCloseTo(0.05);
    expect(placementEnvelope(p, 10, 10)).toBe(0);     // at/after end
    expect(placementEnvelope(p, 12, 10)).toBe(0);
    expect(placementEnvelope(p, -1, 10)).toBe(0);
  });
  it('respects non-zero start and zero fades', () => {
    const p = pl({ start: 5, fadeIn: 2, fadeOut: 0 });
    expect(placementEnvelope(p, 4.9, 20)).toBe(0);
    expect(placementEnvelope(p, 5, 20)).toBe(0);
    expect(placementEnvelope(p, 6, 20)).toBeCloseTo(0.5);
    expect(placementEnvelope(p, 19.99, 20)).toBe(1);  // no fade-out
    const hard = pl({ fadeIn: 0, fadeOut: 0 });
    expect(placementEnvelope(hard, 0, 10)).toBe(1);
    expect(placementEnvelope(hard, 9.99, 10)).toBe(1);
  });
  it('overlapping fades take the smaller side; invalid total gives 0', () => {
    const p = pl({ fadeIn: 8, fadeOut: 8 }); // total 10: peak below 1
    expect(placementEnvelope(p, 5, 10)).toBeCloseTo(0.625);
    expect(placementEnvelope(p, 2, 10)).toBeCloseTo(0.25);
    expect(placementEnvelope(pl(), 1, 0)).toBe(0);
    expect(placementEnvelope(pl(), 1, -5)).toBe(0);
    expect(placementEnvelope(pl(), NaN, 10)).toBe(0);
  });
});

describe('v0.7 loopSegments', () => {
  it('loops to fill the timeline, last segment truncated', () => {
    expect(loopSegments(pl(), 30, 100)).toEqual([
      { start: 0, end: 30, offset: 0 },
      { start: 30, end: 60, offset: 0 },
      { start: 60, end: 90, offset: 0 },
      { start: 90, end: 100, offset: 0 },
    ]);
    expect(loopSegments(pl(), 25, 100)).toHaveLength(4); // exact multiple, no tail
    expect(loopSegments(pl(), 200, 100)).toEqual([{ start: 0, end: 100, offset: 0 }]);
  });
  it('starts at pl.start and coverage sums to total - start', () => {
    const segs = loopSegments(pl({ start: 10 }), 10, 35);
    expect(segs).toEqual([
      { start: 10, end: 20, offset: 0 },
      { start: 20, end: 30, offset: 0 },
      { start: 30, end: 35, offset: 0 },
    ]);
    const covered = segs.reduce((a, s) => a + (s.end - s.start), 0);
    expect(covered).toBeCloseTo(25);
    // float track durations do not drift or leave a sliver segment
    const f = loopSegments(pl(), 0.3, 1);
    expect(f).toHaveLength(4);
    expect(f[f.length - 1].end).toBe(1);
  });
  it('non-loop plays once; invalid durations give []', () => {
    expect(loopSegments(pl({ loop: false }), 30, 100))
      .toEqual([{ start: 0, end: 30, offset: 0 }]);
    expect(loopSegments(pl({ loop: undefined }), 30, 100)).toHaveLength(1);
    expect(loopSegments(pl({ loop: false }), 200, 100))
      .toEqual([{ start: 0, end: 100, offset: 0 }]);
    for (const [track, total] of [[0, 100], [-1, 100], [30, 0], [30, -1], [NaN, 100], [30, NaN]])
      expect(loopSegments(pl(), track, total)).toEqual([]);
    expect(loopSegments(pl({ start: 100 }), 30, 100)).toEqual([]);
  });
});

describe('v0.7 bgmGainAt (volume × envelope × duck)', () => {
  it('no voice / duck off: plain volume × envelope', () => {
    const p = pl({ volume: 0.2 });
    expect(bgmGainAt(p, 5, 10, 0.65, false)).toBeCloseTo(0.2);
    expect(bgmGainAt(pl({ volume: 0.2, duck: false }), 5, 10, 0.65, true)).toBeCloseTo(0.2);
    expect(bgmGainAt(p, 0.5, 10, 0, false)).toBeCloseTo(0.1); // mid fade-in
    expect(bgmGainAt(p, 10, 10, 0.65, true)).toBe(0);         // after end
  });
  it('voice active + duck: duckGain factor (amount 0.65 → ×0.5125, 1 → ×0.25)', () => {
    const p = pl({ volume: 0.2 });
    expect(bgmGainAt(p, 5, 10, 0.65, true)).toBeCloseTo(0.2 * 0.5125);
    expect(bgmGainAt(p, 5, 10, 1, true)).toBeCloseTo(0.2 * 0.25);
    expect(bgmGainAt(p, 5, 10, 0, true)).toBeCloseTo(0.2);
    expect(bgmGainAt(p, 5, 10, 5, true)).toBeCloseTo(0.2 * 0.25); // amount clamped
    expect(bgmGainAt(p, 5, 10, NaN, true)).toBeCloseTo(0.2);      // NaN = no duck
    // envelope and duck compose
    expect(bgmGainAt(p, 9, 10, 1, true)).toBeCloseTo(0.2 * 0.5 * 0.25);
  });
});

describe('v0.7 IndexedDB unavailable (node)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('list returns [], save/delete/update throw a clear bilingual error', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(listUserBgm()).resolves.toEqual([]);
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/mpeg' });
    await expect(saveUserBgm(blob, { name: 'song', format: 'mp3' }))
      .rejects.toThrow(/IndexedDB/);
    await expect(deleteUserBgm('x')).rejects.toThrow(/IndexedDB/);
    await expect(updateUserBgm('x', { favorite: true })).rejects.toThrow(/IndexedDB/);
  });

  it('save validates the file before touching the database', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const bad = new Blob([new Uint8Array([1])], { type: 'audio/flac' });
    await expect(saveUserBgm(bad, { name: 'song', format: 'flac' }))
      .rejects.toThrow(/mp3\/wav\/m4a\/aac\/ogg/);
    await expect(saveUserBgm(bad, {})) // Blob with no name/format at all
      .rejects.toThrow(/不支持的音频格式/);
  });
});
