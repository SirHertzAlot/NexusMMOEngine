/**
 * What is running on this machine, and which part of the game it is
 * (roadmap EU8's other half: the editor could always attach to a
 * runtime, but you had to know its URL and type it).
 *
 * Pure: the ports worth asking about, and what an answer means. The
 * asking is `runtime-host.ts`, which does it over loopback only.
 *
 * Everything here is identified from a real answer, never from a port
 * being open:
 *
 *   - the region gateway serves `GET /health` as the plain text "ok"
 *     (packages/engine-core/src/net/health.ts) on the same port as the
 *     game channel, so a region found this way can be attached to;
 *   - the edge serves `GET /health` as JSON carrying `core`, which is
 *     its own view of whether the region behind it is up — worth
 *     repeating, because "the edge is up and the core is not" is the
 *     state that looks like the game being broken;
 *   - the client's dev server answers HTML.
 *
 * Anything else that answers is reported as exactly that: something is
 * listening, and it is not ours. A port nothing answers on is closed,
 * which is not a fault — most of the time most of these are not meant
 * to be running.
 */

/** Which part of the game answered. */
export type RuntimeRole = "region" | "edge" | "client" | "other" | "closed";

export interface RuntimeTarget {
  port: number;
  /** The path to ask for. */
  path: string;
  /** What this port is for, when nothing answers. */
  what: string;
}

/**
 * The ports this project actually uses. Deliberately a list rather than
 * a sweep: a range scan would be slower, noisier and would still only
 * recognise what is below, and an editor that quietly probes a hundred
 * ports on someone's machine is not a thing to build by accident.
 */
export const KNOWN_TARGETS: readonly RuntimeTarget[] = [
  { port: 7777, path: "/health", what: "the region gateway (MMO_PORT)" },
  { port: 3000, path: "/health", what: "the edge" },
  { port: 5173, path: "/", what: "the client's dev server" },
];

export interface ProbeAnswer {
  status: number;
  /** The first part of the body; the identifications below need very little of it. */
  body: string;
}

export interface Runtime {
  port: number;
  role: RuntimeRole;
  /** One line, from the answer rather than from the port. */
  detail: string;
  /** The game channel's URL, for the roles that speak it. */
  attach: string | null;
  /** True where this is the server the editor itself started. */
  ours: boolean;
}

const json = (text: string): Record<string, unknown> | null => {
  try {
    const v = JSON.parse(text) as unknown;
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/** The game channel's URL on a port, which is the same port the region serves HTTP on. */
export const attachUrl = (port: number, host = "127.0.0.1"): string => `ws://${host}:${port}`;

/** What answered on `port`, or that nothing did (`answer: null`). */
export function identify(target: RuntimeTarget, answer: ProbeAnswer | null, ours = false): Runtime {
  const base = { port: target.port, ours };
  if (answer === null) return { ...base, role: "closed", detail: `nothing is listening (${target.what})`, attach: null };
  if (answer.status !== 200) {
    return { ...base, role: "other", detail: `something is listening, and it answered ${answer.status} — not ${target.what}`, attach: null };
  }
  const body = answer.body.trim();
  if (body === "ok") {
    return {
      ...base,
      role: "region",
      detail: ours ? "the region gateway the editor started" : "a region gateway, started outside the editor",
      attach: attachUrl(target.port),
    };
  }
  const doc = json(body);
  if (doc !== null && "core" in doc) {
    const core = String(doc.core);
    return {
      ...base,
      role: "edge",
      detail: core === "up" ? "the edge, with the region behind it up" : `the edge, and it cannot see the region (core: ${core})`,
      // Players reach the game through the edge, but the editor mirrors
      // the region's own channel, so the edge is not an attach point.
      attach: null,
    };
  }
  if (/<\/?html|<!doctype html|@vite\/client/i.test(body)) {
    return { ...base, role: "client", detail: "the client's dev server", attach: null };
  }
  return { ...base, role: "other", detail: "something is listening, and it is not one of ours", attach: null };
}

/** The found runtimes first, then the closed ports, each group in port order. */
export function sortRuntimes(found: readonly Runtime[]): Runtime[] {
  const rank = (r: Runtime): number => (r.role === "closed" ? 1 : 0);
  return [...found].sort((a, b) => rank(a) - rank(b) || a.port - b.port);
}

/** One line for the whole list, which is what a status row shows. */
export function runtimeSummary(found: readonly Runtime[]): string {
  const live = found.filter((r) => r.role !== "closed");
  if (found.length === 0) return "nothing probed yet";
  if (live.length === 0) return `nothing running on ${found.length} known ${found.length === 1 ? "port" : "ports"}`;
  const names: Record<Exclude<RuntimeRole, "closed">, string> = { region: "region", edge: "edge", client: "client", other: "something else" };
  const parts = live.map((r) => `${names[r.role as Exclude<RuntimeRole, "closed">]} on ${r.port}`);
  return parts.join(", ");
}
