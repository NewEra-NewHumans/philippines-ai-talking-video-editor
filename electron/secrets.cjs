'use strict';
/**
 * API-key storage via Electron safeStorage (v0.7.1 security fix).
 *
 * Keys (cloud ASR, AI image generation) used to sit in renderer localStorage
 * as plaintext. They now live only in the main process: encrypted with the
 * OS-backed safeStorage (DPAPI on Windows, Keychain on macOS, libsecret /
 * kwallet on Linux) and persisted as base64 ciphertext in userData.
 *
 * Rules:
 *  - Only whitelisted secret ids exist; the renderer can set/has/clear but
 *    can NEVER read a key back. Cloud requests are made by the main process.
 *  - If safeStorage is unavailable — including Linux "basic_text", which is
 *    only obfuscation with a hardcoded password — saving is refused with an
 *    explicit error. There is no silent plaintext fallback.
 */
const fs = require('fs');
const path = require('path');

const SECRET_IDS = ['cloudAsr', 'imageGen'];
const MAX_SECRET_LEN = 8192;

function createSecretStore({ filePath, safeStorage }) {
  function backend() {
    try {
      return typeof safeStorage.getSelectedStorageBackend === 'function'
        ? safeStorage.getSelectedStorageBackend() : '';
    } catch { return ''; }
  }
  function available() {
    try {
      if (!safeStorage || typeof safeStorage.isEncryptionAvailable !== 'function') return false;
      if (!safeStorage.isEncryptionAvailable()) return false;
      // Linux without a secret service falls back to basic_text (hardcoded
      // password = obfuscation, not encryption). Refuse rather than pretend.
      if (backend() === 'basic_text') return false;
      return true;
    } catch { return false; }
  }
  function load() {
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (raw && typeof raw === 'object' && raw.secrets && typeof raw.secrets === 'object') {
        const out = {};
        for (const id of SECRET_IDS) {
          if (typeof raw.secrets[id] === 'string' && raw.secrets[id]) out[id] = raw.secrets[id];
        }
        return out;
      }
    } catch { /* first run / unreadable */ }
    return {};
  }
  function persist(secrets) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, secrets }, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, filePath);
    try { fs.chmodSync(filePath, 0o600); } catch { /* Windows ACLs differ */ }
  }
  const validId = (id) => SECRET_IDS.includes(id);

  return {
    available,
    backend,
    /** { available, backend, has: { cloudAsr, imageGen } } — never values. */
    status() {
      const secrets = load();
      const has = {};
      for (const id of SECRET_IDS) {
        has[id] = !!secrets[id];
        // Ciphertext that no longer decrypts (e.g. portable folder moved to
        // another PC: DPAPI/Keychain are machine-bound) counts as not saved,
        // so the UI asks for the key again instead of failing at request time.
        if (has[id] && available()) {
          try { safeStorage.decryptString(Buffer.from(secrets[id], 'base64')); }
          catch { has[id] = false; }
        }
      }
      return { available: available(), backend: backend(), has };
    },
    has(id) {
      return validId(id) && !!load()[id];
    },
    set(id, value) {
      if (!validId(id)) return { ok: false, error: 'unknown-secret' };
      if (typeof value !== 'string' || !value.trim()) return { ok: false, error: 'empty-secret' };
      if (value.length > MAX_SECRET_LEN) return { ok: false, error: 'secret-too-long' };
      if (!available()) return { ok: false, error: 'safe-storage-unavailable' };
      try {
        const secrets = load();
        secrets[id] = safeStorage.encryptString(value.trim()).toString('base64');
        persist(secrets);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: `safe-storage-failed: ${String(e && e.message || e)}` };
      }
    },
    clear(id) {
      if (!validId(id)) return { ok: false, error: 'unknown-secret' };
      try {
        const secrets = load();
        delete secrets[id];
        persist(secrets);
        return { ok: true };
      } catch (e) {
        return { ok: false, error: String(e && e.message || e) };
      }
    },
    /** MAIN PROCESS ONLY. Never expose through IPC/preload. */
    get(id) {
      if (!validId(id) || !available()) return '';
      const enc = load()[id];
      if (!enc) return '';
      try { return safeStorage.decryptString(Buffer.from(enc, 'base64')); }
      catch { return ''; }
    },
  };
}

module.exports = { createSecretStore, SECRET_IDS, MAX_SECRET_LEN };
