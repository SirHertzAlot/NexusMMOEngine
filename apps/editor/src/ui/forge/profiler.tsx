/**
 * Profiler preview for slice EU7: the real `ForgeProfilerView`, fed a
 * real snapshot.
 *
 * Nothing here is mocked except the transport. The capture script boots
 * the built engine-core server, connects the mirror client the game
 * uses, lets it tick, and asks it `query: "timings"` over the real
 * 0x0a debug path — so the window, the tick durations, the system names
 * and their costs are all measurements of a real server on this
 * machine. The snapshot arrives on `window.__timings`, and the `read`
 * below hands it to the same panel the Debug workspace mounts.
 *
 * The point of the shot is the window: every figure in the panel, the
 * sparkline included, comes from the same `timings.window` ticks, which
 * was not true before `PERF-TT1`.
 */

import * as React from "react";
import { createRoot } from "react-dom/client";
import { ForgeProfilerView, useTickTimings, type Timings } from "../forge-profiler.js";

declare global {
  interface Window {
    __timings?: Timings;
    __profilerReady?: boolean;
  }
}

function Frame(): React.JSX.Element {
  const read = React.useCallback(
    async (): Promise<Timings | null> => window.__timings ?? null,
    [],
  );
  const state = useTickTimings(read, 400);
  React.useEffect(() => {
    if (state.kind === "timings") window.__profilerReady = true;
  }, [state]);
  return (
    <div
      data-shot="profiler"
      data-theme="forge"
      style={{
        width: 460,
        padding: 16,
        background: "var(--fg-bg)",
        color: "var(--m3-on-surface)",
        fontFamily: "var(--m3-font-ui)",
      }}
    >
      <ForgeProfilerView state={state} />
    </div>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("forge profiler: #root missing");
createRoot(root).render(<Frame />);
