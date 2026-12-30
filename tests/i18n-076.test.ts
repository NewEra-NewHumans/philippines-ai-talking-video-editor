/**
 * v0.7.6 trilingual completeness audit (desktop: Windows + macOS share this
 * code): dictionary parity, Electron main-process strings, localized errors
 * for the v0.7.3–v0.7.5 features, and a hardcoded-Chinese scan so new UI
 * copy cannot leak untranslated again.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { STRINGS, tFor, localizeError, loadUiLang, saveUiLang, UI_LANG_KEY } from '../src/lib/i18n';
import { auditCues } from '../src/lib/align';

const require = createRequire(import.meta.url);
const mainI18n = require('../electron/i18n.cjs');
const update = require('../electron/update.cjs');
const HAN = /[\u4e00-\u9fff]/;
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

describe('v0.7.6 desktop dictionary', () => {
  it('every key has non-empty zh/en/fil with matching placeholders', () => {
    const keys = Object.keys(STRINGS);
    expect(keys.length).toBeGreaterThan(780);
    for (const [key, v] of Object.entries(STRINGS)) {
      expect(v.zh.length, `${key}.zh`).toBeGreaterThan(0);
      expect(v.en.length, `${key}.en`).toBeGreaterThan(0);
      expect(v.fil.length, `${key}.fil`).toBeGreaterThan(0);
      expect(placeholders(v.en), `${key} en placeholders`).toEqual(placeholders(v.zh));
      expect(placeholders(v.fil), `${key} fil placeholders`).toEqual(placeholders(v.zh));
    }
  });

  it('language options are named 简体中文 / English / Tagalog in every UI language', () => {
    for (const lang of ['zh-CN', 'en', 'fil'] as const) {
      const t = tFor(lang);
      expect(t('langZh')).toBe('简体中文');
      expect(t('langEn')).toBe('English');
      expect(t('langFil')).toBe('Tagalog');
    }
  });

  it('language choice persists (localStorage) and defaults to zh-CN', () => {
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    expect(loadUiLang()).toBe('zh-CN');
    saveUiLang('fil');
    expect(store.get(UI_LANG_KEY)).toBe('fil');
    expect(loadUiLang()).toBe('fil');
    saveUiLang('en');
    expect(loadUiLang()).toBe('en');
  });
});

describe('v0.7.6 Electron main-process i18n', () => {
  it('main dictionary has zh/en/fil parity for every key', () => {
    for (const [key, v] of Object.entries<any>(mainI18n.STRINGS)) {
      expect(v.zh.length, `${key}.zh`).toBeGreaterThan(0);
      expect(v.en.length, `${key}.en`).toBeGreaterThan(0);
      expect(v.fil.length, `${key}.fil`).toBeGreaterThan(0);
      expect(placeholders(v.en), `${key} en`).toEqual(placeholders(v.zh));
      expect(placeholders(v.fil), `${key} fil`).toEqual(placeholders(v.zh));
    }
  });

  it('update errors come out in the current UI language', () => {
    mainI18n.setUiLang('zh-CN');
    expect(mainI18n.mt('updBusy')).toContain('更新');
    mainI18n.setUiLang('en');
    expect(mainI18n.mt('updBusy')).not.toMatch(HAN);
    expect(mainI18n.mt('updDownloadHttp', { status: 500 })).toContain('HTTP 500');
    mainI18n.setUiLang('fil');
    expect(mainI18n.mt('updBusy')).not.toMatch(HAN);
    expect(mainI18n.mt('dialogOutputFolder')).toContain('folder');
    // invalid values fall back to the zh-CN default
    expect(mainI18n.setUiLang('xx')).toBe('zh-CN');
  });

  it('githubErrorMessage localizes rate-limit / 404 / HTTP failures', () => {
    const headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600) };
    expect(update.githubErrorMessage(403, headers, 'zh-CN').message).toMatch(HAN);
    expect(update.githubErrorMessage(403, headers, 'en').message).not.toMatch(HAN);
    expect(update.githubErrorMessage(403, headers, 'fil').message).not.toMatch(HAN);
    expect(update.githubErrorMessage(404, {}, 'en').message).toContain('404');
    expect(update.githubErrorMessage(404, {}, 'fil').message).not.toMatch(HAN);
    expect(update.githubErrorMessage(500, {}, 'fil').message).toContain('HTTP 500');
    mainI18n.setUiLang('zh-CN');
  });

  it('known English main errors localize; machine codes pass through', () => {
    mainI18n.setUiLang('fil');
    expect(mainI18n.localizeMainError('Video file not found.')).not.toMatch(HAN);
    expect(mainI18n.localizeMainError('Video file not found.')).not.toBe('Video file not found.');
    expect(mainI18n.localizeMainError('cancelled')).toBe('cancelled');
    expect(mainI18n.localizeMainError('safe-storage-unavailable')).toBe('safe-storage-unavailable');
    mainI18n.setUiLang('zh-CN');
    expect(mainI18n.localizeMainError('Exported file not found.')).toMatch(HAN);
    mainI18n.setUiLang('en');
    expect(mainI18n.localizeMainError('Exported file not found.')).toBe('Exported file not found.');
    mainI18n.setUiLang('zh-CN');
  });
});

describe('v0.7.6 renderer error localization (v0.7.3–v0.7.5 leaks)', () => {
  const cases = [
    'AI image generation is off (not connected yet)',
    'No image API key configured (not connected yet)',
    'Image endpoint must be https:// (http only for localhost), without embedded credentials',
    'Cloud endpoint must be a valid HTTPS URL (http is only allowed for localhost) — the API key and audio must never travel in plaintext.',
    '不支持的音频格式，仅支持 mp3/wav / Unsupported audio format, only mp3/wav allowed',
    '文件为空或大小无效 / File is empty or has an invalid size',
    '文件超过 50MB 上限（当前 60.0MB）/ File exceeds the 50MB limit (60.0MB)',
    '本地音乐库不可用：此环境不支持 IndexedDB / Local BGM library unavailable: IndexedDB is not supported in this environment',
    '本地音乐库中未找到该曲目 / Track not found in local BGM library: abc',
    'no-kept-segments',
  ];
  it('en output contains no Chinese', () => {
    for (const msg of cases) {
      expect(localizeError(tFor('en'), 'en', msg), msg).not.toMatch(HAN);
    }
  });
  it('Tagalog output contains no Chinese', () => {
    for (const msg of cases) {
      expect(localizeError(tFor('fil'), 'fil', msg), msg).not.toMatch(HAN);
    }
  });
  it('zh output is Chinese', () => {
    for (const msg of cases) {
      expect(localizeError(tFor('zh-CN'), 'zh-CN', msg), msg).toMatch(HAN);
    }
  });

  it('subtitle-audit details follow the UI language', () => {
    const cues = [
      { id: 'a', start: 0, end: 0.2, text: '' },
      { id: 'b', start: 0.1, end: 9, text: 'hello' },
    ] as any;
    const zh = auditCues(cues, 10, 'zh-CN').issues.map(i => i.detail).join(' ');
    const en = auditCues(cues, 10, 'en').issues.map(i => i.detail).join(' ');
    const fil = auditCues(cues, 10, 'fil').issues.map(i => i.detail).join(' ');
    expect(zh).toMatch(HAN);
    expect(en).not.toMatch(HAN);
    expect(fil).not.toMatch(HAN);
    expect(en.length).toBeGreaterThan(0);
  });
});

/* ---- hardcoded-Chinese scan ---------------------------------------------
 * User-visible source must not contain Chinese outside the dictionary.
 * Whitelist (small, each with a reason):
 *  - src/lib/i18n.ts, electron/i18n.cjs: the dictionaries themselves.
 *  - Trilingual data rows (labelZh/nameZh/noteZh next to labelEn/labelFil).
 *  - titles.ts category keys: Chinese-keyed content library; display goes
 *    through titleCategoryLabel() with en/fil maps (tested in i18n-072).
 *  - batch.ts DEFAULT_NAMING: user-editable output filename pattern default.
 *  - bgm.ts bilingual error strings: localized at display by localizeError
 *    (coverage asserted above).
 *  - App/product proper name 菲律宾AI真人口播剪辑 (window title, app name,
 *    index.html title) — always shown bilingually with the English name.
 *  - update.cjs 免安装: matches the portable asset *filename*, not UI copy.
 */
