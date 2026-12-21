/**
 * v0.7.2: trilingual UI (zh-CN default / en / fil) — dictionary parity,
 * placeholder parity, language persistence, localized errors, content labels.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  STRINGS, translate, tFor, loadUiLang, saveUiLang, localizeError, UI_LANG_KEY,
} from '../src/lib/i18n';
import { BGM_MOODS } from '../src/lib/bgm';
import { TITLE_TYPES, TITLE_STYLES, titleCategoryLabel, TITLE_CATEGORIES } from '../src/lib/titles';
import { SCENE_ASSETS, BGM_TRACKS, SFX_DEFS } from '../src/lib/viral';
import { WHISPER_MODELS } from '../src/lib/localOnly';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

describe('v0.7.2 desktop i18n dictionary completeness', () => {
  it('every key has non-empty zh, en and fil', () => {
    const keys = Object.keys(STRINGS);
    expect(keys.length).toBeGreaterThan(650);
    for (const [key, v] of Object.entries(STRINGS)) {
      expect(v.zh.length, `${key}.zh`).toBeGreaterThan(0);
      expect(v.en.length, `${key}.en`).toBeGreaterThan(0);
      expect(v.fil.length, `${key}.fil`).toBeGreaterThan(0);
    }
  });

  it('placeholders match across zh/en/fil for every key', () => {
    for (const [key, v] of Object.entries(STRINGS)) {
      expect(placeholders(v.fil), `${key} fil placeholders`).toEqual(placeholders(v.en));
      expect(placeholders(v.zh), `${key} zh placeholders`).toEqual(placeholders(v.en));
    }
  });

  it('fil strings are not just copied English prose (except proper-noun labels)', () => {
    const sameOk = new Set([
      'appName', 'appNameSub', 'langZh', 'langEn', 'langFil', 'deviceCpu', 'deviceCuda', 'tabAsr', 'tabMedia',
      'tabQuick', 'tabClip', 'tabExport', 'cloudApi', 'model', 'apiKey', 'asrBadgeLocal',
      'asrBadgeCloud', 'cloudBadge', 'localWhisperBadge', 'trFade', 'trFlash', 'trZoom',
      'trPush', 'trBlur', 'trSpin', 'trGlitch', 'trWipe', 'trSlide', 'trCinematic',
      'catPop', 'catWhoosh', 'catTransition', 'catCinematic', 'catBgm', 'catNotification',
      'catImpact', 'catClick', 'fpMono', 'fpCinematic', 'stkArrow', 'stkLike', 'stkSubscribe',
      'stkBubble', 'stkCheck', 'stkPoint', 'stkScale', 'stkAnimPop', 'stkAnimFade',
      'stkAnimSlide', 'stkAnimBounce', 'audioDeEsser', 'vpBroadcast', 'settings', 'home',
      'backHome', 'quickEdit', 'proEdit', 'tabKeyframes', 'tabBackground', 'tabTemplates',
      'tabStickers', 'tabEffects', 'tabAudio', 'transition', 'zoomLabel', 'timeline',
      'batchZoom', 'qikouSeconds', 'presetGentle', 'presetStandard', 'presetAggressive',
      'bgModeAi', 'bgKeyGreen', 'bgKeyBlue', 'bgTolerance', 'bgFeather', 'bgSpill',
      'fxBrightness', 'fxContrast', 'fxSaturation', 'fxVignette', 'beautySmoothing',
      'beautyBrighten', 'audioAB', 'onlineBadge', 'modelDownload', 'viralCutFx',
      'brollLayoutSplit', 'brollLayoutFull', 'cardFrameOn', 'imgEndpoint', 'tabTitles',
      'bgmLoop', 'paceNormal', 'highlightPlaceholder', 'tplNeonPink', 'exportSrt',
      'importSrt', 'importJson', 'exportWebm', 'downloadWebm', 'lmPhEnglish',
      'sugFiller', 'experimentalDictation', 'asrTitle', 'volume', 'fadeIn', 'fadeOut',
      'color', 'bottomPct', 'offsetSec', 'xOffset', 'yOffset', 'durationSec',
      'stkStart', 'stkEnd', 'stkRotation', 'titleStart', 'titleEnd', 'titleStyle',
      'audioTarget', 'modelResume', 'modelPause', 'bgmAudition', 'bgmStop', 'bgmDuck',
      'cardQuick', 'cardPro', 'cardBatch', 'asrProviderTitle', 'device', 'providerEndpoint', 'storage', 'mediaLibrary', 'transitionLibrary', 'transcript', 'errorPrefix', 'fullscreen', 'quickStep3', 'quickStep4', 'prePaddingLabel', 'postPaddingLabel', 'zoomNormal', 'sourceRange', 'trimIn', 'trimOut', 'exportTitle', 'lmAuto', 'lmCebuano', 'lmIlocano', 'lmHiligaynon', 'batchTitle', 'batchAspect', 'batchAsrProvider', 'batchAsrModel', 'batchItemError', 'qikouFps', 'qikouPresetStandard', 'bgModeChroma', 'bgKeyColor', 'bgReplTransparent', 'reframeTitle', 'tplSermonName', 'tplCommerceName', 'tplNewsName', 'tplEmotionName', 'fxSharpness', 'fxFadeIn', 'fxFadeOut', 'beautyBeforeAfter', 'stickersTitle', 'stkAnimation', 'audioHum', 'audioNormalize', 'modelsDirLabel', 'viralTitle', 'viralBgm', 'builtinBgm', 'brollLayoutCard', 'bgmLibraryTitle', 'titlesTitle', 'titleLibrary',
    ]);
    let translated = 0;
    for (const [key, v] of Object.entries(STRINGS)) {
      if (v.fil !== v.en) translated++;
      else expect(sameOk.has(key), `${key} fil identical to en: ${v.fil}`).toBe(true);
    }
    expect(translated).toBeGreaterThan(540);
  });

  it('translates and interpolates in Filipino', () => {
    expect(translate('fil', 'settings')).toBe('Settings');
    expect(translate('fil', 'foundSilences', { n: 3 })).toContain('3');
    expect(translate('fil', 'langFil')).toContain('Filipino');
    expect(tFor('fil')('exportBtn')).toBe('I-export');
    expect(translate('zh-CN', 'exportBtn')).toBe('导出');
    expect(translate('en', 'exportBtn')).toBe('Export');
  });
});

describe('v0.7.2 language persistence (default zh-CN)', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    });
  });

  it('defaults to zh-CN when nothing is saved', () => {
    expect(loadUiLang()).toBe('zh-CN');
  });

  it('saves and reloads en and fil', () => {
    saveUiLang('fil');
    expect(store.get(UI_LANG_KEY)).toBe('fil');
    expect(loadUiLang()).toBe('fil');
    saveUiLang('en');
    expect(loadUiLang()).toBe('en');
    saveUiLang('zh-CN');
    expect(loadUiLang()).toBe('zh-CN');
  });

  it('falls back to zh-CN on unknown saved value', () => {
    store.set(UI_LANG_KEY, 'fr');
    expect(loadUiLang()).toBe('zh-CN');
  });
});

describe('v0.7.2 localized ASR errors', () => {
  it('Filipino mode localizes known errors, English passes through', () => {
    const tFil = tFor('fil');
    expect(localizeError(tFil, 'fil', 'Cloud endpoint is empty.')).toContain('Walang laman');
    expect(localizeError(tFil, 'fil', 'ASR API error HTTP 429: slow down')).toContain('HTTP 429');
    expect(localizeError(tFor('en'), 'en', 'Cloud endpoint is empty.')).toBe('Cloud endpoint is empty.');
    expect(localizeError(tFor('zh-CN'), 'zh-CN', 'Cloud endpoint is empty.')).toContain('云端接口地址为空');
  });
});

describe('v0.7.2 content library labels are trilingual', () => {
  it('BGM moods, title types/styles, scenes, tracks, SFX, model notes have fil labels', () => {
    for (const m of BGM_MOODS) expect(m.labelFil.length, m.id).toBeGreaterThan(0);
    for (const x of TITLE_TYPES) expect(x.labelFil.length, x.id).toBeGreaterThan(0);
    for (const s of TITLE_STYLES) expect(s.nameFil.length, s.id).toBeGreaterThan(0);
    for (const a of SCENE_ASSETS) expect(a.labelFil.length, a.id).toBeGreaterThan(0);
    for (const tr of BGM_TRACKS) expect(tr.labelFil.length, tr.id).toBeGreaterThan(0);
    for (const d of SFX_DEFS) expect(d.labelFil.length, d.id).toBeGreaterThan(0);
    for (const m of WHISPER_MODELS) expect(m.noteFil.length, m.id).toBeGreaterThan(0);
  });

  it('title categories display in all three languages', () => {
    for (const c of TITLE_CATEGORIES) {
      expect(titleCategoryLabel(c, 'zh-CN')).toBe(c);
      expect(titleCategoryLabel(c, 'en')).not.toBe(c);
      expect(titleCategoryLabel(c, 'fil')).not.toBe(c);
    }
    expect(titleCategoryLabel('祷告', 'fil')).toBe('Panalangin');
  });
});
