/**
 * The presence service's threshold report (PR1), for the editor's play debugger: what each
 * managed kind costs the tick now, and which costly systems no kind manages yet (the next
 * candidates to opt in).
 *
 * A kind's cost is the time of the systems it declares, by its share of their entities: the
 * kind's awake members over the population of its first system (when known), else the whole
 * system. A flag is a system over the threshold that no kind declares (the service itself and
 * the engine's fixed systems are not candidates, see NOT_CANDIDATES).
 */

import type { SystemCost } from "../tick-timings.js";
import type { PresenceStats } from "./presence-system.js";

/** Systems that are never presence candidates: the service itself and the world's plumbing. */
const NOT_CANDIDATES = new Set(["presence", "streamer", "reloader", "physics", "integrate"]);

export interface PresenceReportInput {
  stats: PresenceStats;
  timings: readonly SystemCost[];
  kinds: ReadonlyArray<{ id: string; systems: readonly string[] }>;
  thresholdMs: number;
  /** How many entities a system runs over now, when known (creatures: the CreatureSystem's). */
  entitiesOf: (system: string) => number | undefined;
}

export interface PresenceReport {
  records: number;
  awake: number;
  dormant: number;
  awakeUnits: number;
  budgetUnits: number;
  byKind: Record<string, { awake: number; dormant: number; awakeMembers: number; estimatedMs: number; systems: readonly string[] }>;
  /** Systems over the threshold that no kind covers, costliest first. */
  flags: string[];
  thresholdMs: number;
}

export function presenceReport(input: PresenceReportInput): PresenceReport {
  const avg = new Map(input.timings.map((t) => [t.name, t.avg]));
  const covered = new Set(input.kinds.flatMap((k) => k.systems));
  const byKind: PresenceReport["byKind"] = {};
  for (const k of input.kinds) {
    const s = input.stats.byKind[k.id] ?? { awake: 0, dormant: 0, awakeMembers: 0 };
    const population = k.systems.length > 0 ? input.entitiesOf(k.systems[0]!) : undefined;
    const share = s.awakeMembers === 0 ? 0 : population === undefined || population <= 0 ? 1 : Math.min(1, s.awakeMembers / population);
    let ms = 0;
    for (const sys of k.systems) ms += avg.get(sys) ?? 0;
    byKind[k.id] = { ...s, estimatedMs: ms * share, systems: k.systems };
  }
  const flags = input.timings
    .filter((t) => t.avg > input.thresholdMs && !covered.has(t.name) && !NOT_CANDIDATES.has(t.name))
    .sort((a, b) => b.avg - a.avg || a.name.localeCompare(b.name))
    .map((t) => t.name);
  const { records, awake, dormant, awakeUnits, budgetUnits } = input.stats;
  return { records, awake, dormant, awakeUnits, budgetUnits, byKind, flags, thresholdMs: input.thresholdMs };
}
