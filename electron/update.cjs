'use strict';
/**
 * In-app update logic (v0.7.1) — pure helpers, unit-tested in
 * tests/update-071.test.ts. The Electron main process owns all network I/O;
 * the renderer never supplies a URL, it only asks "check" / "download".
 *
 * Update source is the user's own GitHub repository releases. Downloads are
 * accepted only from exact GitHub hosts over HTTPS and only when the release
 * asset carries a sha256 digest that matches the downloaded bytes.
 */

const UPDATE_REPO = 'NewEra-NewHumans/philippines-ai-talking-video-editor';
const UPDATE_API_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`;
const UPDATE_PAGE_URL = `https://github.com/${UPDATE_REPO}/releases/latest`;

/** Exact hosts the update flow may contact. No suffix matching: lookalikes
 *  such as api.github.com.evil.com or evilapi.github.com must never pass. */
const UPDATE_HOSTS = [
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
];

function isUpdateHost(hostname) {
  return UPDATE_HOSTS.includes(String(hostname || '').toLowerCase());
}

/** True only for https URLs on an exact allowlisted update host, no userinfo. */
function isAllowedUpdateUrl(url) {
  let u;
  try { u = new URL(String(url || '')); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  if (u.username || u.password) return false;
  return isUpdateHost(u.hostname);
}

/** Parse "v0.7.1" / "0.7.1" / "0.7.1-beta.2" → {core:[0,7,1], pre:[...]} or null. */
function parseVersion(input) {
  const s = String(input || '').trim().replace(/^v/i, '');
  const m = s.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!m) return null;
  return {
    core: [Number(m[1]), Number(m[2]), Number(m[3])],
    pre: m[4] ? m[4].split('.').filter(Boolean) : [],
    text: s,
  };
}

/**
 * Semver-ish comparison: returns >0 when a is newer than b, <0 when older,
 * 0 when equal. A release outranks its prereleases (0.7.1 > 0.7.1-beta.2).
 * Unparseable versions compare as older than any parseable one.
 */
function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa && !pb) return 0;
  if (!pa) return -1;
  if (!pb) return 1;
  for (let i = 0; i < 3; i++) {
    if (pa.core[i] !== pb.core[i]) return pa.core[i] > pb.core[i] ? 1 : -1;
  }
  if (!pa.pre.length && !pb.pre.length) return 0;
  if (!pa.pre.length) return 1; // release > prerelease
  if (!pb.pre.length) return -1;
  const len = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < len; i++) {
    const xa = pa.pre[i];
    const xb = pb.pre[i];
    if (xa === undefined) return -1; // shorter prerelease list is older
    if (xb === undefined) return 1;
    const na = /^\d+$/.test(xa) ? Number(xa) : null;
    const nb = /^\d+$/.test(xb) ? Number(xb) : null;
    if (na !== null && nb !== null) {
      if (na !== nb) return na > nb ? 1 : -1;
    } else if (na !== null) return -1; // numeric < alphanumeric
    else if (nb !== null) return 1;
    else if (xa !== xb) return xa > xb ? 1 : -1;
  }
  return 0;
}

const isNewerVersion = (candidate, current) => compareVersions(candidate, current) > 0;

/** GitHub asset digest looks like "sha256:<64 hex>". Returns lowercase hex or null. */
function parseDigest(digest) {
  const m = String(digest || '').trim().match(/^sha256:([0-9a-fA-F]{64})$/);
  return m ? m[1].toLowerCase() : null;
}

/**
 * Verify a downloaded file's sha256 hex against the release asset digest.
 * Missing/malformed digest is a hard failure: without it we refuse to
 * auto-install and send the user to the download page instead.
 */
function verifyDigest(actualHex, digest) {
  const expected = parseDigest(digest);
  if (!expected) {
    return { ok: false, reason: digest ? 'digest-malformed' : 'digest-missing' };
  }
  const actual = String(actualHex || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(actual)) return { ok: false, reason: 'hash-malformed' };
  // Constant-time-ish compare; both are fixed-length hex.
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0 ? { ok: true, reason: 'match' } : { ok: false, reason: 'digest-mismatch' };
}

