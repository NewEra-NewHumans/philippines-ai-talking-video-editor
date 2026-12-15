/**
 * Preview-playback stall detection (pure, unit-tested).
 *
 * Maria's v0.6.0 report: picture visible, button stuck on "Pause", time only
 * moved by manual scrubbing, no sound. Root causes guarded here:
 *  - v.play() promise rejection was unhandled while UI optimistically showed
 *    "playing" (button says Pause, media actually paused/frozen).
 *  - A media element whose clock stops advancing (unsupported codec,
 *    suspended WebAudio graph hijacking the element, seek loop) needs an
 *    automatic recovery attempt, then a clear error — never silent freeze.
 */
export interface StallState {
  lastTime: number;      // last observed media currentTime
  lastAdvanceAt: number; // wall-clock ms when currentTime last advanced
  recoveries: number;    // recovery attempts already made for this stall
}
export const newStallState = (now: number, mediaTime: number): StallState =>
  ({ lastTime: mediaTime, lastAdvanceAt: now, recoveries: 0 });

export type StallVerdict = 'ok' | 'recover' | 'give-up';
/**
 * Feed one watchdog tick. `playing` = UI believes it is playing,
 * `mediaPaused` = element.paused, `mediaTime` = element.currentTime.
 * Returns the verdict and the next state.
 *  - element paused while UI says playing -> 'recover' once (re-play), then 'give-up'
 *  - clock frozen >= stallMs while not paused -> 'recover' once, then 'give-up'
 */
export function stallTick(
  s: StallState, now: number, playing: boolean, mediaPaused: boolean,
  mediaTime: number, stallMs = 3000,
): { verdict: StallVerdict; state: StallState } {
  if (!playing) return { verdict: 'ok', state: newStallState(now, mediaTime) };
  if (Math.abs(mediaTime - s.lastTime) > 0.05) {
    return { verdict: 'ok', state: { lastTime: mediaTime, lastAdvanceAt: now, recoveries: 0 } };
  }
  const frozenFor = now - s.lastAdvanceAt;
  if (mediaPaused || frozenFor >= stallMs) {
    if (s.recoveries < 1) {
      return { verdict: 'recover', state: { lastTime: mediaTime, lastAdvanceAt: now, recoveries: s.recoveries + 1 } };
    }
    if (frozenFor >= stallMs) return { verdict: 'give-up', state: s };
  }
  return { verdict: 'ok', state: s };
}
