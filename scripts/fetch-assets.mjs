#!/usr/bin/env node
/**
 * Fetch/generate binary build assets that are NOT committed to Git
 * (GitHub snapshot push only carries UTF-8 text files):
 *
 *   1. MediaPipe Tasks Vision bundle + WASM + models -> public/mediapipe/
 *      Pinned to @mediapipe/tasks-vision@0.10.14 (the exact version that was
 *      vendored before) and the official Google model files. Every file is
 *      verified by SHA-256; a mismatch aborts the build.
 *   2. App icons build/icon.png|ico|icns generated from build/icon.svg
 *      with sharp + png-to-ico (cross-platform, works on CI runners).
 *
 * This runs at BUILD time only (npm run prebuild-assets, wired into
 * `npm run build`, the release workflow and the one-click build scripts).
 * The shipped app itself stays fully offline/local: assets are bundled
 * into the installer/portable package and loaded from disk at runtime.
 *
 * Usage: node scripts/fetch-assets.mjs [--force] [--root <dir>]
 *   --force       re-download / regenerate even if files already exist
 *   --root <dir>  project root to populate (default: repo root; for tests)
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const TASKS_VISION_VERSION = '0.10.14';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}`;
const MODELS = 'https://storage.googleapis.com/mediapipe-models';

/** dest is relative to project root. sha256/size pin the exact vendored bytes. */
export const ASSETS = [
  { url: `${CDN}/vision_bundle.mjs`, dest: 'public/mediapipe/vision_bundle.mjs', size: 136870, sha256: 'e77f281f9619150d937023c355bae170e9120e3b9e43f1e23a2a7bee07197669' },
  { url: `${CDN}/wasm/vision_wasm_internal.js`, dest: 'public/mediapipe/wasm/vision_wasm_internal.js', size: 209826, sha256: '9440cf0cc0cea21800e31581ec32aeedcc5fbf9df4509796bbc7d3f99e52ab9c' },
  { url: `${CDN}/wasm/vision_wasm_internal.wasm`, dest: 'public/mediapipe/wasm/vision_wasm_internal.wasm', size: 9423986, sha256: 'f82a8e6c05e08a44cc9f9e7ec5f845935bcbb1b1500ebe8c2f4812fb4e2917dc' },
  { url: `${CDN}/wasm/vision_wasm_nosimd_internal.js`, dest: 'public/mediapipe/wasm/vision_wasm_nosimd_internal.js', size: 209735, sha256: 'abe9b6fbeaf86fcb53a5edce3926c82ccb0619e18fed4d9d9ce561ee7f55e054' },
  { url: `${CDN}/wasm/vision_wasm_nosimd_internal.wasm`, dest: 'public/mediapipe/wasm/vision_wasm_nosimd_internal.wasm', size: 9294247, sha256: '38b61feab2fd7934e05cbe9f68baa308978a5e3b7f85c1913bb8ae89b8ef8b97' },
  { url: `${MODELS}/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite`, dest: 'public/mediapipe/models/selfie_segmenter.tflite', size: 249537, sha256: '191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b' },
  { url: `${MODELS}/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite`, dest: 'public/mediapipe/models/blaze_face_short_range.tflite', size: 229746, sha256: 'b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f' },
];

export const LICENSE_NOTICE = `MediaPipe Tasks Vision (vision_bundle.mjs + WASM) and the selfie_segmenter /
blaze_face_short_range models are Copyright Google LLC, licensed under the
Apache License, Version 2.0. Bundled unmodified for fully offline use.
Fetched at build time by scripts/fetch-assets.mjs
(@mediapipe/tasks-vision@${TASKS_VISION_VERSION} + official Google model files,
SHA-256 verified); not committed to Git.
https://www.apache.org/licenses/LICENSE-2.0
`;

export function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function fileMatches(path, asset) {
  if (!existsSync(path)) return false;
  const buf = readFileSync(path);
  return buf.length === asset.size && sha256(buf) === asset.sha256;
}

