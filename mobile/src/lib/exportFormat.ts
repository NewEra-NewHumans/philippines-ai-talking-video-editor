/**
 * 导出格式选择纯逻辑：按 MediaRecorder.isTypeSupported 探测结果选容器。
 * 优先 MP4（分享/相册兼容最好，iOS 与新 Android WebView 支持），
 * 其次 WebM；都不支持返回 null，界面必须明确报错、不得假装能导出。
 */
export interface ExportFormat { mime: string; ext: 'mp4' | 'webm'; label: string; }

const CANDIDATES: ExportFormat[] = [
  { mime: 'video/mp4;codecs="avc1.640028,mp4a.40.2"', ext: 'mp4', label: 'MP4 (H.264+AAC)' },
  { mime: 'video/mp4', ext: 'mp4', label: 'MP4' },
  { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', label: 'WebM (VP9+Opus)' },
  { mime: 'video/webm;codecs=vp8,opus', ext: 'webm', label: 'WebM (VP8+Opus)' },
  { mime: 'video/webm', ext: 'webm', label: 'WebM' },
];

export function pickExportFormat(
  isTypeSupported: ((mime: string) => boolean) | null | undefined,
): ExportFormat | null {
  if (typeof isTypeSupported !== 'function') return null;
  for (const c of CANDIDATES) {
    try { if (isTypeSupported(c.mime)) return c; } catch { /* 继续试下一个 */ }
  }
  return null;
}

/** 当前环境实际可用的导出格式（浏览器/WebView 探测）。 */
export function detectExportFormat(): ExportFormat | null {
  const MR = (globalThis as { MediaRecorder?: typeof MediaRecorder }).MediaRecorder;
  if (!MR || typeof MR.isTypeSupported !== 'function') return null;
  return pickExportFormat(m => MR.isTypeSupported(m));
}

/** 导出画布尺寸：按原视频宽高比，短边上限 720、长边上限 1280，偶数尺寸。纯函数。 */
export function exportCanvasSize(videoW: number, videoH: number): { width: number; height: number } {
  const w = Math.max(2, Math.floor(videoW) || 720);
  const h = Math.max(2, Math.floor(videoH) || 1280);
  const scale = Math.min(1, 720 / Math.min(w, h), 1280 / Math.max(w, h));
  const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
  return { width: even(w * scale), height: even(h * scale) };
}
