/**
 * Per-tick timing tracker for the world server.
 * Keeps a bounded history of tick durations and per-system costs;
 * the debug API serves snapshots to the editor's Debug workspace.
 *
 * Recording runs inside the tick, so it allocates nothing per tick: tick
 * durations and every system's cost go into fixed rings, one slot per tick,
 * written in place, beside a byte per tick saying whether the system ran at
 * all. A system's rings are allocated the first time that system reports,
 * never again.
 *
 * Every number a snapshot carries comes from the SAME window: the last
 * `maxHistory` ticks. There is no since-boot figure in here, on purpose --
 * a mean or a peak that never fades makes one early spike look permanent.
 */

export interface SystemCost {
  name: string;
  /**
   * Mean milliseconds per tick over the window, counting the ticks the system
   * did not run as 0. The systems' `avg` therefore add up to the tick's own
   * mean cost, which is what makes the breakdown a breakdown.
   */
  avg: number;
  /** Max milliseconds in the window. */
  max: number;
  /** How many ticks of the window the system ran in. */
  ran: number;
}

export interface TimingSnapshot {
  /** Ticks in the window: what every figure below is measured over. */
  ticks: number;
  /** The window's size, so a caller can tell a short history from a full one. */
  window: number;
  /** Median tick duration, ms. */
  p50: number;
  /** 99th percentile tick duration, ms. */
  p99: number;
  /** Mean tick duration over the window, ms. */
  avg: number;
  /** Longest tick in the window, ms. */
  max: number;
  /** The most recent tick durations, oldest first, for a sparkline. */
  recent: number[];
  /** Systems by mean cost, descending. */
  systems: SystemCost[];
}

interface SystemRing {
  /** One slot per tick of the window, in step with the tick-duration ring. */
  ring: Float64Array;
  /**
   * 1 where the system ran that tick. A cost can be too small to tell from
   * not running at all, and "ran for nothing" and "did not run" are different
   * answers to the only question this panel is asked.
   */
  ran: Uint8Array;
  /** The tick this system last wrote, so endTick can zero the ticks it missed. */
  lastTick: number;
}

/** How many tick durations a snapshot carries for the sparkline. */
export const RECENT_TICKS = 120;

export class TickTimings {
  private readonly ring: Float64Array;
  private next = 0;
  private count = 0;
  private tick = 0;
  private systems = new Map<string, SystemRing>();

  constructor(private readonly maxHistory = 1000) {
    this.ring = new Float64Array(Math.max(1, maxHistory));
  }

  /** One system's cost this tick (ms). Call for each system, then endTick. */
  recordSystem(name: string, ms: number): void {
    let cur = this.systems.get(name);
    if (!cur) {
      const len = this.ring.length;
      cur = { ring: new Float64Array(len), ran: new Uint8Array(len), lastTick: -1 };
      this.systems.set(name, cur);
    }
    // Twice in one tick is one cost: a system that runs in two passes pays for both.
    if (cur.lastTick === this.tick) cur.ring[this.next] += ms;
    else {
      cur.ring[this.next] = ms;
      cur.ran[this.next] = 1;
      cur.lastTick = this.tick;
    }
  }

  /** Close the tick with its total duration (ms). */
  endTick(durationMs: number): void {
    // A system that did not run this tick cost nothing this tick, and its slot
    // still holds whatever it cost one window ago.
    for (const cur of this.systems.values()) {
      if (cur.lastTick !== this.tick) {
        cur.ring[this.next] = 0;
        cur.ran[this.next] = 0;
      }
    }
    this.ring[this.next] = durationMs;
    this.next = (this.next + 1) % this.ring.length;
    if (this.count < this.ring.length) this.count++;
    this.tick++;
  }

  /** Record one tick: its total duration and per-system breakdown (ms). */
  recordTick(durationMs: number, systems: Record<string, number>): void {
    for (const [name, ms] of Object.entries(systems)) this.recordSystem(name, ms);
    this.endTick(durationMs);
  }

  /** The window's values for one ring, oldest first. */
  private window(ring: Float64Array): number[] {
    const len = ring.length;
    const out: number[] = [];
    for (let i = 0; i < this.count; i++) out.push(ring[(this.next - this.count + i + len) % len]);
    return out;
  }

  snapshot(): TimingSnapshot {
    const ticks = this.count;
    const window = this.ring.length;
    if (ticks === 0) {
      return { ticks: 0, window, p50: 0, p99: 0, avg: 0, max: 0, recent: [], systems: [] };
    }
    const order = this.window(this.ring);
    const sorted = [...order].sort((a, b) => a - b);
    const pct = (p: number): number => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
    const systems: SystemCost[] = [];
    for (const [name, cur] of this.systems) {
      let sum = 0;
      let max = 0;
      let ran = 0;
      for (let i = 0; i < ticks; i++) {
        const at = (this.next - ticks + i + window) % window;
        const ms = cur.ring[at];
        sum += ms;
        if (ms > max) max = ms;
        ran += cur.ran[at];
      }
      // A system that has not run in a whole window is not in this tick's
      // breakdown; it comes back by itself the next time it runs.
      if (ran > 0) systems.push({ name, avg: sum / ticks, max, ran });
    }
    systems.sort((a, b) => b.avg - a.avg);
    return {
      ticks,
      window,
      p50: pct(50),
      p99: pct(99),
      avg: order.reduce((a, b) => a + b, 0) / ticks,
      max: sorted[sorted.length - 1],
      recent: order.slice(Math.max(0, order.length - RECENT_TICKS)),
      systems,
    };
  }

  /** Clear history (e.g. on world reset). */
  reset(): void {
    this.next = 0;
    this.count = 0;
    this.tick = 0;
    this.systems.clear();
  }
}
