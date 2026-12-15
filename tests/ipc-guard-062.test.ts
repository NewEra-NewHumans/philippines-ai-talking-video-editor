import { describe, it, expect, vi } from 'vitest';
// @ts-expect-error plain CommonJS helper shared with Electron main
import guard from '../electron/ipc-guard.cjs';
const { safeSend, isSenderAlive, abortDownload } = guard;

describe('safeSend guard (v0.6.2 close crash)', () => {
  it('sends when sender alive', () => {
    const send = vi.fn();
    expect(safeSend({ send, isDestroyed: () => false }, 'model-progress', { pct: 1 })).toBe(true);
    expect(send).toHaveBeenCalledWith('model-progress', { pct: 1 });
  });
  it('does not send to destroyed webContents (Maria close case)', () => {
    const send = vi.fn(() => { throw new Error('Object has been destroyed'); });
    expect(safeSend({ send, isDestroyed: () => true }, 'model-progress', {})).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
  it('swallows send throwing between check and send', () => {
    const send = vi.fn(() => { throw new Error('Object has been destroyed'); });
    expect(safeSend({ send, isDestroyed: () => false }, 'asr-progress', {})).toBe(false);
  });
  it('null/invalid sender is not alive', () => {
    expect(isSenderAlive(null)).toBe(false);
    expect(isSenderAlive({})).toBe(false);
    expect(safeSend(undefined, 'x', {})).toBe(false);
  });
  it('abortDownload destroys req/res/out and marks cancelled', () => {
    const req = { destroy: vi.fn() }, res = { destroy: vi.fn() }, out = { destroy: vi.fn() };
    const control: any = { cancelled: false, req, res, out };
    abortDownload(control);
    expect(control.cancelled).toBe(true);
    expect(req.destroy).toHaveBeenCalled(); expect(res.destroy).toHaveBeenCalled(); expect(out.destroy).toHaveBeenCalled();
    expect(() => abortDownload(null)).not.toThrow();
  });
});
