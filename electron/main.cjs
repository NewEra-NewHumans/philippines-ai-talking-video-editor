/**
 * 菲律宾AI真人口播剪辑 — Electron main process (local-only deployment).
 *
 * Local-first guarantees:
 *  - No telemetry / analytics. Update checks (v0.7.1) go only to the user's
 *    own GitHub releases from the main process; downloading a package always
 *    needs an explicit click and is SHA256-verified before it launches.
 *  - Network guard: renderer requests to external hosts are cancelled,
 *    except allowlisted model hosts while a user-initiated model download
 *    runs, exact GitHub update hosts (GET only) while an update check or
 *    download runs, and the user's own cloud origins after explicit opt-in.
 *    Cloud ASR / image requests are made by the main process so API keys
 *    (safeStorage-encrypted, see secrets.cjs) never enter the renderer.
 *  - Whisper models live in a local models folder (userData/models, or
 *    ./models next to the exe/.app in portable 免安装 mode) and are loaded
 *    offline (HF_HUB_OFFLINE=1 + local_files_only in the sidecar).
 *  - MediaPipe vision assets are bundled in dist/mediapipe (no CDN).
 */
const { app, BrowserWindow, ipcMain, dialog, session, shell, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const https = require('https');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { safeSend, abortDownload } = require('./ipc-guard.cjs');
const {
  UPDATE_API_URL, UPDATE_PAGE_URL, isUpdateHost, isAllowedUpdateUrl,
  parseDigest, verifyDigest, safeAssetFilename, summarizeRelease, githubErrorMessage,
  parseLatestRedirectTag, fallbackSummary,
} = require('./update.cjs');
const { createSecretStore } = require('./secrets.cjs');
const { setUiLang, getUiLang, mt, localizeMainError } = require('./i18n.cjs');
/* Long-task registries, cleaned up on window close / before-quit so no
   progress callback fires into a destroyed webContents. */
const childProcesses = new Set();
function trackProc(proc){ childProcesses.add(proc); proc.on('close',()=>childProcesses.delete(proc)); proc.on('error',()=>childProcesses.delete(proc)); return proc; }
function cleanupLongTasks(){
  for (const c of downloadControls.values()) abortDownload(c);
  for (const proc of asrJobs.values()) { try{proc.kill();}catch{} }
  asrJobs.clear();
  for (const proc of childProcesses) { try{proc.kill();}catch{} }
  childProcesses.clear();
  if (updateControl) abortDownload(updateControl);
  for (const req of cloudJobs.values()) { try{req.destroy();}catch{} }
  cloudJobs.clear();
}

/* ---------------- data / models directories (installed vs portable) ---------------- */
// Mirrors resolveDataDirs() in src/lib/localOnly.ts (unit-tested there).
function portableRoot() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) return process.env.PORTABLE_EXECUTABLE_DIR;
  const exeDir = path.dirname(app.getPath('exe'));
  const appRoot = process.platform === 'darwin' && app.getPath('exe').includes('.app/')
    ? path.resolve(exeDir, '..', '..', '..') : exeDir;
  if (process.env.PH_PORTABLE === '1') return appRoot;
  if (fs.existsSync(path.join(appRoot, 'portable.txt'))) return appRoot;
  if (fs.existsSync(path.join(exeDir, 'portable.txt'))) return exeDir;
  return null;
}
const PORTABLE_ROOT = portableRoot();
/* IPC sender validation: only our own window (file:// bundle or Vite dev
   server) may invoke privileged handlers. */
function senderOk(event) {
  try {
    const url = event.senderFrame && event.senderFrame.url;
    if (!url) return false;
    const dev = process.env.VITE_DEV_SERVER_URL;
    if (dev && url.startsWith(dev)) return true;
    if (!url.startsWith('file://')) return false;
    // Only our own bundled page may invoke privileged handlers — not any
    // local HTML file that somehow ends up in a frame.
    const { fileURLToPath } = require('url');
    const expected = path.resolve(__dirname, '..', 'dist', 'index.html');
    const actual = path.resolve(fileURLToPath(url.split('#')[0].split('?')[0]));
    return process.platform === 'win32'
      ? actual.toLowerCase() === expected.toLowerCase()
      : actual === expected;
  } catch { return false; }
}
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!senderOk(event)) throw new Error(`IPC ${channel} rejected: untrusted sender`);
    const r = await fn(event, ...args);
    // v0.7.6: main-process errors follow the renderer's UI language.
    if (r && typeof r === 'object') {
      if (typeof r.error === 'string' && r.error) r.error = localizeMainError(r.error);
      if (typeof r.fallbackReason === 'string' && r.fallbackReason) r.fallbackReason = localizeMainError(r.fallbackReason);
    }
    return r;
  });
}
handle('set-ui-lang', async (_e, lang) => ({ ok: true, lang: setUiLang(lang) }));

const DATA_DIR = PORTABLE_ROOT ? path.join(PORTABLE_ROOT, 'data') : app.getPath('userData');
const MODELS_DIR = PORTABLE_ROOT ? path.join(PORTABLE_ROOT, 'models') : path.join(app.getPath('userData'), 'models');
if (PORTABLE_ROOT) {
  // Keep Chromium profile + localStorage inside the portable folder too.
  try { app.setPath('userData', DATA_DIR); } catch { /* already set */ }
}
for (const d of [DATA_DIR, MODELS_DIR]) { try { fs.mkdirSync(d, { recursive: true }); } catch { /* read-only media */ } }

/* ---------------- local-only settings + network guard ---------------- */
const SETTINGS_FILE = path.join(DATA_DIR, 'local-settings.json');
let localSettings = { localOnly: true, cloudOptIn: false, cloudEndpoint: '', imageGenOptIn: false, imageEndpoint: '' };
try { localSettings = { ...localSettings, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; } catch { /* first run */ }
let modelDownloadActive = false;
let updateActive = false; // true only during main-process update check/download
const MODEL_DOWNLOAD_HOSTS = ['huggingface.co', 'cdn-lfs.huggingface.co', 'cdn-lfs-us-1.huggingface.co', 'cas-bridge.xethub.hf.co', 'us.aws.cdn.hf.co', 'eu.aws.cdn.hf.co'];
// HF redirects model.bin to regional Xet CDN hosts (us.aws.cdn.hf.co etc.).
// Allow HF's own domains only, strict suffix match; https enforced by callers.
function isModelDownloadHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === 'huggingface.co' || h.endsWith('.huggingface.co')
    || h === 'hf.co' || h.endsWith('.hf.co');
}

// Mirrors isNetworkAllowed() in src/lib/localOnly.ts.
function isValidCloudEndpoint(endpoint) {
  let u; try { u = new URL(String(endpoint || '').trim()); } catch { return false; }
  if (u.username || u.password) return false;
  if (u.protocol === 'https:') return true;
  return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
}
function networkAllowed(url, method) {
  let u; try { u = new URL(url); } catch { return false; }
  if (['file:', 'blob:', 'data:'].includes(u.protocol)) return true;
  // Localhost only for the Vite dev server; packaged builds must not reach local services.
  if (process.env.VITE_DEV_SERVER_URL && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
  if (!localSettings.localOnly) return u.protocol === 'https:' || u.protocol === 'http:';
  const cloudOriginOk = localSettings.cloudOptIn && isValidCloudEndpoint(localSettings.cloudEndpoint)
    && u.origin === new URL(localSettings.cloudEndpoint).origin;
  if (u.protocol !== 'https:') return !!cloudOriginOk; // http only for localhost cloud dev endpoint
  if (modelDownloadActive && isModelDownloadHost(u.hostname)) return true;
  // Update flow only: exact GitHub hosts, GET only, while it is running.
  // (The update requests themselves are made by the main process.)
  if (updateActive && isUpdateHost(u.hostname) && (!method || method === 'GET')) return true;
  return !!cloudOriginOk;
}
function installNetworkGuard() {
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    cb({ cancel: !networkAllowed(details.url, details.method) });
  });
}

