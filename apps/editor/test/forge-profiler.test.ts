/**
 * Forge profiler (docs/EDITOR-UI-2026.md §3 item 12, slice EU7).
 *
 * The panel measures nothing: engine-core's `TickTimings` has recorded
 * per-system cost since the gateway was written and the debug API has
 * served it all along. What the panel adds is the budget — 33.33 ms at
 * 30 Hz — so these tests pin the arithmetic that turns milliseconds into
 * a share of a tick.
 *
 * The server used to mix two windows -- windowed percentiles, since-boot
 * per-system totals -- and the panel's job was to say so. PERF-TT1 made the
 * whole snapshot one window, so the cases below pin the opposite: one stated
 * window, a sparkline over those same ticks, and nothing claiming a full
 * window while the history is still filling.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ForgeProfilerView,
  TICK_BUDGET_MS,
  budgetRows,
  budgetTone,
  headroomMs,
  sparkline,
  type Timings,
} from "../src/ui/forge-profiler.js";

const TIMINGS: Timings = {
  ticks: 1000,
  window: 1000,
  p50: 8.4,
  p99: 21.7,
  avg: 9.1,
  max: 21.7,
  recent: [8, 9, 12, 8.5, 21.7, 9, 8.2],
  systems: [
    { name: "movement", avg: 2.5, max: 9.1, ran: 1000 },
    { name: "combat", avg: 0.8, max: 3.4, ran: 412 },
    { name: "interest", avg: 4.1, max: 18.2, ran: 1000 },
  ],
};

function render(state: Parameters<typeof ForgeProfilerView>[0]["state"]): string {
  return renderToStaticMarkup(React.createElement(ForgeProfilerView, { state }));
}

describe("tick budget arithmetic", () => {
  it("uses the gateway's own 30 Hz step as the budget", () => {
    assert.equal(TICK_BUDGET_MS, 1000 / 30);
  });

  it("turns milliseconds into a share of the tick", () => {
    const rows = budgetRows([
      { name: "a", avg: TICK_BUDGET_MS / 4, max: TICK_BUDGET_MS / 2, ran: 1000 },
    ]);
    assert.equal(rows[0]?.share, 0.25);
    assert.equal(rows[0]?.peakShare, 0.5);
  });

  it("orders systems by what they cost, dearest first", () => {
    assert.deepEqual(
      budgetRows(TIMINGS.systems).map((r) => r.name),
      ["interest", "movement", "combat"],
    );
  });

  it("warns at half the budget and fails at the whole of it", () => {
    assert.equal(budgetTone(0.2), "ok");
    assert.equal(budgetTone(0.49), "ok");
    assert.equal(budgetTone(0.5), "warn");
    assert.equal(budgetTone(0.99), "warn");
    assert.equal(budgetTone(1), "bad");
    // Over budget is still bad, not wrapped around to fine.
    assert.equal(budgetTone(2.4), "bad");
  });

  it("never reports negative headroom when the tick is over budget", () => {
    assert.equal(headroomMs(10), TICK_BUDGET_MS - 10);
    assert.equal(headroomMs(40), 0);
  });
});

describe("tick sparkline", () => {
  it("puts the oldest tick on the left and the newest on the right", () => {
    const { points } = sparkline([0, TICK_BUDGET_MS], 100, 24);
    assert.equal(points, "0.00,24.00 100.00,0.00");
  });

  it("scales to the budget, so a quiet server does not look busy", () => {
    const { top, budgetY } = sparkline([1, 2, 3], 100, 24);
    assert.equal(top, TICK_BUDGET_MS);
    assert.equal(budgetY, 0);
  });

  it("scales to the worst tick once the budget is blown, keeping the budget line in view", () => {
    const over = TICK_BUDGET_MS * 2;
    const { top, budgetY } = sparkline([5, over], 100, 24);
    assert.equal(top, over);
    assert.equal(budgetY, 12);
  });
});

describe("profiler panel", () => {
  it("shows every system, not the first five", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({
      name: `sys${i}`,
      avg: i * 0.1,
      max: i,
      ran: 1000,
    }));
    const html = render({ kind: "timings", timings: { ...TIMINGS, systems: many } });
    assert.match(html, /Systems \(9\)/);
    assert.match(html, /sys8/);
  });

  it("states the budget and the headroom left at p99", () => {
    const html = render({ kind: "timings", timings: TIMINGS });
    assert.match(html, /33\.3 ms budget at 30 Hz/);
    // 33.333 - 21.7
    assert.match(html, /11\.63 ms of headroom/);
  });

  it("states the one window every figure is measured over", () => {
    const html = render({ kind: "timings", timings: TIMINGS });
    assert.match(html, /last 1,000 ticks/);
    assert.match(html, /over the same window/);
    assert.doesNotMatch(html, /since the server started/);
  });

  it("says a window is still filling rather than claiming a full one", () => {
    const html = render({ kind: "timings", timings: { ...TIMINGS, ticks: 140 } });
    assert.match(html, /last 140 ticks, filling to 1,000/);
  });

  it("draws the tick trace over those same ticks", () => {
    const html = render({ kind: "timings", timings: TIMINGS });
    assert.match(html, /data-testid="tick-spark"/);
    assert.match(html, /Last 7 ticks/);
    assert.match(html, /worst 21\.70 ms in the window/);
  });

  it("leaves the trace out rather than drawing a line through one point", () => {
    const html = render({ kind: "timings", timings: { ...TIMINGS, recent: [8] } });
    assert.doesNotMatch(html, /data-testid="tick-spark"/);
  });

  it("says how much of the window a system actually ran in", () => {
    const html = render({ kind: "timings", timings: TIMINGS });
    assert.match(html, /combat — ran in 412 of 1,?000 ticks/);
    assert.match(html, /movement — ran in every tick/);
  });

  it("asks for play mode rather than drawing an empty chart", () => {
    assert.match(render({ kind: "idle" }), /Start play mode/);
  });

  it("passes the server's own reason through when the query cannot be answered", () => {
    const html = render({ kind: "unavailable", reason: "Simulate runs without one." });
    assert.match(html, /Simulate runs without one/);
  });

  it("measures nothing of its own: no control, no input", () => {
    const html = render({ kind: "timings", timings: TIMINGS });
    assert.doesNotMatch(html, /<input/i);
    assert.doesNotMatch(html, /<button/i);
  });
});
