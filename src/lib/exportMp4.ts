import type { Aspect, Clip, Cue, TitleItem } from './types';
import { buildVoiceFilterChain, type AudioFxSettings } from './audioFx';

/**
 * Desktop FFmpeg MP4 export (v0.7.3 — wired to the Electron main process).
 *
 * The renderer builds the argument array here (pure, unit-tested) and sends
 * it to the `ffmpeg-export-job` IPC; main validates it against the same
 * allowlist as before, writes any temp files (ASS subtitles / generated
 * BGM WAVs) itself, substitutes their paths for placeholder tokens, spawns
 * the bundled ffmpeg-static binary and streams progress back.
 *
 * Included in the MP4: applied pause cuts (clip list), the denoise chain
 * (when applied), burned subtitles + titles (ASS/libass), BGM/SFX
 * placements mixed with volume/fades/loop.
 * NOT included (labeled in the UI, use WebM export for these): background
 * removal, stickers, B-roll inserts, keyframe zoom, filters/beauty,
 * transitions, BGM sidechain ducking.
 */
export type ExportResolution = '480p' | '720p' | '1080p' | '1440p';
/** v0.7.5 fast export: hardware encoder when the desktop probe finds one. */
export type VideoEncoder = 'libx264' | 'h264_nvenc' | 'h264_qsv' | 'h264_videotoolbox';
export const ENCODER_LABEL: Record<VideoEncoder, string> = {
  libx264: 'CPU (libx264 veryfast)', h264_nvenc: 'NVIDIA NVENC',
  h264_qsv: 'Intel Quick Sync', h264_videotoolbox: 'Apple VideoToolbox',
};
/** Encoder argument tail. Pure. CPU uses veryfast (was medium in ≤0.7.4). */
export function encoderArgs(enc: VideoEncoder): string[] {
  switch (enc) {
    case 'h264_nvenc': return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '19', '-b:v', '0'];
    case 'h264_qsv': return ['-c:v', 'h264_qsv', '-preset', 'veryfast', '-global_quality', '19'];
    case 'h264_videotoolbox': return ['-c:v', 'h264_videotoolbox', '-q:v', '65'];
    default: return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19'];
  }
}
/** Estimated seconds remaining from elapsed + percent. Pure. */
export function estimateEtaSec(elapsedSec: number, pct: number): number | null {
  if (!(elapsedSec > 0) || pct <= 1 || pct >= 100) return pct >= 100 ? 0 : null;
  return Math.max(0, elapsedSec * (100 - pct) / pct);
}
export const EXPORT_SIZES: Record<Aspect, Record<ExportResolution, [number, number]>> = {
  '9:16': { '480p': [480, 854], '720p': [720, 1280], '1080p': [1080, 1920], '1440p': [1440, 2560] },
  '16:9': { '480p': [854, 480], '720p': [1280, 720], '1080p': [1920, 1080], '1440p': [2560, 1440] },
  '1:1': { '480p': [480, 480], '720p': [720, 720], '1080p': [1080, 1080], '1440p': [1440, 1440] },
};

export interface ExportPlacement {
  inputIndex: number;
  start: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  loop: boolean;
  duration: number;
}
export interface Mp4ExportOptions {
  input: string;
  clips: Clip[];
  aspect: Aspect;
  resolution: ExportResolution;
  assToken: string | null;
  audioFx: AudioFxSettings;
  placements: ExportPlacement[];
  extraInputs: { path: string; loop: boolean }[];
  totalSec: number;
  output: string;
  /** v0.7.5: probed hardware encoder (default CPU veryfast). */
  encoder?: VideoEncoder;
  /** Source dimensions — enables scale-skip and the stream-copy fast path. */
  sourceW?: number; sourceH?: number; sourceDuration?: number;
  /** Center zoom 1..1.6 (batch recipe); applied as scale+crop. */
  zoom?: number;
  /** Per-clip audio fade at joins, ms (default 30, 0 = hard splice). */
  crossfadeMs?: number;
}

/**
 * Escape a filesystem path for use inside an ffmpeg filter argument
 * (subtitles='...'). Windows: C:\Users\a b\subs.ass -> C\:/Users/a b/subs.ass
 */
