/**
 * Forge profiler — per-system tick cost against the tick budget
 * (docs/EDITOR-UI-2026.md §3 item 12, slice EU7).
 *
 * The gap list had "profiler / per-system tick cost" as missing. It was
 * not: `TickTimings` in engine-core has recorded both since the gateway
 * was written, the debug API serves them (`query: "timings"`), and the
 * Debug workspace has shown the top five as a plain list. What was
 * missing is the part a profiler is for — the budget. A system costing
 * 0.8 ms means nothing until you know the tick has 33.33 ms, and that
 * 0.8 ms is 2.4% of it.
 *
 * So this panel adds no measurement. It reads the SAME snapshot the
 * Material 3 panel reads, through `useTickTimings()` below, which both
 * mount — the anti-drift rule the inspector slice set.
 *
 * One window. The server's snapshot used to mix two: `p50`/`p99` came
 * from a 1,000-tick ring while each system's `avg` and `max` were
 * running totals since the process started, so a spike never decayed
 * out of `max` and a regression starting now was diluted by all the
 * history before it. The panel said which number was which, because
 * fixing it meant changing the tick path. That fix has landed
 * (ROADMAP PERF-TT1): every figure here, the sparkline included, is
 * measured over the same `timings.window` ticks.
 */

import * as React from "react";
import { getPlayController } from "./play-controller-slot.js";

/** The tick budget, from `STEP_MS` in engine-core's tick-loop (30 Hz). */
export const TICK_BUDGET_MS = 1000 / 30;

export interface SystemCost {
  name: string;
  /** Mean ms per tick of the window, counting ticks the system skipped as 0. */
  avg: number;
  max: number;
  /** Ticks of the window the system ran in. */
  ran: number;
}

export interface Timings {
  /** Ticks measured. Every figure below is over these ticks and no others. */
  ticks: number;
  /** The window the server keeps, so a filling history reads as one. */
  window: number;
  p50: number;
  p99: number;
  /** Mean tick duration over the window, ms. */
  avg: number;
  /** Longest tick in the window, ms. */
  max: number;
  /** Recent tick durations, oldest first. */
  recent: number[];
  systems: SystemCost[];
}

export type TimingsState =
  | { kind: "timings"; timings: Timings }
  | { kind: "idle" }
  | { kind: "unavailable"; reason: string };

/**
 * One poller for the play server's timings, shared by both presentations.
 * `read` is injected by the tests; live it is the play controller's own
 * debug query, exactly as the Debug workspace has always called it.
 */
