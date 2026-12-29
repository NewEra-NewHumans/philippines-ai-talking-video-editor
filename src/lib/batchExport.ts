/**
 * Browser media helpers shared by the batch pipeline:
 * probe a video file (duration/size/thumbnail), decode its audio, and
 * real-time WebM export of kept segments with burned subtitles + zoom
 * (canvas.captureStream + MediaRecorder — same approach as the single
 * editor export, but driven by an explicit segment list so a queue can
 * process files that are not loaded in the editor).
 *
 * Honest limit: export plays the kept segments in real time, sequentially.
 * Fast FFmpeg export is pending the desktop (Electron) integration.
 */
import type { Segment } from './silence';
import type { Aspect, Cue } from './types';
import { exportSize, keptDuration, type BatchResolution } from './batch';

export interface ProbedVideo { url: string; duration: number; w: number; h: number; thumb: string; }

export function probeVideo(file: File): Promise<ProbedVideo> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const tmp = document.createElement('video');
    tmp.src = url; tmp.muted = true; tmp.playsInline = true;
    tmp.onerror = () => reject(new Error('probe-failed'));
    tmp.onloadedmetadata = () => {
      const dur = tmp.duration, w = tmp.videoWidth, h = tmp.videoHeight;
      tmp.currentTime = Math.min(1, dur / 2 || 0);
      tmp.onseeked = () => {
        const cv = document.createElement('canvas');
        cv.width = 320; cv.height = Math.max(1, Math.round(320 * h / Math.max(1, w)));
        cv.getContext('2d')?.drawImage(tmp, 0, 0, cv.width, cv.height);
        resolve({ url, duration: dur, w, h, thumb: cv.toDataURL('image/jpeg', 0.7) });
      };
    };
  });
}

export async function decodeAudioFile(file: File): Promise<{ samples: Float32Array; sampleRate: number }> {
  const ctx = new AudioContext();
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    return { samples: new Float32Array(buf.getChannelData(0)), sampleRate: buf.sampleRate };
  } finally {
    ctx.close().catch(() => {});
  }
}

export interface ExportControl { paused: boolean; cancelled: boolean; }
export class ExportCancelledError extends Error {
  constructor() { super('export-cancelled'); this.name = 'ExportCancelledError'; }
}