const assetName = (a) => String((a && a.name) || '');
const isExe = (a) => /\.exe$/i.test(assetName(a));
/** Installer asset: "…-Setup-0.7.1.exe"; GitHub sanitizes the Chinese prefix
 *  to dots, e.g. "AI.-Setup-0.7.1.exe" — match the Setup segment, not prefix. */
const isSetupExe = (a) => isExe(a) && /(^|[-_.])setup([-_.]|$)/i.test(assetName(a));
const isPortableExe = (a) => isExe(a) && !isSetupExe(a);

/**
 * Pick the release asset for this machine.
 *  - win32 installed → Setup exe (launched after verify; not silent)
 *  - win32 portable  → non-Setup exe, manual replace (never overwrite running exe)
 *  - darwin          → dmg (preferred) or zip matching process.arch, manual
 *                      install (unsigned build; user confirms in Finder)
 *  - anything else   → null, UI sends the user to the download page
 * Returns { asset, kind, manual } with asset null when nothing matches.
 */
function selectUpdateAsset(assets, opts) {
  const list = Array.isArray(assets) ? assets.filter(a => a && typeof a.name === 'string') : [];
  const { platform, arch, portable } = opts || {};
  if (platform === 'win32') {
    if (!portable) {
      const asset = list.find(isSetupExe) || null;
      return { asset, kind: asset ? 'win-setup' : null, manual: false };
    }
    const asset = list.find(a => isPortableExe(a) && /(免安装|portable)/i.test(assetName(a)))
      || list.find(isPortableExe) || null;
    return { asset, kind: asset ? 'win-portable' : null, manual: true };
  }
  if (platform === 'darwin') {
    const wantArch = arch === 'arm64' ? 'arm64' : arch === 'x64' ? 'x64' : null;
    const otherArch = wantArch === 'arm64' ? 'x64' : 'arm64';
    const macAssets = list.filter(a => /\.(dmg|zip)$/i.test(assetName(a))
      && !(wantArch && assetName(a).toLowerCase().includes(otherArch)));
    const byExt = (ext) => macAssets.filter(a => assetName(a).toLowerCase().endsWith(ext));
    const pick = (arr) => (wantArch && arr.find(a => assetName(a).toLowerCase().includes(wantArch)))
      || arr.find(a => !/(arm64|x64)/i.test(assetName(a))) || null;
    const dmg = pick(byExt('.dmg'));
    if (dmg) return { asset: dmg, kind: 'mac-dmg', manual: true };
    const zip = pick(byExt('.zip'));
    if (zip) return { asset: zip, kind: 'mac-zip', manual: true };
    return { asset: null, kind: null, manual: true };
  }
  return { asset: null, kind: null, manual: true };
}

/** Strip any path components / shell-hostile characters from an asset name
 *  before using it as a local filename. */
