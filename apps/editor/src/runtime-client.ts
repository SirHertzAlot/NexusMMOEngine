/**
 * Browser side of runtime discovery (slice EU8). One loopback call:
 * what of this game is running on this machine now.
 */

import { requestJson } from "./api.js";
import type { Runtime } from "./runtime-probe.js";

export interface RuntimeList {
  runtimes: Runtime[];
  /** Every port that was asked, so the panel can say where it looked. */
  probed: number[];
}

export const listRuntimes = (port?: number): Promise<RuntimeList> =>
  requestJson<RuntimeList>(`/api/editor/runtimes${port === undefined ? "" : `?port=${port}`}`, {
    fail: "look for runtimes on this machine",
  });
