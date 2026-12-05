/**
 * Shell-chrome preview for the 2026 design language (slice EU2).
 *
 * Mounts the REAL `ForgeContextBar` over the REAL stores it reads in the
 * running editor — `tool-store`, `editorSelection`, `playUiStore` — with
 * the forge inspector beneath it so the still shows the bar in a shell
 * rather than floating on its own. Nothing is reimplemented here.
 *
 * `window.__forgeDrive` writes those same stores, which is how
 * capture.mjs films the bar changing: every frame of the GIF is the real
 * component reacting to the real store, not a storyboard.
 */

import * as React from "react";
import { createRoot } from "react-dom/client";
import type { EntitySnapshot } from "../../inspectors/ecs.js";
import { ForgeContextBar } from "../forge-chrome.js";
import { ForgeEntityInspector } from "../forge-inspector.js";
import { ForgeProfilerView, type Timings } from "../forge-profiler.js";
import { ForgeSystemsView, systemSignatures } from "../forge-systems.js";
import { ForgeIntegrationsView, integrationRows } from "../forge-integrations.js";
import { OutlinerBadges } from "../outliner-badges-view.js";
import { ForgeConsoleView } from "../forge-console.js";
import { everything, type ConsoleEntry } from "../console-log.js";
import type { SceneNode } from "@mmo-engine/scene";
import { indexEcsGraph, type EcsGraphPayload } from "../../ecs-graph-model.js";
import { editorSelection } from "../editor-selection.js";
import { setTool } from "../tool-store.js";
import { playUiStore } from "../play-ui-store.js";
import type { PlayModeState } from "../../play-mode.js";
import type { VcsFile } from "../../vcs-client.js";
import type { CodeStatus } from "../../code-client.js";

const SNAPSHOT: EntitySnapshot = {
  tick: 184_210,
  entities: new Map([
    [
      13n,
      {
        wireId: 13n,
        transform: { px: 3, py: 1.6, pz: 2.5, qx: 0, qy: 0, qz: 0, qw: 1, sx: 1, sy: 1, sz: 1 },
        velocity: { lx: 1.4, ly: 0, lz: -0.35, ax: 0, ay: 0.6, az: 0 },
        health: { current: 64, max: 100 },
        chunk: { chunkId: 182n, seed: 90_210n, lod: 0 },
        body: {
          shapeKind: 1, halfX: 0.4, halfY: 0.9, halfZ: 0.4, radius: 0.4,
          mass: 72, motionType: 2, layer: 1, friction: 0.6, restitution: 0.1,
        },
      },
    ],
  ]),
};

const fixture = (): EntitySnapshot => SNAPSHOT;

function file(path: string, over: Partial<VcsFile> = {}): VcsFile {
  return { path, docType: "scene", status: "modified", staged: false, conflicted: false, ...over };
}

/** The tree states the bar distinguishes, in worsening order. */
const TREES: Record<string, { branch: string; files: VcsFile[] } | null> = {
  clean: { branch: "main", files: [] },
  changed: {
    branch: "claude/editor-ui-2026",
    files: [file("content/scenes/arena.json"), file("content/rules/combat.json")],
  },
  conflict: {
    branch: "claude/editor-ui-2026",
    files: [file("content/scenes/arena.json"), file("content/rules/combat.json", { conflicted: true })],
  },
  none: null,
};

export interface DriveStep {
  tree?: keyof typeof TREES;
  tool?: string;
  play?: PlayModeState;
  problems?: number;
  select?: boolean;
}

function Shell(): React.JSX.Element {
  const [tree, setTree] = React.useState<keyof typeof TREES>("clean");
  const [problems, setProblems] = React.useState(0);

  // The capture harness drives the real stores; only the two values the
  // shell owns in production (the VCS poll and the problem total) are
  // state here, because in the editor they are the shell's own.
  React.useEffect(() => {
    (window as unknown as { __forgeDrive?: (step: DriveStep) => void }).__forgeDrive = (step) => {
      if (step.tree) setTree(step.tree);
      if (step.problems !== undefined) setProblems(step.problems);
      if (step.tool) setTool(step.tool);
      if (step.play) playUiStore.set((p) => ({ ...p, pmState: step.play as PlayModeState }));
      if (step.select === true) {
        editorSelection.select({
          source: "entity-list",
          kind: "entity",
          id: "13",
          label: "Entity 13",
          components: [],
        });
      }
      if (step.select === false) editorSelection.clear("entity-list");
    };
  }, []);

  return (
    <div
      data-shot="chrome"
      data-theme="forge"
      style={{
        width: 1180,
        height: 560,
        display: "flex",
        flexDirection: "column",
        background: "var(--fg-canvas)",
        border: "1px solid var(--fg-line)",
      }}
    >
      <ForgeContextBar
        workspaceLabel="Scene"
        viewLabel="ECS Inspector"
        problems={problems}
        onGoWorkspace={() => undefined}
        onOpenProblems={() => undefined}
        vcs={TREES[tree]}
      />
      <div style={{ display: "flex", minHeight: 0, flex: 1, gap: 6, padding: 6 }}>
        {/* Stand-in for the viewport: the bar is what this shot is about. */}
        <div
          className="fg-panel"
          style={{ flex: 1, display: "grid", placeItems: "center" }}
        >
          <span className="fg-label">Viewport</span>
        </div>
        <div style={{ width: 340, minHeight: 0 }}>
          <ForgeEntityInspector fixture={fixture} initialSelected="13" />
        </div>
      </div>
    </div>
  );
}

