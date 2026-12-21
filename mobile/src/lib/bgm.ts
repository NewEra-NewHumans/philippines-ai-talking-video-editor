/**
 * 移动端 BGM：程序合成曲目源自桌面版 src/lib/viral.ts（BGM_TRACKS +
 * renderBgmSamples，14 首、无版权素材、纯本地合成）；情绪分类/文件校验/
 * 淡入淡出包络源自桌面版 src/lib/bgm.ts。移动端适配：renderBgmSamples
 * 增加 fadeEnds 参数，循环播放时关掉首尾淡化以便无缝 loop。
 */

export interface BgmTrack {
  id: string; labelZh: string; labelEn: string; labelFil: string; mood: string;
  bpm: number; rootHz: number; progression: number[]; // semitone offsets of chord roots
  wave: 'piano' | 'pad' | 'pluck';
  minor?: boolean; // minor triad voicing (solemn/night moods)
}
export const BGM_TRACKS: BgmTrack[] = [
  { id: 'bgm-piano-calm', labelZh: '钢琴·宁静祷告', labelEn: 'Piano · Calm Prayer', labelFil: 'Piano · Mahinahong Panalangin', mood: 'prayer', bpm: 66, rootHz: 261.63, progression: [0, -4, 5, -2], wave: 'piano' },
  { id: 'bgm-pad-warm', labelZh: '氛围·温暖垫底', labelEn: 'Pad · Warm Underscore', labelFil: 'Pad · Mainit na Underscore', mood: 'warm', bpm: 60, rootHz: 220, progression: [0, 5, -4, 7], wave: 'pad' },
  { id: 'bgm-inspire', labelZh: '励志·晨光', labelEn: 'Inspiring · Morning Light', labelFil: 'Nakaka-inspire · Liwanag ng Umaga', mood: 'inspire', bpm: 84, rootHz: 293.66, progression: [0, 7, -3, 5], wave: 'pluck' },
  { id: 'bgm-hope', labelZh: '希望·缓缓上升', labelEn: 'Hope · Slow Rise', labelFil: 'Pag-asa · Mabagal na Pagtaas', mood: 'hope', bpm: 72, rootHz: 246.94, progression: [0, -2, 3, 7], wave: 'piano' },
  { id: 'bgm-night', labelZh: '夜晚·安睡', labelEn: 'Night · Rest', labelFil: 'Gabi · Pahinga', mood: 'night', bpm: 54, rootHz: 196, progression: [0, -4, -2, 5], wave: 'pad', minor: true },
  { id: 'bgm-joy', labelZh: '喜乐·轻快', labelEn: 'Joy · Light & Bright', labelFil: 'Kagalakan · Magaan at Maliwanag', mood: 'joy', bpm: 96, rootHz: 329.63, progression: [0, 5, 7, 5], wave: 'pluck' },
  { id: 'bgm-calm-river', labelZh: '宁静·溪流', labelEn: 'Calm · Quiet River', labelFil: 'Mahinahon · Tahimik na Ilog', mood: 'calm', bpm: 58, rootHz: 233.08, progression: [0, 5, 7, -4], wave: 'piano' },
  { id: 'bgm-calm-breath', labelZh: '宁静·呼吸', labelEn: 'Calm · Slow Breath', labelFil: 'Mahinahon · Mabagal na Paghinga', mood: 'calm', bpm: 52, rootHz: 174.61, progression: [0, -2, 5, 7], wave: 'pad' },
  { id: 'bgm-solemn-organ', labelZh: '庄重·圣殿', labelEn: 'Solemn · Sanctuary', labelFil: 'Mataimtim · Santuwaryo', mood: 'solemn', bpm: 56, rootHz: 196, progression: [0, -4, 3, -2], wave: 'pad', minor: true },
  { id: 'bgm-solemn-piano', labelZh: '庄重·沉思钢琴', labelEn: 'Solemn · Reflective Piano', labelFil: 'Mataimtim · Mapagnilay na Piano', mood: 'solemn', bpm: 62, rootHz: 220, progression: [0, 3, -4, 5], wave: 'piano', minor: true },
  { id: 'bgm-warm-home', labelZh: '温暖·回家', labelEn: 'Warm · Coming Home', labelFil: 'Mainit · Pag-uwi', mood: 'warm', bpm: 70, rootHz: 261.63, progression: [0, 7, 5, -2], wave: 'piano' },
  { id: 'bgm-inspire-rise', labelZh: '励志·攀登', labelEn: 'Inspiring · The Climb', labelFil: 'Nakaka-inspire · Ang Pag-akyat', mood: 'inspire', bpm: 92, rootHz: 311.13, progression: [0, 5, 7, 12], wave: 'pluck' },
  { id: 'bgm-joy-morning', labelZh: '喜乐·清晨敬拜', labelEn: 'Joy · Morning Worship', labelFil: 'Kagalakan · Pagsamba sa Umaga', mood: 'joy', bpm: 100, rootHz: 349.23, progression: [0, 7, 5, 7], wave: 'piano' },
  { id: 'bgm-prayer-night', labelZh: '祷告·夜祷', labelEn: 'Prayer · Night Watch', labelFil: 'Panalangin · Bantay sa Gabi', mood: 'prayer', bpm: 50, rootHz: 185, progression: [0, -4, -2, 3], wave: 'pad', minor: true },
];
const semi = (root: number, n: number) => root * Math.pow(2, n / 12);
/** Render a looping chord progression to mono samples. Pure synth, no samples. */
export function renderBgmSamples(track: BgmTrack, seconds: number, sampleRate = 22050, fadeEnds = true): Float32Array {
  const n = Math.floor(seconds * sampleRate);
  const out = new Float32Array(n);
  const barSec = 60 / track.bpm * 4; // one chord per bar
  const chord = track.minor ? [0, 3, 7, 12] : [0, 4, 7, 12]; // triad + octave
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const bar = Math.floor(t / barSec);
    const rootOff = track.progression[bar % track.progression.length];
    const barT = t - bar * barSec;
    let v = 0;
    for (let k = 0; k < chord.length; k++) {
      const f = semi(track.rootHz, rootOff + chord[k]);
      if (track.wave === 'pad') {
        const env = Math.min(1, barT / 0.8) * Math.min(1, (barSec - barT) / 0.8);
        v += 0.09 * env * (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(2 * Math.PI * f * 2 * t));
      } else {
        // piano/pluck: arpeggiated notes, exponential decay
        const step = 60 / track.bpm / 2;
        const idx = Math.floor(barT / step) % chord.length;
        if (k !== idx && !(track.wave === 'piano' && k === 0)) continue;
        const noteT = track.wave === 'piano' && k === 0 ? barT : barT - Math.floor(barT / step) * step;
        const decay = Math.exp(-noteT * (track.wave === 'piano' ? 2.2 : 4.5));
        v += 0.16 * decay * (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * f * 2 * t)
          + 0.12 * Math.sin(2 * Math.PI * f * 3 * t));
      }
    }
    // gentle loop crossfade at the very ends
    const fade = fadeEnds ? Math.min(1, t / 0.4, (seconds - t) / 0.4) : 1;
    out[i] = Math.max(-0.9, Math.min(0.9, v)) * Math.max(0, fade);
  }
  return out;
}

