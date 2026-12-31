/**
 * v0.7.3 regression coverage: denoise mapping/chain, qikou preview,
 * draft/apply state, drag-drop validation, sound deletion, mask edges,
 * MP4 export command, update source + snooze/fallback.
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import {
  buildDenoiseFilterChain, coerceAudioFx, defaultAudioFx, denoiseParams,
} from '../src/lib/audioFx';
import { qikouPreview, type QikouAnalysis } from '../src/lib/qikou';
import {
  classifyDrop, isDeleteKey, isDirty, isEditableTarget, isVideoFile,
  removePlacement,
} from '../src/lib/editing';
import {
  coerceBackground, defaultBackground, maskEdgeParams, processMask,
} from '../src/lib/background';
import {
  buildAssSubtitles, buildMp4ExportCommand, escapeFilterPath, EXPORT_SIZES,
} from '../src/lib/exportMp4';
import {
  loadAutoUpdateCheck, shouldShowUpdateBannerV2, shouldShowUpdatePopup,
  UPDATE_REPO, UPDATE_SNOOZE_MS, type UpdateCheckResult,
} from '../src/lib/update';
import { STRINGS } from '../src/lib/i18n';

const require = createRequire(import.meta.url);
const upd = require('../electron/update.cjs');

describe('denoise params + FFmpeg chain', () => {
  it('stronger level/strength maps to stronger processing', () => {
    const light = denoiseParams({ denoiseLevel: 'light', denoiseStrength: 30, targetLoudnessDb: -16 });
    const strong = denoiseParams({ denoiseLevel: 'strong', denoiseStrength: 90, targetLoudnessDb: -16 });
    expect(strong.afftdnNr).toBeGreaterThan(light.afftdnNr);
    expect(strong.gateThreshold).toBeGreaterThan(light.gateThreshold);
    expect(strong.highPassHz).toBeGreaterThan(light.highPassHz);
  });
  it('chain contains the full strong-cleanup filter set', () => {
    const chain = buildDenoiseFilterChain({
      ...defaultAudioFx(), enabled: true, normalize: true, humNotch: 50,
      denoiseLevel: 'strong', denoiseStrength: 90,
    });
    for (const f of ['highpass', 'bandreject', 'afftdn', 'agate', 'equalizer',
      'acompressor', 'speechnorm', 'alimiter']) {
      expect(chain).toContain(f);
    }
    // 50Hz fundamental + harmonics notched; 60Hz selectable likewise
    expect(chain).toContain('f=50');
    expect(chain).toContain('f=150');
    expect(chain).toContain('f=200');
    const chain60 = buildDenoiseFilterChain({
      ...defaultAudioFx(), enabled: true, humNotch: 60,
    });
    expect(chain60).toContain('f=60');
    expect(chain60).toContain('f=240');
    expect(chain).not.toContain('loudnorm'); // v0.7.7 dynamic loudnorm removed
  });
  it('coerceAudioFx tolerates old projects without denoise fields', () => {
    const old = coerceAudioFx({ enabled: true, noiseReduction: 0.5 });
    expect(old.denoiseLevel).toBe('standard');
    expect(old.denoiseStrength).toBe(60);
    expect(coerceAudioFx(null).enabled).toBe(false);
    expect(coerceAudioFx({ denoiseLevel: 'bogus', denoiseStrength: 999 }).denoiseStrength)
      .toBeLessThanOrEqual(100);
  });
});

describe('qikou preview + draft state', () => {
  const analysis = {
    silence: [{ start: 2, end: 4 }, { start: 8, end: 9 }],
    kept: [{ start: 0, end: 2 }, { start: 4, end: 8 }, { start: 9, end: 12 }],
    durationSec: 12, keptSec: 9, savedSec: 3, overcut: false,
    noiseFloorDb: -50, thresholdDb: -40,
  } as unknown as QikouAnalysis;
  it('preview summarises cuts/saved/result duration', () => {
    const p = qikouPreview(analysis)!;
    expect(p.cutCount).toBe(2);
    expect(p.savedSec).toBe(3);
    expect(p.keptSec).toBe(9);
    expect(p.hasCuts).toBe(true);
    expect(qikouPreview(null)).toBeNull();
  });
  it('isDirty detects unapplied draft changes', () => {
    expect(isDirty({ a: 1 }, { a: 1 })).toBe(false);
    expect(isDirty({ a: 2 }, { a: 1 })).toBe(true);
    expect(isDirty({ a: 1 }, null)).toBe(true);
  });
});

describe('drag-drop validation', () => {
  it('accepts video by mime or extension, rejects others', () => {
    expect(isVideoFile('a.mp4')).toBe(true);
    expect(isVideoFile('a.MOV')).toBe(true);
    expect(isVideoFile('a.bin', 'video/mp4')).toBe(true);
    expect(isVideoFile('a.txt')).toBe(false);
    expect(isVideoFile('a.png', 'image/png')).toBe(false);
    const { videos, rejected } = classifyDrop([
      { name: 'x.mp4', type: '' }, { name: 'y.txt', type: 'text/plain' },
    ]);
    expect(videos).toHaveLength(1);
    expect(rejected).toHaveLength(1);
  });
});

describe('timeline sound deletion', () => {
  it('removePlacement removes only the selected placement', () => {
    const list = [{ id: 'a' }, { id: 'b' }];
    expect(removePlacement(list, 'a')).toEqual([{ id: 'b' }]);
    expect(removePlacement(list, 'zzz')).toHaveLength(2);
  });
  it('delete keys recognised; editable targets protected', () => {
    expect(isDeleteKey('Delete')).toBe(true);
    expect(isDeleteKey('Backspace')).toBe(true);
    expect(isDeleteKey('Enter')).toBe(false);
    expect(isEditableTarget({ tagName: 'INPUT' } as never)).toBe(true);
    expect(isEditableTarget({ tagName: 'TEXTAREA' } as never)).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true } as never)).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV' } as never)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});

describe('mask edge refinement', () => {
  it('hair protection lowers the threshold (keeps strands)', () => {
    const hi = maskEdgeParams({ maskFeather: 0.35, edgeAdjust: 0, hairProtect: 1 });
    const lo = maskEdgeParams({ maskFeather: 0.35, edgeAdjust: 0, hairProtect: 0 });
    expect(hi.threshold).toBeLessThan(lo.threshold);
  });
  it('expand grows the mask, shrink erodes it, feather softens', () => {
    const w = 9; const h = 9;
    const mask = new Float32Array(w * h);
    mask[4 * w + 4] = 1;
    const base = { ...defaultBackground(), maskFeather: 0, hairProtect: 0.7 };
    const grown = processMask(mask, w, h, { ...base, edgeAdjust: 1 });
    const shrunk = processMask(mask, w, h, { ...base, edgeAdjust: -1 });
    const sum = (a: Float32Array) => a.reduce((x, y) => x + y, 0);
    expect(sum(grown)).toBeGreaterThan(1);
    expect(sum(shrunk)).toBeLessThan(sum(grown));
    expect(coerceBackground({}).maskFeather).toBeGreaterThan(0);
  });
});

describe('MP4 export command', () => {
  const fx = { ...defaultAudioFx(), enabled: true };
  it('builds clips concat + denoise + subtitles + BGM mix', () => {
    const args = buildMp4ExportCommand({
      input: 'C:\\Users\\Maria\\in.mp4',
      clips: [
        { id: 'a', in: 0, out: 4, transition: 'None', transitionDur: 0.5 },
        { id: 'b', in: 6, out: 10, transition: 'None', transitionDur: 0.5 },
      ] as never,
      aspect: '9:16', resolution: '1080p',
      assToken: '__PH_TMP_ASS__', audioFx: fx,
      extraInputs: [{ path: '__PH_TMP_SND0__', loop: true }],
      placements: [{
        inputIndex: 1, start: 0, volume: 0.16, fadeIn: 0.5, fadeOut: 1,
        loop: true, duration: 32,
      }],
      totalSec: 8, output: 'C:\\Users\\Maria\\out.mp4',
    });
    const joined = args.join(' ');
    expect(joined).toContain('concat=n=2');
    expect(joined).toContain('scale=1080:1920');
    expect(joined).toContain('afftdn');
    expect(joined).toContain("subtitles='__PH_TMP_ASS__'");
    expect(joined).toContain('-stream_loop');
    expect(joined).toContain('amix');
    expect(args[args.length - 1]).toBe('C:\\Users\\Maria\\out.mp4');
    expect(EXPORT_SIZES['16:9']['720p']).toEqual([1280, 720]);
    expect(EXPORT_SIZES['1:1']['1440p']).toEqual([1440, 1440]);
  });
  it('escapes Windows paths for filter args', () => {
    expect(escapeFilterPath('C:\\Users\\a b\\subs.ass')).toBe('C\\:/Users/a b/subs.ass');
  });
  it('ASS burns cues and titles with escaping', () => {
    const ass = buildAssSubtitles(
      [{ id: 'c', start: 1, end: 3, text: 'Kumusta {mundo}' } as never],
      [{ id: 't', start: 0, end: 2, text: 'Title', yPct: 12 } as never],
      { width: 1080, height: 1920, subColor: '#ffe600', subBottomPct: 12, subStyle: 'viral' },
    );
    expect(ass).toContain('[Events]');
    expect(ass).toContain('Kumusta');
    expect(ass).not.toContain('{mundo}');
    expect(ass).toContain('Title');
  });
});

describe('update: source, default-on, snooze, fallback', () => {
  const result = {
    ok: true, currentVersion: '0.7.1', version: '0.7.2',
    updateAvailable: true, asset: null,
  } as unknown as UpdateCheckResult;
  it('update source is Maria’s own GitHub repo', () => {
    expect(UPDATE_REPO).toBe('NewEra-NewHumans/philippines-ai-talking-video-editor');
  });
  it('auto-check defaults ON (only explicit 0 disables)', () => {
    expect(loadAutoUpdateCheck({ getItem: () => null })).toBe(true);
    expect(loadAutoUpdateCheck({ getItem: () => '1' })).toBe(true);
    expect(loadAutoUpdateCheck({ getItem: () => '0' })).toBe(false);
  });
  it('snooze suppresses popup for 24h but banner stays', () => {
    const now = 1_000_000;
    expect(shouldShowUpdatePopup(result, now, 0)).toBe(true);
    expect(shouldShowUpdatePopup(result, now, now + UPDATE_SNOOZE_MS)).toBe(false);
    expect(shouldShowUpdatePopup(result, now + UPDATE_SNOOZE_MS + 1, now + UPDATE_SNOOZE_MS)).toBe(true);
    expect(shouldShowUpdateBannerV2(result)).toBe(true);
  });
  it('redirect fallback parses only our repo tag URLs', () => {
    expect(upd.parseLatestRedirectTag(
      'https://github.com/NewEra-NewHumans/philippines-ai-talking-video-editor/releases/tag/v0.7.2',
    )).toBe('v0.7.2');
    expect(upd.parseLatestRedirectTag('https://evil.example/releases/tag/v9.9.9')).toBeNull();
    expect(upd.parseLatestRedirectTag(
      'https://github.com/someone/else/releases/tag/v0.7.2')).toBeNull();
    const fb = upd.fallbackSummary('v0.7.2', '0.7.1', 'api-rate-limited');
    expect(fb.updateAvailable).toBe(true);
    expect(fb.fallback).toBe(true);
    expect(fb.asset).toBeNull();
  });
});

describe('v0.7.3 i18n keys exist in all three languages', () => {
  it('new keys present with zh/en/fil', () => {
    for (const k of ['dropOverlay', 'dropNotVideo', 'denoiseTitle', 'denoiseNote',
      'denoiseApply', 'qikouPreview', 'draftDirty', 'quickApply',
      'exportMp4Title', 'exportMp4Body', 'bgEdgeTitle', 'soundDeleteSelected',
      'updatePopupTitle', 'updateSnooze', 'updateFallbackNote'] as const) {
      const e = STRINGS[k];
      expect(e.zh.length).toBeGreaterThan(0);
      expect(e.en.length).toBeGreaterThan(0);
      expect(e.fil.length).toBeGreaterThan(0);
    }
    expect('viralTitle' in STRINGS).toBe(false);
  });
});