/**
 * A plausible tick, for the profiler shot. These are shapes of real
 * numbers (the gateway's own system names, a 30 Hz tick with headroom),
 * fed through the panel's real budget arithmetic — the panel computes
 * every share and tone on screen from them.
 */
/** The fixture tick trace: shaped like a real one, and the same every run. */
const RECENT = Array.from(
  { length: 120 },
  (_, i) => 8.4 + 2.1 * Math.sin(i / 7) + (i % 23 === 0 ? 7.5 : 0) + (i === 94 ? 13.3 : 0),
);

const TIMINGS: Timings = {
  ticks: 1000,
  window: 1000,
  p50: 8.42,
  p99: 21.7,
  avg: 9.06,
  max: 21.7,
  recent: RECENT,
  systems: [
    { name: "interest", avg: 4.12, max: 18.24, ran: 1000 },
    { name: "movement", avg: 2.48, max: 9.07, ran: 1000 },
    { name: "prop-collision", avg: 1.31, max: 5.6, ran: 1000 },
    { name: "character-bridge", avg: 0.94, max: 3.38, ran: 1000 },
    { name: "combat", avg: 0.77, max: 3.41, ran: 1000 },
    { name: "abilities", avg: 0.41, max: 2.15, ran: 612 },
    { name: "resident-schedule", avg: 0.33, max: 1.78, ran: 1000 },
    { name: "death", avg: 0.08, max: 0.52, ran: 241 },
  ],
};