let mainWindow = null;
function createWindow() {
  const win = new BrowserWindow({ width: 1600, height: 980, title: '菲律宾AI真人口播剪辑 · Philippines AI Talking Video Editor', backgroundColor: '#0f1117',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false } });
  // Local app: never open new windows / navigate away to remote content.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());
  win.webContents.on('will-navigate', (e, url) => {
    const dev = process.env.VITE_DEV_SERVER_URL;
    if (!(url.startsWith('file://') || (dev && url.startsWith(dev)))) e.preventDefault();
  });
  mainWindow = win;
  win.on('closed', () => { if (mainWindow === win) mainWindow = null; cleanupLongTasks(); });
  if (process.env.VITE_DEV_SERVER_URL) win.loadURL(process.env.VITE_DEV_SERVER_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}
app.setName('菲律宾AI真人口播剪辑');
app.whenReady().then(() => {
  installNetworkGuard();
  // No camera/mic/geolocation/notifications etc. are needed by this app.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  createWindow();
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', cleanupLongTasks);

handle('app-info', async () => ({
  platform: process.platform, arch: process.arch, version: app.getVersion(),
  portable: !!PORTABLE_ROOT, portableRoot: PORTABLE_ROOT,
  dataDir: DATA_DIR, modelsDir: MODELS_DIR,
  ffmpeg: ffmpegPath(), sidecarBinary: sidecarBinaryPath(),
}));
handle('local-settings-get', async () => ({ ...localSettings }));
handle('local-settings-set', async (_e, next) => {
  // Whitelist + type-check: renderer must not inject arbitrary settings.
  const clean = {};
  if (next && typeof next === 'object') {
    if (typeof next.localOnly === 'boolean') clean.localOnly = next.localOnly;
    if (typeof next.cloudOptIn === 'boolean') clean.cloudOptIn = next.cloudOptIn;
    if (typeof next.cloudEndpoint === 'string'
        && (next.cloudEndpoint === '' || isValidCloudEndpoint(next.cloudEndpoint)))
      clean.cloudEndpoint = next.cloudEndpoint.trim().slice(0, 2048);
    if (typeof next.imageGenOptIn === 'boolean') clean.imageGenOptIn = next.imageGenOptIn;
    if (typeof next.imageEndpoint === 'string'
        && (next.imageEndpoint === '' || isValidCloudEndpoint(next.imageEndpoint)))
      clean.imageEndpoint = next.imageEndpoint.trim().slice(0, 2048);
  }
  localSettings = { ...localSettings, ...clean };
  try { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(localSettings, null, 2)); } catch { /* ignore */ }
  return { ...localSettings };
});

/* ---------------- bundled ffmpeg (desktop MP4 + fast batch export) ---------------- */
function ffmpegPath() {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const candidates = [
    process.resourcesPath && path.join(process.resourcesPath, 'ffmpeg', exe),
    path.join(__dirname, '..', 'node_modules', 'ffmpeg-static', exe),
    path.join(__dirname, '..', 'resources', 'ffmpeg', exe),
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return null; // fall back to PATH
}
const FFMPEG_BLOCKED = new Set(['-filter_complex_script', '-filter_script', '-vf_script', '-af_script',
  '-lavfi', '-protocol_whitelist', '-concatdec_select', '-attach', '-dump_attachment',
  '-stream_group_map', '-init_hw_device']);
/* Filter-graph escapes that read arbitrary local files / open sockets. The
   app's own builder only uses trim/atrim/concat/scale/pad/subtitles(.srt). */
const FFMPEG_FILTER_BLOCKED = /(^|[;,[\]])(movie|amovie|sendcmd|zmq|lut3d|lut1d|haldclut)\b|textfile\s*=/i;
handle('ffmpeg-export', async (_e, args) => new Promise((resolve) => {
  // Renderer may only run ffmpeg (bundled or PATH), never an arbitrary binary.
  if (!Array.isArray(args) || args[0] !== 'ffmpeg' || args.length > 200
      || !args.every(a => typeof a === 'string' && a.length <= 8192 && !a.includes('\0')))
    return resolve({ ok: false, error: 'Invalid ffmpeg command rejected.' });
  const rest = args.slice(1);
  for (let i = 0; i < rest.length; i++) {
    if (FFMPEG_BLOCKED.has(rest[i])
        || (rest[i] === 'concat' && rest[i - 1] === '-f')       // concat demuxer reads file lists
        || (rest[i] === '0' && rest[i - 1] === '-safe'))        // unsafe concat paths
      return resolve({ ok: false, error: `ffmpeg option not allowed: ${rest[i]}` });
    // Inputs/outputs must be local paths, not network protocols (SSRF / exfil).
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rest[i]) && !rest[i].startsWith('file://'))
      return resolve({ ok: false, error: 'Network URLs are not allowed in ffmpeg export (local-only).' });
    // Protocol-style inputs (concat:, lavfi:, pipe:, …); Windows drives pass.
    if (rest[i - 1] === '-i' && /^[a-z][a-z0-9+.-]*:/i.test(rest[i])
        && !/^[a-z]:[\\/]/i.test(rest[i]) && !rest[i].startsWith('file://'))
      return resolve({ ok: false, error: 'Only local file inputs are allowed in ffmpeg export.' });
    // -i inputs must be real local files (no pseudo-devices / playlists).
    if (rest[i - 1] === '-i') {
      const inputPath = rest[i].startsWith('file://')
        ? require('url').fileURLToPath(rest[i]) : rest[i];
      if (!fs.existsSync(inputPath) || !fs.statSync(inputPath).isFile())
        return resolve({ ok: false, error: `ffmpeg input file not found: ${rest[i]}` });
    }
    if (['-filter_complex', '-vf', '-af', '-filter:v', '-filter:a'].includes(rest[i - 1])
        && FFMPEG_FILTER_BLOCKED.test(rest[i]))
      return resolve({ ok: false, error: 'That ffmpeg filter is not allowed (local-only export).' });
  }
  // Output (last arg) must be a video file path, not an option or protocol.
  const output = rest[rest.length - 1] || '';
  if (output.startsWith('-') || !/\.(mp4|mov|webm|mkv|m4v)$/i.test(output))
    return resolve({ ok: false, error: 'ffmpeg output must be an .mp4/.mov/.webm/.mkv file path.' });
  const bin = ffmpegPath() || 'ffmpeg';
  const proc = trackProc(spawn(bin, rest)); let err = '';
  proc.stderr.on('data', d => { err = (err + d.toString()).slice(-8000); });
  proc.on('error', e => resolve({ ok: false, error: `ffmpeg not available (${bin}): ${e}. Bundled ffmpeg is included in packaged builds; in dev run npm install.` }));
  proc.on('close', code => resolve({ ok: code === 0, error: code === 0 ? '' : err.slice(-2000) }));
}));
/* Playback repair: transcode an incompatible-codec video (H.265/exotic
   audio that Chromium shows a frame for but cannot play) to a compatible
   H.264/AAC preview with bundled ffmpeg. Fixed args only; original file is
   never modified; output cached under DATA_DIR/preview-cache. */
