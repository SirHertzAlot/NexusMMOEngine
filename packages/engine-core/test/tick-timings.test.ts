/**
 * TDD: Tick timing tracker for the world server.
 * Records per-tick durations and per-system costs; reports p50/p99
 * and the slowest systems. The debug API serves this to the editor.
 *
 * Every figure in a snapshot is measured over the same window -- the last
 * `maxHistory` ticks -- so a spike fades out of all of them together. The
 * "same window" cases below are the ones that pin that down (ROADMAP EU7).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { RECENT_TICKS, TickTimings } from "../src/tick-timings.js";

describe("TickTimings", () => {
  it("starts empty", () => {
    const t = new TickTimings();
    assert.deepEqual(t.snapshot(), { ticks: 0, window: 1000, p50: 0, p99: 0, avg: 0, max: 0, recent: [], systems: [] });
  });

  it("records tick durations", () => {
    const t = new TickTimings();
    t.recordTick(5, {});
    t.recordTick(10, {});
    t.recordTick(15, {});
    const s = t.snapshot();
    assert.equal(s.ticks, 3);
    assert.ok(s.p50 > 0);
    assert.ok(s.p99 >= s.p50);
  });

  it("tracks per-system costs", () => {
    const t = new TickTimings();
    t.recordTick(10, { physics: 6, ai: 3, net: 1 });
    t.recordTick(12, { physics: 7, ai: 4, net: 1 });
    const s = t.snapshot();
    assert.equal(s.systems[0].name, "physics");
    assert.ok(s.systems[0].avg > s.systems[1].avg);
  });

  it("caps history at 1000 ticks", () => {
    const t = new TickTimings(10);
    for (let i = 0; i < 20; i++) t.recordTick(i, {});
    assert.equal(t.snapshot().ticks, 10);
  });

  it("computes p50/p99 from history", () => {
    const t = new TickTimings();
    for (let i = 1; i <= 100; i++) t.recordTick(i, {});
    const s = t.snapshot();
    // p50 ~50, p99 ~99 (allow some slack for the exact percentile method)
    assert.ok(s.p50 >= 45 && s.p50 <= 55, `p50=${s.p50}`);
    assert.ok(s.p99 >= 95, `p99=${s.p99}`);
  });

  it("keeps the newest ticks once the ring wraps", () => {
    const t = new TickTimings(4);
    for (const ms of [100, 100, 100, 100, 1, 2, 3, 4]) t.recordTick(ms, {});
    const s = t.snapshot();
    assert.equal(s.ticks, 4);
    assert.ok(s.p99 <= 4, `old ticks still counted: p99=${s.p99}`);
  });

  it("recordSystem + endTick match recordTick", () => {
    const a = new TickTimings();
    const b = new TickTimings();
    a.recordTick(10, { physics: 6, ai: 3 });
    b.recordSystem("physics", 6);
    b.recordSystem("ai", 3);
    b.endTick(10);
    assert.deepEqual(a.snapshot(), b.snapshot());
  });


  it("reports the window every figure is measured over", () => {
    const t = new TickTimings(250);
    t.recordTick(5, { physics: 1 });
    const s = t.snapshot();
    assert.equal(s.window, 250);
    assert.equal(s.ticks, 1);
  });

  it("a system's peak leaves the window with the tick that set it", () => {
    const t = new TickTimings(4);
    t.recordTick(50, { physics: 40 });
    for (let i = 0; i < 4; i++) t.recordTick(10, { physics: 2 });
    const s = t.snapshot();
    assert.equal(s.systems[0].name, "physics");
    assert.equal(s.systems[0].max, 2, `the spike never faded: max=${s.systems[0].max}`);
    assert.equal(s.systems[0].avg, 2);
    assert.equal(s.max, 10, `the tick's own peak never faded: max=${s.max}`);
  });

  it("a system's avg is its share of the tick, over the whole window", () => {
    const t = new TickTimings(10);
    // physics runs every other tick and costs 4 ms when it does.
    for (let i = 0; i < 10; i++) t.recordTick(10, i % 2 === 0 ? { physics: 4 } : {});
    const s = t.snapshot();
    assert.equal(s.systems[0].avg, 2, "avg is per tick of the window, not per run");
    assert.equal(s.systems[0].max, 4);
    assert.equal(s.systems[0].ran, 5);
  });

  it("the systems' avg add up to the tick's own mean", () => {
    const t = new TickTimings(20);
    for (let i = 0; i < 20; i++) t.recordTick(9, { physics: 6, ai: 2, net: 1 });
    const s = t.snapshot();
    const sum = s.systems.reduce((a, b) => a + b.avg, 0);
    assert.ok(Math.abs(sum - s.avg) < 1e-9, `${sum} vs ${s.avg}`);
  });

  it("a system that stops running fades out of the window", () => {
    const t = new TickTimings(4);
    t.recordTick(10, { physics: 4, ai: 1 });
    for (let i = 0; i < 4; i++) t.recordTick(10, { physics: 4 });
    const s = t.snapshot();
    assert.deepEqual(
      s.systems.map((x) => x.name),
      ["physics"],
      "a system gone for a whole window is still listed",
    );
  });

  it("a system that costs nothing still counts as having run", () => {
    const t = new TickTimings(4);
    t.recordSystem("idle", 0);
    t.endTick(10);
    const s = t.snapshot();
    assert.equal(s.systems.length, 1, "a system too cheap to measure fell off the list");
    assert.equal(s.systems[0].ran, 1);
    assert.equal(s.systems[0].avg, 0);
  });

  it("two passes of one system in one tick add up", () => {
    const t = new TickTimings(4);
    t.recordSystem("physics", 3);
    t.recordSystem("physics", 2);
    t.endTick(10);
    const s = t.snapshot();
    assert.equal(s.systems[0].avg, 5);
    assert.equal(s.systems[0].ran, 1);
  });

  it("carries the recent tick durations, oldest first", () => {
    const t = new TickTimings(10);
    for (const ms of [1, 2, 3, 4]) t.recordTick(ms, {});
    assert.deepEqual(t.snapshot().recent, [1, 2, 3, 4]);
  });

  it("caps recent at RECENT_TICKS, keeping the newest", () => {
    const t = new TickTimings();
    for (let i = 1; i <= RECENT_TICKS + 30; i++) t.recordTick(i, {});
    const recent = t.snapshot().recent;
    assert.equal(recent.length, RECENT_TICKS);
    assert.equal(recent[recent.length - 1], RECENT_TICKS + 30);
    assert.equal(recent[0], 31);
  });

  it("reports the tick's own mean and peak over the window", () => {
    const t = new TickTimings(10);
    for (const ms of [2, 4, 6, 8]) t.recordTick(ms, {});
    const s = t.snapshot();
    assert.equal(s.avg, 5);
    assert.equal(s.max, 8);
  });

  it("reset clears ticks and systems", () => {
    const t = new TickTimings();
    t.recordTick(5, { physics: 1 });
    t.reset();
    assert.deepEqual(t.snapshot(), { ticks: 0, window: 1000, p50: 0, p99: 0, avg: 0, max: 0, recent: [], systems: [] });
  });
});
