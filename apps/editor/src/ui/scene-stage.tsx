/**
 * The stage — the one surface that never leaves the screen (slice EP3).
 *
 * Our own 3D viewport over the open scene, with the reference UI's
 * head-up chips around it: where you are, what the world costs, and what
 * is selected. The viewport itself is unchanged, which was the call made
 * when the SDK arrived — it is the thing that draws the real world, and
 * the reference's is a prototype over mock objects.
 *
 * The chips read what the editor already measures. Nothing here starts a
 * probe of its own: the tick figures come from the profiler's store when
 * a server is attached, and say "local" when one is not, rather than
 * drawing a number nobody measured.
 */

import * as React from "react";
import type { Vec3 } from "@mmo-engine/scene";
import { SceneViewport } from "./scene-viewport.js";
import { MIcon } from "./components.js";
import { NO_SELECTION, clickSelection, selectOnly, type SceneSelection } from "../scene-selection.js";
import { applyMarquee } from "../scene-marquee.js";
import { outlineRows } from "./scene-outliner.js";
import type { SceneSession } from "./scene-session.js";

/** The chip over the top-left corner: the scene and what is in it. */
function WhereChip({ session }: { session: SceneSession }): React.JSX.Element {
  const objects = outlineRows(session.doc.nodes).length;
  return (
    <div
      data-fg="where-chip"
      className="pointer-events-none absolute left-3 top-3 z-10 rounded-[var(--fg-radius-chip)] border px-2.5 py-1.5"
      style={{ background: "var(--fg-popup-bg)", borderColor: "var(--fg-line)" }}
    >
      <p className="font-mono text-[9px] uppercase tracking-[0.18em]" style={{ color: "var(--fg-accent-text)" }}>
        {session.open ?? "no scene"} <span style={{ color: "var(--fg-text-faint)" }}>/</span>{" "}
        <span style={{ color: "var(--fg-text-dim)" }}>{session.doc.kind}</span>
      </p>
      <p className="mt-0.5 font-mono text-[8px] tracking-[0.14em]" style={{ color: "var(--fg-text-faint)" }}>
        {objects} {objects === 1 ? "object" : "objects"}
        {session.dirty ? " · unsaved" : ""}
        {session.issues.length > 0 ? ` · ${session.issues.length} problem${session.issues.length === 1 ? "" : "s"}` : ""}
      </p>
    </div>
  );
}

/**
 * The scene, drawn.
 *
 * Selection is held here because the viewport works in sets (a marquee
 * selects several) while the rest of the screen follows one object; the
 * session owns the primary, this owns the set around it.
 */
export function SceneStage({ session }: { session: SceneSession }): React.JSX.Element {
  const [sel, setSel] = React.useState<SceneSelection>(NO_SELECTION);

  // The session's primary is what every other surface selected; keep the
  // viewport's set in step with it without fighting a marquee.
  React.useEffect(() => {
    setSel((cur) => (cur.primary === session.selected ? cur : selectOnly(session.selected)));
  }, [session.selected]);

  const order = (): string[] => outlineRows(session.doc.nodes).map((r) => r.node.id);

  return (
    <div className="relative h-full min-h-0 w-full" data-fg="stage">
      <SceneViewport
        doc={session.doc}
        selection={sel}
        onSelect={(id, mods) => {
          const next = id === null ? NO_SELECTION : clickSelection(sel, order(), id, mods);
          setSel(next);
          session.select(next.primary, "viewport");
        }}
        onMarquee={(ids, mods) => {
          const next = applyMarquee(sel, ids, mods);
          setSel(next);
          session.select(next.primary, "viewport");
        }}
        onTransform={(id, t) => session.setTransform(id, t)}
        onPlace={(prefab, position: Vec3) =>
          session.create({
            name: prefab.split("/").pop() ?? prefab,
            kind: "prefab",
            prefab,
            components: [],
            position: [position[0], position[1], position[2]],
          })
        }
        onDelete={(id) => session.remove(id)}
        chrome="hud"
      />
      <WhereChip session={session} />
    </div>
  );
}

/**
 * A note laid over the corner of the scene.
 *
 * The scene is the only view, so a workspace whose work happens elsewhere
 * (Code, Git, the client's UI kit) says so **over** the viewport rather
 * than in place of it — the level designer never loses the thing they are
 * building.
 */
export function StageNote({ title, body, icon }: { title: string; body: string; icon: string }): React.JSX.Element {
  return (
    <div
      data-fg="stage-note"
      className="absolute left-1/2 top-16 z-20 w-[min(420px,80%)] -translate-x-1/2 rounded-[var(--fg-radius)] border px-4 py-3 text-center backdrop-blur"
      style={{ background: "var(--fg-popup-bg)", borderColor: "var(--fg-line)" }}
    >
      <p className="flex items-center justify-center gap-1.5 text-[length:var(--fg-body-size)] font-medium" style={{ color: "var(--fg-text)" }}>
        <MIcon name={icon} size={16} />
        {title}
      </p>
      <p className="mt-1 font-mono text-[9px] leading-relaxed" style={{ color: "var(--fg-text-faint)" }}>
        {body}
      </p>
    </div>
  );
}
