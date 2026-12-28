/**
 * Background removal + auto reframe — pure math/pixel logic (unit-tested),
 * plus bundled MediaPipe Tasks Vision loaders (local assets, fully offline).
 *
 * - Chroma key: pure canvas pixel processing, works offline, no download.
 * - AI person segmentation / face detection: MediaPipe bundled in
 *   public/mediapipe and loaded from disk (offline); callers must still
 *   fall back to chroma key with a clear status when loading fails.
 */

export type BgMode = 'none' | 'chroma' | 'ai';
export type BgReplacement = 'transparent' | 'color' | 'blur' | 'image';
export interface BackgroundSettings {
  mode: BgMode;
  keyColor: string;        // hex, default green
  tolerance: number;       // 0..1 chroma distance considered background
  feather: number;         // 0..1 soft edge width
  spill: number;           // 0..1 spill suppression strength
  replacement: BgReplacement;
  bgColor: string;
  bgImageUrl: string;      // object URL of uploaded background (not persisted)
  reframeEnabled: boolean;
  reframeStrength: number; // 0..1
  // v0.7.3 edge refinement (AI mask + chroma)
  maskFeather: number;     // 0..1 edge feather (blur) width
  edgeAdjust: number;      // -1..1 shrink(-)/expand(+) the person edge
  hairProtect: number;     // 0..1 higher keeps fine hair (lower threshold)
}
export const defaultBackground = (): BackgroundSettings => ({
  mode: 'none', keyColor: '#00b140', tolerance: 0.32, feather: 0.18, spill: 0.6,
  replacement: 'color', bgColor: '#1d2233', bgImageUrl: '',
  reframeEnabled: false, reframeStrength: 0.7,
  maskFeather: 0.35, edgeAdjust: 0, hairProtect: 0.7,
});
/** Coerce untrusted/legacy background JSON. */
export function coerceBackground(raw: any): BackgroundSettings {
  const d = defaultBackground();
  if (!raw || typeof raw !== 'object') return d;
  const num = (v: any, fb: number, lo: number, hi: number) =>
    typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb;
  return {
    mode: ['none', 'chroma', 'ai'].includes(raw.mode) ? raw.mode : d.mode,
    keyColor: typeof raw.keyColor === 'string' ? raw.keyColor.slice(0, 16) : d.keyColor,
    tolerance: num(raw.tolerance, d.tolerance, 0, 1),
    feather: num(raw.feather, d.feather, 0, 1),
    spill: num(raw.spill, d.spill, 0, 1),
    replacement: ['transparent', 'color', 'blur', 'image'].includes(raw.replacement) ? raw.replacement : d.replacement,
    bgColor: typeof raw.bgColor === 'string' ? raw.bgColor.slice(0, 16) : d.bgColor,
    bgImageUrl: '',
    reframeEnabled: raw.reframeEnabled === true,
    reframeStrength: num(raw.reframeStrength, d.reframeStrength, 0, 1),
    maskFeather: num(raw.maskFeather, d.maskFeather, 0, 1),
    edgeAdjust: num(raw.edgeAdjust, d.edgeAdjust, -1, 1),
    hairProtect: num(raw.hairProtect, d.hairProtect, 0, 1),
  };
}
/**
 * Map edge settings to concrete mask parameters. Pure.
 * hairProtect 1 -> threshold 0.25 (keep faint hair strands);
 * hairProtect 0 -> threshold 0.65 (hard cut, cleaner background).
 * edgeAdjust ±1 -> ±3 morphology iterations at mask resolution.
 * maskFeather 1 -> blur radius 4 (mask pixels).
 */
export function maskEdgeParams(bg: Pick<BackgroundSettings, 'maskFeather' | 'edgeAdjust' | 'hairProtect'>) {
  const hair = Math.min(1, Math.max(0, bg.hairProtect ?? 0.7));
  const feather = Math.min(1, Math.max(0, bg.maskFeather ?? 0.35));
  const edge = Math.min(1, Math.max(-1, bg.edgeAdjust ?? 0));
  return {
    threshold: Math.round((0.65 - hair * 0.4) * 1000) / 1000,
    ramp: 0.08 + feather * 0.3,          // soft alpha ramp width around threshold
    morphIters: Math.round(edge * 3),    // + dilate / - erode
    blurRadius: Math.round(feather * 4),
  };
}
/**
 * Process a person-probability mask (0..1) into an alpha mask (0..1):
 * threshold+ramp (hair protection) -> dilate/erode (edge adjust) ->
 * box blur (feather). Pure, unit-tested; runs at mask resolution.
 */
