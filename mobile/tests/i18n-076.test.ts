/**
 * v0.7.6 trilingual completeness audit (mobile: Android + iOS share this
 * code): dictionary parity, Tagalog option name, persistence, localized
 * lib errors, and a hardcoded-Chinese scan.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { STRINGS, tFor, localizeError, loadUiLang, saveUiLang, UI_LANG_KEY } from '../src/lib/i18n';

const HAN = /[\u4e00-\u9fff]/;
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

describe('v0.7.6 mobile dictionary', () => {
  it('every key has non-empty zh/en/fil with matching placeholders', () => {
    expect(Object.keys(STRINGS).length).toBeGreaterThan(140);
    for (const [key, v] of Object.entries(STRINGS)) {
      expect(v.zh.length, `${key}.zh`).toBeGreaterThan(0);
      expect(v.en.length, `${key}.en`).toBeGreaterThan(0);
      expect(v.fil.length, `${key}.fil`).toBeGreaterThan(0);
      expect(placeholders(v.en), `${key} en`).toEqual(placeholders(v.zh));
      expect(placeholders(v.fil), `${key} fil`).toEqual(placeholders(v.zh));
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
  });

  it('every Chinese lib error is localized to en and Tagalog (no Han left)', () => {
    // Source messages thrown by exporter / bgm validation / saveFile.
    const cases = [
      '等待视频loadedmetadata超时',
      '视频加载失败，格式可能不受此设备支持',
      '此设备/WebView 不支持 MediaRecorder 录制，无法在移动端导出。请改用桌面版导出，或更新系统 WebView 后重试。',
      '没有可导出的保留段：请先导入视频，或在气口清单里至少启用一段。',
      '保留段总时长太短，无法导出。',
      '读不到视频画面尺寸，格式可能不受此设备支持（如 HEVC 在部分 Android WebView 上）。请换 MP4/H.264 视频重试。',
      '无法创建画布，导出失败。',
      '此设备/WebView 不支持 canvas.captureStream，无法在移动端导出。请改用桌面版导出。',
      '此设备不支持 WebAudio，无法混音导出。',
      '无法接入视频音轨（可能跨域或格式受限），导出失败。',
      '无法启动录制（MP4）：boom',
      '导出已取消。',
      '导出结果为空文件，已放弃保存。请重试，或改用桌面版导出。',
      '不支持的音频格式，仅支持 mp3/wav',
      '文件为空或大小无效',
      '文件超过 50MB 上限（当前 60.0MB）',
      '此浏览器不支持文件分享，请用「保存/下载」按钮。',
      '读取导出文件失败',
    ];
    for (const msg of cases) {
      expect(localizeError('en', msg), msg).not.toMatch(HAN);
      expect(localizeError('fil', msg), msg).not.toMatch(HAN);
      expect(localizeError('zh-CN', msg)).toBe(msg);
    }
  });
});

/* Hardcoded-Chinese scan. Whitelist (small, with reasons):
 *  - src/lib/i18n.ts: the dictionary + error-localization rules.
 *  - Trilingual data rows (labelZh/nameZh next to labelEn/labelFil).
 *  - titles.ts category keys: Chinese-keyed content library, display via
 *    titleCategoryLabel() en/fil maps.
 *  - exporter/bgm/saveFile Chinese error strings: source messages that are
 *    always shown through localizeError (coverage asserted above).
 *  - index.html title: app proper name (bilingual in the desktop build).
 */
const WHITELIST: [RegExp, RegExp][] = [
  [/^src\/lib\/i18n\.ts$/, /./],
  [/^src\/lib\/(titles|bgm)\.ts$/, /labelZh|nameZh/],
  [/^src\/lib\/titles\.ts$/, /category: '|^\s*'[\u4e00-\u9fff]+': \{ en:/],
  [/^src\/lib\/(exporter|bgm|saveFile)\.ts$/, /new Error|reason:/],
  [/^index\.html$/, /菲律宾AI真人口播剪辑/],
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

describe('v0.7.6 hardcoded-Chinese scan (mobile)', () => {
  it('no untranslated Chinese in user-visible source outside the whitelist', () => {
    const root = join(__dirname, '..');
    const files = [...sourceFiles(join(root, 'src'), ['.ts', '.tsx']), join(root, 'index.html')];
    const offenders: string[] = [];
    for (const abs of files) {
      const rel = abs.slice(root.length + 1).split('\\').join('/');
      stripComments(readFileSync(abs, 'utf8')).split('\n').forEach((line, i) => {
        if (!HAN.test(line)) return;
        if (WHITELIST.some(([f, pat]) => f.test(rel) && pat.test(line))) return;
        offenders.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