const WHITELIST: [RegExp, RegExp][] = [
  [/^src\/lib\/i18n\.ts$/, /./],
  [/^electron\/i18n\.cjs$/, /./],
  [/^src\/lib\/(titles|viral|bgm|localOnly)\.ts$/, /labelZh|nameZh|noteZh/],
  [/^src\/lib\/titles\.ts$/, /category: '|^\s*'[\u4e00-\u9fff]+': \{ en:/],
  [/^src\/lib\/batch\.ts$/, /DEFAULT_NAMING/],
  [/^src\/lib\/bgm\.ts$/, /\/ [A-Z]/],
  [/^(electron\/main\.cjs|index\.html)$/, /菲律宾AI真人口播剪辑/],
  [/^electron\/update\.cjs$/, /免安装\|portable/],
];

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map(line => {
      const i = line.indexOf('//');
      if (i >= 0 && line[i - 1] !== ':') return line.slice(0, i);
      return line;
    })
    .join('\n');
}

function sourceFiles(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p, exts));
    else if (exts.some(e => name.endsWith(e))) out.push(p);
  }
  return out;
}

describe('v0.7.6 hardcoded-Chinese scan (desktop)', () => {
  it('no untranslated Chinese in user-visible source outside the whitelist', () => {
    const root = join(__dirname, '..');
    const files = [
      ...sourceFiles(join(root, 'src'), ['.ts', '.tsx']),
      ...sourceFiles(join(root, 'electron'), ['.cjs']),
      join(root, 'index.html'),
    ];
    const offenders: string[] = [];
    for (const abs of files) {
      const rel = abs.slice(root.length + 1).split('\\').join('/');
      const lines = stripComments(readFileSync(abs, 'utf8')).split('\n');
      lines.forEach((line, i) => {
        if (!HAN.test(line)) return;
        if (WHITELIST.some(([f, pat]) => f.test(rel) && pat.test(line))) return;
        offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
