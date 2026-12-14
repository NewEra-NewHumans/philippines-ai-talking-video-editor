import { describe, it, expect } from 'vitest';
import {
  WHISPER_MODELS, whisperModel, modelFileUrl, isNetworkAllowed,
  resolveDataDirs, modelDir, verifyDownload, hasEnoughDisk, formatBytes,
  defaultLocalOnlySettings, isValidCloudEndpoint, isModelDownloadHost,
} from '../src/lib/localOnly';

describe('model catalog', () => {
  it('lists 5 models, small recommended default', () => {
    expect(WHISPER_MODELS.map(m => m.id)).toEqual(['tiny', 'base', 'small', 'medium', 'large-v3']);
    expect(whisperModel('small').recommended).toBe(true);
    expect(whisperModel('nope').id).toBe('small');
  });
  it('builds HF resolve URLs', () => {
    expect(modelFileUrl('Systran/faster-whisper-small', 'model.bin'))
      .toBe('https://huggingface.co/Systran/faster-whisper-small/resolve/main/model.bin');
  });
});

describe('network allowlist (local-only guard)', () => {
  const base = { localOnly: true, modelDownloadActive: false, cloudOptIn: false };
  it('allows local schemes and dev server', () => {
    expect(isNetworkAllowed({ ...base, url: 'file:///app/dist/index.html' })).toBe(true);
    expect(isNetworkAllowed({ ...base, url: 'blob:file:///abc' })).toBe(true);
    expect(isNetworkAllowed({ ...base, devServer: true, url: 'http://localhost:5173/src/main.tsx' })).toBe(true);
    // Packaged build: localhost services are NOT reachable (SSRF guard)
    expect(isNetworkAllowed({ ...base, url: 'http://localhost:11434/api/tags' })).toBe(false);
    expect(isNetworkAllowed({ ...base, url: 'http://127.0.0.1:8080/admin' })).toBe(false);
  });
  it('blocks external hosts by default (no CDN, no telemetry, no cloud)', () => {
    expect(isNetworkAllowed({ ...base, url: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/vision_bundle.mjs' })).toBe(false);
    expect(isNetworkAllowed({ ...base, url: 'https://api.openai.com/v1/audio/transcriptions' })).toBe(false);
    expect(isNetworkAllowed({ ...base, url: 'https://huggingface.co/Systran/faster-whisper-small/resolve/main/model.bin' })).toBe(false);
    expect(isNetworkAllowed({ ...base, url: 'https://example.com/track' })).toBe(false);
  });
  it('allows HF hosts only during an active model download', () => {
    const dl = { ...base, modelDownloadActive: true };
    expect(isNetworkAllowed({ ...dl, url: 'https://huggingface.co/api/models/Systran/faster-whisper-small' })).toBe(true);
    expect(isNetworkAllowed({ ...dl, url: 'https://cdn-lfs.huggingface.co/repos/xx/model.bin' })).toBe(true);
    expect(isNetworkAllowed({ ...dl, url: 'https://evil.example.com/model.bin' })).toBe(false);
    // HF Xet regional CDN redirect hosts (the 2026-12-14 download outage)
    expect(isNetworkAllowed({ ...dl, url: 'https://us.aws.cdn.hf.co/xet-bridge-us/xx/model.bin' })).toBe(true);
    expect(isNetworkAllowed({ ...dl, url: 'https://eu.aws.cdn.hf.co/xet-bridge-eu/xx/model.bin' })).toBe(true);
    expect(isNetworkAllowed({ ...dl, url: 'https://cas-bridge.xethub.hf.co/xx' })).toBe(true);
    // Lookalike hosts must never pass the suffix rule
    expect(isModelDownloadHost('evilhuggingface.co')).toBe(false);
    expect(isModelDownloadHost('huggingface.co.evil.com')).toBe(false);
    expect(isModelDownloadHost('hf.co.evil.com')).toBe(false);
    expect(isModelDownloadHost('not-hf.co')).toBe(false);
    expect(isModelDownloadHost('huggingface.co')).toBe(true);
    expect(isModelDownloadHost('us.aws.cdn.hf.co')).toBe(true);
  });
  it('allows only the configured cloud origin after explicit opt-in', () => {
    const opt = { ...base, cloudOptIn: true, cloudEndpoint: 'https://api.openai.com/v1/audio/transcriptions' };
    expect(isNetworkAllowed({ ...opt, url: 'https://api.openai.com/v1/audio/transcriptions' })).toBe(true);
    expect(isNetworkAllowed({ ...opt, url: 'https://other.example.com/v1/audio/transcriptions' })).toBe(false);
  });
  it('rejects plaintext http cloud endpoints (key must not travel in clear)', () => {
    const opt = { ...base, cloudOptIn: true, cloudEndpoint: 'http://api.example.com/v1/audio/transcriptions' };
    expect(isNetworkAllowed({ ...opt, url: 'http://api.example.com/v1/audio/transcriptions' })).toBe(false);
    expect(isValidCloudEndpoint('https://api.openai.com/v1/audio/transcriptions')).toBe(true);
    expect(isValidCloudEndpoint('http://api.example.com/x')).toBe(false);
    expect(isValidCloudEndpoint('http://localhost:8080/x')).toBe(true);
    expect(isValidCloudEndpoint('https://user:pass@api.example.com/x')).toBe(false);
    expect(isValidCloudEndpoint('not a url')).toBe(false);
  });
  it('guard off when user leaves local-only mode; defaults are local + cloud OFF', () => {
    expect(isNetworkAllowed({ ...base, localOnly: false, url: 'https://example.com/' })).toBe(true);
    expect(defaultLocalOnlySettings()).toEqual({ localOnly: true, cloudOptIn: false });
  });
});

describe('portable data-dir detection', () => {
  it('windows portable exe: data/models next to exe', () => {
    const d = resolveDataDirs({ portableExecutableDir: 'D:\\口播剪辑', hasPortableMarker: false,
      platform: 'win32', exePath: 'C:\\Temp\\app.exe', userDataDir: 'C:\\Users\\m\\AppData\\Roaming\\app' });
    expect(d.portable).toBe(true);
    expect(d.dataDir).toBe('D:\\口播剪辑\\data');
    expect(d.modelsDir).toBe('D:\\口播剪辑\\models');
  });
  it('macOS portable marker: root is folder containing the .app', () => {
    const d = resolveDataDirs({ hasPortableMarker: true, platform: 'darwin',
      exePath: '/Users/m/Desktop/菲律宾AI真人口播剪辑.app/Contents/MacOS/菲律宾AI真人口播剪辑',
      userDataDir: '/Users/m/Library/Application Support/app' });
    expect(d.portable).toBe(true);
    expect(d.portableRoot).toBe('/Users/m/Desktop');
    expect(d.modelsDir).toBe('/Users/m/Desktop/models');
  });
  it('installed mode uses userData', () => {
    const d = resolveDataDirs({ hasPortableMarker: false, platform: 'darwin',
      exePath: '/Applications/app.app/Contents/MacOS/app', userDataDir: '/Users/m/Library/Application Support/app' });
    expect(d.portable).toBe(false);
    expect(d.modelsDir).toBe('/Users/m/Library/Application Support/app/models');
  });
  it('modelDir joins per platform', () => {
    expect(modelDir('D:\\app\\models', 'small', 'win32')).toBe('D:\\app\\models\\faster-whisper-small');
    expect(modelDir('/home/m/models/', 'large-v3')).toBe('/home/m/models/faster-whisper-large-v3');
  });
});

describe('download verification + disk + formatting', () => {
  it('size and sha256 checks', () => {
    expect(verifyDownload({ size: 100, sha256: 'AB' }, { size: 100, sha256: 'ab' }).ok).toBe(true);
    expect(verifyDownload({ size: 99 }, { size: 100 }).ok).toBe(false);
    expect(verifyDownload({ size: 100, sha256: 'ab' }, { sha256: 'cd' }).ok).toBe(false);
    expect(verifyDownload({ size: 0 }, {}).ok).toBe(false);
  });
  it('disk headroom 10%', () => {
    expect(hasEnoughDisk(600_000_000, 490_000_000)).toBe(true);
    expect(hasEnoughDisk(500_000_000, 490_000_000)).toBe(false);
  });
  it('formatBytes', () => {
    expect(formatBytes(75_000_000)).toBe('71.5 MB');
    expect(formatBytes(3_100_000_000)).toBe('2.9 GB');
  });
});
