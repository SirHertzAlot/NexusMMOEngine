/**
 * "Found here" — the runtimes discovery turned up on this machine,
 * offered where a URL is actually used: the inspector's connect form
 * (roadmap EU8).
 *
 * The editor could always connect to a running server; you had to know
 * its URL and type it. Discovery asks this machine's known ports what
 * they are (`runtime-host.ts`, identified in `runtime-probe.ts`), and
 * the ones that speak the game channel become buttons that fill the
 * field in.
 *
 * Filling in, not connecting: connecting signs in, and a button that
 * reads "found a server" must not also be a button that logs you into
 * it. The status list (forge-integrations.tsx) shows the same findings
 * and stays a read-out.
 */

import * as React from "react";
import { listRuntimes } from "../runtime-client.js";
import type { Runtime } from "../runtime-probe.js";

export interface Discovery {
  runtimes: Runtime[];
  probed: number[];
  /** The host did not answer: discovery is simply unavailable, which is not a failure. */
  failed: boolean;
}

export const EMPTY_DISCOVERY: Discovery = { runtimes: [], probed: [], failed: false };

/**
 * Ask once while `enabled`, and again when `again` changes. A panel
 * standing in for itself (a fixture, the preview harness, a test) asks
 * nothing: there is no machine behind it to find anything on.
 */
export function useDiscovery(enabled = true, again = 0): Discovery {
  const [found, setFound] = React.useState<Discovery>(EMPTY_DISCOVERY);
  React.useEffect(() => {
    if (!enabled) return;
    let live = true;
    listRuntimes().then(
      (r) => live && setFound({ runtimes: r.runtimes, probed: r.probed, failed: false }),
      () => live && setFound({ ...EMPTY_DISCOVERY, failed: true }),
    );
    return () => {
      live = false;
    };
  }, [enabled, again]);
  return found;
}

/** What to say when nothing can be offered — never a blank space. */
export function discoveryNote(found: Discovery): string {
  if (found.failed) return "Discovery is unavailable: the dev host is not serving /api/editor/runtimes.";
  if (found.probed.length === 0) return "Looking for runtimes on this machine…";
  const attachable = found.runtimes.filter((r) => r.attach !== null);
  if (attachable.length > 0) return "Found on this machine:";
  const others = found.runtimes.filter((r) => r.role !== "closed");
  return others.length === 0
    ? `Nothing is running on ${found.probed.join(", ")}. Press Play, or type the URL of a server elsewhere.`
    : `Nothing on ${found.probed.join(", ")} speaks the game channel (${others.map((r) => `${r.port}: ${r.detail}`).join("; ")}).`;
}

export function FoundRuntimes({ found, onUse }: { found: Discovery; onUse: (url: string) => void }): React.JSX.Element {
  const attachable = found.runtimes.filter((r) => r.attach !== null);
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="found-runtimes">
      <span>{discoveryNote(found)}</span>
      {attachable.map((r) => (
        <button
          key={r.port}
          type="button"
          className="rounded border px-2 py-0.5"
          style={{ borderColor: "var(--m3-outline-variant)" }}
          data-testid={`use-runtime-${r.port}`}
          title={`Put ${r.attach as string} in the field (it does not connect)`}
          onClick={() => onUse(r.attach as string)}
        >
          {r.port}
          {r.ours ? " · started by the editor" : " · started outside the editor"}
        </button>
      ))}
    </div>
  );
}
