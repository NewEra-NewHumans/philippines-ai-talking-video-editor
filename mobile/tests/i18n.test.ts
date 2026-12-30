/**
 * v0.7.2 mobile: trilingual UI (zh-CN default / en / fil) — dictionary
 * parity, placeholder parity, persistence, localized lib errors, labels.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  STRINGS, translate, tFor, loadUiLang, saveUiLang, localizeError, pickLabel, UI_LANG_KEY,
} from '../src/lib/i18n';
import { BGM_TRACKS, BGM_MOODS, moodLabel } from '../src/lib/bgm';
import { TITLE_TYPES, TITLE_STYLES, titleCategoryLabel, TITLE_CATEGORIES } from '../src/lib/titles';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

describe('v0.7.2 mobile i18n dictionary completeness', () => {
  it('every key has non-empty zh, en and fil with matching placeholders', () => {
    expect(Object.keys(STRINGS).length).toBeGreaterThan(100);
    for (const [key, v] of Object.entries(STRINGS)) {
      expect(v.zh.length, `${key}.zh`).toBeGreaterThan(0);
      expect(v.en.length, `${key}.en`).toBeGreaterThan(0);
      expect(v.fil.length, `${key}.fil`).toBeGreaterThan(0);
      expect(placeholders(v.fil), `${key} fil placeholders`).toEqual(placeholders(v.en));
      expect(placeholders(v.zh), `${key} zh placeholders`).toEqual(placeholders(v.en));
    }
  });

  it('translates and interpolates in all three languages', () => {
    expect(translate('zh-CN', 'tabCut')).toBe('气口');
    expect(translate('en', 'tabCut')).toBe('Pauses');
    expect(translate('fil', 'tabCut')).toBe('Paghinto');
    expect(tFor('fil')('badge', { version: '0.7.2' })).toContain('0.7.2');
    expect(translate('fil', 'langFil')).toBe('Tagalog'); // v0.7.6: option named Tagalog
  });
});

describe('v0.7.2 mobile language persistence (default zh-CN)', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    });
  });

  it('defaults to zh-CN, saves/reloads fil and en, ignores unknown values', () => {
    expect(loadUiLang()).toBe('zh-CN');
    saveUiLang('fil');
    expect(store.get(UI_LANG_KEY)).toBe('fil');
    expect(loadUiLang()).toBe('fil');
    saveUiLang('en');
    expect(loadUiLang()).toBe('en');
    store.set(UI_LANG_KEY, 'xx');
    expect(loadUiLang()).toBe('zh-CN');
  });
});

describe('v0.7.2 mobile localized lib errors', () => {
  it('localizes exporter/bgm errors in en/fil, passes zh and unknown through', () => {
    expect(localizeError('en', '导出已取消。')).toBe('Export cancelled.');
    expect(localizeError('fil', '导出已取消。')).toBe('Kinansela ang export.');
    expect(localizeError('fil', '文件超过 50MB 上限（当前 60.0MB）')).toContain('60.0MB');
    expect(localizeError('zh-CN', '导出已取消。')).toBe('导出已取消。');
    expect(localizeError('en', 'some unknown failure')).toBe('some unknown failure');
  });
});

describe('v0.7.2 mobile content labels are trilingual', () => {
  it('BGM tracks/moods and title types/styles have fil labels; pickLabel/moodLabel switch', () => {
    for (const tr of BGM_TRACKS) expect(tr.labelFil.length, tr.id).toBeGreaterThan(0);
    for (const m of BGM_MOODS) expect(m.labelFil.length, m.id).toBeGreaterThan(0);
    for (const x of TITLE_TYPES) expect(x.labelFil.length, x.id).toBeGreaterThan(0);
    for (const s of TITLE_STYLES) expect(s.nameFil.length, s.id).toBeGreaterThan(0);
    expect(pickLabel('fil', BGM_TRACKS[0])).toBe(BGM_TRACKS[0].labelFil);
    expect(pickLabel('en', TITLE_STYLES[0])).toBe(TITLE_STYLES[0].nameEn);
    expect(moodLabel('prayer', 'fil')).toBe('Panalangin');
    expect(moodLabel('prayer', 'zh-CN')).toBe('祷告');
    for (const c of TITLE_CATEGORIES) {
      expect(titleCategoryLabel(c, 'en')).not.toBe(c);
      expect(titleCategoryLabel(c, 'fil')).not.toBe(c);
    }
  });
});
