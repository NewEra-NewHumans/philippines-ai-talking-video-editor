/**
 * Local-only deployment core (v0.5.0).
 *
 * The app is local-first by DEFAULT:
 *  - Cloud ASR is hidden behind an explicit opt-in toggle (default OFF).
 *  - No telemetry, no analytics. Update checks (v0.7.1) go only to the
 *    user's own GitHub releases, from the main process, and downloading a
 *    package always needs an explicit click (see src/lib/update.ts).
 *  - Electron's network guard (electron/main.cjs) cancels every external
 *    request except user-initiated model downloads from the allowlisted
 *    model hosts below, and only while a download is in progress.
 *  - MediaPipe vision models + WASM are bundled in public/mediapipe and
 *    loaded from disk — no per-use CDN.
 * Pure helpers here are unit-tested in tests/local-only.test.ts and mirrored
 * by electron/main.cjs (CommonJS cannot import this TS module).
 */

export interface WhisperModelInfo {
  id: string;
  /** Hugging Face repo that hosts the faster-whisper (CTranslate2) weights. */
  repo: string;
  /** Approximate total download size in bytes (model.bin dominates). */
  approxBytes: number;
  sizeLabel: string;
  noteZh: string;
  noteEn: string;
  noteFil: string;
  recommended?: boolean;
}

export const WHISPER_MODELS: WhisperModelInfo[] = [
  { id: 'tiny', repo: 'Systran/faster-whisper-tiny', approxBytes: 75_000_000, sizeLabel: '~75 MB',
    noteZh: '最快，Tagalog 错拼多，仅适合试跑', noteEn: 'Fastest; many Tagalog errors, trial only', noteFil: 'Pinakamabilis; maraming pagkakamali sa Tagalog, pang-subok lang' },
  { id: 'base', repo: 'Systran/faster-whisper-base', approxBytes: 145_000_000, sizeLabel: '~145 MB',
    noteZh: '能看懂，错误仍多', noteEn: 'Readable, still error-prone', noteFil: 'Nababasa, marami pa ring pagkakamali' },
  { id: 'small', repo: 'Systran/faster-whisper-small', approxBytes: 490_000_000, sizeLabel: '~490 MB',
    noteZh: '推荐默认：可直接生成字幕，CPU 可跑', noteEn: 'Recommended default: subtitle-ready, CPU-friendly', noteFil: 'Inirerekomendang default: handa na sa subtitle, kaya ng CPU', recommended: true },
  { id: 'medium', repo: 'Systran/faster-whisper-medium', approxBytes: 1_500_000_000, sizeLabel: '~1.5 GB',
    noteZh: '更准，CPU 较慢', noteEn: 'More accurate, slow on CPU', noteFil: 'Mas tumpak, mabagal sa CPU' },
  { id: 'large-v3', repo: 'Systran/faster-whisper-large-v3', approxBytes: 3_100_000_000, sizeLabel: '~3.1 GB',
    noteZh: '最准，建议 NVIDIA 显卡', noteEn: 'Most accurate; NVIDIA GPU recommended', noteFil: 'Pinakatumpak; inirerekomenda ang NVIDIA GPU' },
];
export const whisperModel = (id: string): WhisperModelInfo =>
  WHISPER_MODELS.find(m => m.id === id) || WHISPER_MODELS[2];

/** Files that make up a faster-whisper model folder on Hugging Face. */
export const MODEL_FILES = ['config.json', 'model.bin', 'tokenizer.json', 'vocabulary.txt', 'vocabulary.json'] as const;
/** model.bin + config + tokenizer are mandatory; vocabulary file name varies by model. */
export const REQUIRED_MODEL_FILES = ['config.json', 'model.bin', 'tokenizer.json'] as const;

export function modelFileUrl(repo: string, file: string): string {
  return `https://huggingface.co/${repo}/resolve/main/${file}`;
}
export function modelApiUrl(repo: string): string {
  return `https://huggingface.co/api/models/${repo}`;
}

/**
 * Hosts the Electron network guard may contact, and ONLY while the user is
 * actively downloading a model in the model manager. Everything else
 * external is cancelled in local-only mode.
 */