export function useTickTimings(
  read?: () => Promise<Timings | null>,
  periodMs = 2000,
): TimingsState {
  const [state, setState] = React.useState<TimingsState>({ kind: "idle" });
  const fetcher = React.useMemo(
    () =>
      read ??
      (async (): Promise<Timings | null> => {
        const c = getPlayController();
        if (!c || c.getState() !== "running") return null;
        const res = await c.debugTimings();
        if (res.query !== "timings") return null;
        return {
          ticks: res.ticks,
          window: res.window,
          p50: res.p50,
          p99: res.p99,
          avg: res.avg,
          max: res.max,
          recent: res.recent,
          systems: res.systems,
        };
      }),
    [read],
  );

  React.useEffect(() => {
    let live = true;
    // One query at a time: a slow server must not pile up a request every 2 s.
    let inFlight = false;
    const load = async (): Promise<void> => {
      if (inFlight) return;
      inFlight = true;
      try {
        const next = await fetcher();
        if (!live) return;
        setState(next ? { kind: "timings", timings: next } : { kind: "idle" });
      } catch {
        // Running but unanswered: the query rides the player's client,
        // which Simulate does not connect.
        if (live) {
          setState({
            kind: "unavailable",
            reason: "Tick timings come through the player's client; Simulate runs without one.",
          });
        }
      } finally {
        inFlight = false;
      }
    };
    void load();
    const t = setInterval(() => void load(), periodMs);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [fetcher, periodMs]);

  return state;
}

export interface BudgetRow extends SystemCost {
  /** Mean cost as a share of the tick budget, 0..1 (can exceed 1). */
  share: number;
  /** Worst recorded cost as a share of the budget, 0..1 (can exceed 1). */
  peakShare: number;
}

/** Systems as shares of the budget, dearest first. */
export function budgetRows(systems: readonly SystemCost[], budgetMs = TICK_BUDGET_MS): BudgetRow[] {
  return systems
    .map((s) => ({ ...s, share: s.avg / budgetMs, peakShare: s.max / budgetMs }))
    .sort((a, b) => b.avg - a.avg);
}

/**
 * What a share of the budget costs you. The thresholds are the ones the
 * tick itself cares about: under half is fine, over the whole budget
 * means the tick cannot keep 30 Hz.
 */
export function budgetTone(share: number): "ok" | "warn" | "bad" {
  if (share >= 1) return "bad";
  if (share >= 0.5) return "warn";
  return "ok";
}

/**
 * The tick sparkline's geometry: a polyline over `values` in a `w` x `h` box,
 * oldest tick on the left. The top of the scale is the budget or the worst
 * tick in the window, whichever is higher, so the budget line is always in
 * the picture and a tick that blows the budget visibly leaves the band.
 */
export function sparkline(
  values: readonly number[],
  w = 100,
  h = 24,
  budgetMs = TICK_BUDGET_MS,
): { points: string; top: number; budgetY: number } {
  const top = Math.max(budgetMs, ...values);
  const y = (ms: number): number => h - (Math.min(ms, top) / top) * h;
  const span = values.length - 1;
  const points = values
    .map((ms, i) => `${(span <= 0 ? w : (i / span) * w).toFixed(2)},${y(ms).toFixed(2)}`)
    .join(" ");
  return { points, top, budgetY: y(budgetMs) };
}

/** Measured cost, and what is left of the tick. Never below zero. */
export function headroomMs(p99: number, budgetMs = TICK_BUDGET_MS): number {
  return Math.max(0, budgetMs - p99);
}

const TONE: Readonly<Record<"ok" | "warn" | "bad", string>> = {
  ok: "var(--fg-ok)",
  warn: "var(--fg-warn)",
  bad: "var(--fg-bad)",
};

function Bar({ share, tone }: { share: number; tone: "ok" | "warn" | "bad" }): React.JSX.Element {
  return (
    <span className="fg-bar-track" aria-hidden>
      <span
        className="fg-bar-fill"
        style={{ width: `${Math.min(100, share * 100)}%`, background: TONE[tone] }}
      />
    </span>
  );
}

/** Tick duration over the window, with the budget drawn across it. */
function Spark({
  values,
  budgetMs,
}: {
  values: readonly number[];
  budgetMs: number;
}): React.JSX.Element | null {
  if (values.length < 2) return null;
  // Tall enough that the tick's own variation is legible under a budget line
  // that usually sits well above it.
  const h = 36;
  const { points, budgetY } = sparkline(values, 100, h, budgetMs);
  const worst = Math.max(...values);
  return (
    <svg
      data-testid="tick-spark"
      viewBox={`0 0 100 ${h}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Tick duration over the last ${values.length} ticks, worst ${worst.toFixed(2)} ms against a ${budgetMs.toFixed(1)} ms budget`}
      style={{ width: "100%", height: h, display: "block" }}
    >
      <line
        x1={0}
        x2={100}
        y1={budgetY}
        y2={budgetY}
        stroke="var(--fg-bad)"
        strokeWidth={0.5}
        strokeDasharray="2 2"
        vectorEffect="non-scaling-stroke"
      />
      <polyline
        points={points}
        fill="none"
        stroke={TONE[budgetTone(worst / budgetMs)]}
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function ForgeProfilerView({
  state,
  budgetMs = TICK_BUDGET_MS,
}: {
  state: TimingsState;
  budgetMs?: number;
}): React.JSX.Element {
  if (state.kind === "unavailable") {
    return (
      <section className="fg-panel p-3">
        <span className="fg-label">Profiler</span>
        <p className="fg-data mt-1">{state.reason}</p>
      </section>
    );
  }
  if (state.kind === "idle") {
    return (
      <section className="fg-panel p-3">
        <span className="fg-label">Profiler</span>
        <p className="fg-data mt-1">Start play mode to see live tick timings.</p>
      </section>
    );
  }

  const { timings } = state;
  const rows = budgetRows(timings.systems, budgetMs);
  const measured = rows.reduce((sum, r) => sum + r.avg, 0);
  const left = headroomMs(timings.p99, budgetMs);
  // The window is what every figure in here is measured over. Say it once,
  // and say when it is still filling rather than implying a full one.
  const window =
    timings.ticks < timings.window
      ? `last ${timings.ticks} ticks, filling to ${timings.window.toLocaleString()}`
      : `last ${timings.window.toLocaleString()} ticks`;

  return (
    <section className="fg-panel flex min-h-0 flex-col">
      <header className="flex items-baseline gap-3 p-3">
        <span className="fg-label">Profiler</span>
        <span className="fg-data fg-dim">
          {timings.ticks} ticks · {budgetMs.toFixed(1)} ms budget at 30 Hz
        </span>
      </header>

      {/* ------------------------------------------------- tick budget */}
      <div className="flex flex-col gap-1.5 px-3 pb-3">
        {(
          [
            ["p50", timings.p50],
            ["p99", timings.p99],
          ] as const
        ).map(([label, ms]) => {
          const share = ms / budgetMs;
          return (
            <div key={label} className="flex items-center gap-2">
              <span className="fg-label" style={{ width: 28 }}>
                {label}
              </span>
              <Bar share={share} tone={budgetTone(share)} />
              <span className="fg-data" style={{ color: "var(--fg-text)", width: 64, textAlign: "right" }}>
                {ms.toFixed(2)} ms
              </span>
              <span className="fg-data fg-dim" style={{ width: 44, textAlign: "right" }}>
                {(share * 100).toFixed(0)}%
              </span>
            </div>
          );
        })}
        <p className="fg-data fg-dim">
          {left.toFixed(2)} ms of headroom at p99 · {window}
        </p>

        {/* EU7/PERF-TT1: the same window again, tick by tick. */}
        <Spark values={timings.recent} budgetMs={budgetMs} />
        <p className="fg-data fg-dim">
          Last {timings.recent.length} ticks · mean {timings.avg.toFixed(2)} ms · worst{" "}
          {timings.max.toFixed(2)} ms in the window
        </p>
      </div>

      {/* ---------------------------------------------------- systems */}
      <div className="m3-scroll min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <div className="flex items-baseline gap-2 pb-1.5">
          <span className="fg-label">Systems ({rows.length})</span>
          <span className="fg-data fg-dim">{measured.toFixed(2)} ms measured per tick</span>
        </div>
        {rows.length === 0 && <p className="fg-data fg-dim">No system has reported a cost yet.</p>}
        {rows.map((r) => (
          <div key={r.name} className="fg-row flex items-center gap-2 px-2 py-1.5">
            <span
              className="fg-data min-w-0 flex-1 truncate"
              style={{ color: "var(--fg-text)" }}
              title={
                r.ran < timings.ticks
                  ? `${r.name} — ran in ${r.ran} of ${timings.ticks} ticks`
                  : `${r.name} — ran in every tick of the window`
              }
            >
              {r.name}
            </span>
            <Bar share={r.share} tone={budgetTone(r.share)} />
            <span className="fg-data" style={{ color: "var(--fg-text)", width: 62, textAlign: "right" }}>
              {r.avg.toFixed(3)} ms
            </span>
            <span className="fg-data fg-dim" style={{ width: 40, textAlign: "right" }}>
              {(r.share * 100).toFixed(1)}%
            </span>
            <span className="fg-data fg-dim" style={{ width: 70, textAlign: "right" }}>
              peak {r.max.toFixed(2)}
            </span>
          </div>
        ))}
        <p className="fg-data fg-dim mt-2 leading-relaxed">
          Every figure here is over the same window, the {window.replace(/^last /, "")}: a spike
          leaves the percentiles, the sparkline and a system&apos;s peak together. A system&apos;s
          mean is per tick of the window, counting the ticks it skipped as nothing, so the systems
          add up to the tick.
        </p>
      </div>
    </section>
  );
}

/** Live panel: the shared poller, rendered by the view above. */
export function ForgeProfilerPanel(): React.JSX.Element {
  return <ForgeProfilerView state={useTickTimings()} />;
}