function ProfilerShot(): React.JSX.Element {
  return (
    <div
      data-shot="profiler"
      data-theme="forge"
      style={{
        width: 560,
        height: 460,
        background: "var(--fg-canvas)",
        padding: 8,
        // The panels inside scroll, so the shot must bound them;
        // without this they grow and overlap the next section.
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <ForgeProfilerView state={{ kind: "timings", timings: TIMINGS }} />
    </div>
  );
}

/**
 * The systems shot runs over the REAL committed ECS graph, which
 * capture-shell.mjs reads off disk and hands to the page, indexed by the
 * shipped `indexEcsGraph`. The costs are the fixture tick above, so the
 * join the panel exists for is the thing in the picture.
 */
function SystemsShot(): React.JSX.Element {
  const graph = (window as unknown as { __ECS_GRAPH?: EcsGraphPayload }).__ECS_GRAPH;
  const signatures = graph ? systemSignatures(indexEcsGraph(graph)) : null;
  const costs = new Map(TIMINGS.systems.map((s) => [s.name, s.avg]));
  return (
    <div
      data-shot="systems"
      data-theme="forge"
      style={{
        width: 560,
        height: 560,
        background: "var(--fg-canvas)",
        padding: 8,
        // The panels inside scroll, so the shot must bound them;
        // without this they grow and overlap the next section.
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <ForgeSystemsView signatures={signatures} costs={costs} codeStatus={CODE} />
    </div>
  );
}

/** The handoff's state in the shots: VS Code found, as on a dev machine. */
const CODE: CodeStatus = {
  repoRoot: "/home/sam/engine",
  editor: { command: "code", found: true, version: "1.96.2" },
};

/**
 * The integrations shot. Inputs are a plausible working state fed
 * through the panel's real `integrationRows`, which decides every tone
 * and word on screen — including the two we have not built, which the
 * list always carries.
 */
function IntegrationsShot(): React.JSX.Element {
  const rows = integrationRows({
    play: "running",
    runtimes: {
      probed: [7777, 3000, 5173],
      runtimes: [
        { port: 7777, role: "region", detail: "the region gateway the editor started", attach: "ws://127.0.0.1:7777", ours: true },
        { port: 3000, role: "edge", detail: "the edge, with the region behind it up", attach: null, ours: false },
      ],
    },
    vcs: {
      branch: "claude/editor-ui-2026",
      files: [file("content/scenes/arena.json"), file("content/rules/combat.json")],
    },
    locks: { "content/scenes/arena.json": { owner: "sam", since: "2026-11-26T10:00:00Z" } },
    code: CODE,
    blender: {
      dir: "assets/live",
      addon: "scripts/blender/mmo_live_link.py",
      models: [{ name: "hero", bytes: 2_200_000, at: Date.now() - 120_000, pushes: 2, from: "hero.blend" }],
    },
    graph: {
      state: "stale",
      graphCommit: "207c31b",
      compareCommit: "a3b7d7b",
      compareLabel: "repo HEAD",
      reason: "stale · graph 207c31b != repo HEAD a3b7d7b",
    },
  });
  return (
    <div
      data-shot="integrations"
      data-theme="forge"
      style={{
        width: 560,
        height: 360,
        background: "var(--fg-canvas)",
        padding: 8,
        // The panels inside scroll, so the shot must bound them;
        // without this they grow and overlap the next section.
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <ForgeIntegrationsView rows={rows} />
    </div>
  );
}

/**
 * The outliner shot: the REAL row badges over real `SceneNode` shapes,
 * laid out the way the Scenes panel's Outliner lays its rows out. The
 * chips, the overflow count and the `nC` badge are all decided by the
 * shipped `nodeBadges` / `chipLabel`.
 */
const OUTLINER: Array<{ node: SceneNode; depth: number }> = [
  { node: { id: "world_root", name: "World root", kind: "group" }, depth: 0 },
  {
    node: {
      id: "guard_a", name: "Guard A", kind: "actor",
      components: { Health: {}, Transform: {}, NavAgent: {} },
    },
    depth: 1,
  },
  {
    node: {
      id: "guard_b", name: "Guard B", prefab: "camps/goblin",
      components: { Health: {}, Transform: {}, NavAgent: {}, Loot: {}, Breakable: {} },
    },
    depth: 1,
  },
  { node: { id: "props", name: "Props", kind: "group" }, depth: 1 },
  {
    node: { id: "crate_01", name: "Crate 01", kind: "prop", components: { Transform: {}, Breakable: {} } },
    depth: 2,
  },
];

function OutlinerShot(): React.JSX.Element {
  return (
    <div
      data-shot="outliner"
      data-theme="forge"
      style={{
        width: 420,
        background: "var(--fg-canvas)",
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 2,
      }}
    >
      <span className="fg-label" style={{ paddingBottom: 6 }}>
        Outliner
      </span>
      {OUTLINER.map(({ node, depth }, i) => (
        <div
          key={node.id}
          className="cursor-pointer rounded px-2 py-1"
          style={{
            paddingLeft: 8 + depth * 14,
            fontSize: 12,
            color: "var(--m3-on-surface)",
            background: i === 2 ? "var(--m3-secondary-container)" : undefined,
          }}
        >
          <span className="flex items-baseline gap-1.5">
            <span className="min-w-0 truncate">{node.name || node.id}</span>
            <span className="text-xs opacity-60">{node.prefab ?? node.kind ?? "group"}</span>
            <OutlinerBadges node={node} />
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * The console shot. Entries are the shapes the three real sources push
 * — a server log page through `lineTone`, a bake, an editor
 * notification — and the panel's own filtering and counting decide
 * everything on screen.
 */
const base = new Date(2026, 10, 26, 14, 3, 1).getTime();
const CONSOLE: ConsoleEntry[] = [
  { seq: 1, at: base, source: "server", level: "info", text: "[gateway] listening on 127.0.0.1:7777" },
  { seq: 2, at: base + 1200, source: "server", level: "info", text: "[world] region 0182 loaded · 1,284 entities" },
  { seq: 3, at: base + 2600, source: "bake", level: "info", text: "terrain: 42 tiles · 1.8 s" },
  { seq: 4, at: base + 4100, source: "server", level: "warn", text: "WARN sidecar restart (attempt 1 of 3)" },
  { seq: 5, at: base + 5500, source: "editor", level: "warn", text: "Fullscreen was blocked by the browser" },
  { seq: 6, at: base + 7300, source: "bake", level: "error", text: "settlement: bake failed · no road reaches town 4" },
  { seq: 7, at: base + 9100, source: "server", level: "error", text: "Error: failed to bind debug port 9229" },
  { seq: 8, at: base + 11_200, source: "server", level: "info", text: "[tick] p50 8.42 ms · p99 21.70 ms" },
];

function ConsoleShot(): React.JSX.Element {
  return (
    <div
      data-shot="console"
      data-theme="forge"
      style={{
        width: 760,
        height: 330,
        background: "var(--fg-canvas)",
        padding: 8,
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      <ForgeConsoleView
        entries={CONSOLE}
        filter={everything()}
        onFilter={() => undefined}
        onClear={() => undefined}
      />
    </div>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("forge shell preview: #root missing");
createRoot(root).render(
  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16 }}>
    <Shell />
    <ProfilerShot />
    <SystemsShot />
    <IntegrationsShot />
    <OutlinerShot />
    <ConsoleShot />
  </div>,
);
