/**
 * Mobile voice denoise (v0.7.3) — WebAudio approximation.
 * Honest difference vs desktop: desktop MP4 export runs a real FFmpeg chain
 * (afftdn spectral denoise + agate + loudnorm). Mobile has no FFmpeg, so
 * preview/export use this WebAudio chain: high-pass → 50/60Hz hum notches
 * (with harmonics) → analyser-driven noise gate → voice EQ → compressor →
 * limiter-style gain cap. Steady noise (fan/hum/hiss) is reduced well;
 * sudden sounds (animal calls, doors, other voices) can only be reduced,
 * not erased. Pure local, nothing uploads.
 */
export type DenoiseLevel = 'light' | 'standard' | 'strong';
export interface DenoiseSettings {
  enabled: boolean;
  level: DenoiseLevel;
  strength: number; // 0..100
  volumeStabilize: boolean; // v0.7.7 音量稳定, default on
}
export const defaultDenoise = (): DenoiseSettings => ({
  enabled: false, level: 'standard', strength: 60, volumeStabilize: true,
});
export function coerceDenoise(raw: unknown): DenoiseSettings {
  const d = defaultDenoise();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<DenoiseSettings>;
  return {
    enabled: !!r.enabled,
    level: r.level === 'light' || r.level === 'strong' ? r.level : 'standard',
    strength: Math.max(0, Math.min(100, Number(r.strength) || d.strength)),
    volumeStabilize: r.volumeStabilize !== false,
  };
}
/** Effective 0..1 strength: level centre nudged by the slider. */
export function effectiveStrength(s: DenoiseSettings): number {
  const centre = s.level === 'light' ? 0.3 : s.level === 'strong' ? 0.9 : 0.6;
  const slider = Math.max(0, Math.min(100, s.strength)) / 100;
  return Math.max(0.05, Math.min(1, centre + (slider - centre) * 0.6));
}
export interface DenoiseParams {
  highPassHz: number;
  gateThresholdDb: number;
  gateFloorGain: number;
  shelfCutDb: number;
  presenceDb: number;
  compThresholdDb: number;
  compRatio: number;
}
export function denoiseParams(s: DenoiseSettings): DenoiseParams {
  const k = effectiveStrength(s);
  return {
    highPassHz: 70 + k * 60,
    // v0.7.7: lowered gate threshold (old -38 dBFS at standard sat
    // inside quiet speech and pushed it down = 忽高忽低), gentler comp.
    gateThresholdDb: -60 + k * 18,
    gateFloorGain: 0.25 * (1 - k) * (1 - k) + 0.02,
    shelfCutDb: -3 - k * 9,
    presenceDb: 1 + k * 3.5,
    compThresholdDb: -16 - k * 8,
    compRatio: 1.8 + k * 1.7,
  };
}