handle('transcode-preview', async (_e, filePath) => {
  if (typeof filePath !== 'string' || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile())
    return { ok: false, error: 'Video file not found.' };
  if (!/\.(mp4|mov|webm|mkv|avi|m4v|mpg|mpeg|wmv|flv|ts|mts)$/i.test(filePath))
    return { ok: false, error: 'Preview repair only accepts video files.' };
  const cacheDir = path.join(DATA_DIR, 'preview-cache');
  fs.mkdirSync(cacheDir, { recursive: true });
  const key = crypto.createHash('sha256')
    .update(filePath + ':' + fs.statSync(filePath).size + ':' + fs.statSync(filePath).mtimeMs)
    .digest('hex').slice(0, 24);
  const out = path.join(cacheDir, `preview-${key}.mp4`);
  const url = require('url').pathToFileURL(out).href;
  if (fs.existsSync(out) && fs.statSync(out).size > 0) return { ok: true, url, cached: true };
  const bin = ffmpegPath() || 'ffmpeg';
  const args = ['-y', '-i', filePath, '-map', '0:v:0', '-map', '0:a:0?',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out];
  return new Promise((resolve) => {
    const proc = trackProc(spawn(bin, args)); let err = '';
    proc.stderr.on('data', d => { err = (err + d.toString()).slice(-8000); });
    proc.on('error', e => resolve({ ok: false, error: `ffmpeg not available (${bin}): ${e}` }));
    proc.on('close', code => resolve(code === 0 && fs.existsSync(out)
      ? { ok: true, url }
      : { ok: false, error: err.slice(-1200) || `ffmpeg exited ${code}` }));
  });
});
handle('pick-save-path', async (_e, defaultName) => {
  const safeName = typeof defaultName === 'string'
    ? defaultName.replace(/[\\/:*?"<>|\0-\x1f]/g, '_').slice(0, 120) : '';
  const r = await dialog.showSaveDialog({
    defaultPath: safeName && /\.mp4$/i.test(safeName) ? safeName : undefined,
    filters: [{ name: mt('dialogMp4Filter'), extensions: ['mp4'] }],
  });
  return r.canceled ? null : r.filePath;
});
/* Reveal an exported file in Finder/Explorer. Only existing video files. */
handle('show-in-folder', async (_e, filePath) => {
  if (typeof filePath !== 'string' || !/\.(mp4|mov|webm|mkv|m4v)$/i.test(filePath)
      || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile())
    return { ok: false, error: 'Exported file not found.' };
  shell.showItemInFolder(filePath);
  return { ok: true };
});
/* v0.7.3 desktop MP4 export job: renderer sends the ffmpeg args built by
   lib/exportMp4.ts plus temp-file payloads (ASS subtitles, generated BGM
   WAVs) referenced by placeholder tokens. Main writes temps under
   DATA_DIR/export-tmp, substitutes real paths, validates with the same
   allowlist as ffmpeg-export, spawns bundled ffmpeg, streams progress
   (parsed from stderr time=) and cleans temps up. */
const EXPORT_TMP_EXTS = new Set(['.ass', '.srt', '.wav', '.mp3', '.m4a', '.aac', '.ogg']);
function validateFfmpegArgs(args) {
  if (!Array.isArray(args) || args[0] !== 'ffmpeg' || args.length > 400
      || !args.every(a => typeof a === 'string' && a.length <= 65536 && !a.includes('\0')))
    return 'Invalid ffmpeg command rejected.';
  const rest = args.slice(1);
  for (let i = 0; i < rest.length; i++) {
    if (FFMPEG_BLOCKED.has(rest[i])
        || (rest[i] === 'concat' && rest[i - 1] === '-f')
        || (rest[i] === '0' && rest[i - 1] === '-safe'))
      return `ffmpeg option not allowed: ${rest[i]}`;
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rest[i]) && !rest[i].startsWith('file://'))
      return 'Network URLs are not allowed in ffmpeg export (local-only).';
    if (rest[i - 1] === '-i' && /^[a-z][a-z0-9+.-]*:/i.test(rest[i])
        && !/^[a-z]:[\\/]/i.test(rest[i]) && !rest[i].startsWith('file://'))
      return 'Only local file inputs are allowed in ffmpeg export.';
    if (rest[i - 1] === '-i') {
      const inputPath = rest[i].startsWith('file://')
        ? require('url').fileURLToPath(rest[i]) : rest[i];
      if (!fs.existsSync(inputPath) || !fs.statSync(inputPath).isFile())
        return `ffmpeg input file not found: ${rest[i]}`;
    }
    if (['-filter_complex', '-vf', '-af', '-filter:v', '-filter:a'].includes(rest[i - 1])
        && FFMPEG_FILTER_BLOCKED.test(rest[i]))
      return 'That ffmpeg filter is not allowed (local-only export).';
  }
  const output = rest[rest.length - 1] || '';
  if (output.startsWith('-') || !/\.(mp4|mov|webm|mkv|m4v)$/i.test(output))
    return 'ffmpeg output must be an .mp4/.mov/.webm/.mkv file path.';
  return null;
}
handle('ffmpeg-export-job', async (event, job) => new Promise((resolve) => {
  const done = (r) => resolve(r);
  if (!job || typeof job !== 'object' || !Array.isArray(job.args))
    return done({ ok: false, error: 'Invalid export job.' });
  const temps = Array.isArray(job.tempFiles) ? job.tempFiles : [];
  if (temps.length > 40) return done({ ok: false, error: 'Too many export temp files.' });
  const tmpDir = path.join(DATA_DIR, 'export-tmp');
  const written = [];
  const cleanup = () => { for (const f of written) { try { fs.unlinkSync(f); } catch { /* gone */ } } };
  let args = job.args.slice();
  try {
    fs.mkdirSync(tmpDir, { recursive: true });
    for (const tf of temps) {
      if (!tf || typeof tf.token !== 'string' || !/^__PH_TMP_[A-Z0-9_]+__$/.test(tf.token)
          || typeof tf.ext !== 'string' || !EXPORT_TMP_EXTS.has(tf.ext.toLowerCase()))
        { cleanup(); return done({ ok: false, error: 'Invalid export temp file.' }); }
      const buf = typeof tf.contentBase64 === 'string'
        ? Buffer.from(tf.contentBase64, 'base64')
        : Buffer.from(String(tf.content || ''), 'utf8');
      if (buf.length > 40_000_000) { cleanup(); return done({ ok: false, error: 'Export temp file too large.' }); }
      const file = path.join(tmpDir, `tmp-${crypto.randomBytes(8).toString('hex')}${tf.ext.toLowerCase()}`);
      fs.writeFileSync(file, buf);
      written.push(file);
      // Substitute the token: exact arg (input path) or inside the filter
      // graph (subtitles path, escaped for the filter parser).
      const escaped = file.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
      args = args.map(a => a === tf.token ? file : a.split(tf.token).join(escaped));
    }
  } catch (e) {
    cleanup();
    return done({ ok: false, error: `Could not prepare export files: ${String(e && e.message || e)}` });
  }
  const invalid = validateFfmpegArgs(args);
  if (invalid) { cleanup(); return done({ ok: false, error: invalid }); }
  let output = args[args.length - 1];
  const parentDir = path.dirname(path.resolve(output));
  if (!fs.existsSync(parentDir) || !fs.statSync(parentDir).isDirectory()) {
    cleanup(); return done({ ok: false, error: `Output folder does not exist: ${parentDir}` });
  }
  // Batch exports must never silently overwrite an earlier result.
  if (job.uniqueOutput && fs.existsSync(output)) {
    const ext = path.extname(output);
    const base = output.slice(0, output.length - ext.length);
    let n = 1;
    while (fs.existsSync(`${base}-${n}${ext}`)) n++;
    output = `${base}-${n}${ext}`;
    args[args.length - 1] = output;
  }
  const jobId = typeof job.jobId === 'string' ? job.jobId.slice(0, 64) : '';
  const durationSec = typeof job.durationSec === 'number' && job.durationSec > 0 ? job.durationSec : 0;
  const bin = ffmpegPath() || 'ffmpeg';
  const proc = trackProc(spawn(bin, args.slice(1)));
  let err = ''; let lastPct = -1;
  proc.stderr.on('data', d => {
    const text = d.toString();
    err = (err + text).slice(-8000);
    if (durationSec > 0) {
      const m = text.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g);
      if (m && m.length) {
        const last = m[m.length - 1].slice(5).split(':').map(Number);
        const sec = last[0] * 3600 + last[1] * 60 + last[2];
        const pct = Math.min(99, Math.floor(sec / durationSec * 100));
        if (pct !== lastPct) {
          lastPct = pct;
          safeSend(event.sender, 'ffmpeg-export-progress', { pct, jobId });
        }
      }
    }
  });
  proc.on('error', e => { cleanup(); done({ ok: false, error: `ffmpeg not available (${bin}): ${e}. Bundled ffmpeg is included in packaged builds; in dev run npm install.` }); });
  proc.on('close', code => {
    cleanup();
    const ok = code === 0 && fs.existsSync(output) && fs.statSync(output).size > 0;
    if (ok) safeSend(event.sender, 'ffmpeg-export-progress', { pct: 100, jobId });
    done({ ok, output: ok ? output : '', error: ok ? '' : (err.slice(-2000) || `ffmpeg exited ${code}`) });
  });
}));


/* ---------------- v0.7.5: batch MP4 / fast export / denoise preview ---------------- */
handle('pick-output-folder', async () => {
  const r = await dialog.showOpenDialog({
    properties: ['openDirectory', 'createDirectory'],
    title: mt('dialogOutputFolder'),
  });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});

/* Hardware encoder probe: an encoder listed by `ffmpeg -encoders` does
   not prove the GPU/driver works, so each candidate is test-encoded
   (0.2 s of testsrc to the null muxer) once and cached. Preferred =
   first that actually encodes; CPU libx264 veryfast is the fallback. */
