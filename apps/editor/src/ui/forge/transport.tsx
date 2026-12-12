/**
 * Transport preview for slice EU14.
 *
 * Mounts the REAL `ForgeTransport` once per server state, so one still
 * shows what the transport says in each of them. Nothing is
 * reimplemented: the labels and the disabled buttons below are whatever
 * `transportLabel` and `transportControls` return, which is the same
 * thing the running editor's toolbar shows.
 *
 * The running editor can only be shot in the state its own server is in,
 * which is why this exists beside the real shot rather than instead of
 * it: five states, one picture, no server to fail a start five times.
 */

import * as React from "react";
import { createRoot } from "react-dom/client";
import { ForgeTransport } from "../forge-transport.js";
import type { PlayModeState } from "../../play-mode.js";
import "../../forge.css";

const ROWS: Array<{ state: PlayModeState; paused: boolean; mode: "edit" | "simulate" | "play"; note: string }> = [
  { state: "idle", paused: false, mode: "edit", note: "Nothing running. Play is the only live button." },
  { state: "starting", paused: false, mode: "play", note: "Starting. Stop is live — that is the way out." },
  { state: "running", paused: false, mode: "play", note: "Playing. Pause and step wake up." },
  { state: "running", paused: true, mode: "play", note: "Paused is its own state, and step needs it." },
  { state: "error", paused: false, mode: "play", note: "A failed start says so instead of claiming to play." },
];

function Preview(): React.JSX.Element {
  return (
    <div data-shot="transport" style={{ padding: 20, background: "var(--fg-canvas)", width: 940 }}>
      {ROWS.map((r, i) => (
        <div key={i} style={{ marginBottom: 14 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              height: 56,
              padding: "0 14px",
              background: "var(--fg-panel)",
              border: "1px solid var(--fg-line)",
              borderRadius: "var(--fg-radius)",
            }}
          >
            <ForgeTransport
              mode={r.mode}
              state={r.state}
              paused={r.paused}
              setupSummary="viewport · 1 client · 24 bots"
              onMode={() => undefined}
              onControl={() => undefined}
              onMenu={() => undefined}
              menuOpen={false}
            />
          </div>
          <p
            className="fg-label"
            style={{ margin: "5px 2px 0", color: "var(--fg-text-faint)", textTransform: "none" }}
          >
            {r.note}
          </p>
        </div>
      ))}
    </div>
  );
}

const host = document.getElementById("root");
if (host) {
  createRoot(host).render(<Preview />);
  requestAnimationFrame(() => {
    (window as unknown as { __transportReady?: boolean }).__transportReady = true;
  });
}
