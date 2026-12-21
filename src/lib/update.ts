/**
 * In-app update (v0.7.1) — renderer-side types and copy helpers.
 *
 * All network I/O happens in the Electron main process (electron/update.cjs
 * + main.cjs): the renderer only asks to check/download and never supplies a
 * URL. The update source is the user's own GitHub releases; packages are
 * SHA256-verified against the release asset digest before anything launches.
 * Video files and models stay purely local — only version metadata and, after
 * explicit confirmation, the installer package are fetched.
 */

export type UpdateAssetKind = 'win-setup' | 'win-portable' | 'mac-dmg' | 'mac-zip';

export interface UpdateAssetInfo {
  name: string;
  size: number;
  digestPresent: boolean;
  kind: UpdateAssetKind | null;
  /** True when the user must install/replace manually (portable / macOS). */
  manual: boolean;
}

export interface UpdateCheckResult {
  ok: boolean;
  /** Present when ok; error/message when not. */
  currentVersion?: string;
  version?: string;
  tag?: string;
  name?: string;
  htmlUrl?: string;
  publishedAt?: string;
  updateAvailable?: boolean;
  asset?: UpdateAssetInfo | null;
  error?: string;
  rateLimited?: boolean;
  resetAt?: string;
}

export interface UpdateDownloadResult {
  ok: boolean;
  /** installer-launched (win setup) | manual (portable/mac: folder opened) */
  action?: 'installer-launched' | 'manual';
  kind?: UpdateAssetKind | null;
  fileName?: string;
  error?: string;
  code?: string;
}

export interface UpdateProgress {
  pct: number;
  received: number;
  total: number;
  stage: string;
}

/** localStorage keys (renderer preferences only; no secrets here). */
export const AUTO_UPDATE_KEY = 'ph-auto-update-check';
export const UPDATE_DISMISSED_KEY = 'ph-update-dismissed-version';

/** Auto-check defaults ON (Maria asked for online updates) but only checks
 *  the version — downloading always needs an explicit click. */
export function loadAutoUpdateCheck(storage: Pick<Storage, 'getItem'> = localStorage): boolean {
  try { return storage.getItem(AUTO_UPDATE_KEY) !== '0'; } catch { return true; }
}
export function saveAutoUpdateCheck(on: boolean, storage: Pick<Storage, 'setItem'> = localStorage): void {
  try { storage.setItem(AUTO_UPDATE_KEY, on ? '1' : '0'); } catch { /* private mode */ }
}

/** Banner shows only for a newer version the user has not dismissed. */
export function shouldShowUpdateBanner(
  result: UpdateCheckResult | null,
  dismissedVersion: string,
): boolean {
  return !!(result && result.ok && result.updateAvailable && result.version
    && result.version !== dismissedVersion);
}