let encoderProbeCache = null;
function probeEncoder(bin, enc) {
  return new Promise((resolve) => {
    const args = ['-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=0.2',
      '-frames:v', '2', '-c:v', enc, '-f', 'null', '-'];
    const proc = trackProc(spawn(bin, args));
    let err = '';
    proc.stderr.on('data', d => { err = (err + d.toString()).slice(-2000); });
    const timer = setTimeout(() => { try { proc.kill(); } catch { /* noop */ } resolve(false); }, 15000);
    proc.on('error', () => { clearTimeout(timer); resolve(false); });
    proc.on('close', code => { clearTimeout(timer); resolve(code === 0); });
  });
}
handle('ffmpeg-encoders', async () => {
  if (encoderProbeCache) return encoderProbeCache;
  const bin = ffmpegPath() || 'ffmpeg';
  const candidates = process.platform === 'darwin'
    ? ['h264_videotoolbox']
    : ['h264_nvenc', 'h264_qsv', 'h264_videotoolbox'];
  const available = [];
  for (const enc of candidates) {
    // Sequential: probing NVENC+QSV in parallel can contend for the GPU.
    if (await probeEncoder(bin, enc)) available.push(enc);
  }
  encoderProbeCache = {
    available,
    preferred: available[0] || 'libx264',
    cpu: 'libx264',
    platform: process.platform,
  };
  return encoderProbeCache;
});

/* Stage a batch input that has no real path (rare: some drag sources)
   into DATA_DIR/batch-tmp so FFmpeg can read it. Extension whitelist,
   size cap, random name; delete-staged-input only removes files inside
   that folder (path traversal checked after resolve). */
const BATCH_TMP_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v', '.avi', '.mpg', '.mpeg', '.wmv', '.flv', '.ts', '.mts']);
handle('stage-batch-input', async (_e, payload) => {
  try {
    const ext = String(payload && payload.ext || '').toLowerCase();
    if (!BATCH_TMP_EXTS.has(ext)) return { ok: false, error: 'Unsupported video extension for batch staging.' };
    const data = payload && payload.data;
    const buf = Buffer.isBuffer(data) ? data
      : data instanceof Uint8Array ? Buffer.from(data)
      : data instanceof ArrayBuffer ? Buffer.from(new Uint8Array(data)) : null;
    if (!buf || !buf.length) return { ok: false, error: 'Empty batch input.' };
    if (buf.length > 2_000_000_000) return { ok: false, error: 'Batch input too large to stage (2 GB cap).' };
    const dir = path.join(DATA_DIR, 'batch-tmp');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `batch-${crypto.randomBytes(10).toString('hex')}${ext}`);
    fs.writeFileSync(file, buf);
    return { ok: true, path: file, staged: true };
  } catch (e) {
    return { ok: false, error: `Could not stage batch input: ${String(e && e.message || e)}` };
  }
});
handle('delete-staged-input', async (_e, filePath) => {
  try {
    const dir = path.resolve(path.join(DATA_DIR, 'batch-tmp'));
    const target = path.resolve(String(filePath || ''));
    if (!target.startsWith(dir + path.sep)) return { ok: false, error: 'Not a staged batch file.' };
    fs.unlinkSync(target);
    return { ok: true };
  } catch { return { ok: false, error: 'Staged file already gone.' }; }
});

/* Denoise A/B preview render (v0.7.5): render a short segment with the
   SAME FFmpeg chain the MP4 export uses, so "processed" audition is the
   export sound, not a weaker WebAudio approximation. The renderer sends
   the chain built by lib/audioFx.buildDenoiseFilterChain; main only
   accepts an allowlist of audio filter names with plain numeric/keyword
   options (no file-reading filters, no graph escapes). */
const DENOISE_FILTER_ALLOW = new Set(['highpass', 'bandreject', 'afftdn', 'agate',
  'equalizer', 'acompressor', 'loudnorm', 'speechnorm', 'alimiter', 'aresample', 'volume']);
function validateDenoiseChain(chain) {
  if (typeof chain !== 'string' || !chain || chain.length > 4000) return 'Invalid denoise chain.';
  if (/[\[\];'"\\]/.test(chain)) return 'Invalid denoise chain.';
  for (const part of chain.split(',')) {
    const name = part.split('=')[0].trim();
    if (!DENOISE_FILTER_ALLOW.has(name)) return `Denoise filter not allowed: ${name}`;
    if (!/^[a-z0-9_]+(=[a-zA-Z0-9_.:+-]+)?$/.test(part.trim())) return 'Invalid denoise filter options.';
  }
  return null;
}
handle('denoise-preview', async (_e, payload) => {
  const { filePath, startSec, durationSec, chain } = payload || {};
  if (typeof filePath !== 'string' || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile())
    return { ok: false, error: 'Source video not found for denoise preview.' };
  if (!/\.(mp4|mov|webm|mkv|avi|m4v|mpg|mpeg|wmv|flv|ts|mts)$/i.test(filePath))
    return { ok: false, error: 'Denoise preview only accepts video files.' };
  const invalid = validateDenoiseChain(chain);
  if (invalid) return { ok: false, error: invalid };
  const start = Math.max(0, Math.min(86400, Number(startSec) || 0));
  const dur = Math.max(1, Math.min(30, Number(durationSec) || 15));
  const cacheDir = path.join(DATA_DIR, 'denoise-preview');
  fs.mkdirSync(cacheDir, { recursive: true });
  const st = fs.statSync(filePath);
  const key = crypto.createHash('sha256')
    .update(`${filePath}:${st.size}:${st.mtimeMs}:${start.toFixed(2)}:${dur}:${chain}`)
    .digest('hex').slice(0, 24);
  const out = path.join(cacheDir, `denoise-${key}.wav`);
  const url = require('url').pathToFileURL(out).href;
  if (fs.existsSync(out) && fs.statSync(out).size > 0)
    return { ok: true, url, path: out, startSec: start, durationSec: dur, cached: true };
  const bin = ffmpegPath() || 'ffmpeg';
  const args = ['-y', '-ss', String(start), '-t', String(dur), '-i', filePath,
    '-vn', '-af', chain, '-ar', '48000', '-ac', '1', out];
  return new Promise((resolve) => {
    const proc = trackProc(spawn(bin, args));
    let err = '';
    proc.stderr.on('data', d => { err = (err + d.toString()).slice(-4000); });
    proc.on('error', e => resolve({ ok: false, error: `ffmpeg not available (${bin}): ${e}` }));
    proc.on('close', code => resolve(code === 0 && fs.existsSync(out) && fs.statSync(out).size > 0
      ? { ok: true, url, path: out, startSec: start, durationSec: dur }
      : { ok: false, error: err.slice(-1200) || `ffmpeg exited ${code}` }));
  });
});

/* ---------------- model manager ---------------- */
const MODEL_CATALOG = [
  { id: 'tiny', repo: 'Systran/faster-whisper-tiny', approxBytes: 75_000_000 },
  { id: 'base', repo: 'Systran/faster-whisper-base', approxBytes: 145_000_000 },
  { id: 'small', repo: 'Systran/faster-whisper-small', approxBytes: 490_000_000 },
  { id: 'medium', repo: 'Systran/faster-whisper-medium', approxBytes: 1_500_000_000 },
  { id: 'large-v3', repo: 'Systran/faster-whisper-large-v3', approxBytes: 3_100_000_000 },
];
const REQUIRED_FILES = ['config.json', 'model.bin', 'tokenizer.json'];
const modelDirOf = (id) => path.join(MODELS_DIR, `faster-whisper-${id}`);

function dirSize(dir) {
  let total = 0;
  try {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      const st = fs.statSync(p);
      total += st.isDirectory() ? dirSize(p) : st.size;
    }
  } catch { /* missing */ }
  return total;
}
function modelStatus(entry) {
  const dir = modelDirOf(entry.id);
  const installed = REQUIRED_FILES.every(f => fs.existsSync(path.join(dir, f)));
  let manifest = null;
  try { manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch { /* none */ }
  const partialBytes = installed ? 0 : dirSize(dir);
  return { ...entry, dir, installed, sizeBytes: dirSize(dir), partialBytes, manifest };
}
async function freeDiskBytes() {
  try { const s = await fs.promises.statfs(MODELS_DIR); return s.bavail * s.bsize; }
  catch { return null; }
}
handle('models-list', async () => ({
  modelsDir: MODELS_DIR, portable: !!PORTABLE_ROOT,
  freeBytes: await freeDiskBytes(),
  models: MODEL_CATALOG.map(modelStatus),
}));
handle('model-delete', async (_e, id) => {
  const entry = MODEL_CATALOG.find(m => m.id === id);
  if (!entry) return { ok: false, error: 'unknown model' };
  fs.rmSync(modelDirOf(id), { recursive: true, force: true });
  return { ok: true };
});

function assertModelHost(url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !isModelDownloadHost(u.hostname))
    throw new Error(`Refusing non-allowlisted download URL host: ${u.hostname}`);
  return u;
}
function httpsGetJson(url, redirects = 0, control = null) {
  return new Promise((resolve, reject) => {
    try { assertModelHost(url); } catch (e) { return reject(e); }
    if (redirects > 5) return reject(new Error('Too many redirects fetching model metadata'));
    const req = https.get(url, { headers: { 'User-Agent': 'ph-ai-talking-editor' } }, (res) => {
      if (control) { control.req = req; control.res = res; control.abort = () => reject(new Error('cancelled')); }
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return httpsGetJson(new URL(res.headers.location, url).href, redirects + 1, control).then(resolve, reject);
      }
      let buf = '';
      res.on('data', d => { buf += d; if (buf.length > 5_000_000) { res.destroy(); reject(new Error('Model metadata response too large')); } });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
        try { resolve(JSON.parse(buf)); } catch (e) { reject(e); }
      });
    });
    if (control) control.req = req;
    req.setTimeout(60_000, () => req.destroy(new Error('Timed out fetching model metadata')));
    req.on('error', (e) => reject(control && control.cancelled ? new Error('cancelled') : e));
  });
}

