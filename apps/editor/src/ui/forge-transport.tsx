/**
 * The transport (docs/EDITOR-UI-2026.md §3 item 3, slice EU14).
 *
 * The reference draws one transport with a mode label beside it; ours was
 * a segmented Edit/Simulate/Play control, a split Play button with a
 * dropdown, and three loose icon buttons, spread across the toolbar's
 * centre. Same capabilities, three different shapes, and nothing on
 * screen said which of them was in charge.
 *
 * This module is the one place that decides what the transport says and
 * which of its buttons are live, so the answer can be tested without
 * mounting an editor:
 *
 *   - `transportLabel` turns (mode, server state, paused) into the one
 *     line the mockup puts beside the buttons. It is derived, never
 *     stored: there is no second copy of "what the editor is doing" to
 *     drift from `playUiStore`.
 *   - `transportControls` returns every button with the reason it is
 *     disabled, because "greyed out with no explanation" was the old
 *     toolbar's worst habit and the menus had already fixed it.
 *
 * What it does NOT own: starting, stopping, pausing and stepping all
 * stay with `play-mode.ts`, which is the only thing that may touch the
 * owned server. The transport asks; it does not run.
 */

import * as React from "react";
import { MIcon } from "./components.js";
import type { Tone } from "./forge-chrome.js";
import type { PlayModeState } from "../play-mode.js";

/** Edit documents, simulate the world with no player, or play in the viewport. */
export type RunMode = "edit" | "simulate" | "play";

export const RUN_MODES: ReadonlyArray<readonly [RunMode, string]> = [
  ["edit", "Edit"],
  ["simulate", "Simulate"],
  ["play", "Play"],
];

/**
 * The mode label. The server's own state outranks the mode the person
 * picked, because the mode is an intention and the state is a fact: a
 * failed start says so rather than claiming to be playing.
 */
export function transportLabel(mode: RunMode, state: PlayModeState, paused: boolean): { text: string; tone: Tone } {
  if (state === "error") return { text: "SERVER FAILED", tone: "bad" };
  if (state === "starting") return { text: "STARTING", tone: "warn" };
  if (state === "stopping") return { text: "STOPPING", tone: "warn" };
  if (state === "running") {
    if (paused) return { text: "PAUSED", tone: "warn" };
    return mode === "simulate" ? { text: "SIMULATING", tone: "ok" } : { text: "PLAY MODE", tone: "ok" };
  }
  return { text: "EDIT MODE", tone: "idle" };
}

export interface TransportControl {
  /** Stable key, and what a test matches on. */
  id: "play" | "pause" | "step" | "stop";
  /** Material symbol name. `pause` swaps to a play glyph while paused. */
  icon: string;
  /** Spoken label, and the tooltip. Says why when the button is off. */
  label: string;
  disabled: boolean;
}

/**
 * Every transport button, in order, for one (mode, state, paused). The
 * shell binds the actions; this decides only what is offered and what a
 * person is told when it is not.
 */
export function transportControls(state: PlayModeState, paused: boolean): TransportControl[] {
  const running = state === "running";
  // Stop stays live while the server is starting and after a failed
  // start — those are exactly the states someone wants out of. It is off
  // only when there is nothing to stop, or a stop is already running.
  const canStop = running || state === "starting" || state === "error";
  return [
    {
      id: "play",
      icon: "play_arrow",
      // Play stays live while running: it opens play mode rather than
      // starting a second server, which is how F5 has always behaved.
      label: running
        ? "Play mode is running — opens the play panel"
        : state === "starting"
          ? "Play — the server is already starting"
          : state === "stopping"
            ? "Play — wait for the server to stop"
            : "Play with the last settings (F5)",
      disabled: state === "starting" || state === "stopping",
    },
    {
      id: "pause",
      icon: paused ? "play_arrow" : "pause",
      label: !running
        ? "Pause — play mode is not running"
        : paused
          ? "Resume the server's tick loop"
          : "Pause the server's tick loop",
      disabled: !running,
    },
    {
      id: "step",
      icon: "skip_next",
      label: !running ? "Step — play mode is not running" : paused ? "Step one tick" : "Step — pause the server first",
      disabled: !running || !paused,
    },
    {
      id: "stop",
      icon: "stop",
      label: canStop ? "Stop (Shift F5) — stops the owned server, even while starting" : "Stop — play mode is not running",
      disabled: !canStop,
    },
  ];
}

const TONE: Readonly<Record<Tone, string>> = {
  ok: "var(--fg-ok)",
  warn: "var(--fg-warn)",
  bad: "var(--fg-bad)",
  note: "var(--fg-note)",
  idle: "var(--fg-text-faint)",
};

/**
 * The transport itself. One row: the mode label, the four buttons, the
 * mode picker and the setup the next Play will use. It is drawn with the
 * language's own classes (`fg-chip`, `fg-label`, `fg-seg`) rather than a
 * private set of styles, so it moves when the tokens move.
 */
export function ForgeTransport(props: {
  mode: RunMode;
  state: PlayModeState;
  paused: boolean;
  /** What the next Play will do, from `setupSummary(playSetup)`. */
  setupSummary: string;
  onMode: (m: RunMode) => void;
  onControl: (id: TransportControl["id"]) => void;
  /** Opens the play menu — every other way to run the game. */
  onMenu: () => void;
  menuOpen: boolean;
  /** Hides the wordier parts when the toolbar is set to icons only. */
  iconsOnly?: boolean;
}): React.JSX.Element {
  const label = transportLabel(props.mode, props.state, props.paused);
  const controls = transportControls(props.state, props.paused);
  return (
    <div className="flex items-center gap-2" role="group" aria-label="Transport">
      <span
        className="fg-chip fg-label"
        style={{ color: TONE[label.tone] }}
        aria-label={`Mode: ${label.text}`}
        title="What the editor is doing now — the server's own state, not a stored copy of it"
      >
        {label.text}
      </span>

      <div className="flex items-center gap-0.5">
        {controls.map((c) => (
          <button
            key={c.id}
            type="button"
            aria-label={c.label}
            title={c.label}
            disabled={c.disabled}
            onClick={() => props.onControl(c.id)}
            className="m3-focus flex h-8 w-8 items-center justify-center rounded"
            style={{
              color: c.disabled
                ? "var(--fg-text-faint)"
                : c.id === "play"
                  ? "var(--fg-accent-text)"
                  : "var(--fg-text)",
            }}
          >
            <MIcon name={c.icon} size={20} />
          </button>
        ))}
        <button
          type="button"
          aria-label="Play menu — every way to run the game"
          title="Play menu — every way to run the game"
          aria-expanded={props.menuOpen}
          aria-haspopup="menu"
          onClick={props.onMenu}
          className="m3-focus flex h-8 w-6 items-center justify-center rounded"
          style={{ color: "var(--fg-text-dim)" }}
        >
          <MIcon name="expand_more" size={18} />
        </button>
      </div>

      <div
        className="fg-seg fg-label"
        role="group"
        aria-label="Edit, Simulate, or Play"
        title="Edit documents, Simulate the world with no player, or Play in the viewport"
      >
        {RUN_MODES.map(([m, text]) => (
          <button
            key={m}
            type="button"
            onClick={() => props.onMode(m)}
            aria-pressed={props.mode === m}
            className="m3-focus"
          >
            {text}
          </button>
        ))}
      </div>

      {!props.iconsOnly && (
        <span
          className="fg-chip fg-data hidden xl:inline-flex"
          title="What the next Play will run — the play menu changes it"
        >
          {props.setupSummary}
        </span>
      )}
    </div>
  );
}
