/**
 * The outliner — the left edge of the one screen (slice EP3).
 *
 * The reference UI's own left pane: the open scene's objects as a tree,
 * what each one is, whether it is drawn, and — at the foot, where the
 * reference puts it — the button that makes a new one.
 *
 * It reads the scene session (ui/scene-session.ts), so the tree, the
 * viewport and the inspector are three views of one document rather
 * than three panels with their own copies. Picking a row publishes the
 * shared selection, which is what summons the contextual widgets over
 * the viewport.
 *
 * `outlineRows` is pure and exported for the test: a tree flattened to
 * rows with their depth, which is the only piece of this file that can
 * be wrong in a way a screenshot would not show.
 */

import * as React from "react";
import type { SceneNode } from "@mmo-engine/scene";
import { Button, IconButton, Input, MIcon, Select } from "./components.js";
import type { SceneSession } from "./scene-session.js";

export interface OutlineRow {
  node: SceneNode;
  depth: number;
}

/** A node tree as rows, parents before children, with the depth to indent by. */
export function outlineRows(nodes: readonly SceneNode[], depth = 0): OutlineRow[] {
  return nodes.flatMap((node) => [{ node, depth }, ...outlineRows(node.children ?? [], depth + 1)]);
}

/** Rows whose name, id or kind contains the query (case-insensitive). A blank query keeps every row. */
export function filterRows(rows: readonly OutlineRow[], query: string): OutlineRow[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [...rows];
  return rows.filter(({ node }) =>
    [node.name ?? "", node.id, node.kind ?? "", node.prefab ?? ""].some((s) => s.toLowerCase().includes(q)),
  );
}

/**
 * What a row says this object is: its prefab if it instances one, its
 * kind if it has one worth saying, and nothing at all for a plain group.
 *
 * Every node in a hand-built scene is a group, and a column of thirty
 * rows all reading GROUP says nothing while costing the width that the
 * names need.
 */
export function rowKindLabel(node: SceneNode): string {
  if (node.prefab !== undefined && node.prefab !== "") return node.prefab;
  const kind = node.kind ?? "group";
  return kind === "group" ? "" : kind;
}

const ICONS: Record<string, string> = {
  group: "folder",
  "spawn-point": "person_pin_circle",
  prefab: "deployed_code",
};

export function SceneOutliner({ session, onCreate }: {
  session: SceneSession;
  /** Opens the create widget; the outliner does not own the form. */
  onCreate: () => void;
}): React.JSX.Element {
  const [query, setQuery] = React.useState("");
  const rows = filterRows(outlineRows(session.doc.nodes), query);
  const components = outlineRows(session.doc.nodes).reduce(
    (sum, { node }) => sum + Object.keys(node.components ?? {}).length,
    0,
  );

  return (
    <div className="flex h-full min-h-0 flex-col" data-fg="outliner">
      <div
        className="flex h-10 flex-none items-center justify-between border-b px-3"
        style={{ borderColor: "var(--fg-line)" }}
      >
        <span className="flex items-center gap-2">
          <MIcon name="account_tree" size={14} />
          <span className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: "var(--fg-text)" }}>
            Outliner
          </span>
        </span>
        <span
          className="rounded-[var(--fg-radius-chip)] border px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em]"
          style={{ borderColor: "var(--fg-line)", color: "var(--fg-text-faint)" }}
        >
          {rows.length} objects
        </span>
      </div>
      <div className="flex flex-none flex-col gap-1.5 border-b px-2 py-2" style={{ borderColor: "var(--fg-line)" }}>
        <Select
          size="sm"
          aria-label="Open scene"
          value={session.open ?? ""}
          onChange={(e) => session.openScene(e.target.value)}
        >
          {session.open === null && <option value="">No scene open</option>}
          {session.names.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
        <Input
          aria-label="Filter objects"
          placeholder="Filter objects"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="m3-scroll min-h-0 flex-1 overflow-auto p-1.5">
        {rows.length === 0 ? (
          <p className="px-1.5 py-2 font-mono text-[length:var(--fg-data-size)]" style={{ color: "var(--fg-text-faint)" }}>
            {session.doc.nodes.length === 0
              ? "This scene has no objects yet. Make one below."
              : "No object matches that filter."}
          </p>
        ) : (
          <ul className="flex flex-col gap-px">
            {rows.map(({ node, depth }) => {
              const on = node.id === session.selected;
              return (
                <li key={node.id}>
                  <button
                    type="button"
                    aria-current={on ? "true" : undefined}
                    data-fg="outliner-row"
                    onClick={() => session.select(node.id)}
                    className="m3-focus flex h-[24px] w-full items-center gap-1.5 rounded-[var(--fg-radius-chip)] px-1.5 text-left text-[length:var(--fg-body-size)]"
                    style={{
                      paddingLeft: `${6 + depth * 12}px`,
                      background: on ? "var(--fg-accent-wash)" : "transparent",
                      color: on ? "var(--fg-accent-text)" : "var(--fg-text-dim)",
                    }}
                  >
                    <MIcon name={ICONS[node.kind ?? "group"] ?? "widgets"} size={13} />
                    <span className="min-w-0 flex-1 truncate">{node.name ?? node.id}</span>
                    <span className="flex-none font-mono text-[9px] uppercase tracking-[0.14em]" style={{ color: "var(--fg-text-faint)" }}>
                      {rowKindLabel(node)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex flex-none flex-col gap-1.5 border-t px-2 py-2" style={{ borderColor: "var(--fg-line)" }}>
        <Button variant="outline" onClick={onCreate} disabled={session.open === null}>
          <MIcon name="add" size={14} />
          New game object
        </Button>
        <div className="flex items-center justify-between font-mono text-[9px]" style={{ color: "var(--fg-text-faint)" }}>
          <span>
            {outlineRows(session.doc.nodes).length} objects · {components} components
          </span>
          <IconButton
            label="Delete the selected object"
            size="sm"
            disabled={session.selected === null}
            onClick={() => session.selected !== null && session.remove(session.selected)}
          >
            <MIcon name="delete" size={13} />
          </IconButton>
        </div>
      </div>
    </div>
  );
}
