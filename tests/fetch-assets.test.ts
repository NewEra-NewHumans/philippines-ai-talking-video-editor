import { describe, it, expect } from 'vitest';
// @ts-ignore -- plain .mjs build script, no type declarations
import { ASSETS, TASKS_VISION_VERSION, buildIcns, download, sha256 } from '../scripts/fetch-assets.mjs';

describe('fetch-assets manifest', () => {
  it('pins tasks-vision version and sha256 for every binary asset', () => {
    expect(TASKS_VISION_VERSION).toBe('0.10.14');
    expect(ASSETS.length).toBe(7);
    for (const a of ASSETS) {
      expect(a.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(a.size).toBeGreaterThan(0);
      expect(a.dest.startsWith('public/mediapipe/')).toBe(true);
    }
    const bundle = ASSETS.find((a: any) => a.dest.endsWith('vision_bundle.mjs'));
    expect(bundle.url).toContain('@mediapipe/tasks-vision@0.10.14');
    const models = ASSETS.filter((a: any) => a.dest.endsWith('.tflite'));
    expect(models.length).toBe(2);
    for (const m of models) expect(m.url).toContain('storage.googleapis.com/mediapipe-models');
  });

  it('sha256 helper matches known vector', () => {
    expect(sha256(Buffer.from('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('download accepts brotli/gzip responses whose content-length is the compressed size', async () => {
    // Regression: jsDelivr serves vision_bundle.mjs with content-encoding: br
    // and content-length = compressed bytes, while the pin is decoded size.
    const body = Buffer.alloc(136870, 1);
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => ({
      ok: true, status: 200,
      url: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs',
      headers: new Headers({ 'content-length': '33801', 'content-encoding': 'br' }),
      arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length),
    }) as any;
    try {
      const buf = await download(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs', 136870);
      expect(buf.length).toBe(136870);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('buildIcns produces a valid icns container with TOC', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const icns = buildIcns({ 32: png, 128: png, 256: png, 512: png, 1024: png });
    expect(icns.subarray(0, 4).toString()).toBe('icns');
    expect(icns.readUInt32BE(4)).toBe(icns.length);
    expect(icns.subarray(8, 12).toString()).toBe('TOC ');
    expect(icns.includes(Buffer.from('ic10'))).toBe(true);
  });
});