/** Download one file with resume (.part + Range), progress callback, cancel flag. */
function downloadFile(url, dest, onBytes, control, maxBytes = 0, redirects = 0) {
  return new Promise((resolve0, reject0) => {
    let settled = false;
    const resolve = (v) => { if (!settled) { settled = true; resolve0(v); } };
    const reject = (e) => { if (!settled) { settled = true; reject0(control.cancelled ? Object.assign(new Error('cancelled'),{cancelled:true}) : e); } };
    control.abort = () => resolve({ cancelled: true });
    if (control.cancelled) return resolve({ cancelled: true });
    try { assertModelHost(url); } catch (e) { return reject(e); }
    if (redirects > 5) return reject(new Error('Too many redirects downloading model file'));
    const part = dest + '.part';
    let existing = fs.existsSync(part) ? fs.statSync(part).size : 0;
    // Corrupt/oversized partial (bigger than the file can ever be): discard
    // and restart clean instead of resuming forever into a size mismatch.
    if (existing > 0 && maxBytes > 0 && existing >= maxBytes) {
      try { fs.unlinkSync(part); } catch { /* ignore */ }
      existing = 0;
    }
    const headers = { 'User-Agent': 'ph-ai-talking-editor' };
    if (existing > 0) headers.Range = `bytes=${existing}-`;
    const req = https.get(url, { headers }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        // Redirect target may not honor Range the same way; retry same logic there.
        return downloadFile(new URL(res.headers.location, url).href, dest, onBytes, control, maxBytes, redirects + 1).then(resolve, reject);
      }
      if (res.statusCode === 416 && existing > 0) {
        // Range not satisfiable: partial is stale/complete-but-unverified.
        res.resume();
        try { fs.unlinkSync(part); } catch { /* ignore */ }
        return downloadFile(url, dest, onBytes, control, maxBytes, redirects).then(resolve, reject);
      }
      if (res.statusCode !== 200 && res.statusCode !== 206) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} downloading ${path.basename(dest)} from ${new URL(url).hostname}`));
      }
      control.res = res;
      const append = res.statusCode === 206 && existing > 0;
      const out = fs.createWriteStream(part, { flags: append ? 'a' : 'w' });
      control.out = out;
      let received = append ? existing : 0;
      control.req = req;
      res.on('data', (chunk) => {
        received += chunk.length;
        if (maxBytes > 0 && received > maxBytes) { req.destroy(); out.destroy(); reject(new Error('Download exceeded expected size — aborted.')); return; }
        onBytes(received);
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => {
        if (control.cancelled) return resolve({ cancelled: true, received });
        fs.renameSync(part, dest);
        resolve({ cancelled: false, received });
      }));
      out.on('error', reject);
      res.on('error', reject);
    });
    req.setTimeout(120_000, () => req.destroy(new Error('Model download stalled (no data for 120s) — partial file kept, download again to resume.')));
    req.on('error', (e) => { if (control.cancelled) resolve({ cancelled: true }); else reject(e); });
    control.req = req;
  });
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', d => hash.update(d))
      .on('end', () => resolve(hash.digest('hex'))).on('error', reject);
  });
}

const downloadControls = new Map(); // modelId -> {cancelled, req}
handle('model-cancel', async (_e, id) => {
  const c = downloadControls.get(id);
  if (c) abortDownload(c);
  return { ok: true };
});

handle('model-download', async (event, id) => {
  const entry = MODEL_CATALOG.find(m => m.id === id);
  if (!entry) return { ok: false, error: 'unknown model' };
  const free = await freeDiskBytes();
  if (free != null && free < entry.approxBytes * 1.1)
    return { ok: false, error: `Not enough free disk space in ${MODELS_DIR} (need ~${Math.round(entry.approxBytes / 1e6)} MB).` };
  const dir = modelDirOf(id);
  fs.mkdirSync(dir, { recursive: true });
  const control = { cancelled: false, req: null, res: null, out: null, abort: null };
  downloadControls.set(id, control);
  modelDownloadActive = true;
  const send = (pct, stage) => safeSend(event.sender, 'model-progress', { id, pct, stage });
  try {
    send(1, 'fetching file list');
    const meta = await httpsGetJson(`https://huggingface.co/api/models/${entry.repo}?blobs=true`, 0, control);
    const siblings = (meta.siblings || []).filter(s =>
      ['config.json', 'model.bin', 'tokenizer.json', 'vocabulary.txt', 'vocabulary.json'].includes(s.rfilename));
    if (!siblings.some(s => s.rfilename === 'model.bin')) throw new Error('model.bin not found in repo listing');
    const totalBytes = siblings.reduce((a, s) => a + (s.size || 0), 0) || entry.approxBytes;
    let doneBefore = 0;
    const manifestFiles = {};
    for (const sib of siblings) {
      if (control.cancelled) break;
      const dest = path.join(dir, sib.rfilename);
      if (fs.existsSync(dest) && (!sib.size || fs.statSync(dest).size === sib.size)) {
        doneBefore += sib.size || fs.statSync(dest).size;
        manifestFiles[sib.rfilename] = { size: fs.statSync(dest).size };
        continue;
      }
      const url = `https://huggingface.co/${entry.repo}/resolve/main/${sib.rfilename}`;
      const r = await downloadFile(url, dest, (received) => {
        send(Math.min(99, Math.round(100 * (doneBefore + received) / totalBytes)), `downloading ${sib.rfilename}`);
      }, control, sib.size ? sib.size + 1024 : entry.approxBytes * 2);
      if (r.cancelled || control.cancelled) break;
      const size = fs.statSync(dest).size;
      if (sib.size && size !== sib.size) {
        try { fs.unlinkSync(dest); } catch { /* ignore */ }
        throw new Error(`size mismatch for ${sib.rfilename}: got ${size}, expected ${sib.size} — bad file removed, click download to retry`);
      }
      manifestFiles[sib.rfilename] = { size };
      doneBefore += size;
    }
    if (control.cancelled) {
      send(0, 'paused');
      return { ok: false, cancelled: true, error: 'Download paused — partial files kept, download again to resume.' };
    }
    // Verify model.bin SHA256 against the LFS oid published by Hugging Face.
    send(99, 'verifying sha256');
    const binSib = siblings.find(s => s.rfilename === 'model.bin');
    const expectedSha = binSib && binSib.lfs && binSib.lfs.sha256;
    const actualSha = await sha256File(path.join(dir, 'model.bin'));
    if (expectedSha && actualSha.toLowerCase() !== String(expectedSha).toLowerCase()) {
      try { fs.unlinkSync(path.join(dir, 'model.bin')); } catch { /* ignore */ }
      throw new Error('SHA256 verification failed for model.bin — bad file removed, click download to retry.');
    }
    manifestFiles['model.bin'].sha256 = actualSha;
    manifestFiles['model.bin'].sha256Verified = !!expectedSha;
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
      model: id, repo: entry.repo, downloadedAt: new Date().toISOString(), files: manifestFiles,
    }, null, 2));
    send(100, 'done');
    return { ok: true, status: modelStatus(entry) };
  } catch (e) {
    if (control.cancelled) return { ok: false, cancelled: true, error: 'Download paused — partial files kept, download again to resume.' };
    return { ok: false, error: String(e && e.message || e) };
  } finally {
    modelDownloadActive = false;
    downloadControls.delete(id);
  }
});

