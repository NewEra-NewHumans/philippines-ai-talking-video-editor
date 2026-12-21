/**
 * v0.7.1: in-app update (own GitHub releases) + safeStorage API keys.
 * Pure logic lives in electron/update.cjs / electron/secrets.cjs (main
 * process) and src/lib/update.ts / localOnly.ts (renderer mirror).
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isNetworkAllowed, isUpdateHost } from '../src/lib/localOnly';
import { shouldShowUpdateBanner, loadAutoUpdateCheck } from '../src/lib/update';
import { transcribeCloud, languageMode } from '../src/lib/asr';
import { generateImage, defaultImageGenSettings } from '../src/lib/viral';

const require = createRequire(import.meta.url);
const upd = require('../electron/update.cjs');
const { createSecretStore } = require('../electron/secrets.cjs');

const HEX = 'a'.repeat(64);
const asset = (name: string, extra: object = {}) => ({
  name, size: 1000, digest: `sha256:${HEX}`,
  browser_download_url: `https://github.com/NewEra-NewHumans/philippines-ai-talking-video-editor/releases/download/v0.7.1/${name}`,
  ...extra,
});
// Realistic release assets: GitHub sanitizes the Chinese prefix to dots.
const ASSETS = [
  asset('AI.-Setup-0.7.1.exe'),
  asset('AI.---0.7.1.exe'), // 免安装 portable, sanitized
  asset('AI.-0.7.1-arm64.dmg'),
  asset('AI.-0.7.1-arm64.zip'),
  asset('AI.-0.7.1-x64.dmg'),
  asset('AI.-0.7.1-x64.zip'),
];

describe('update: version comparison', () => {
  it('0.7.1 > 0.7.0, v-prefix tolerated, equal is not newer', () => {
    expect(upd.compareVersions('0.7.1', '0.7.0')).toBeGreaterThan(0);
    expect(upd.compareVersions('v0.7.1', '0.7.0')).toBeGreaterThan(0);
    expect(upd.compareVersions('0.7.0', 'v0.7.0')).toBe(0);
    expect(upd.isNewerVersion('0.7.0', '0.7.1')).toBe(false);
    expect(upd.compareVersions('1.0.0', '0.99.99')).toBeGreaterThan(0);
    expect(upd.compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0);
  });
  it('prerelease ordering: release > prerelease, beta.2 > beta.1', () => {
    expect(upd.compareVersions('0.7.1', '0.7.1-beta.2')).toBeGreaterThan(0);
    expect(upd.compareVersions('0.7.1-beta.2', '0.7.1-beta.1')).toBeGreaterThan(0);
    expect(upd.compareVersions('0.7.1-beta.1', '0.7.0')).toBeGreaterThan(0);
    expect(upd.parseVersion('not-a-version')).toBeNull();
    expect(upd.isNewerVersion('garbage', '0.7.0')).toBe(false);
  });
});

describe('update: asset selection per platform', () => {
  it('win32 installed picks the Setup exe (sanitized name)', () => {
    const r = upd.selectUpdateAsset(ASSETS, { platform: 'win32', arch: 'x64', portable: false });
    expect(r.asset.name).toBe('AI.-Setup-0.7.1.exe');
    expect(r.kind).toBe('win-setup');
    expect(r.manual).toBe(false);
  });
  it('win32 portable picks the non-Setup exe and requires manual replace', () => {
    const r = upd.selectUpdateAsset(ASSETS, { platform: 'win32', arch: 'x64', portable: true });
    expect(r.asset.name).toBe('AI.---0.7.1.exe');
    expect(r.kind).toBe('win-portable');
    expect(r.manual).toBe(true);
    // Chinese 免安装 name (unsanitized) is preferred when present
    const zh = upd.selectUpdateAsset(
      [asset('菲律宾AI真人口播剪辑-Setup-0.7.1.exe'), asset('菲律宾AI真人口播剪辑-免安装-0.7.1.exe')],
      { platform: 'win32', arch: 'x64', portable: true });
    expect(zh.asset.name).toContain('免安装');
  });
  it('darwin picks dmg matching arch, falls back to zip, manual install', () => {
    const arm = upd.selectUpdateAsset(ASSETS, { platform: 'darwin', arch: 'arm64', portable: false });
    expect(arm.asset.name).toBe('AI.-0.7.1-arm64.dmg');
    expect(arm.kind).toBe('mac-dmg');
    expect(arm.manual).toBe(true);
    const x64 = upd.selectUpdateAsset(ASSETS, { platform: 'darwin', arch: 'x64', portable: false });
    expect(x64.asset.name).toBe('AI.-0.7.1-x64.dmg');
    const zipOnly = upd.selectUpdateAsset(
      ASSETS.filter(a => !a.name.endsWith('.dmg')),
      { platform: 'darwin', arch: 'arm64', portable: false });
    expect(zipOnly.asset.name).toBe('AI.-0.7.1-arm64.zip');
    expect(zipOnly.kind).toBe('mac-zip');
    // never hand an arm64 machine the x64 package
    const wrongArchOnly = upd.selectUpdateAsset(
      [asset('AI.-0.7.1-x64.dmg')], { platform: 'darwin', arch: 'arm64', portable: false });
    expect(wrongArchOnly.asset).toBeNull();
  });
  it('linux / unknown platform gets no asset (download page instead)', () => {
    expect(upd.selectUpdateAsset(ASSETS, { platform: 'linux', arch: 'x64', portable: false }).asset).toBeNull();
    expect(upd.selectUpdateAsset([], { platform: 'win32', arch: 'x64', portable: false }).asset).toBeNull();
    expect(upd.selectUpdateAsset(null, { platform: 'win32', arch: 'x64', portable: false }).asset).toBeNull();
  });
});

describe('update: digest verification', () => {
  it('match / mismatch / missing / malformed', () => {
    expect(upd.verifyDigest(HEX, `sha256:${HEX}`)).toEqual({ ok: true, reason: 'match' });
    expect(upd.verifyDigest(HEX.toUpperCase(), `sha256:${HEX}`).ok).toBe(true);
    expect(upd.verifyDigest('b'.repeat(64), `sha256:${HEX}`))
      .toEqual({ ok: false, reason: 'digest-mismatch' });
    expect(upd.verifyDigest(HEX, '')).toEqual({ ok: false, reason: 'digest-missing' });
    expect(upd.verifyDigest(HEX, undefined)).toEqual({ ok: false, reason: 'digest-missing' });
    expect(upd.verifyDigest(HEX, 'sha256:xyz')).toEqual({ ok: false, reason: 'digest-malformed' });
    expect(upd.parseDigest(`sha256:${HEX}`)).toBe(HEX);
    expect(upd.parseDigest(HEX)).toBeNull(); // bare hex without prefix is not a GitHub digest
  });
});

describe('update: host allowlist (exact match, https only)', () => {
  it('allows the four GitHub hosts', () => {
    for (const h of ['api.github.com', 'github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']) {
      expect(upd.isUpdateHost(h)).toBe(true);
      expect(isUpdateHost(h)).toBe(true);
      expect(upd.isAllowedUpdateUrl(`https://${h}/x`)).toBe(true);
    }
  });
  it('rejects lookalikes, http, and embedded credentials', () => {
    for (const u of [
      'https://api.github.com.evil.com/repos/x',
      'https://evilapi.github.com/x',
      'https://github.com.evil.com/x',
      'https://objects.githubusercontent.com.evil.com/x',
      'https://raw.githubusercontent.com/x',
      'http://api.github.com/repos/x',
      'https://user:pass@api.github.com/x',
      'not a url',
    ]) expect(upd.isAllowedUpdateUrl(u)).toBe(false);
  });
  it('renderer network guard opens GitHub hosts only while update runs', () => {
    const base = { localOnly: true, modelDownloadActive: false, cloudOptIn: false };
    const url = 'https://api.github.com/repos/NewEra-NewHumans/philippines-ai-talking-video-editor/releases/latest';
    expect(isNetworkAllowed({ ...base, url })).toBe(false);
    expect(isNetworkAllowed({ ...base, url, updateActive: true })).toBe(true);
    expect(isNetworkAllowed({ ...base, url: 'https://api.github.com.evil.com/x', updateActive: true })).toBe(false);
    expect(isNetworkAllowed({ ...base, url: 'https://example.com/x', updateActive: true })).toBe(false);
  });
});

describe('update: release summary + errors + filename', () => {
  const release = {
    tag_name: 'v0.7.1', name: 'v0.7.1', draft: false, prerelease: false,
    html_url: 'https://github.com/NewEra-NewHumans/philippines-ai-talking-video-editor/releases/tag/v0.7.1',
    published_at: '2026-12-21T00:00:00Z', assets: ASSETS,
  };
  it('summarizes an available update with the right asset', () => {
    const s = upd.summarizeRelease(release, '0.7.0', { platform: 'win32', arch: 'x64', portable: false });
    expect(s.updateAvailable).toBe(true);
    expect(s.version).toBe('0.7.1');
    expect(s.asset.name).toBe('AI.-Setup-0.7.1.exe');
    expect(s.asset.digestPresent).toBe(true);
    expect(s.assetUrl).toContain('github.com');
  });
  it('same version / draft is not an update; evil html_url falls back', () => {
    const opts = { platform: 'win32', arch: 'x64', portable: false };
    expect(upd.summarizeRelease(release, '0.7.1', opts).updateAvailable).toBe(false);
    expect(upd.summarizeRelease({ ...release, draft: true }, '0.7.0', opts).updateAvailable).toBe(false);
    const evil = upd.summarizeRelease({ ...release, html_url: 'https://evil.example.com/x' }, '0.7.0', opts);
    expect(evil.htmlUrl).toBe(upd.UPDATE_PAGE_URL);
    expect(upd.summarizeRelease({ tag_name: 'junk' }, '0.7.0', opts)).toBeNull();
    expect(upd.summarizeRelease(null, '0.7.0', opts)).toBeNull();
  });
  it('rate-limit error carries the reset time', () => {
    const reset = Math.floor(Date.now() / 1000) + 1800;
    const info = upd.githubErrorMessage(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) });
    expect(info.rateLimited).toBe(true);
    expect(info.message).toContain('限流');
    expect(info.resetAt).toBe(new Date(reset * 1000).toISOString());
    expect(upd.githubErrorMessage(404, {}).message).toContain('404');
  });
  it('asset filename cannot traverse paths', () => {
    expect(upd.safeAssetFilename('../../evil.exe')).toBe('evil.exe');
    expect(upd.safeAssetFilename('..\\..\\evil.exe')).toBe('evil.exe');
    expect(upd.safeAssetFilename('AI.-Setup-0.7.1.exe')).toBe('AI.-Setup-0.7.1.exe');
    expect(upd.safeAssetFilename('')).toBe('update-package.bin');
  });
  it('banner visibility + auto-check default', () => {
    const r: any = { ok: true, updateAvailable: true, version: '0.7.1', currentVersion: '0.7.0' };
    expect(shouldShowUpdateBanner(r, '')).toBe(true);
    expect(shouldShowUpdateBanner(r, '0.7.1')).toBe(false);
    expect(shouldShowUpdateBanner({ ...r, updateAvailable: false }, '')).toBe(false);
    expect(shouldShowUpdateBanner(null, '')).toBe(false);
    expect(loadAutoUpdateCheck({ getItem: () => null })).toBe(true);
    expect(loadAutoUpdateCheck({ getItem: () => '0' })).toBe(false);
  });
});

describe('secrets: safeStorage store (no plaintext, no read-back IPC surface)', () => {
  const fakeStorage = (available = true, backend = 'dpapi') => ({
    isEncryptionAvailable: () => available,
    getSelectedStorageBackend: () => backend,
    // toy cipher for tests: reverse + base64 (NOT the real OS encryption)
    encryptString: (s: string) => Buffer.from([...s].reverse().join(''), 'utf8'),
    decryptString: (b: Buffer) => [...b.toString('utf8')].reverse().join(''),
  });
  const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ph-secrets-')), 'secrets.json');

  it('set/has/get/clear round-trip; file holds no plaintext', () => {
    const file = tmpFile();
    const store = createSecretStore({ filePath: file, safeStorage: fakeStorage() });
    expect(store.status()).toEqual({ available: true, backend: 'dpapi', has: { cloudAsr: false, imageGen: false } });
    expect(store.set('cloudAsr', 'sk-test-1234567890')).toEqual({ ok: true });
    expect(store.has('cloudAsr')).toBe(true);
    expect(store.get('cloudAsr')).toBe('sk-test-1234567890');
    expect(fs.readFileSync(file, 'utf8')).not.toContain('sk-test-1234567890');
    expect(store.clear('cloudAsr')).toEqual({ ok: true });
    expect(store.has('cloudAsr')).toBe(false);
    expect(store.get('cloudAsr')).toBe('');
  });
  it('refuses to save when safeStorage is unavailable or basic_text', () => {
    const off = createSecretStore({ filePath: tmpFile(), safeStorage: fakeStorage(false) });
    expect(off.set('cloudAsr', 'sk-x')).toEqual({ ok: false, error: 'safe-storage-unavailable' });
    expect(off.has('cloudAsr')).toBe(false);
    const basic = createSecretStore({ filePath: tmpFile(), safeStorage: fakeStorage(true, 'basic_text') });
    expect(basic.available()).toBe(false);
    expect(basic.set('imageGen', 'sk-x').ok).toBe(false);
  });
  it('rejects unknown ids and empty/oversized values', () => {
    const store = createSecretStore({ filePath: tmpFile(), safeStorage: fakeStorage() });
    expect(store.set('evil', 'x').ok).toBe(false);
    expect(store.set('cloudAsr', '   ').ok).toBe(false);
    expect(store.set('cloudAsr', 'x'.repeat(9000)).ok).toBe(false);
    expect(store.get('evil')).toBe('');
  });
});

describe('cloud requests via main-process transport (key never in renderer)', () => {
  it('transcribeCloud works with transport and no renderer key', async () => {
    const tr = await transcribeCloud({
      endpoint: 'https://api.openai.com/v1/audio/transcriptions',
      apiKey: '', model: 'whisper-1',
      wav: new Uint8Array([1, 2, 3]), mode: languageMode('tagalog'),
      signal: new AbortController().signal,
      transport: async () => ({
        ok: true, status: 200,
        bodyText: JSON.stringify({ text: 'kumusta', language: 'tl', duration: 1, segments: [], words: [] }),
      }),
    });
    expect(tr.text).toBe('kumusta');
    expect(tr.provider).toBe('cloud');
  });
  it('transcribeCloud surfaces main-process errors (e.g. no saved key)', async () => {
    await expect(transcribeCloud({
      endpoint: 'https://api.openai.com/v1/audio/transcriptions',
      apiKey: '', model: 'whisper-1',
      wav: new Uint8Array([1]), mode: languageMode('auto'),
      signal: new AbortController().signal,
      transport: async () => ({ ok: false, error: 'No cloud ASR API key is saved.' }),
    })).rejects.toThrow('No cloud ASR API key');
  });
  it('generateImage works with transport and no renderer key; endpoint validated', async () => {
    const s = { ...defaultImageGenSettings(), enabled: true, apiKey: '' };
    const url = await generateImage(s, 'a cat', fetch, async () => ({
      ok: true, status: 200, bodyText: JSON.stringify({ data: [{ b64_json: 'AAAA' }] }),
    }));
    expect(url).toBe('data:image/png;base64,AAAA');
    await expect(generateImage({ ...s, endpoint: 'https://user:pass@evil.example.com/x' }, 'x', fetch,
      async () => ({ ok: true, status: 200, bodyText: '{}' }))).rejects.toThrow('https');
  });
});