export function processMask(mask: ArrayLike<number>, w: number, h: number,
  bg: Pick<BackgroundSettings, 'maskFeather' | 'edgeAdjust' | 'hairProtect'>): Float32Array {
  const { threshold, ramp, morphIters, blurRadius } = maskEdgeParams(bg);
  let cur = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const v = mask[i] > 1 ? mask[i] / 255 : mask[i];
    cur[i] = Math.min(1, Math.max(0, (v - (threshold - ramp / 2)) / ramp));
  }
  const morph = (src: Float32Array, dilate: boolean) => {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let best = src[y * w + x];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const v = src[ny * w + nx];
        best = dilate ? Math.max(best, v) : Math.min(best, v);
      }
      out[y * w + x] = best;
    }
    return out;
  };
  for (let i = 0; i < Math.abs(morphIters); i++) cur = morph(cur, morphIters > 0);
  if (blurRadius > 0) {
    // separable box blur, two passes ≈ gaussian feather
    for (let pass = 0; pass < 2; pass++) {
      const tmp = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let sum = 0, n = 0;
        for (let dx = -blurRadius; dx <= blurRadius; dx++) {
          const nx = x + dx; if (nx < 0 || nx >= w) continue;
          sum += cur[y * w + nx]; n++;
        }
        tmp[y * w + x] = sum / n;
      }
      const out = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let sum = 0, n = 0;
        for (let dy = -blurRadius; dy <= blurRadius; dy++) {
          const ny = y + dy; if (ny < 0 || ny >= h) continue;
          sum += tmp[ny * w + x]; n++;
        }
        out[y * w + x] = sum / n;
      }
      cur = out;
    }
  }
  return cur;
}
/** Chroma parameters adjusted by the same edge sliders. Pure. */
export function chromaEdgeParams(bg: BackgroundSettings): { tolerance: number; feather: number } {
  const hair = Math.min(1, Math.max(0, bg.hairProtect ?? 0.7));
  const edge = Math.min(1, Math.max(-1, bg.edgeAdjust ?? 0));
  return {
    // hairProtect keeps more edge pixels (lower tolerance); expand does too
    tolerance: Math.min(0.9, Math.max(0.02, bg.tolerance - (hair - 0.5) * 0.12 - edge * 0.08)),
    feather: Math.min(0.8, Math.max(0.01, bg.feather + (bg.maskFeather ?? 0.35) * 0.25)),
  };
}

export function hexToRgb(hex: string): [number, number, number] {
  const m = hex.replace('#', '').match(/^([0-9a-f]{6})$/i);
  if (!m) return [0, 177, 64];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Chroma-key alpha for one pixel. Distance is measured in normalized RGB;
 * alpha ramps from 0 (within tolerance) to 255 (beyond tolerance+feather).
 */
export function chromaAlpha(r: number, g: number, b: number,
  key: [number, number, number], tolerance: number, feather: number): number {
  const dr = (r - key[0]) / 255, dg = (g - key[1]) / 255, db = (b - key[2]) / 255;
  const dist = Math.sqrt(dr * dr + dg * dg + db * db) / Math.sqrt(3); // 0..1
  if (dist <= tolerance) return 0;
  if (feather <= 0.001 || dist >= tolerance + feather) return 255;
  return Math.round(255 * (dist - tolerance) / feather);
}

/**
 * Apply chroma key in place to RGBA pixel data, with spill suppression:
 * pixels near the key color have their dominant key channel pulled toward
 * the average of the other two, removing the green/blue fringe.
 */
export function applyChromaKey(data: Uint8ClampedArray, keyHex: string,
  tolerance: number, feather: number, spill: number): void {
  const key = hexToRgb(keyHex);
  const keyIdx = key.indexOf(Math.max(...key)); // dominant channel of key color
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const a = chromaAlpha(r, g, b, key, tolerance, feather);
    data[i + 3] = Math.min(data[i + 3], a);
    if (spill > 0 && a > 0) {
      const chans = [r, g, b];
      const others = chans.filter((_, idx) => idx !== keyIdx);
      const avg = (others[0] + others[1]) / 2;
      if (chans[keyIdx] > avg) {
        chans[keyIdx] = Math.round(chans[keyIdx] - (chans[keyIdx] - avg) * spill * (a === 255 ? 0.35 : 0.85));
        data[i] = chans[0]; data[i + 1] = chans[1]; data[i + 2] = chans[2];
      }
    }
  }
}

/** Apply a segmentation mask (0..1 person probability per pixel) as alpha. */
export function applyMaskAlpha(data: Uint8ClampedArray, mask: ArrayLike<number>,
  maskW: number, maskH: number, imgW: number, imgH: number,
  edge?: Pick<BackgroundSettings, 'maskFeather' | 'edgeAdjust' | 'hairProtect'>): void {
  const processed = edge ? processMask(mask, maskW, maskH, edge) : null;
  for (let y = 0; y < imgH; y++) {
    const my = Math.min(maskH - 1, Math.floor(y / imgH * maskH));
    for (let x = 0; x < imgW; x++) {
      const mx = Math.min(maskW - 1, Math.floor(x / imgW * maskW));
      const v = processed ? processed[my * maskW + mx] : mask[my * maskW + mx];
      const a = v > 1 ? v : v * 255; // accept 0..1 floats or 0..255 bytes
      const i = (y * imgW + x) * 4;
      data[i + 3] = Math.min(data[i + 3], Math.max(0, Math.min(255, Math.round(a))));
    }
  }
}

