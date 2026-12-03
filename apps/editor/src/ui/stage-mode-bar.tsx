/**
 * The workspace's Scene / Game / Prefab segment (roadmap EU6).
 *
 * Two of the three are documents the Scenes workspace edits — the open
 * scene, and one prefab on its own ("the stage", prefab-stage.ts) — and
 * they are the same editor either way: the same outliner, details form,
 * gizmos, multi-select, align and undo, over a document the panel swapped.
 *
 * The third is not a document at all. Game is the running game, and
 * picking it does exactly what the toolbar's Play does, so this segment
 * claims nothing new: it hands over to play mode and the workspace
 * changes with it. That is why Game never reads as the active segment
 * here — while the game runs, this panel is not the one on screen.
 *
 * The reference draws the segment over the viewport. Ours governs which
 * document is open, which is the workspace bar's business, and since the
 * viewport IS the workspace (EB4) it sits over the viewport either way.
 *
 * Presentational: every action is the panel's, and `dirty` only draws the
 * asterisk.
 */

import * as React from "react";
import { Button, Select } from "./components.js";

export type StageMode = "scene" | "prefab";

export interface StageModeBarProps {
  mode: StageMode;
  /** The prefabs the project has (the prefabs data table's keys). */
  prefabs: readonly string[];
  /** The prefab on the stage, or null in prefab mode with nothing opened yet. */
  prefab: string | null;
  /** Unsaved edits in the document on screen. */
  dirty: boolean;
  onScene(): void;
  onGame(): void;
  onPrefabMode(): void;
  onOpenPrefab(name: string): void;
  onNewPrefab(): void;
}

const SEGMENTS: Array<{ id: StageMode | "game"; label: string; title: string }> = [
  { id: "scene", label: "Scene", title: "Edit the open scene" },
  { id: "game", label: "Game", title: "Play the open scene (the same as the toolbar's Play)" },
  { id: "prefab", label: "Prefab", title: "Edit one prefab on its own" },
];

export function StageModeBar(props: StageModeBarProps): React.JSX.Element {
  const { mode, prefabs, prefab, dirty } = props;
  const pick = (id: StageMode | "game"): void => {
    if (id === "game") props.onGame();
    else if (id === "scene") props.onScene();
    else props.onPrefabMode();
  };
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="stage-mode-bar">
      <div className="inline-flex overflow-hidden rounded-md border" style={{ borderColor: "var(--m3-outline-variant)" }} role="group" aria-label="Edit mode">
        {SEGMENTS.map((s) => {
          const active = s.id === mode;
          return (
            <button
              key={s.id}
              type="button"
              title={s.title}
              aria-pressed={active}
              data-testid={`stage-mode-${s.id}`}
              onClick={() => pick(s.id)}
              className="px-3 py-1 text-xs"
              style={{
                background: active ? "var(--m3-secondary-container)" : "transparent",
                color: active ? "var(--m3-on-secondary-container)" : "var(--m3-on-surface-variant)",
                fontWeight: active ? 500 : 400,
              }}
            >
              {s.label}
            </button>
          );
        })}
      </div>
      {mode === "prefab" && (
        <>
          <Select
            size="md"
            value={prefab ?? ""}
            onChange={(e) => e.target.value && props.onOpenPrefab(e.target.value)}
            aria-label="Open prefab"
          >
            <option value="">{prefabs.length ? "Open prefab…" : "No prefabs yet"}</option>
            {prefabs.map((n) => <option key={n}>{n}</option>)}
          </Select>
          <Button size="sm" variant="outline" onClick={props.onNewPrefab}>New prefab</Button>
          {prefab !== null && (
            <span className="text-xs" style={{ color: "var(--m3-on-surface-variant)" }} data-testid="stage-name">
              editing prefab "{prefab}"{dirty ? " *" : ""} — every scene that places it changes with it
            </span>
          )}
        </>
      )}
    </div>
  );
}

/** What the stage shows before a prefab is opened. */
export function StagePlaceholder({ prefabs }: { prefabs: readonly string[] }): React.JSX.Element {
  return (
    <div className="flex h-full items-center justify-center p-6 text-center text-xs" style={{ color: "var(--m3-on-surface-variant)" }} data-testid="stage-placeholder">
      {prefabs.length === 0
        ? "No prefabs yet. New prefab starts an empty one, or arrange nodes in a scene and use Make prefab."
        : "Open a prefab above to edit it on its own. Its children are the prefab's; every scene that places it follows what you save."}
    </div>
  );
}
