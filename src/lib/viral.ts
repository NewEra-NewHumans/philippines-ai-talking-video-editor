/**
 * v0.6.0 P0+P1+P2 — 「爆款口播」一键配方 + 内置素材生态 + 语义 B-roll / AI 生图接入层.
 *
 * Target-effect parameters measured from Maria's edited reference video
 * (目标效果差距分析.md): pauses cut hard (265s→229s, >0.5s pauses 29→2),
 * yellow/black-outline 2–4 word subtitles at 65–75% frame height + white
 * serif emphasis sentences, ~17 B-roll switches per 229s (split/full),
 * loudness raised, ~120% framing.
 *
 * Honesty rules: built-in BGM/scene assets are procedurally generated in
 * this file (no copyrighted material, NOT AI-generated photos) and labeled
 * as such in the UI. AI image generation only runs with the user's own API
 * key, default OFF; without a key the UI says 待接入 and falls back to the
 * built-in scene assets — never fakes a generated image.
 */
import type { BrollItem, Cue } from './types';
import { uid } from './types';

/* ---------------- P0: viral recipe constants ---------------- */
export const VIRAL_RECIPE = {
  // Measured on Maria's original (265s): 0.4/0.08/75 over-cuts to 199.9s;
  // 0.4/0.15/65 lands at 226.3s ≈ reference film 228.8s, 1 silence ≥0.5s left.
  qikou: { minPauseSec: 0.4, breathingPaddingSec: 0.15, noiseSensitivity: 65 },
  baseScale: 1.2,                 // 构图放大 120%
  aspect: '9:16' as const,
  // Reference film measured -26.6 LUFS integrated (quiet); platform
  // publishing guidance is ≈ -16 LUFS, so the recipe targets -16
  // (RMS-dBFS approximation used by audioFx normalization).
  targetLoudnessDb: -16,
  bgmVolume: 0.16,                // pad under voice; ducking lowers further
  bgmDucking: 0.65,
};
export interface SubtitlePreset {
  id: 'viral' | 'emphasis';
  color: string; stroke: string; strokeWidth: number;
  sizePx: number;            // at ~360px-wide preview frame
  bottomPct: number;         // distance from bottom; viral sits at 65–75% height
  fontFamily: string; fontWeight: number;
}
export const SUBTITLE_PRESETS: Record<'viral' | 'emphasis', SubtitlePreset> = {
  viral: {
    id: 'viral', color: '#ffe600', stroke: '#000000', strokeWidth: 3,
    sizePx: 40, bottomPct: 26, // ≈70% frame height
    fontFamily: "'Segoe UI', 'PingFang SC', sans-serif", fontWeight: 900,
  },
  emphasis: {
    id: 'emphasis', color: '#ffffff', stroke: '#000000', strokeWidth: 2,
    sizePx: 34, bottomPct: 34, // ≈62% frame height, whole sentence
    fontFamily: "Georgia, 'Times New Roman', serif", fontWeight: 700,
  },
};