/* ---------------- local ASR sidecar (bundled binary or system Python) ---------------- */
function sidecarBinaryPath() {
  const exe = process.platform === 'win32' ? 'asr_sidecar.exe' : 'asr_sidecar';
  const candidates = [
    process.resourcesPath && path.join(process.resourcesPath, 'sidecar', exe),
    path.join(__dirname, '..', 'sidecar', 'dist', exe),
    path.join(__dirname, '..', 'sidecar', exe),
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return null;
}
function sidecarScriptPath() {
  const dev = path.join(__dirname, '..', 'sidecar', 'asr_sidecar.py');
  if (fs.existsSync(dev)) return dev;
  return path.join(process.resourcesPath || '', 'sidecar', 'asr_sidecar.py');
}
const PYTHON_CANDIDATES = process.env.PH_PYTHON
  ? [process.env.PH_PYTHON]
  : (process.platform === 'win32' ? ['py', 'python', 'python3'] : ['python3', 'python']);
let cachedPython = null;
const SETUP_HINT = 'Install Python 3.10+ from python.org (tick "Add python.exe to PATH"), then run: py -m pip install faster-whisper av==12.3.0. Packaged builds with the bundled sidecar binary need no Python.';

/** Command + prefix args to run the sidecar: bundled binary first, else Python + script. */
function sidecarCommand() {
  const bin = sidecarBinaryPath();
  if (bin) return { cmd: bin, prefix: [], bundled: true };
  return null; // resolved async via findPython
}
function runSidecarCheck(cmd, prefix) {
  return new Promise((resolve) => {
    const proc = trackProc(spawn(cmd, [...prefix, '--check'], { env: sidecarEnv() }));
    let buf = '', spawnError = null;
    proc.stdout.on('data', d => { buf += d.toString(); });
    proc.stderr.on('data', () => {});
    proc.on('error', e => { spawnError = String(e); });
    proc.on('close', () => {
      let check = null;
      for (const line of buf.split('\n')) {
        try { const j = JSON.parse(line.trim()); if (j.type === 'check') check = j; } catch { /* noise */ }
      }
      resolve({ check, spawnError });
    });
  });
}
function sidecarEnv() {
  // Hard offline for the sidecar: models come from the local models folder only.
  return { ...process.env, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', HF_HOME: path.join(MODELS_DIR, '.hf-cache') };
}
async function resolveSidecar() {
  const bundled = sidecarCommand();
  if (bundled) return bundled;
  if (cachedPython) return { cmd: cachedPython, prefix: [sidecarScriptPath()], bundled: false };
  for (const cand of PYTHON_CANDIDATES) {
    const { check, spawnError } = await runSidecarCheck(cand, [sidecarScriptPath()]);
    if (check || !spawnError) { cachedPython = cand; return { cmd: cand, prefix: [sidecarScriptPath()], bundled: false }; }
  }
  return null;
}

handle('asr-check', async () => {
  const sc = await resolveSidecar();
  if (!sc) return { ok: false, error: `Python was not found and no bundled sidecar binary is present. ${SETUP_HINT}` };
  const { check } = await runSidecarCheck(sc.cmd, sc.prefix);
  if (!check) return { ok: false, python: sc.cmd, error: 'ASR sidecar did not respond.' };
  return { ...check, python: sc.cmd, bundled: sc.bundled, modelsDir: MODELS_DIR };
});

const asrJobs = new Map();
handle('asr-cancel', async (_e, jobId) => {
  const proc = asrJobs.get(jobId);
  if (proc) { proc.kill(); asrJobs.delete(jobId); }
});

handle('asr-transcribe', async (event, payload) => {
  const { jobId, filePath, wavBase64, model, language, prompt, device, vadFilter } = payload || {};
  const modelId = model || 'small';
  if (!MODEL_CATALOG.some(m => m.id === modelId)) return { ok: false, error: 'Unknown local model.' };
  if (device && !['auto', 'cpu', 'cuda'].includes(device)) return { ok: false, error: 'Invalid ASR device.' };
  if (language && !/^[a-z]{2,3}$/.test(language)) return { ok: false, error: 'Invalid ASR language code.' };
  if (prompt && (typeof prompt !== 'string' || prompt.length > 2000)) return { ok: false, error: 'Invalid ASR prompt.' };
  if (wavBase64 && (typeof wavBase64 !== 'string' || wavBase64.length > 280_000_000))
    return { ok: false, error: 'Audio payload too large for local ASR.' };
  if (filePath && (typeof filePath !== 'string' || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()))
    return { ok: false, error: 'Audio file not found.' };
  const dir = modelDirOf(modelId);
  if (!fs.existsSync(path.join(dir, 'model.bin'))) {
    return { ok: false, error: `Local model '${modelId}' is not downloaded yet. Open Settings -> Model manager and download it once to ${MODELS_DIR}; after that transcription is fully offline. The app never downloads models silently.` };
  }
  const sc = await resolveSidecar();
  if (!sc) return { ok: false, error: `Python was not found and no bundled sidecar binary is present. ${SETUP_HINT}` };

  let inputPath = filePath, tempPath = null;
  if (!inputPath && wavBase64) {
    tempPath = path.join(os.tmpdir(), `ph-asr-${crypto.randomBytes(12).toString('hex')}.wav`);
    fs.writeFileSync(tempPath, Buffer.from(wavBase64, 'base64'), { flag: 'wx', mode: 0o600 });
    inputPath = tempPath;
  }
  if (!inputPath) return { ok: false, error: 'No audio file was provided to the ASR sidecar.' };

  const args = [...sc.prefix, '--input', inputPath, '--model', modelId, '--model-dir', dir,
    '--device', device || 'auto', '--prompt', prompt || ''];
  if (language) args.push('--language', language);
  if (vadFilter) args.push('--vad');

  let result = null, sidecarError = null;
  const proc = trackProc(spawn(sc.cmd, args, { env: sidecarEnv() }));
  if (jobId) asrJobs.set(jobId, proc);
  const outcome = await new Promise((resolve) => {
    let buf = '', stderr = '';
    proc.stdout.on('data', d => {
      buf += d.toString();
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim(); buf = buf.slice(idx + 1);
        if (!line) continue;
        let msg; try { msg = JSON.parse(line); } catch { continue; }
        if (msg.type === 'progress') safeSend(event.sender, 'asr-progress', { jobId, stage: msg.stage, pct: msg.pct });
        else if (msg.type === 'result') result = msg.transcript;
        else if (msg.type === 'error') sidecarError = msg.message;
      }
    });
    proc.stderr.on('data', d => { stderr = (stderr + d.toString()).slice(-8000); });
    proc.on('error', e => resolve({ spawnError: String(e), stderr }));
    proc.on('close', code => resolve({ code, stderr }));
  });
  if (jobId) asrJobs.delete(jobId);
  if (tempPath) { try { fs.unlinkSync(tempPath); } catch { /* already gone */ } }

  if (result) return { ok: true, transcript: result };
  if (outcome.spawnError) return { ok: false, error: `Could not start ASR sidecar (${sc.cmd}): ${outcome.spawnError}` };
  return { ok: false, error: sidecarError || `ASR sidecar exited with code ${outcome.code}. ${String(outcome.stderr || '').slice(-600)}` };
});

/* ---------------- API keys (safeStorage) + cloud requests in main ----------------
   The renderer can set/has/clear keys but can never read one back; cloud ASR
   and AI image requests are made here so keys never enter renderer memory
   or localStorage. Endpoints must match the origin the user configured in
   Settings and the matching opt-in must be ON (checked in main, not just UI). */
const secretStore = createSecretStore({
  filePath: path.join(DATA_DIR, 'secrets.json'),
  safeStorage,
});
handle('secret-status', async () => secretStore.status());
handle('secret-set', async (_e, id, value) => secretStore.set(id, value));
handle('secret-clear', async (_e, id) => secretStore.clear(id));

const cloudJobs = new Map(); // jobId -> ClientRequest (for cancel)
handle('cloud-cancel', async (_e, jobId) => {
  const req = cloudJobs.get(String(jobId || ''));
  if (req) { try { req.destroy(new Error('cancelled')); } catch { /* gone */ } }
  return { ok: true };
});

/** POST to a user-configured cloud endpoint with the stored key.
 *  Redirects are refused: following one could leak the Authorization header
 *  to a different host. Response body is size-capped. */
function cloudPost({ jobId, endpoint, apiKey, body, contentType, timeoutMs, maxBytes }) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(endpoint); } catch { return resolve({ ok: false, error: 'Invalid cloud endpoint URL.' }); }
    const lib = u.protocol === 'https:' ? https : require('http');
    const req = lib.request(u, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': contentType,
        'Content-Length': body.length,
        'User-Agent': 'ph-ai-talking-editor',
      },
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400) {
        res.resume();
        return resolve({ ok: false, error: `Cloud endpoint redirected (HTTP ${res.statusCode}); refusing to follow it with your API key. Check the endpoint URL in Settings.` });
      }
      const chunks = [];
      let received = 0;
      res.on('data', (d) => {
        received += d.length;
        if (received > maxBytes) {
          req.destroy();
          resolve({ ok: false, error: 'Cloud response too large — aborted.' });
          return;
        }
        chunks.push(d);
      });
      res.on('end', () => resolve({ ok: true, status: res.statusCode, bodyText: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', (e) => resolve({ ok: false, error: String(e && e.message || e) }));
    });
    if (jobId) cloudJobs.set(String(jobId), req);
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Cloud request timed out.')));
    req.on('error', (e) => resolve({
      ok: false,
      error: String(e && e.message || e) === 'cancelled' ? 'cancelled' : `Could not reach the cloud endpoint (${e && e.message || e}).`,
    }));
    req.on('close', () => { if (jobId) cloudJobs.delete(String(jobId)); });
    req.end(body);
  });
}

