/**
 * Ask the shell to play the open scene (roadmap EU6's Game segment).
 *
 * Play mode is a workspace of its own — the shell picks it, opens the
 * play view and starts the last setup (`goPlay` in ui/App.tsx) — so a
 * panel that offers Game has to ask rather than navigate. Same pattern
 * as `requestPlayStart` (ui/play-mode.tsx) and `requestOpenAsset`
 * (ui/open-asset.ts): the shell registers the handler, a request with no
 * handler waits for one.
 *
 * Deliberately only "go and play": starting, stopping, pausing and
 * stepping stay the toolbar's, so there is one path into play mode and
 * the segment is a shortcut to it rather than a second way to drive it.
 */

let handler: (() => void) | null = null;
let pending = false;

/** Open play mode and start the last setup. */
export function requestGoPlay(): void {
  if (handler) handler();
  else pending = true;
}

/** The shell answers these; a waiting request runs now. */
export function onGoPlayRequest(fn: () => void): () => void {
  handler = fn;
  if (pending) {
    pending = false;
    fn();
  }
  return () => {
    if (handler === fn) handler = null;
  };
}

/** For tests: whether a request is waiting for the shell. */
export function isGoPlayPending(): boolean {
  return pending;
}