export function escapeFilterPath(path: string): string {
  return path
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

const f3 = (n: number) => Math.max(0, n).toFixed(3);

/** Build the full ffmpeg argument array for desktop MP4 export. Pure. */
export function buildMp4ExportCommand(o: Mp4ExportOptions): string[] {
  const clips = o.clips.length ? o.clips
    : [{ id: 'all', name: '', in: 0, out: o.totalSec, transition: 'None', transitionDur: 0 }];
  const [w, h] = EXPORT_SIZES[o.aspect][o.resolution];
  /* Stream-copy fast path: nothing to change (single full-length clip,
     no burned subtitles/titles, no denoise, no BGM, no zoom, source
     already exactly the target size) — remux instead of re-encoding.
     This is the single biggest export speedup and is lossless. */
  const zoom = Math.min(1.6, Math.max(1, o.zoom ?? 1));
  if (clips.length === 1 && clips[0].in <= 0.01
    && o.sourceDuration && clips[0].out >= o.sourceDuration - 0.05
    && !o.assToken && !o.audioFx.enabled && o.audioFx.volumeStabilize === false && !o.placements.length
    && zoom === 1 && o.sourceW === w && o.sourceH === h) {
    return ['ffmpeg', '-y', '-i', o.input, '-map', '0:v:0', '-map', '0:a:0?',
      '-c', 'copy', '-movflags', '+faststart', o.output];
  }
  const parts: string[] = [];
  const labels: string[] = [];
  clips.forEach((c, i) => {
    parts.push(`[0:v]trim=start=${f3(c.in)}:end=${f3(c.out)},setpts=PTS-STARTPTS[v${i}]`);
    // 30 ms raised fades at every join: hard splices click / 卡顿 (v0.7.5).
    const fadeSec = Math.min(0.04, Math.max(0, (o.crossfadeMs ?? 30) / 1000));
    const clipDur = Math.max(0.05, c.out - c.in);
    let achain = `[0:a]atrim=start=${f3(c.in)}:end=${f3(c.out)},asetpts=PTS-STARTPTS`;
    if (fadeSec > 0 && clipDur > fadeSec * 3) {
      if (i > 0) achain += `,afade=t=in:st=0:d=${f3(fadeSec)}`;
      if (i < clips.length - 1) achain += `,afade=t=out:st=${f3(clipDur - fadeSec)}:d=${f3(fadeSec)}`;
    }
    parts.push(`${achain}[a${i}]`);
    labels.push(`[v${i}][a${i}]`);
  });
  parts.push(`${labels.join('')}concat=n=${clips.length}:v=1:a=1[vcat][acat]`);
  // Skip scale/pad entirely when the source is already the target size
  // (no pointless resampling); same-aspect sources scale without pad.
  let vchain: string;
  if (o.sourceW === w && o.sourceH === h && zoom === 1) {
    vchain = '[vcat]setsar=1,fps=30';
  } else if (zoom > 1) {
    const zw = Math.round(w * zoom / 2) * 2, zh = Math.round(h * zoom / 2) * 2;
    vchain = `[vcat]scale=${zw}:${zh}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,fps=30`;
  } else if (o.sourceW && o.sourceH
    && Math.abs(o.sourceW / o.sourceH - w / h) < 0.01) {
    vchain = `[vcat]scale=${w}:${h},setsar=1,fps=30`;
  } else {
    vchain = `[vcat]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30`;
  }
  if (o.assToken) vchain += `,subtitles='${escapeFilterPath(o.assToken)}'`;
  vchain += '[vout]';
  parts.push(vchain);

  const voice = buildVoiceFilterChain(o.audioFx); // denoise and/or 音量稳定 (v0.7.7)
  parts.push(`[acat]${voice}[voice]`);

  const mixLabels = ['[voice]'];
  o.placements.forEach((pl, i) => {
    const dur = pl.loop
      ? Math.max(0.1, o.totalSec - pl.start)
      : Math.max(0.1, Math.min(pl.duration, o.totalSec - pl.start));
    let chain = `[${pl.inputIndex}:a]atrim=start=0:end=${f3(dur)},asetpts=PTS-STARTPTS`;
    chain += `,volume=${Math.min(1, Math.max(0, pl.volume)).toFixed(3)}`;
    if (pl.fadeIn > 0) chain += `,afade=t=in:st=0:d=${f3(pl.fadeIn)}`;
    if (pl.fadeOut > 0 && dur > pl.fadeOut)
      chain += `,afade=t=out:st=${f3(dur - pl.fadeOut)}:d=${f3(pl.fadeOut)}`;
    chain += `,adelay=${Math.round(pl.start * 1000)}:all=1,aresample=48000[pl${i}]`;
    parts.push(chain);
    mixLabels.push(`[pl${i}]`);
  });
  if (mixLabels.length > 1) {
    parts.push(`${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95:level=false[aout]`);
  } else {
    parts.push('[voice]anull[aout]');
  }

  const args: string[] = ['ffmpeg', '-y', '-i', o.input];
  for (const extra of o.extraInputs) {
    if (extra.loop) args.push('-stream_loop', '-1');
    args.push('-i', extra.path);
  }
  args.push(
    '-filter_complex', parts.join(';'),
    '-map', '[vout]', '-map', '[aout]',
    ...encoderArgs(o.encoder ?? 'libx264'), '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000',
    '-movflags', '+faststart',
    '-t', f3(o.totalSec),
    o.output,
  );
  return args;
}

/* ---------------- ASS subtitles + titles for burn-in ---------------- */
const assTime = (s: number) => {
  s = Math.max(0, s);
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = Math.floor(s % 60);
  const cs = Math.floor((s % 1) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
};
const assEscape = (text: string) => text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}')
  .replace(/\r?\n/g, '\\N');
/** #rrggbb -> ASS &HAABBGGRR (alpha 00 = opaque). */
export function hexToAssColor(hex: string): string {
  const m = String(hex || '').match(/^#?([0-9a-f]{6})$/i);
  if (!m) return '&H00FFFFFF';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const hx = (v: number) => v.toString(16).padStart(2, '0').toUpperCase();
  return `&H00${hx(b)}${hx(g)}${hx(r)}`;
}
export interface AssOptions {
  width: number; height: number;
  subColor: string; subBottomPct: number; subStyle: string;
}
/**
 * Build an ASS file burning timeline cues + titles. Cue times must already
 * be timeline times (caller remaps). Titles render as boxed bold text near
 * their yPct (approximation of the preview banner — labeled in UI).
 */
export function buildAssSubtitles(cues: Cue[], titles: TitleItem[], o: AssOptions): string {
  const fontSize = Math.round(o.height * (o.subStyle === 'viral' ? 0.042 : 0.036));
  const marginV = Math.round(o.height * o.subBottomPct / 100);
  const primary = o.subStyle === 'viral' ? hexToAssColor('#ffe600') : hexToAssColor(o.subColor);
  const lines: string[] = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${o.width}`,
    `PlayResY: ${o.height}`,
    'WrapStyle: 0',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Sub,Segoe UI,${fontSize},${primary},&H000000FF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,${Math.max(2, Math.round(fontSize / 9))},1,2,40,40,${marginV},1`,
    `Style: Title,Segoe UI,${Math.round(o.height * 0.045)},&H00FFFFFF,&H000000FF,&H00000000,&H96000000,-1,0,0,0,100,100,0,0,3,6,0,8,40,40,${Math.round(o.height * 0.06)},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  for (const c of [...cues].sort((a, b) => a.start - b.start)) {
    if (c.end <= c.start || !c.text.trim()) continue;
    lines.push(`Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Sub,,0,0,0,,${assEscape(c.text.trim())}`);
  }
  for (const ti of titles) {
    if (ti.end <= ti.start || !ti.text.trim()) continue;
    const y = Math.round(o.height * Math.min(90, Math.max(5, ti.yPct)) / 100);
    const fs = Math.round(o.height * 0.045 * Math.min(1.6, Math.max(0.5, ti.scale)));
    lines.push(`Dialogue: 1,${assTime(ti.start)},${assTime(ti.end)},Title,,0,0,0,,{\\an8\\pos(${Math.round(o.width / 2)},${y})\\fs${fs}}${assEscape(ti.text.trim())}`);
  }
  return lines.join('\n') + '\n';
}