function cloudEndpointCheck(endpoint, configured, optIn, label) {
  if (!optIn) return `${label} is not enabled. Turn it on in Settings first (explicit opt-in).`;
  if (!isValidCloudEndpoint(endpoint)) return `${label} endpoint must be a valid HTTPS URL (http is only allowed for localhost).`;
  if (!configured || !isValidCloudEndpoint(configured)
      || new URL(endpoint).origin !== new URL(configured).origin)
    return `${label} endpoint does not match the one saved in Settings. Re-open Settings, check the endpoint, then retry.`;
  return '';
}

handle('cloud-asr', async (_e, payload) => {
  const { jobId, endpoint, model, wavBase64, language, prompt } = payload || {};
  const check = cloudEndpointCheck(String(endpoint || ''), localSettings.cloudEndpoint,
    localSettings.cloudOptIn, 'Cloud ASR');
  if (check) return { ok: false, error: check };
  const apiKey = secretStore.get('cloudAsr');
  if (!apiKey) return { ok: false, error: 'No cloud ASR API key is saved. Paste your key in Settings — it is stored encrypted by the operating system, never in plaintext.' };
  if (typeof wavBase64 !== 'string' || !wavBase64 || wavBase64.length > 200_000_000)
    return { ok: false, error: 'Audio payload missing or too large for cloud ASR.' };
  const modelName = typeof model === 'string' && model.trim() ? model.trim().slice(0, 200) : 'whisper-1';
  if (language != null && language !== '' && !/^[a-z]{2,3}$/.test(String(language)))
    return { ok: false, error: 'Invalid ASR language code.' };
  if (prompt != null && (typeof prompt !== 'string' || prompt.length > 2000))
    return { ok: false, error: 'Invalid ASR prompt.' };
  const boundary = `----ph-asr-${crypto.randomBytes(12).toString('hex')}`;
  const field = (name, value) => Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
  const parts = [
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio.wav"\r\nContent-Type: audio/wav\r\n\r\n`),
    Buffer.from(wavBase64, 'base64'),
    Buffer.from('\r\n'),
    field('model', modelName),
    field('response_format', 'verbose_json'),
    field('timestamp_granularities[]', 'word'),
    field('timestamp_granularities[]', 'segment'),
  ];
  if (language) parts.push(field('language', String(language)));
  if (prompt) parts.push(field('prompt', prompt));
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return cloudPost({
    jobId, endpoint: String(endpoint).trim(), apiKey,
    body: Buffer.concat(parts),
    contentType: `multipart/form-data; boundary=${boundary}`,
    timeoutMs: 15 * 60_000, maxBytes: 20_000_000,
  });
});

handle('image-gen', async (_e, payload) => {
  const { jobId, endpoint, model, prompt } = payload || {};
  const check = cloudEndpointCheck(String(endpoint || ''), localSettings.imageEndpoint,
    localSettings.imageGenOptIn, 'AI image generation');
  if (check) return { ok: false, error: check };
  const apiKey = secretStore.get('imageGen');
  if (!apiKey) return { ok: false, error: mt('imageNoKey') };
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000)
    return { ok: false, error: 'Invalid image prompt.' };
  const modelName = typeof model === 'string' && model.trim() ? model.trim().slice(0, 200) : 'gpt-image-1';
  return cloudPost({
    jobId, endpoint: String(endpoint).trim(), apiKey,
    body: Buffer.from(JSON.stringify({ model: modelName, prompt, n: 1, size: '1024x1536' })),
    contentType: 'application/json',
    timeoutMs: 5 * 60_000, maxBytes: 40_000_000,
  });
});

/* ---------------- in-app update (user's own GitHub releases) ----------------
   Renderer IPC takes no URL: check/download operate only on release data the
   main process fetched itself from the fixed API URL. Packages download to
   DATA_DIR/updates, are SHA256-verified against the asset digest, and only
   then launched (Windows installer) or revealed for manual install
   (portable / macOS unsigned). Video/model data never leaves the machine. */
let lastUpdate = null;      // summarizeRelease() result incl. assetUrl (main only)
let updateBusy = false;
let updateControl = null;   // in-flight download control (for cancel/quit)

function httpsGetUpdateJson(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (!isAllowedUpdateUrl(url)) return reject(new Error(`Refusing non-allowlisted update URL host: ${url}`));
    if (redirects > 5) return reject(new Error('Too many redirects checking for updates'));
    const req = https.get(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'ph-ai-talking-editor',
      },
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return httpsGetUpdateJson(new URL(res.headers.location, url).href, redirects + 1).then(resolve, reject);
      }
      let buf = '';
      res.on('data', (d) => {
        buf += d;
        if (buf.length > 2_000_000) { res.destroy(); reject(new Error('Update metadata response too large')); }
      });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, bodyText: buf }));
      res.on('error', reject);
    });
    req.setTimeout(15_000, () => req.destroy(new Error('Timed out connecting to GitHub')));
    req.on('error', reject);
  });
}

/* Fallback version check via the github.com releases/latest redirect.
   The REST API is unauthenticated (60 req/hour/IP) and rate-limiting is
   the likely reason v0.7.1 never showed the v0.7.2 banner: the failure
   was silent and there was no retry. The web redirect is not API-quota
   limited, so we can still detect + announce a new version (asset/digest
   unknown -> download page, stated honestly). Verified live 2026-12-28:
   API returned 403 rate-limit while this redirect returned v0.7.2. */