/* ---------------- 情绪分类（源自桌面版 bgm.ts） ---------------- */
export interface BgmMood { id: string; labelZh: string; labelEn: string; labelFil: string; }
export const BGM_MOODS: BgmMood[] = [
  { id: 'calm', labelZh: '宁静', labelEn: 'Calm', labelFil: 'Mahinahon' },
  { id: 'inspire', labelZh: '励志', labelEn: 'Inspiring', labelFil: 'Nakaka-inspire' },
  { id: 'warm', labelZh: '温暖', labelEn: 'Warm', labelFil: 'Mainit' },
  { id: 'solemn', labelZh: '庄重', labelEn: 'Solemn', labelFil: 'Mataimtim' },
  { id: 'joy', labelZh: '喜乐', labelEn: 'Joyful', labelFil: 'Masaya' },
  { id: 'night', labelZh: '夜晚', labelEn: 'Night', labelFil: 'Gabi' },
  { id: 'hope', labelZh: '希望', labelEn: 'Hopeful', labelFil: 'Umaasa' },
  { id: 'prayer', labelZh: '祷告', labelEn: 'Prayer', labelFil: 'Panalangin' },
];
export const moodLabel = (id: string, lang: 'zh-CN' | 'en' | 'fil' = 'zh-CN') => {
  const m = BGM_MOODS.find(x => x.id === id);
  return m ? (lang === 'zh-CN' ? m.labelZh : lang === 'fil' ? m.labelFil : m.labelEn) : id;
};

/** 一首合成曲目一个和弦循环的时长（秒），用作 loop 长度。纯函数。 */
export const bgmLoopSec = (track: BgmTrack) => (60 / track.bpm) * 4 * track.progression.length;

/* ---------------- 自定义音乐文件校验（源自桌面版 bgm.ts） ---------------- */
export const BGM_MAX_BYTES = 50 * 1024 * 1024;
export const BGM_FORMATS = ['mp3', 'wav', 'm4a', 'aac', 'ogg'] as const;
export interface BgmFileValidation { ok: boolean; format?: string; reason?: string; }
export function validateBgmFile(name: string, size: number): BgmFileValidation {
  const trimmed = (name || '').trim();
  const dot = trimmed.lastIndexOf('.');
  const ext = dot > 0 ? trimmed.slice(dot + 1).toLowerCase() : '';
  if (!ext || !(BGM_FORMATS as readonly string[]).includes(ext)) {
    return { ok: false, reason: `不支持的音频格式，仅支持 ${BGM_FORMATS.join('/')}` };
  }
  if (!isFinite(size) || size <= 0) return { ok: false, reason: '文件为空或大小无效' };
  if (size > BGM_MAX_BYTES) {
    return { ok: false, reason: `文件超过 50MB 上限（当前 ${(size / 1024 / 1024).toFixed(1)}MB）` };
  }
  return { ok: true, format: ext.toUpperCase() };
}

/* ---------------- 淡入淡出包络（源自桌面版 bgm.ts placementEnvelope） ---------------- */
/** t 时刻 BGM 包络 0..1：片头 fadeIn 秒淡入、片尾 fadeOut 秒淡出。纯函数。 */
export function bgmEnvelope(t: number, totalSec: number, fadeIn = 1, fadeOut = 2): number {
  if (!isFinite(t) || !isFinite(totalSec) || totalSec <= 0) return 0;
  if (t < 0 || t >= totalSec) return 0;
  const inGain = fadeIn > 0 ? t / fadeIn : 1;
  const outGain = fadeOut > 0 ? (totalSec - t) / fadeOut : 1;
  return Math.min(1, Math.max(0, Math.min(inGain, outGain)));
}