export const MODEL_DOWNLOAD_HOSTS = [
  'huggingface.co',
  'cdn-lfs.huggingface.co',
  'cdn-lfs-us-1.huggingface.co',
  'cas-bridge.xethub.hf.co',
  // HF Xet storage redirects model.bin to regional CDN hosts such as
  // us.aws.cdn.hf.co / eu.aws.cdn.hf.co (observed 2026-12-14; missing this
  // broke every model download after config.json). Suffix rule below covers
  // current and future regional hosts under HF's own domains only.
  'us.aws.cdn.hf.co',
  'eu.aws.cdn.hf.co',
] as const;

/**
 * True only for Hugging Face's own domains: huggingface.co / hf.co and any
 * subdomain of them. Strict suffix match (leading dot) so lookalikes like
 * evilhuggingface.co or huggingface.co.evil.com never pass. HTTPS is
 * enforced separately by callers.
 */
export function isModelDownloadHost(hostname: string): boolean {
  const h = String(hostname || '').toLowerCase();
  return h === 'huggingface.co' || h.endsWith('.huggingface.co')
    || h === 'hf.co' || h.endsWith('.hf.co');
}

/** Exact GitHub hosts the in-app update flow may contact (v0.7.1). Exact
 *  match only — api.github.com.evil.com and friends must never pass. The
 *  actual update requests are made by the Electron main process; this rule
 *  only opens the renderer guard for GETs to these hosts while an update
 *  check/download is actively running. Mirrored in electron/update.cjs. */
export const UPDATE_HOSTS = [
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
] as const;

export function isUpdateHost(hostname: string): boolean {
  return (UPDATE_HOSTS as readonly string[]).includes(String(hostname || '').toLowerCase());
}

export interface NetworkDecisionInput {
  url: string;
  /** Local-only mode master switch (default true). */
  localOnly: boolean;
  /** True only while a user-initiated model download is running. */
  modelDownloadActive: boolean;
  /** Cloud ASR explicit opt-in (default false). */
  cloudOptIn: boolean;
  /** The exact cloud endpoint the user configured (only this origin is allowed). */
  cloudEndpoint?: string;
  /** True only in Vite dev mode; packaged builds must not reach localhost services. */
  devServer?: boolean;
  /** True only while the main-process update check/download is running. */
  updateActive?: boolean;
}

/** Cloud ASR endpoint must be HTTPS (API key + audio); http only for localhost dev. */
export function isValidCloudEndpoint(endpoint: string): boolean {
  let u: URL;
  try { u = new URL(endpoint.trim()); } catch { return false; }
  if (u.username || u.password) return false;
  if (u.protocol === 'https:') return true;
  return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
}

/**
 * Decide whether a renderer network request may proceed.
 * Local schemes (file/blob/data) and the Vite dev server always pass.
 * External http(s) passes only for (a) allowlisted model hosts during an
 * active model download, or (b) the user's configured cloud ASR origin
 * when cloud opt-in is ON. When localOnly is OFF the guard is disabled
 * (user explicitly left local mode) — cloud still needs its own opt-in
 * at the UI layer before any upload happens.
 */
