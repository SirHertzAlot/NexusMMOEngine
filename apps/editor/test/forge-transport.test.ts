/**
 * The transport's decisions (EU14).
 *
 * The point of `forge-transport.ts` is that what the transport says and
 * which buttons it offers can be asked without mounting an editor. These
 * cases are that question, and they are the ones the old toolbar got
 * wrong: a button greyed out with no reason, and a mode label that
 * claimed to be playing while the server had failed to start.
 */

import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { RUN_MODES, transportControls, transportLabel } from "../src/ui/forge-transport.js";
import type { PlayModeState } from "../src/play-mode.js";

const STATES: PlayModeState[] = ["idle", "starting", "running", "stopping", "error"];

describe("the transport's mode label (EU14)", () => {
  it("says EDIT MODE when nothing is running", () => {
    assert.equal(transportLabel("edit", "idle", false).text, "EDIT MODE");
    // The mode is an intention; with no server it is still edit mode.
    assert.equal(transportLabel("play", "idle", false).text, "EDIT MODE");
  });

  it("lets the server's own state outrank the mode someone picked", () => {
    // The old toolbar showed Play highlighted whatever the server was
    // doing, so a failed start looked like a running game.
    assert.equal(transportLabel("play", "error", false).text, "SERVER FAILED");
    assert.equal(transportLabel("play", "error", false).tone, "bad");
    assert.equal(transportLabel("play", "starting", false).text, "STARTING");
    assert.equal(transportLabel("play", "stopping", false).text, "STOPPING");
  });

  it("names paused as its own state rather than a kind of playing", () => {
    assert.equal(transportLabel("play", "running", true).text, "PAUSED");
    assert.equal(transportLabel("play", "running", false).text, "PLAY MODE");
  });

  it("distinguishes simulating from playing, because one has no player", () => {
    assert.equal(transportLabel("simulate", "running", false).text, "SIMULATING");
    assert.equal(transportLabel("play", "running", false).text, "PLAY MODE");
  });

  it("has something to say in every state the controller can be in", () => {
    for (const state of STATES) {
      for (const paused of [false, true]) {
        const label = transportLabel("edit", state, paused);
        assert.ok(label.text.length > 0, `${state}/${paused} has no label`);
        assert.ok(label.text === label.text.toUpperCase(), `${state} label is not the mockup's case`);
      }
    }
  });
});

describe("the transport's buttons (EU14)", () => {
  it("offers play, pause, step and stop, in that order", () => {
    assert.deepEqual(
      transportControls("idle", false).map((c) => c.id),
      ["play", "pause", "step", "stop"],
    );
  });

  it("says why, every time a button is off", () => {
    // This is the habit worth keeping: the menus explain a disabled item
    // and the old toolbar buttons did not.
    for (const state of STATES) {
      for (const paused of [false, true]) {
        for (const c of transportControls(state, paused)) {
          if (!c.disabled) continue;
          assert.ok(c.label.includes("—"), `${c.id} in ${state} is off without a reason: ${c.label}`);
        }
      }
    }
  });

  it("keeps step off until the tick is actually paused", () => {
    const off = transportControls("running", false).find((c) => c.id === "step");
    assert.equal(off?.disabled, true);
    assert.match(off?.label ?? "", /pause the server first/);
    assert.equal(transportControls("running", true).find((c) => c.id === "step")?.disabled, false);
  });

  it("keeps stop live while starting and after a failed start", () => {
    // Those are the two states someone most wants out of.
    for (const state of ["running", "starting", "error"] as PlayModeState[]) {
      assert.equal(transportControls(state, false).find((c) => c.id === "stop")?.disabled, false, state);
    }
    for (const state of ["idle", "stopping"] as PlayModeState[]) {
      assert.equal(transportControls(state, false).find((c) => c.id === "stop")?.disabled, true, state);
    }
  });

  it("leaves play live while the game runs, because F5 opens the panel", () => {
    assert.equal(transportControls("running", false).find((c) => c.id === "play")?.disabled, false);
    assert.equal(transportControls("starting", false).find((c) => c.id === "play")?.disabled, true);
  });

  it("swaps the pause glyph for a play glyph while paused", () => {
    assert.equal(transportControls("running", false).find((c) => c.id === "pause")?.icon, "pause");
    assert.equal(transportControls("running", true).find((c) => c.id === "pause")?.icon, "play_arrow");
  });

  it("still offers the three run modes the shell has always had", () => {
    assert.deepEqual(
      RUN_MODES.map(([id]) => id),
      ["edit", "simulate", "play"],
    );
  });
});
