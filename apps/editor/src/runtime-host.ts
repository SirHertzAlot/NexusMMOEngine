/**
 * Runtime discovery on the editor dev host (slice EU8's other half).
 * One loopback route, wired in host.ts:
 *
 *   GET /api/editor/runtimes            → { ok, runtimes, probed }
 *   GET /api/editor/runtimes?port=7779  → the same, with that port too
 *
 * The host does only what the browser cannot: ask a port on this
 * machine whether anything is there. What an answer MEANS is
 * `runtime-probe.ts`, pure and shared with the panel's own words.
 *
 * Loopback only, and that is a rule rather than a default: the host
 * builds every URL itself from a port number, so there is no host to
 * pass in and no way to turn this into a scanner pointed at someone
 * else's machine. A port that is asked for must be a real port number;
 * anything else is refused rather than clamped.
 *
 * Each probe is given a short deadline and they all run at once, so the
 * whole list answers in about as long as the slowest single port, and a
 * firewalled port that never answers costs the deadline and not more.
 */

import { KNOWN_TARGETS, identify, sortRuntimes, type ProbeAnswer, type Runtime, type RuntimeTarget } from "./runtime-probe.js";
import { failureReply, type RouteReply } from "./api.js";

/** How long a port has to answer before it counts as nothing. */
export const PROBE_MS = 600;

/** Only what the identification needs; a dev server's whole page is not interesting. */
const BODY_CHARS = 512;

export interface RuntimeHostDeps {
  /** Ask one port, or resolve null when nothing answered in time. */
  ask: (target: RuntimeTarget) => Promise<ProbeAnswer | null>;
  /** The port of the server the editor itself started, when one runs. */
  ourPort: () => number | null;
}

/** The real probe: plain HTTP to loopback, with a deadline. */
export const askPort = async (target: RuntimeTarget): Promise<ProbeAnswer | null> => {
  try {
    const res = await fetch(`http://127.0.0.1:${target.port}${target.path}`, {
      signal: AbortSignal.timeout(PROBE_MS),
      headers: { accept: "*/*" },
    });
    return { status: res.status, body: (await res.text()).slice(0, BODY_CHARS) };
  } catch {
    // Refused, reset, timed out: from here they are all "nothing answered".
    return null;
  }
};

/** A port asked for by the caller, or null when it is not one. */
export function extraTarget(raw: string | null): RuntimeTarget | null {
  if (raw === null || raw.trim() === "") return null;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { port, path: "/health", what: `port ${port}, which you asked about` };
}

/** The targets to probe: the known ones, plus one asked for that is not already there. */
export function targetsFor(extra: RuntimeTarget | null): RuntimeTarget[] {
  const known = [...KNOWN_TARGETS];
  return extra === null || known.some((t) => t.port === extra.port) ? known : [...known, extra];
}

/** Probe every target at once and say what each is. */
export async function probeRuntimes(deps: RuntimeHostDeps, targets: readonly RuntimeTarget[]): Promise<Runtime[]> {
  const ours = deps.ourPort();
  const answers = await Promise.all(targets.map((t) => deps.ask(t)));
  return sortRuntimes(targets.map((t, i) => identify(t, answers[i], ours !== null && ours === t.port)));
}

export async function handleRuntimesRoute(
  method: string,
  pathname: string,
  search: string,
  deps: RuntimeHostDeps,
): Promise<RouteReply | null> {
  if (pathname !== "/api/editor/runtimes") return null;
  if (method !== "GET") return { status: 405, body: { ok: false, error: "method not allowed" } };
  const raw = new URLSearchParams(search).get("port");
  if (raw !== null && raw.trim() !== "" && extraTarget(raw) === null) {
    return { status: 400, body: { ok: false, error: `"${raw}" is not a port number` } };
  }
  try {
    const targets = targetsFor(extraTarget(raw));
    return { status: 200, body: { ok: true, runtimes: await probeRuntimes(deps, targets), probed: targets.map((t) => t.port) } };
  } catch (err) {
    return failureReply(err);
  }
}