/* ---------------- auto reframe math ---------------- */
export interface CenterSample { time: number; cx: number; cy: number; } // cx/cy 0..1 of source frame

/** Exponential smoothing of subject centers (alpha 0..1, higher = follows faster). */
export function smoothCenters(samples: CenterSample[], alpha = 0.35): CenterSample[] {
  if (!samples.length) return [];
  const out: CenterSample[] = [];
  let cx = samples[0].cx, cy = samples[0].cy;
  for (const s of samples) {
    cx += (s.cx - cx) * alpha;
    cy += (s.cy - cy) * alpha;
    out.push({ time: s.time, cx, cy });
  }
  return out;
}

export interface CropRect { x: number; y: number; w: number; h: number; } // fractions of source
/**
 * Crop rectangle (fractions) that frames targetAspect around the subject
 * center, clamped inside the source with a safe margin. strength blends
 * between the centered crop (0) and fully subject-centered (1).
 */
export function computeCrop(srcW: number, srcH: number, targetAspect: number,
  center: { cx: number; cy: number }, strength = 1, margin = 0.04): CropRect {
  const srcAspect = srcW / Math.max(1, srcH);
  let w: number, h: number;
  if (targetAspect < srcAspect) { h = 1; w = targetAspect / srcAspect; }
  else { w = 1; h = srcAspect / targetAspect; }
  const cx = 0.5 + (center.cx - 0.5) * strength;
  const cy = 0.5 + (center.cy - 0.5) * strength;
  const clamp = (v: number, size: number) => {
    const lo = Math.min(margin, (1 - size) / 2), hi = Math.max(lo, 1 - size - lo);
    return Math.min(hi, Math.max(lo, v));
  };
  return { x: clamp(cx - w / 2, w), y: clamp(cy - h / 2, h), w, h };
}

/**
 * Convert smoothed centers into editor keyframes (scale + x/y px offsets,
 * matching the existing keyframe transform). Scale zooms so the crop fills
 * the target frame; x/y shift the subject toward center.
 */
export function reframeKeyframes(samples: CenterSample[], srcW: number, srcH: number,
  targetAspect: number, strength = 0.7): { time: number; scale: number; x: number; y: number }[] {
  const srcAspect = srcW / Math.max(1, srcH);
  const ratio = Math.max(srcAspect / targetAspect, targetAspect / srcAspect);
  const scale = Math.min(1.6, Math.max(1, Math.sqrt(ratio)));
  return samples.map(s => ({
    time: s.time,
    scale: Math.round(scale * 1000) / 1000,
    x: Math.round(Math.max(-160, Math.min(160, -(s.cx - 0.5) * 320 * strength))),
    y: Math.round(Math.max(-120, Math.min(120, -(s.cy - 0.38) * 200 * strength))),
  }));
}

/* ---------------- MediaPipe loaders (BUNDLED, offline) ----------------
 * Local-only deployment: vision_bundle.mjs + WASM + .tflite models ship in
 * public/mediapipe (Apache-2.0, see public/mediapipe/LICENSE-NOTICE.txt)
 * and load from disk. No CDN, no per-use download. */
const assetUrl = (rel: string) => new URL(`mediapipe/${rel}`, document.baseURI).href;
const VISION_BUNDLE = () => assetUrl('vision_bundle.mjs');
const VISION_WASM = () => assetUrl('wasm');
const SEGMENTER_MODEL = () => assetUrl('models/selfie_segmenter.tflite');
const FACE_MODEL = () => assetUrl('models/blaze_face_short_range.tflite');

let visionModule: any = null;
async function loadVision(): Promise<any> {
  if (!visionModule) {
    // @vite-ignore — bundled local asset, resolved against the page URL.
    visionModule = await import(/* @vite-ignore */ VISION_BUNDLE());
  }
  return visionModule;
}
async function fileset() {
  const vision = await loadVision();
  const fs = await vision.FilesetResolver.forVisionTasks(VISION_WASM());
  return { vision, fs };
}
/** Create a selfie segmenter (VIDEO mode) from bundled local assets. */
export async function createSegmenter(): Promise<any> {
  const { vision, fs } = await fileset();
  const opts = (delegate: string) => ({
    baseOptions: { modelAssetPath: SEGMENTER_MODEL(), delegate },
    runningMode: 'VIDEO', outputCategoryMask: false, outputConfidenceMasks: true,
  });
  try { return await vision.ImageSegmenter.createFromOptions(fs, opts('GPU')); }
  catch { return await vision.ImageSegmenter.createFromOptions(fs, opts('CPU')); }
}
/** Create a face detector (IMAGE mode, for sampling frames) from bundled assets. */
export async function createFaceDetector(): Promise<any> {
  const { vision, fs } = await fileset();
  const opts = (delegate: string) => ({
    baseOptions: { modelAssetPath: FACE_MODEL(), delegate },
    runningMode: 'IMAGE', minDetectionConfidence: 0.4,
  });
  try { return await vision.FaceDetector.createFromOptions(fs, opts('GPU')); }
  catch { return await vision.FaceDetector.createFromOptions(fs, opts('CPU')); }
}