export interface SegmentExportOptions {
  url: string;
  kept: Segment[];
  cues: Cue[];                    // source-time cues, burned when subtitlesEnabled
  subtitlesEnabled: boolean;
  aspect: Aspect;
  resolution: BatchResolution;
  zoom: number;                   // 1 = 100%
  subSize: number;
  subColor: string;
  subBottom: number;              // % from bottom
  control: ExportControl;
  onProgress?: (pct: number) => void;   // 0..100 across kept duration
  onAudioUnavailable?: () => void;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function drawSubtitle(ctx: CanvasRenderingContext2D, cv: HTMLCanvasElement, text: string,
  subSize: number, subColor: string, subBottom: number) {
  ctx.font = `800 ${Math.round(cv.width * subSize / 700)}px 'Segoe UI',sans-serif`;
  ctx.textAlign = 'center';
  ctx.lineWidth = 6; ctx.strokeStyle = '#000';
  const y = cv.height * (1 - subBottom / 100);
  text.split('\n').forEach((line, i) => {
    const ly = y + i * cv.width * 0.06;
    ctx.strokeText(line, cv.width / 2, ly);
    ctx.fillStyle = subColor;
    ctx.fillText(line, cv.width / 2, ly);
  });
}

/**
 * Play each kept segment into a canvas and record WebM. Audio is routed
 * only into the recording (not the speakers) so a long queue stays quiet.
 * Pause holds both the video and the recorder; cancel aborts promptly.
 */
export async function exportSegmentsWebM(opts: SegmentExportOptions): Promise<Blob> {
  const totalKept = keptDuration(opts.kept);
  if (!opts.kept.length || totalKept <= 0) throw new Error('no-kept-segments');
  const [cw, ch] = exportSize(opts.aspect, opts.resolution);
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const ctx = cv.getContext('2d')!;
  const v = document.createElement('video');
  v.src = opts.url; v.playsInline = true; v.preload = 'auto';
  await new Promise<void>((resolve, reject) => {
    v.onloadedmetadata = () => resolve();
    v.onerror = () => reject(new Error('probe-failed'));
  });

  const stream = cv.captureStream(30);
  let actx: AudioContext | null = null;
  let joinGain: GainNode | null = null;
  try {
    actx = new AudioContext();
    const src = actx.createMediaElementSource(v);
    const dest = actx.createMediaStreamDestination();
    // v0.7.5 join fade: 30 ms gain dip at every segment splice so the
    // recorded audio does not click / 卡顿 at cuts.
    joinGain = actx.createGain();
    src.connect(joinGain); joinGain.connect(dest); // recording only
    dest.stream.getAudioTracks().forEach(t => stream.addTrack(t));
    if (actx.state === 'suspended') await actx.resume().catch(() => {});
  } catch { opts.onAudioUnavailable?.(); }

  const mime = typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9' : 'video/webm';
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise<Blob>(res => { rec.onstop = () => res(new Blob(chunks, { type: 'video/webm' })); });

  let elapsedBefore = 0;
  try {
    rec.start(200);
    for (const seg of opts.kept) {
      if (opts.control.cancelled) throw new ExportCancelledError();
      await seekVideo(v, seg.start);
      await v.play();
      await new Promise<void>((resolve, reject) => {
        const draw = () => {
          if (opts.control.cancelled) { reject(new ExportCancelledError()); return; }
          if (opts.control.paused) {
            if (!v.paused) v.pause();
            if (rec.state === 'recording') rec.pause();
            setTimeout(draw, 200);
            return;
          }
          if (rec.state === 'paused') rec.resume();
          if (v.paused && !v.ended) v.play().catch(() => {});
          ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cw, ch);
          if (v.videoWidth) {
            const scale = Math.max(cw / v.videoWidth, ch / v.videoHeight) * opts.zoom;
            const w = v.videoWidth * scale, h = v.videoHeight * scale;
            ctx.drawImage(v, (cw - w) / 2, (ch - h) / 2, w, h);
          }
          if (opts.subtitlesEnabled) {
            const cue = opts.cues.find(c => v.currentTime >= c.start && v.currentTime <= c.end);
            if (cue) drawSubtitle(ctx, cv, cue.text, opts.subSize, opts.subColor, opts.subBottom);
          }
          const done = elapsedBefore + Math.max(0, Math.min(seg.end - seg.start, v.currentTime - seg.start));
          opts.onProgress?.(Math.min(100, Math.round(done / totalKept * 100)));
          if (joinGain && actx) {
            const remain = seg.end - v.currentTime;
            const into = v.currentTime - seg.start;
            const g = remain < 0.04 ? Math.max(0.02, remain / 0.04)
              : into < 0.04 ? Math.max(0.02, into / 0.04) : 1;
            joinGain.gain.setTargetAtTime(g, actx.currentTime, 0.008);
          }
          if (v.currentTime >= seg.end - 0.03 || v.ended) { resolve(); return; }
          requestAnimationFrame(draw);
        };
        draw();
      });
      v.pause();
      elapsedBefore += seg.end - seg.start;
      opts.onProgress?.(Math.min(100, Math.round(elapsedBefore / totalKept * 100)));
    }
  } finally {
    try { v.pause(); } catch { /* noop */ }
    if (rec.state !== 'inactive') rec.stop();
    if (actx) actx.close().catch(() => {});
    v.removeAttribute('src'); v.load();
  }
  const blob = await stopped;
  if (opts.control.cancelled) throw new ExportCancelledError();
  return blob;
}

function seekVideo(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise(resolve => {
    if (Math.abs(v.currentTime - t) < 0.05 && v.readyState >= 2) { resolve(); return; }
    const done = () => { v.removeEventListener('seeked', done); resolve(); };
    v.addEventListener('seeked', done);
    v.currentTime = t;
    setTimeout(done, 3000); // never hang the queue on a stuck seek
  });
}

export { sleep as batchSleep };