function httpsHeadLatestTag() {
  return new Promise((resolve) => {
    const req = https.request(UPDATE_PAGE_URL, {
      method: 'HEAD', headers: { 'User-Agent': 'ph-ai-talking-editor' },
    }, (res) => {
      res.resume();
      resolve(parseLatestRedirectTag(res.headers.location));
    });
    req.setTimeout(15_000, () => req.destroy(new Error('timeout')));
    req.on('error', () => resolve(null));
    req.end();
  });
}
async function doUpdateCheck() {
  updateActive = true;
  try {
    const { status, headers, bodyText } = await httpsGetUpdateJson(UPDATE_API_URL);
    if (status !== 200) {
      const info = githubErrorMessage(status, headers, getUiLang());
      const tag = await httpsHeadLatestTag();
      const fb = tag && fallbackSummary(tag, app.getVersion(), info.message);
      if (fb) {
        lastUpdate = fb;
        const { assetUrl, ...publicSummary } = fb;
        return { ok: true, ...publicSummary, rateLimited: info.rateLimited, resetAt: info.resetAt };
      }
      return { ok: false, error: info.message, rateLimited: info.rateLimited, resetAt: info.resetAt };
    }
    let json;
    try { json = JSON.parse(bodyText); } catch { return { ok: false, error: mt('updParseFail') }; }
    const summary = summarizeRelease(json, app.getVersion(), {
      platform: process.platform,
      arch: process.arch,
      // electron-builder portable sets PORTABLE_EXECUTABLE_DIR; a portable.txt
      // marker install must also replace manually, never overwrite a running exe.
      portable: process.platform === 'win32' && !!PORTABLE_ROOT,
    });
    if (!summary) return { ok: false, error: mt('updVersionUnknown') };
    lastUpdate = summary;
    const { assetUrl, ...publicSummary } = summary;
    return { ok: true, ...publicSummary };
  } catch (e) {
    const msg = mt('updCheckConnFail', { msg: String(e && e.message || e) });
    const tag = await httpsHeadLatestTag().catch(() => null);
    const fb = tag && fallbackSummary(tag, app.getVersion(), msg);
    if (fb) {
      lastUpdate = fb;
      const { assetUrl, ...publicSummary } = fb;
      return { ok: true, ...publicSummary };
    }
    return { ok: false, error: msg };
  } finally {
    updateActive = false;
  }
}

handle('update-check', async (_e, opts) => {
  // Only an enum-ish flag is accepted; the URL is fixed in main.
  const manual = !!(opts && opts.manual === true);
  if (updateBusy) return { ok: false, error: mt('updBusy'), manual };
  updateBusy = true;
  try { return { ...(await doUpdateCheck()), manual }; }
  finally { updateBusy = false; }
});

handle('update-open-page', async () => {
  const url = lastUpdate && isAllowedUpdateUrl(lastUpdate.htmlUrl) ? lastUpdate.htmlUrl : UPDATE_PAGE_URL;
  await shell.openExternal(url);
  return { ok: true };
});

handle('update-cancel', async () => {
  if (updateControl) abortDownload(updateControl);
  return { ok: true };
});

function downloadUpdatePackage(url, dest, expectedSize, onProgress, control, redirects = 0) {
  return new Promise((resolve0, reject0) => {
    let settled = false;
    const resolve = (v) => { if (!settled) { settled = true; resolve0(v); } };
    const reject = (e) => { if (!settled) { settled = true; reject0(e); } };
    control.abort = () => resolve({ cancelled: true });
    if (control.cancelled) return resolve({ cancelled: true });
    if (!isAllowedUpdateUrl(url))
      return reject(new Error(mt('updBadHost', { host: (() => { try { return new URL(url).hostname; } catch { return url; } })() })));
    if (redirects > 8) return reject(new Error(mt('updTooManyRedirects')));
    const part = `${dest}.part`;
    const req = https.get(url, { headers: { 'User-Agent': 'ph-ai-talking-editor' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        // Every redirect hop is re-validated against the exact host allowlist.
        return downloadUpdatePackage(new URL(res.headers.location, url).href,
          dest, expectedSize, onProgress, control, redirects + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(mt('updDownloadHttp', { status: res.statusCode })));
      }
      control.res = res;
      const out = fs.createWriteStream(part, { flags: 'w' });
      control.out = out;
      const hash = crypto.createHash('sha256');
      let received = 0;
      const cap = expectedSize > 0 ? expectedSize : 2_000_000_000;
      res.on('data', (chunk) => {
        received += chunk.length;
        hash.update(chunk);
        if (received > cap) {
          req.destroy(); out.destroy();
          try { fs.unlinkSync(part); } catch { /* ignore */ }
          reject(new Error(mt('updTooLarge')));
          return;
        }
        onProgress(received);
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => {
        if (control.cancelled) return resolve({ cancelled: true, received });
        resolve({ cancelled: false, received, sha256: hash.digest('hex'), part });
      }));
      out.on('error', reject);
      res.on('error', reject);
    });
    control.req = req;
    req.setTimeout(120_000, () => req.destroy(new Error(mt('updStalled'))));
    req.on('error', (e) => { if (control.cancelled) resolve({ cancelled: true }); else reject(e); });
  });
}

handle('update-download', async (event) => {
  if (updateBusy) return { ok: false, error: mt('updBusy') };
  updateBusy = true;
  updateActive = true;
  const control = { cancelled: false, req: null, res: null, out: null, abort: null };
  updateControl = control;
  try {
    if (!lastUpdate || !lastUpdate.updateAvailable || lastUpdate.fallback) {
      // Fallback summaries have no asset/digest: retry the API once in case
      // the rate limit has reset, so a verified download becomes possible.
      const checked = await doUpdateCheck();
      if (!checked.ok) return checked;
      if (!lastUpdate.updateAvailable)
        return { ok: false, code: 'up-to-date', error: mt('updUpToDate', { version: app.getVersion() }) };
    }
    const { asset, assetUrl } = lastUpdate;
    if (!asset || !assetUrl)
      return { ok: false, code: 'no-asset', error: mt('updNoAsset') };
    if (!parseDigest(asset.digest))
      return { ok: false, code: 'digest-missing', error: mt('updDigestMissing') };
    if (!isAllowedUpdateUrl(assetUrl))
      return { ok: false, code: 'bad-url', error: mt('updBadUrl') };

    const updatesDir = path.join(DATA_DIR, 'updates');
    fs.mkdirSync(updatesDir, { recursive: true });
    const fileName = safeAssetFilename(asset.name);
    const dest = path.join(updatesDir, fileName);
    const send = (pct, stage) => safeSend(event.sender, 'update-progress', {
      pct, received: 0, total: asset.size || 0, stage,
    });
    let lastPct = -1;
    const r = await downloadUpdatePackage(assetUrl, dest, asset.size, (received) => {
      const pct = asset.size > 0 ? Math.min(99, Math.floor(100 * received / asset.size)) : 0;
      if (pct !== lastPct) {
        lastPct = pct;
        safeSend(event.sender, 'update-progress', { pct, received, total: asset.size || 0, stage: 'downloading' });
      }
    }, control);
    if (r.cancelled || control.cancelled) {
      try { fs.unlinkSync(`${dest}.part`); } catch { /* ignore */ }
      return { ok: false, code: 'cancelled', error: mt('updCancelled') };
    }
    send(99, 'verifying');
    if (asset.size > 0 && r.received !== asset.size) {
      try { fs.unlinkSync(r.part); } catch { /* ignore */ }
      return { ok: false, code: 'size-mismatch', error: mt('updSizeMismatch', { received: r.received, expected: asset.size }) };
    }
    const verdict = verifyDigest(r.sha256, asset.digest);
    if (!verdict.ok) {
      try { fs.unlinkSync(r.part); } catch { /* ignore */ }
      return { ok: false, code: verdict.reason, error: mt('updShaFail') };
    }
    fs.renameSync(r.part, dest);
    safeSend(event.sender, 'update-progress', { pct: 100, received: r.received, total: asset.size || r.received, stage: 'done' });

    if (asset.kind === 'win-setup') {
      // Launch the installer visibly (never silent); user confirms each step.
      const launchError = await shell.openPath(dest);
      if (launchError) {
        shell.showItemInFolder(dest);
        return { ok: false, code: 'launch-failed', fileName, error: mt('updLaunchFailed', { msg: launchError, file: fileName }) };
      }
      return { ok: true, action: 'installer-launched', kind: asset.kind, fileName };
    }
    // Portable / macOS: reveal the verified package; user installs manually.
    shell.showItemInFolder(dest);
    return { ok: true, action: 'manual', kind: asset.kind, fileName };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  } finally {
    updateBusy = false;
    updateActive = false;
    if (updateControl === control) updateControl = null;
  }
});