export interface DenoiseChain {
  input: GainNode;
  output: GainNode;
  setSettings: (s: DenoiseSettings) => void;
  dispose: () => void;
}
function rmsDb(buf: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  const rms = Math.sqrt(sum / Math.max(1, buf.length));
  return rms <= 1e-9 ? -120 : 20 * Math.log10(rms);
}
export function buildDenoiseChain(ctx: BaseAudioContext, initial: DenoiseSettings): DenoiseChain {
  const input = ctx.createGain();
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass';
  const notches = [50, 100, 150, 60, 120, 180].map(f => {
    const n = ctx.createBiquadFilter();
    n.type = 'notch'; n.frequency.value = f; n.Q.value = 28; n.gain.value = -30;
    return n;
  });
  const gate = ctx.createGain();
  const analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
  const shelf = ctx.createBiquadFilter(); shelf.type = 'lowshelf'; shelf.frequency.value = 220;
  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking'; presence.frequency.value = 3200; presence.Q.value = 0.8;
  const deEss = ctx.createBiquadFilter();
  deEss.type = 'peaking'; deEss.frequency.value = 6500; deEss.Q.value = 1.6; deEss.gain.value = -3;
  const comp = ctx.createDynamicsCompressor();
  comp.attack.value = 0.03; comp.release.value = 0.4; comp.knee.value = 12;
  const agc = ctx.createGain(); // v0.7.7 slow sentence leveling
  const output = ctx.createGain(); output.gain.value = 0.95;
  let node: AudioNode = input;
  node.connect(hp); node = hp;
  for (const n of notches) { node.connect(n); node = n; }
  node.connect(gate);
  gate.connect(shelf); gate.connect(analyser);
  shelf.connect(presence); presence.connect(deEss); deEss.connect(comp); comp.connect(agc); agc.connect(output);

  let params = denoiseParams(initial);
  let stabilize = initial.volumeStabilize !== false;
  let denoiseOn = initial.enabled;
  let slowSpeechDb = NaN;
  let raf = 0; let disposed = false;
  const buf = new Float32Array(analyser.fftSize);
  const gateLoop = () => {
    if (disposed) return;
    analyser.getFloatTimeDomainData(buf as never);
    // v0.7.5 downward expander (same as desktop): gain scales with
    // level above threshold so noise under quiet speech also drops;
    // an on/off gate sounded identical in A/B during speech.
    const db = rmsDb(buf);
    const over = db - params.gateThresholdDb;
    const target = !denoiseOn ? 1
      : over >= 18 ? 1
      : over <= 0 ? params.gateFloorGain
      : params.gateFloorGain + (1 - params.gateFloorGain) * (over / 18);
    gate.gain.setTargetAtTime(target, ctx.currentTime, over > 0 ? 0.03 : 0.3);
    if (stabilize && db > params.gateThresholdDb + 6 && isFinite(db)) {
      slowSpeechDb = isFinite(slowSpeechDb)
        ? slowSpeechDb + (db - slowSpeechDb) * 0.014 : db;
      const gainDb = Math.max(-10, Math.min(10, -19 - slowSpeechDb));
      agc.gain.setTargetAtTime(Math.pow(10, gainDb / 20), ctx.currentTime, 0.8);
    }
    raf = requestAnimationFrame(gateLoop);
  };
  gateLoop();
  const setSettings = (s: DenoiseSettings) => {
    params = denoiseParams(s);
    stabilize = s.volumeStabilize !== false;
    denoiseOn = s.enabled;
    if (!stabilize) agc.gain.setTargetAtTime(1, ctx.currentTime, 0.05);
    hp.frequency.value = params.highPassHz;
    shelf.gain.value = params.shelfCutDb;
    presence.gain.value = params.presenceDb;
    comp.threshold.value = params.compThresholdDb;
    comp.ratio.value = params.compRatio;
  };
  setSettings(initial);
  return {
    input, output, setSettings,
    dispose: () => {
      disposed = true; cancelAnimationFrame(raf);
      try { input.disconnect(); output.disconnect(); } catch { /* noop */ }
    },
  };
}

/* ---- shared small helpers (drag-drop validation / draft state) ---- */
export const VIDEO_EXTS = ['mp4', 'mov', 'webm', 'mkv', 'm4v', 'avi', '3gp'];
export function isVideoFile(name: string, type = ''): boolean {
  if (type.startsWith('video/')) return true;
  const ext = name.toLowerCase().split('.').pop() || '';
  return VIDEO_EXTS.includes(ext);
}
export function classifyDrop<T extends { name: string; type?: string }>(
  files: T[],
): { videos: T[]; rejected: T[] } {
  const videos: T[] = []; const rejected: T[] = [];
  for (const f of files) (isVideoFile(f.name, f.type || '') ? videos : rejected).push(f);
  return { videos, rejected };
}
export function isDirty<T>(draft: T, applied: T | null | undefined): boolean {
  if (applied === null || applied === undefined) return true;
  return JSON.stringify(draft) !== JSON.stringify(applied);
}

/** Noise/loudness stats (50 ms windows) for A/B numbers. Pure. */
export interface NoiseStats { noiseDb: number; loudDb: number; meanDb: number }
export function measureNoiseStats(samples: Float32Array, sampleRate: number): NoiseStats {
  if (!samples.length || sampleRate <= 0) return { noiseDb: -90, loudDb: -90, meanDb: -90 };
  const win = Math.max(1, Math.floor(sampleRate * 0.05));
  const levels: number[] = [];
  let total = 0;
  for (let i = 0; i < samples.length; i += win) {
    const n = Math.min(win, samples.length - i);
    let sum = 0;
    for (let j = 0; j < n; j++) sum += samples[i + j] * samples[i + j];
    total += sum;
    const rms = Math.sqrt(sum / n);
    levels.push(rms <= 0 ? -90 : Math.max(-90, 20 * Math.log10(rms)));
  }
  levels.sort((a, b) => a - b);
  const pct = (q: number) => levels[Math.min(levels.length - 1, Math.floor(levels.length * q))];
  const meanRms = Math.sqrt(total / samples.length);
  return { noiseDb: pct(0.1), loudDb: pct(0.9),
    meanDb: meanRms <= 0 ? -90 : Math.max(-90, 20 * Math.log10(meanRms)) };
}