function safeAssetFilename(name) {
  const base = String(name || '').split(/[\\/]/).pop() || '';
  const clean = base.replace(/[\0-\x1f\x7f<>:"|?*]/g, '_').replace(/^\.+/, '').trim();
  return clean && clean !== '.' && clean !== '..' ? clean.slice(0, 200) : 'update-package.bin';
}

/**
 * Reduce a GitHub "latest release" JSON payload to what the UI may see.
 * The download URL stays in the main process (kept in `assetUrl` for the
 * caller's cache; strip it before sending to the renderer).
 */
function summarizeRelease(json, currentVersion, opts) {
  if (!json || typeof json !== 'object') return null;
  const tag = String(json.tag_name || '').trim();
  const version = tag.replace(/^v/i, '');
  if (!parseVersion(version)) return null;
  const { asset, kind, manual } = selectUpdateAsset(json.assets, opts);
  const htmlUrl = isAllowedUpdateUrl(json.html_url) && new URL(json.html_url).hostname === 'github.com'
    ? json.html_url : UPDATE_PAGE_URL;
  return {
    tag,
    version,
    name: String(json.name || tag).slice(0, 200),
    htmlUrl,
    publishedAt: typeof json.published_at === 'string' ? json.published_at : '',
    prerelease: json.prerelease === true,
    draft: json.draft === true,
    currentVersion: String(currentVersion || ''),
    updateAvailable: json.draft !== true && isNewerVersion(version, currentVersion),
    asset: asset ? {
      name: assetName(asset),
      size: Number(asset.size) || 0,
      digest: typeof asset.digest === 'string' ? asset.digest : '',
      digestPresent: !!parseDigest(asset.digest),
      kind,
      manual,
    } : null,
    assetUrl: asset && typeof asset.browser_download_url === 'string'
      ? asset.browser_download_url : '',
  };
}

/** Human-readable failure for a GitHub API response, incl. rate-limit reset.
 *  v0.7.6: message follows the UI language (zh-CN default / en / fil). */
function githubErrorMessage(status, headers, lang) {
  const { mt, setUiLang } = require('./i18n.cjs');
  if (lang) setUiLang(lang);
  const h = headers || {};
  const remaining = h['x-ratelimit-remaining'];
  const reset = Number(h['x-ratelimit-reset']);
  const retryAfter = Number(h['retry-after']);
  if ((status === 403 || status === 429) && (String(remaining) === '0' || retryAfter > 0)) {
    let when = '';
    if (reset > 0) when = mt('updRateReset', { time: new Date(reset * 1000).toLocaleTimeString() });
    else if (retryAfter > 0) when = mt('updRateRetry', { sec: retryAfter });
    return {
      rateLimited: true,
      resetAt: reset > 0 ? new Date(reset * 1000).toISOString() : '',
      message: mt('updRateLimited', { when }),
    };
  }
  if (status === 404) {
    return { rateLimited: false, resetAt: '', message: mt('updNoRelease') };
  }
  return { rateLimited: false, resetAt: '', message: mt('updCheckHttp', { status }) };
}

/** Parse the redirect target of github.com/<repo>/releases/latest.
 *  Fallback version detection when the REST API is rate-limited (403,
 *  unauthenticated 60/hour/IP — the likely reason v0.7.1 showed nothing):
 *  the web redirect is not API-quota limited. Returns the tag or null.
 *  Only the exact repo path on github.com is accepted. */
function parseLatestRedirectTag(location) {
  let u;
  try { u = new URL(String(location || '')); } catch { return null; }
  if (u.protocol !== 'https:' || u.hostname !== 'github.com') return null;
  const m = u.pathname.match(new RegExp('^/' + UPDATE_REPO.replace('/', '\\/') + '/releases/tag/([^/]+)$'));
  if (!m) return null;
  const tag = decodeURIComponent(m[1]);
  return parseVersion(tag.replace(/^v/i, '')) ? tag : null;
}
/** Summary for the fallback path: version known, asset/digest unknown, so
 *  auto-download stays off and the UI sends the user to the download page
 *  with the rate-limit reason stated — never a silent failure. */
function fallbackSummary(tag, currentVersion, reason) {
  const version = String(tag || '').replace(/^v/i, '');
  if (!parseVersion(version)) return null;
  return {
    tag, version, name: tag, htmlUrl: UPDATE_PAGE_URL, publishedAt: '',
    prerelease: false, draft: false,
    currentVersion: String(currentVersion || ''),
    updateAvailable: isNewerVersion(version, currentVersion),
    asset: null, assetUrl: '', fallback: true, fallbackReason: String(reason || ''),
  };
}

module.exports = {
  UPDATE_REPO, UPDATE_API_URL, UPDATE_PAGE_URL, UPDATE_HOSTS,
  isUpdateHost, isAllowedUpdateUrl,
  parseVersion, compareVersions, isNewerVersion,
  parseDigest, verifyDigest,
  selectUpdateAsset, safeAssetFilename, summarizeRelease, githubErrorMessage,
  parseLatestRedirectTag, fallbackSummary,
};