/** Emphasis-sentence heuristic: question or short exclamatory/golden line. */
export function isEmphasisCue(text: string): boolean {
  const t = text.trim();
  if (/[?？]["'”’)]?$/.test(t)) return true;
  if (/[!！]["'”’)]?$/.test(t) && t.split(/\s+/).length <= 14) return true;
  return /\b(mahal ka ni jesus|amen|hallelujah)\b/i.test(t)
    && t.split(/\s+/).length <= 8;
}

/**
 * Short-phrase subtitle mode (reference film: 2–4 words per cue, ≤1.2s).
 * Uses word timings when present; otherwise splits text and distributes
 * time proportionally. Emphasis sentences stay whole with style='emphasis'.
 */
export function shortPhraseCues(cues: Cue[], maxWords = 4, maxDur = 1.2): Cue[] {
  const out: Cue[] = [];
  for (const cue of cues) {
    if (isEmphasisCue(cue.text)) { out.push({ ...cue, style: 'emphasis' }); continue; }
    const words = cue.words?.length
      ? cue.words
      : cue.text.split(/\s+/).filter(Boolean).map((word, i, arr) => ({
          word,
          start: cue.start + (cue.end - cue.start) * (i / Math.max(1, arr.length)),
          end: cue.start + (cue.end - cue.start) * ((i + 1) / Math.max(1, arr.length)),
        }));
    if (!words.length) { out.push({ ...cue, style: 'viral' }); continue; }
    let cur: typeof words = [];
    const flush = () => {
      if (!cur.length) return;
      out.push({
        ...cue, id: uid(),
        start: cur[0].start,
        end: Math.max(cur[cur.length - 1].end, cur[0].start + 0.3),
        text: cur.map(w => w.word).join(' ').replace(/\s+([,.!?…])/g, '$1'),
        words: [...cur], style: 'viral',
      });
      cur = [];
    };
    for (const w of words) {
      const dur = cur.length ? w.end - cur[0].start : 0;
      if (cur.length && (cur.length >= maxWords || dur > maxDur)) flush();
      cur.push(w);
      if (/[.!?…]["'”’)]?$/.test(w.word) && cur.length >= 2) flush();
    }
    flush();
  }
  return out.sort((a, b) => a.start - b.start);
}

/* ---------------- P1: built-in scene assets (procedural, honest) ---------------- */
export interface SceneAsset {
  id: string; theme: string; labelZh: string; labelEn: string; labelFil: string;
  emoji: string; colors: [string, string, string]; // sky / mid / ground
}
export const SCENE_ASSETS: SceneAsset[] = [
  { id: 'scene-prayer', theme: 'prayer', labelZh: '祈祷', labelEn: 'Prayer', labelFil: 'Panalangin', emoji: '🙏', colors: ['#2b3a67', '#7a5c9e', '#1c2340'] },
  { id: 'scene-sermon', theme: 'sermon', labelZh: '讲道敬拜', labelEn: 'Sermon & worship', labelFil: 'Sermon at pagsamba', emoji: '🕊️', colors: ['#3a2b5c', '#b07d4f', '#241a3d'] },
  { id: 'scene-bible', theme: 'bible', labelZh: '圣经阅读', labelEn: 'Bible reading', labelFil: 'Pagbabasa ng Bibliya', emoji: '📖', colors: ['#4a3520', '#a67c52', '#2e2013'] },
  { id: 'scene-family', theme: 'family', labelZh: '家庭团聚', labelEn: 'Family', labelFil: 'Pamilya', emoji: '👨‍👩‍👧', colors: ['#7a4a2b', '#d99a5c', '#4d2d17'] },
  { id: 'scene-home', theme: 'home', labelZh: '家居日常', labelEn: 'Home life', labelFil: 'Buhay sa bahay', emoji: '🏠', colors: ['#5c4a7a', '#c9a86a', '#382c4d'] },
  { id: 'scene-nature', theme: 'nature', labelZh: '自然山野', labelEn: 'Nature', labelFil: 'Kalikasan', emoji: '🌄', colors: ['#2e5c4f', '#7fb069', '#1d3d34'] },
  { id: 'scene-light', theme: 'light', labelZh: '光芒希望', labelEn: 'Light & hope', labelFil: 'Liwanag at pag-asa', emoji: '🌅', colors: ['#8a5a2b', '#f2c14e', '#5c3a17'] },
  { id: 'scene-city', theme: 'city', labelZh: '城市生活', labelEn: 'City life', labelFil: 'Buhay sa lungsod', emoji: '🌆', colors: ['#2b3a5c', '#e07a5f', '#1a2438'] },
  { id: 'scene-work', theme: 'work', labelZh: '工作打拼', labelEn: 'Work', labelFil: 'Trabaho', emoji: '💼', colors: ['#334155', '#94a3b8', '#1e293b'] },
  { id: 'scene-phone', theme: 'phone', labelZh: '手机分心', labelEn: 'Phone distraction', labelFil: 'Distraksyon ng telepono', emoji: '📱', colors: ['#1f2937', '#6d28d9', '#111827'] },
  { id: 'scene-night', theme: 'night', labelZh: '夜晚安睡', labelEn: 'Night & rest', labelFil: 'Gabi at pahinga', emoji: '🌙', colors: ['#111827', '#334155', '#030712'] },
  { id: 'scene-heart', theme: 'love', labelZh: '爱与感恩', labelEn: 'Love & gratitude', labelFil: 'Pag-ibig at pasasalamat', emoji: '❤️', colors: ['#7a2b3a', '#e07a8a', '#4d1722'] },
  { id: 'scene-church', theme: 'church', labelZh: '教会聚会', labelEn: 'Church gathering', labelFil: 'Pagtitipon ng simbahan', emoji: '⛪', colors: ['#3d348b', '#f7ede2', '#26215c'] },
  { id: 'scene-sea', theme: 'sea', labelZh: '海边宁静', labelEn: 'Sea & calm', labelFil: 'Dagat at katahimikan', emoji: '🌊', colors: ['#155e75', '#38bdf8', '#0c3d4d'] },
];
export const sceneById = (id: string) => SCENE_ASSETS.find(s => s.id === id);
export const sceneByTheme = (theme: string) =>
  SCENE_ASSETS.find(s => s.theme === theme) || SCENE_ASSETS[6];

/**
 * Procedural scene illustration as an SVG data URL (gradient landscape +
 * large emoji + label). Honestly a built-in 示意素材, not an AI photo.
 */
export function sceneSvgDataUrl(asset: SceneAsset, w = 720, h = 1280): string {
  const [sky, mid, ground] = asset.colors;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="${sky}"/><stop offset="0.55" stop-color="${mid}"/><stop offset="1" stop-color="${ground}"/>
</linearGradient></defs>
<rect width="${w}" height="${h}" fill="url(#g)"/>
<circle cx="${w * 0.72}" cy="${h * 0.2}" r="${w * 0.11}" fill="#fff7d6" opacity="0.9"/>
<path d="M0 ${h * 0.72} Q ${w * 0.3} ${h * 0.6} ${w * 0.55} ${h * 0.7} T ${w} ${h * 0.66} V ${h} H 0 Z" fill="${ground}" opacity="0.75"/>
<path d="M0 ${h * 0.84} Q ${w * 0.4} ${h * 0.76} ${w} ${h * 0.82} V ${h} H 0 Z" fill="${ground}"/>
<text x="50%" y="46%" font-size="${Math.round(w * 0.34)}" text-anchor="middle">${asset.emoji}</text>
<text x="50%" y="60%" font-size="${Math.round(w * 0.055)}" font-weight="700" fill="#ffffff" text-anchor="middle" font-family="sans-serif">${asset.labelEn}</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/* ---------------- P1: built-in BGM / SFX (procedural synth) ---------------- */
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
export const SFX_DEFS = [
  { id: 'sfx-whoosh', labelZh: '转场呼啸', labelEn: 'Whoosh transition', labelFil: 'Whoosh transition' },
  { id: 'sfx-pop', labelZh: '强调弹出', labelEn: 'Pop accent', labelFil: 'Pop accent' },
  { id: 'sfx-chime', labelZh: '金句提示音', labelEn: 'Chime accent', labelFil: 'Chime accent' },
] as const;

const semi = (root: number, n: number) => root * Math.pow(2, n / 12);
/** Render a looping chord progression to mono samples. Pure synth, no samples. */
export function renderBgmSamples(track: BgmTrack, seconds: number, sampleRate = 22050): Float32Array {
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
    const fade = Math.min(1, t / 0.4, (seconds - t) / 0.4);
    out[i] = Math.max(-0.9, Math.min(0.9, v)) * Math.max(0, fade);
  }
  return out;
}
export function renderSfxSamples(id: string, sampleRate = 22050): Float32Array {
  const dur = id === 'sfx-whoosh' ? 0.55 : id === 'sfx-chime' ? 0.9 : 0.22;
  const n = Math.floor(dur * sampleRate);
  const out = new Float32Array(n);
  let seed = 42;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 * 2 - 1; };
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate, p = i / n;
    if (id === 'sfx-whoosh') {
      const cutoff = 0.02 + 0.35 * Math.sin(Math.PI * p); // sweep up then down
      lp += cutoff * (rand() - lp);
      out[i] = lp * 1.6 * Math.sin(Math.PI * p);
    } else if (id === 'sfx-chime') {
      out[i] = 0.35 * Math.exp(-t * 4) * (Math.sin(2 * Math.PI * 1318 * t) + 0.5 * Math.sin(2 * Math.PI * 1975 * t));
    } else {
      out[i] = 0.5 * Math.exp(-t * 28) * Math.sin(2 * Math.PI * (520 - 260 * p) * t);
    }
  }
  return out;
}
/** Mono 16-bit WAV encoder (for generated BGM/SFX blobs). Pure. */
export function encodeWavMono(samples: Float32Array, sampleRate = 22050): Uint8Array {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (off: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Uint8Array(buf);
}

/* ---------------- P2: semantic B-roll planning (local lexicon) ---------------- */
/**
 * Theme lexicon: Tagalog + English keywords and synonyms per theme.
 * Local, deterministic — no cloud, no embeddings service.
 */
export const THEME_LEXICON: Record<string, string[]> = {
  prayer: ['panalangin', 'manalangin', 'dasal', 'magdasal', 'pray', 'prayer', 'praying', 'amen', 'lumuhod', 'kneel'],
  sermon: ['sermon', 'mensahe', 'salita ng diyos', 'word of god', 'preach', 'nangaral', 'turo', 'teaching', 'pastor'],
  bible: ['biblia', 'bible', 'kasulatan', 'scripture', 'talata', 'verse', 'ebanghelyo', 'gospel', 'awit', 'psalm'],
  church: ['simbahan', 'church', 'pagsamba', 'worship', 'kongregasyon', 'congregation', 'fellowship', 'bible study'],
  family: ['pamilya', 'family', 'anak', 'children', 'magulang', 'parents', 'asawa', 'wife', 'husband', 'kapatid', 'sister', 'brother', 'ina', 'ama', 'mother', 'father'],
  home: ['bahay', 'home', 'tahanan', 'hapag', 'mesa', 'table', 'kusina', 'kitchen', 'kwarto', 'room'],
  nature: ['kalikasan', 'nature', 'bundok', 'mountain', 'puno', 'tree', 'hangin', 'wind', 'ulan', 'rain', 'araw', 'sun'],
  light: ['liwanag', 'light', 'pag-asa', 'pagasa', 'hope', 'umaga', 'morning', 'liwanagin', 'shine', 'bagong simula', 'new beginning'],
  city: ['lungsod', 'city', 'kalye', 'street', 'trapiko', 'traffic', 'jeepney', 'palengke', 'market'],
  work: ['trabaho', 'work', 'opisina', 'office', 'negosyo', 'business', 'pagod', 'tired', 'pagod na', 'hanapbuhay', 'pera', 'money'],
  phone: ['cellphone', 'phone', 'telepono', 'facebook', 'tiktok', 'social media', 'scroll', 'internet', 'gadget'],
  night: ['gabi', 'night', 'tulog', 'sleep', 'pahinga', 'rest', 'nakapagpahinga', 'higa', 'bed', 'panaginip', 'dream'],
  love: ['mahal', 'love', 'pag-ibig', 'pagmamahal', 'puso', 'heart', 'salamat', 'thank', 'pasasalamat', 'gratitude', 'biyaya', 'blessing'],
  sea: ['dagat', 'sea', 'ocean', 'alon', 'wave', 'baybayin', 'shore', 'tubig', 'water', 'ilog', 'river'],
};
const GOD_WORDS = ['diyos', 'panginoon', 'jesus', 'hesus', 'kristo', 'christ', 'god', 'lord', 'espiritu', 'spirit'];
export interface ThemeHit { theme: string; score: number; keywords: string[]; }
/** Score one text against every theme (phrase hits weigh double). Pure. */
export function scoreThemes(text: string): ThemeHit[] {
  const lower = ` ${text.toLowerCase().replace(/[^a-zñ\s-]/g, ' ')} `;
  const hits: ThemeHit[] = [];
  for (const [theme, words] of Object.entries(THEME_LEXICON)) {
    let score = 0; const matched: string[] = [];
    for (const w of words) {
      if (lower.includes(` ${w} `) || lower.includes(` ${w}`)) {
        score += w.includes(' ') ? 2 : 1;
        matched.push(w);
      }
    }
    if (score) hits.push({ theme, score, keywords: matched });
  }
  // God words alone imply prayer/sermon context (reference film is a sermon)
  if (GOD_WORDS.some(w => lower.includes(` ${w} `) || lower.includes(` ${w}`))) {
    const p = hits.find(h => h.theme === 'prayer');
    if (p) p.score += 0.5;
    else hits.push({ theme: 'prayer', score: 0.5, keywords: ['diyos/panginoon'] });
  }
  return hits.sort((a, b) => b.score - a.score);
}

const THEME_PROMPT_EN: Record<string, string> = {
  prayer: 'a Filipino person praying with hands clasped, warm window light, peaceful home interior',
  sermon: 'a Filipino pastor preaching warmly to a small congregation, soft golden light',
  bible: 'an open Bible on a wooden table with morning light and a cup of coffee, close-up',
  church: 'Filipino church congregation worshipping with raised hands, warm stage light',
  family: 'a Filipino family praying together around a dinner table at home, warm evening light',
  home: 'a cozy Filipino home interior, family photos on the wall, afternoon sunlight',
  nature: 'lush green Philippine mountains at sunrise with mist, cinematic landscape',
  light: 'golden sunrise light rays breaking through clouds over a Philippine town, hopeful mood',
  city: 'a lively Philippine city street at golden hour with jeepneys, cinematic',
  work: 'a tired Filipino office worker at a desk late in the day, soft window light',
  phone: 'a person lying in bed scrolling a smartphone at night, blue screen glow',
  night: 'a peaceful bedroom at night, moonlight through the window, person resting',
  love: 'a Filipino family hugging warmly at home, golden hour light, gratitude and love',
  sea: 'calm Philippine sea at sunset with gentle waves, peaceful horizon',
};
/** English image-generation prompt for one insertion point, from its line. */
export function imagePromptFor(theme: string, lineText: string): string {
  const scene = THEME_PROMPT_EN[theme] || THEME_PROMPT_EN.light;
  const line = lineText.trim().replace(/\s+/g, ' ').slice(0, 120);
  return `Vertical 9:16 cinematic photo, ${scene}. Mood inspired by the spoken line: "${line}". ` +
    'Photorealistic, warm color grade, no text, no watermark, no logo.';
}

export interface BrollPlanOptions {
  minGapSec?: number;   // min seconds between insertion starts (default 10)
  durSec?: number;      // insertion length 3–5 (default 4)
  maxCount?: number;    // default: duration/13.5 ≈ reference 17 per 229s
}
/**
 * Semantic B-roll plan from subtitle cues (timeline times): score each cue,
 * greedily pick strongest hits respecting the gap (reference rhythm ≈ one
 * switch per 13.5s), alternate split/full layouts, attach asset + prompt.
 * Pure — the user confirms/edits before applying.
 */
export function planBroll(cues: Cue[], totalSec: number, opts: BrollPlanOptions = {}): BrollItem[] {
  const minGap = opts.minGapSec ?? 8;
  const dur = Math.min(5, Math.max(3, opts.durSec ?? 4));
  const maxCount = opts.maxCount ?? Math.max(1, Math.round(totalSec / 13.5));
  const candidates = cues
    .map(cue => ({ cue, hit: scoreThemes(cue.text)[0] }))
    .filter(x => x.hit && x.cue.start > 2 && x.cue.start < totalSec - dur - 1)
    .sort((a, b) => (b.hit!.score - a.hit!.score) || (a.cue.start - b.cue.start));
  const picked: typeof candidates = [];
  for (const cand of candidates) {
    if (picked.length >= maxCount) break;
    if (picked.some(p => Math.abs(p.cue.start - cand.cue.start) < minGap)) continue;
    picked.push(cand);
  }
  picked.sort((a, b) => a.cue.start - b.cue.start);
  return picked.map((cand, i) => {
    const theme = cand.hit!.theme;
    const asset = sceneByTheme(theme);
    return {
      id: uid(),
      start: Math.round(cand.cue.start * 10) / 10,
      end: Math.round(Math.min(totalSec, cand.cue.start + dur) * 10) / 10,
      layout: i % 2 === 0 ? 'split' : 'full',
      assetId: asset.id, theme, label: asset.labelEn,
      imageUrl: '', prompt: imagePromptFor(theme, cand.cue.text),
      lineText: cand.cue.text, source: 'builtin',
    } satisfies BrollItem;
  });
}

/** Cut-point suggestions: alternating soft transitions at clip boundaries. */
export function suggestCutTransitions(clipCount: number): string[] {
  const cycle = ['Fade', 'Zoom', 'Fade', 'Cinematic'];
  return Array.from({ length: clipCount }, (_, i) => (i === 0 ? 'None' : cycle[(i - 1) % cycle.length]));
}

/* ---------------- P2: AI image generation API layer ---------------- */
export interface ImageGenSettings {
  enabled: boolean;        // default OFF, opt-in with upload warning
  endpoint: string;        // OpenAI-compatible /images/generations
  model: string;
  apiKey: string;          // browser mode only, in-memory; desktop key lives in main-process safeStorage (v0.7.1)
}
export const defaultImageGenSettings = (): ImageGenSettings => ({
  enabled: false,
  endpoint: 'https://api.openai.com/v1/images/generations',
  model: 'gpt-image-1',
  apiKey: '',
});
export function buildImageRequest(s: ImageGenSettings, prompt: string) {
  return {
    url: s.endpoint,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.apiKey}` },
      body: JSON.stringify({ model: s.model, prompt, n: 1, size: '1024x1536' }),
    } as RequestInit,
  };
}
/** Parse OpenAI-compatible images response → data URL or remote URL. Pure. */
export function parseImageResponse(json: any): string {
  const item = json?.data?.[0];
  if (item?.b64_json) return `data:image/png;base64,${item.b64_json}`;
  if (typeof item?.url === 'string' && item.url.startsWith('https://')) return item.url;
  const msg = json?.error?.message;
  throw new Error(typeof msg === 'string' && msg ? msg : 'Image API returned no image');
}
export interface ImageTransportResult { ok: boolean; status?: number; bodyText?: string; error?: string; }
export async function generateImage(
  s: ImageGenSettings, prompt: string,
  fetchFn: typeof fetch = fetch,
  /** Desktop: main process makes the request with the safeStorage key. */
  transport?: (req: { endpoint: string; model: string; prompt: string }) => Promise<ImageTransportResult>,
): Promise<string> {
  if (!s.enabled) throw new Error('AI image generation is off （待接入）');
  if (!transport && !s.apiKey.trim()) throw new Error('No image API key configured （待接入）');
  let u: URL;
  try { u = new URL(s.endpoint.trim()); } catch { throw new Error('Image endpoint must be a valid https:// URL'); }
  if (u.username || u.password
      || !(u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))))
    throw new Error('Image endpoint must be https:// (http only for localhost), without embedded credentials');
  if (transport) {
    const r = await transport({ endpoint: s.endpoint.trim(), model: s.model, prompt });
    if (!r.ok) throw new Error(r.error || 'Image request failed in the desktop main process.');
    let json: any = null;
    try { json = JSON.parse(r.bodyText || ''); } catch { /* handled below */ }
    if (!r.status || r.status < 200 || r.status >= 300) {
      const msg = json?.error?.message;
      throw new Error(`Image API HTTP ${r.status}${msg ? `: ${msg}` : ''}`);
    }
    return parseImageResponse(json);
  }
  const { url, init } = buildImageRequest(s, prompt);
  const res = await fetchFn(url, init);
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = json?.error?.message;
    throw new Error(`Image API HTTP ${res.status}${msg ? `: ${msg}` : ''}`);
  }
  return parseImageResponse(json);
}