const ALLOWED_ASSET_HOSTS = new Set(['cdn.jsdelivr.net', 'storage.googleapis.com']);
export async function download(url, expectedSize = 0) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const finalHost = new URL(res.url).hostname;
      if (!ALLOWED_ASSET_HOSTS.has(finalHost))
        throw new Error(`Refusing asset download redirected to non-allowlisted host: ${finalHost}`);
      // content-length is the *compressed* size when the CDN serves
      // gzip/brotli (jsDelivr does), while expectedSize pins the decoded
      // bytes — only compare the header for uncompressed responses.
      // Integrity is still enforced below on the decoded buffer
      // (exact size + SHA-256 in fetchMediaPipe).
      const encoding = (res.headers.get('content-encoding') || 'identity').toLowerCase();
      const len = Number(res.headers.get('content-length') || 0);
      if (expectedSize && len && encoding === 'identity' && len !== expectedSize)
        throw new Error(`Asset size mismatch for ${url}: content-length ${len}, expected ${expectedSize}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (expectedSize && buf.length !== expectedSize)
        throw new Error(`Asset size mismatch for ${url}: got ${buf.length}, expected ${expectedSize}`);
      return buf;
    } catch (err) {
      lastErr = err;
      if (attempt < 3) await new Promise(r => setTimeout(r, 1000 * attempt));
    }
  }
  throw lastErr;
}

export async function fetchMediaPipe(root, force = false, log = console.log) {
  for (const asset of ASSETS) {
    const dest = join(root, asset.dest);
    if (!force && fileMatches(dest, asset)) {
      log(`[assets] ok (cached) ${asset.dest}`);
      continue;
    }
    log(`[assets] downloading ${asset.url}`);
    const buf = await download(asset.url, asset.size);
    if (buf.length !== asset.size || sha256(buf) !== asset.sha256) {
      throw new Error(
        `SHA-256/size mismatch for ${asset.dest}: got ${buf.length} bytes sha256=${sha256(buf)}, ` +
        `expected ${asset.size} bytes sha256=${asset.sha256}. Refusing to use unverified asset.`);
    }
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(`${dest}.part`, buf);
    renameSync(`${dest}.part`, dest);
    log(`[assets] verified ${asset.dest} (${asset.size} bytes)`);
  }
  const notice = join(root, 'public/mediapipe/LICENSE-NOTICE.txt');
  mkdirSync(dirname(notice), { recursive: true });
  writeFileSync(notice, LICENSE_NOTICE);
}

/** Build an .icns container from PNG buffers keyed by pixel size. */
export function buildIcns(pngBySize) {
  // OSType -> pixel size (incl. @2x variants), matching electron-builder output.
  const entries = [
    ['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256],
    ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024],
  ].filter(([, size]) => pngBySize[size]);
  const chunks = entries.map(([type, size]) => {
    const data = pngBySize[size];
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  });
  const tocHead = Buffer.alloc(8);
  tocHead.write('TOC ', 0, 'ascii');
  tocHead.writeUInt32BE(8 + entries.length * 8, 4);
  const toc = [tocHead, ...entries.map(([type, size]) => {
    const e = Buffer.alloc(8);
    e.write(type, 0, 'ascii');
    e.writeUInt32BE(pngBySize[size].length + 8, 4);
    return e;
  })];
  const body = Buffer.concat([...toc, ...chunks]);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

export async function generateIcons(root, force = false, log = console.log) {
  const svgPath = join(root, 'build/icon.svg');
  const outputs = ['build/icon.png', 'build/icon.ico', 'build/icon.icns'].map(p => join(root, p));
  const svgMtime = statSync(svgPath).mtimeMs;
  if (!force && outputs.every(p => existsSync(p) && statSync(p).mtimeMs >= svgMtime)) {
    log('[assets] ok (cached) build/icon.png|ico|icns');
    return;
  }
  const sharp = (await import('sharp')).default;
  const pngToIco = (await import('png-to-ico')).default;
  const svg = readFileSync(svgPath);
  const sizes = [16, 32, 48, 64, 128, 256, 512, 1024];
  const pngBySize = {};
  for (const size of sizes) {
    pngBySize[size] = await sharp(svg).resize(size, size)
      .png({ compressionLevel: 9, palette: true }).toBuffer();
  }
  mkdirSync(join(root, 'build'), { recursive: true });
  writeFileSync(outputs[0], pngBySize[1024]);
  writeFileSync(outputs[1], await pngToIco([16, 32, 48, 64, 128, 256].map(s => pngBySize[s])));
  writeFileSync(outputs[2], buildIcns(pngBySize));
  log('[assets] generated build/icon.png (1024), icon.ico, icon.icns from build/icon.svg');
}

export async function fetchAssets(root, force = false, log = console.log) {
  await fetchMediaPipe(root, force, log);
  await generateIcons(root, force, log);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const rootArg = args.indexOf('--root');
  const root = rootArg >= 0
    ? resolve(args[rootArg + 1])
    : resolve(dirname(fileURLToPath(import.meta.url)), '..');
  fetchAssets(root, args.includes('--force')).catch(err => {
    console.error(`[assets] FAILED: ${err.message}`);
    process.exit(1);
  });
}
