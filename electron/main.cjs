/**
 * 菲律宾AI真人口播剪辑 — Electron main process (local-only deployment).
 *
 * Local-first guarantees:
 *  - No telemetry / analytics / update checks, ever.
 *  - Network guard: renderer requests to external hosts are cancelled,
 *    except allowlisted model hosts while a user-initiated model download
 *    runs, and the user's own cloud-ASR origin after explicit opt-in.
 *  - Whisper models live in a local models folder (userData/models, or
 *    ./models next to the exe/.app in portable 免安装 mode) and are loaded
 *    offline (HF_HUB_OFFLINE=1 + local_files_only in the sidecar).
 *  - MediaPipe vision assets are bundled in dist/mediapipe (no CDN).
 */
const { app, BrowserWindow, ipcMain, dialog, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const https = require('https');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { safeSend, abortDownload } = require('./ipc-guard.cjs');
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
    if (url.startsWith('file://')) return true;
    const dev = process.env.VITE_DEV_SERVER_URL;
    return !!(dev && url.startsWith(dev));
  } catch { return false; }
}
function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!senderOk(event)) throw new Error(`IPC ${channel} rejected: untrusted sender`);
    return fn(event, ...args);
  });
}

const DATA_DIR = PORTABLE_ROOT ? path.join(PORTABLE_ROOT, 'data') : app.getPath('userData');
const MODELS_DIR = PORTABLE_ROOT ? path.join(PORTABLE_ROOT, 'models') : path.join(app.getPath('userData'), 'models');
if (PORTABLE_ROOT) {
  // Keep Chromium profile + localStorage inside the portable folder too.
  try { app.setPath('userData', DATA_DIR); } catch { /* already set */ }
}
for (const d of [DATA_DIR, MODELS_DIR]) { try { fs.mkdirSync(d, { recursive: true }); } catch { /* read-only media */ } }

/* ---------------- local-only settings + network guard ---------------- */
const SETTINGS_FILE = path.join(DATA_DIR, 'local-settings.json');
let localSettings = { localOnly: true, cloudOptIn: false, cloudEndpoint: '' };
try { localSettings = { ...localSettings, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; } catch { /* first run */ }
let modelDownloadActive = false;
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
function networkAllowed(url) {
  let u; try { u = new URL(url); } catch { return false; }
  if (['file:', 'blob:', 'data:'].includes(u.protocol)) return true;
  // Localhost only for the Vite dev server; packaged builds must not reach local services.
  if (process.env.VITE_DEV_SERVER_URL && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
  if (!localSettings.localOnly) return u.protocol === 'https:' || u.protocol === 'http:';
  const cloudOriginOk = localSettings.cloudOptIn && isValidCloudEndpoint(localSettings.cloudEndpoint)
    && u.origin === new URL(localSettings.cloudEndpoint).origin;
  if (u.protocol !== 'https:') return !!cloudOriginOk; // http only for localhost cloud dev endpoint
  if (modelDownloadActive && isModelDownloadHost(u.hostname)) return true;
  return !!cloudOriginOk;
}
function installNetworkGuard() {
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    cb({ cancel: !networkAllowed(details.url) });
  });
}

let mainWindow = null;
function createWindow() {
  const win = new BrowserWindow({ width: 1600, height: 980, title: '菲律宾AI真人口播剪辑 · Philippines AI Talking Video Editor', backgroundColor: '#0f1117',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      nodeIntegration: false, sandbox: true, webSecurity: true, allowRunningInsecureContent: false } });
  // Local app: never open new windows / navigate away to remote content.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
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
  '-lavfi', '-protocol_whitelist', '-concatdec_select']);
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
  }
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
handle('pick-save-path', async () => {
  const r = await dialog.showSaveDialog({ filters: [{ name: 'MP4 Video', extensions: ['mp4'] }] });
  return r.canceled ? null : r.filePath;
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
    const safeJob = String(jobId || Date.now()).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || String(Date.now());
    tempPath = path.join(os.tmpdir(), `ph-asr-${safeJob}.wav`);
    fs.writeFileSync(tempPath, Buffer.from(wavBase64, 'base64'));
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
