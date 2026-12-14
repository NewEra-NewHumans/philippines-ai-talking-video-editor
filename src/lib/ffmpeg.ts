import type { Clip, Aspect } from './types';
/**
 * Desktop FFmpeg export path (Electron main process, pending integration).
 * Builds a real ffmpeg command that trims kept clips, concatenates them,
 * burns subtitles and scales to the target aspect. The browser build exports
 * WebM via MediaRecorder instead; MP4 export runs through this builder once
 * the Electron side spawns the bundled ffmpeg binary.
 */
export function buildFfmpegCommand(input: string, clips: Clip[], aspect: Aspect, srtPath: string | null, output: string): string[] {
  const size = aspect === '9:16' ? '1080:1920' : aspect === '1:1' ? '1080:1080' : '1920:1080';
  const parts: string[] = []; const labels: string[] = [];
  clips.forEach((c, i) => {
    parts.push(`[0:v]trim=start=${c.in.toFixed(3)}:end=${c.out.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`);
    parts.push(`[0:a]atrim=start=${c.in.toFixed(3)}:end=${c.out.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
    labels.push(`[v${i}][a${i}]`);
  });
  let chain = `${labels.join('')}concat=n=${clips.length}:v=1:a=1[vcat][acat]`;
  chain += `;[vcat]scale=${size}:force_original_aspect_ratio=decrease,pad=${size}:(ow-iw)/2:(oh-ih)/2${srtPath ? `,subtitles='${srtPath}'` : ''}[vout]`;
  parts.push(chain);
  return ['ffmpeg','-y','-i',input,'-filter_complex',parts.join(';'),'-map','[vout]','-map','[acat]','-c:v','libx264','-preset','medium','-crf','19','-c:a','aac','-b:a','192k',output];
}
const CATS: [string, string[]][] = [
  ['Funny', ['funny','laugh','haha','comedy','meme']], ['Surprise', ['surprise','wow','shock','gasp']],
  ['Pop', ['pop','bubble','click-pop']], ['Whoosh', ['whoosh','swoosh','swipe']],
  ['Transition', ['transition','riser','sweep']], ['Dramatic', ['dramatic','drama','tension','sting']],
  ['Applause', ['applause','clap','cheer']], ['Emotional', ['emotional','sad','piano','soft']],
  ['Cinematic', ['cinematic','epic','trailer']], ['Background Music', ['music','bgm','beat','instrumental','lofi']],
  ['Notification', ['notification','ding','bell','alert']], ['Impact', ['impact','hit','boom','slam']],
  ['Click', ['click','tap','button']],
];
/** Heuristic filename categorization — NOT AI classification. Labeled as such in UI. */
export function heuristicCategory(name: string): { category: string; keywords: string } {
  const low = name.toLowerCase();
  for (const [cat, keys] of CATS) if (keys.some(k => low.includes(k))) return { category: cat, keywords: keys.filter(k=>low.includes(k)).join(', ') };
  return { category: 'Uncategorized', keywords: '' };
}