export function isNetworkAllowed(input: NetworkDecisionInput): boolean {
  let u: URL;
  try { u = new URL(input.url); } catch { return false; }
  if (['file:', 'blob:', 'data:'].includes(u.protocol)) return true;
  // Localhost only for the Vite dev server; in packaged builds a renderer
  // must not be able to probe/call other local services (SSRF).
  if (input.devServer && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
  if (!input.localOnly) return u.protocol === 'https:' || u.protocol === 'http:';
  if (u.protocol !== 'https:') {
    // Sole http exception: user-configured localhost cloud endpoint (dev).
    return !!(input.cloudOptIn && input.cloudEndpoint && isValidCloudEndpoint(input.cloudEndpoint)
      && u.origin === new URL(input.cloudEndpoint).origin);
  }
  if (input.modelDownloadActive && isModelDownloadHost(u.hostname)) return true;
  if (input.updateActive && isUpdateHost(u.hostname)) return true;
  if (input.cloudOptIn && input.cloudEndpoint && isValidCloudEndpoint(input.cloudEndpoint)) {
    try { return u.origin === new URL(input.cloudEndpoint).origin; } catch { return false; }
  }
  return false;
}

/** Portable (免安装) detection inputs, gathered by Electron main. */
export interface PortableEnv {
  /** electron-builder portable target sets PORTABLE_EXECUTABLE_DIR (Windows). */
  portableExecutableDir?: string;
  /** Explicit PH_PORTABLE=1 override. */
  phPortable?: string;
  /** A `portable.txt` marker file sits next to the exe / .app. */
  hasPortableMarker: boolean;
  platform: string;
  /** Path of the running executable. */
  exePath: string;
  /** app.getPath('userData') for installed mode. */
  userDataDir: string;
}

export interface DataDirs {
  portable: boolean;
  /** Root folder that holds data/ and models/ in portable mode. */
  portableRoot: string | null;
  dataDir: string;
  modelsDir: string;
}

function dirname(p: string): string {
  const norm = p.replace(/\\/g, '/');
  const i = norm.lastIndexOf('/');
  return i > 0 ? norm.slice(0, i) : norm;
}

/**
 * Resolve data/model directories.
 * Portable: <portableRoot>/data and <portableRoot>/models (next to the exe,
 * or next to the .app bundle on macOS) — delete the folder, nothing remains.
 * Installed: Electron userData and userData/models.
 */
export function resolveDataDirs(env: PortableEnv): DataDirs {
  let root: string | null = null;
  if (env.portableExecutableDir) root = env.portableExecutableDir;
  else if (env.phPortable === '1' || env.hasPortableMarker) {
    // macOS: exe is <root>/菲律宾AI真人口播剪辑.app/Contents/MacOS/<bin>
    root = env.platform === 'darwin' && env.exePath.includes('.app/')
      ? dirname(dirname(dirname(dirname(env.exePath))))
      : dirname(env.exePath);
  }
  if (root) {
    const sep = env.platform === 'win32' ? '\\' : '/';
    const join = (a: string, b: string) => a.replace(/[\\/]+$/, '') + sep + b;
    return { portable: true, portableRoot: root, dataDir: join(root, 'data'), modelsDir: join(root, 'models') };
  }
  const sep = env.platform === 'win32' ? '\\' : '/';
  return {
    portable: false, portableRoot: null,
    dataDir: env.userDataDir,
    modelsDir: env.userDataDir.replace(/[\\/]+$/, '') + sep + 'models',
  };
}

/** Local folder for one model inside the models dir. */
export function modelDir(modelsDir: string, modelId: string, platform = 'linux'): string {
  const sep = platform === 'win32' ? '\\' : '/';
  return modelsDir.replace(/[\\/]+$/, '') + sep + `faster-whisper-${modelId}`;
}

/** Verify a downloaded file against expected size and/or SHA256 (hex). */
export function verifyDownload(
  actual: { size: number; sha256?: string },
  expected: { size?: number; sha256?: string },
): { ok: boolean; reason: string } {
  if (expected.size != null && expected.size > 0 && actual.size !== expected.size)
    return { ok: false, reason: `size mismatch: got ${actual.size}, expected ${expected.size}` };
  if (expected.sha256 && actual.sha256 &&
      actual.sha256.toLowerCase() !== expected.sha256.toLowerCase())
    return { ok: false, reason: 'sha256 mismatch' };
  if (actual.size <= 0) return { ok: false, reason: 'empty file' };
  return { ok: true, reason: expected.sha256 ? 'size+sha256 verified' : 'size verified (no published sha256)' };
}

/** Enough free disk for a model download (with 10% headroom)? */
export function hasEnoughDisk(freeBytes: number, modelBytes: number): boolean {
  return freeBytes >= Math.ceil(modelBytes * 1.1);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '?';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** Settings persisted for local-only mode. Cloud opt-in defaults OFF. */
export interface LocalOnlySettings {
  localOnly: boolean;
  cloudOptIn: boolean;
}
export const defaultLocalOnlySettings = (): LocalOnlySettings => ({ localOnly: true, cloudOptIn: false });
