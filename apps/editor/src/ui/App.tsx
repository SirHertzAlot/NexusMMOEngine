/**
 * Editor shell — the 2026 workspace layout (UI-ONLY).
 *
 * EDITOR-ARCHITECTURE.md §3: the top row (product mark, search,
 * profile), mode tabs over the active mode's workspaces, the toolbar
 * with the transport, dockable left/center/right/bottom panels, status
 * bar. The menu bar and the 17-tab workspace strip were removed in the
 * port (EU13, EU15); ui/menu-map.ts says where each menu item went.
 * Every inspector panel below is mounted unchanged — the shell only
 * decides which existing panel is visible and wraps it in dock chrome.
 * T2: WHICH of those surfaces mount at all is decided by the shell slot's
 * pinned interface template (shell-presentation.ts / shell-composition.ts);
 * the default pin is the current shell, so the arrangement is unchanged
 * until a project pins a different shell template.
 * Workspaces without a panel yet render an EmptyState that names the
 * EA slice that will own them; nothing here edits simulation state.
 */

import * as React from "react";
import { playUiStore, requestPlayStart, requestPlayStop, requestPlayTick, setPlayAutoRefresh, setPlayEntityId } from "./play-mode.js";
import { onGoPlayRequest } from "./go-play.js";
import { moduleRegistry, useModuleRegistry } from "./modules-panel.js";
import { DockPanel, EmptyState, IconButton, MIcon, OverflowMenu, SnackbarHost, TreeItem, notify, useLocalStorage } from "./components.js";
import { flagBlocked, getViewportActions, screenshotBlocked, subscribeViewportActions, toggleViewportFlag, viewportFlags } from "./viewport-actions.js";
import { getTool, setTool, subscribeTool } from "./tool-store.js";
import { getDocActions, subscribeDocActions } from "./doc-actions.js";
import { TOOLBAR_GROUPS, isShown, loadToolbar, saveToolbar, toggleGroup, DEFAULT_TOOLBAR, type ToolbarConfig } from "../toolbar-config.js";
import { usePendingChanges } from "./pending-changes.js";
import { catalogCommands, rankCommands, type PaletteCommand } from "../palette.js";
import { requestOpenAsset } from "./open-asset.js";
import { loadCatalog } from "../gameplay-client.js";
import { BakesPane, OutputPane, ProblemsPane, problemCount, useDiskProblems, useDocProblems, useServerOutput, type DiskProblems, type ServerOutput } from "./dock-panes.js";
import { DatabaseNote, FlowNote, ScaleNote, FlowScreens, ReleaseNote, ReleaseProfiles, WorldTree } from "./dock-details.js";
import { OwnedFiles } from "./owned-files.js";
import { StoryTree } from "./story-tree.js";
import { PreferencesDialog, ProfileDialog, ShellDialog } from "./shell-dialogs.js";
import { anyUnsaved, canExport, canImport, exportActive, importActive, popOutPanel, revertActive, screenshotViewport } from "./shell-actions.js";
import { SHELL } from "./shell-composition.js";
import {
  FORGE_WORKSPACES, homeFor, stageOf, stagesOf, type ForgeWorkspace, type WidgetScope,
} from "./widget-catalogue.js";
import { WidgetLayer, WidgetStrip, type WidgetPanel } from "./forge-widgets.js";
import { closeAllWidgets, openWidget } from "./widget-stack.js";
import { ForgeTransport, type RunMode } from "./forge-transport.js";
import { dockTabs, resolveTab } from "./dock-tabs.js";
import { ForgeConsolePanel } from "./forge-console.js";
import { ForgeIntegrationsPanel } from "./forge-integrations.js";
import { ChangesPanel } from "./vcs-panel.js";
import { ForgeContextBar } from "./forge-chrome.js";
import { ForgeProfilerPanel } from "./forge-profiler.js";
import { useShellComposition } from "./use-shell.js";
import { browserStorage, currentProfile, loadPrefs, recallView, rememberView, signOut } from "./editor-prefs.js";
import { requestNewScene } from "../open-scene.js";
import { loadLastSetup, saveLastSetup, setupSummary, type PlaySetup } from "./play-setup.js";
import { PlayMenu } from "./play-menu.js";
import { savedSetupsStore } from "./play-setups-store.js";
import { resolveSetupShortcut } from "./play-shortcuts.js";
import { isSelectionVisible, useEditorSelection } from "./editor-selection.js";
import { TOOL_SHORTCUT_BUTTON_LABELS, resolveEditorShortcut, shouldSkipShortcut } from "./shortcuts.js";
import { useDrag } from "./use-drag.js";
import { LiveOpsDetailsLive } from "./liveops-live.js";
import { NetworkDetailsLive } from "./network-live.js";
import { PlaytestDetails } from "./playtests-live.js";
import { QuestDetailsLive, QuestsTree } from "./quests-live.js";
import { AssetLibraryTree } from "./asset-library-tree.js";
import { AnimDetails, ClipList } from "./animation-library.js";
import { applyDeepSelection, readDeepSelection, subscribeDeepSelection } from "./deep-selection.js";
import { EcsFootprintSection } from "./ecs-footprint.js";
import { serverLink, useServerLink } from "./server-gate.js";

// ---------------------------------------------------------------- config

type WorkspaceId =
  | "design"
  | "world"
  | "scene"
  | "scenes"
  | "flow"
  | "characters"
  | "gameplay"
  | "dungeons"
  | "liveops"
  | "network"
  | "debug"
  | "database"
  | "changes"
  | "story"
  | "artaudio"
  | "release"
  | "modules";

interface Workspace {
  id: WorkspaceId;
  label: string;
  icon: string;
  /** Center views: existing panels (implementations untouched). */
  views: Array<{ id: string; label: string; icon: string; kind: "panel" | "soon"; panel?: React.JSX.Element; soon?: { icon: string; title: string; body: string } }>;
  leftTitle: string;
}

const WORKSPACES: Workspace[] = [
  {
    // The Designer surface (Phase B): view-centered, no-code authoring. Every other
    // workspace below is the Developer surface — data/IDE tooling over the same pipeline.
    id: "design", label: "Design", icon: "design_services",
    views: [], // contributed by the authoring module (modules/authoring/editor)
    leftTitle: "Hierarchy",
  },
  {
    id: "world", label: "World", icon: "public",
    views: [], // contributed by the terrain module (modules/terrain/editor)
    leftTitle: "Outliner",
  },
  {
    id: "scene", label: "Scene", icon: "landscape",
    views: [], // contributed by the ecs module (modules/ecs/editor)
    leftTitle: "Outliner",
  },
  {
    id: "scenes", label: "Scenes", icon: "account_tree",
    views: [], // contributed by the scenes module (modules/scenes/editor)
    leftTitle: "Scenes",
  },
  {
    id: "flow", label: "Flow & UI", icon: "account_tree",
    views: [], // flow graph contributed by the flow module (modules/flow/editor)
    leftTitle: "Widgets",
  },
  {
    id: "characters", label: "Characters", icon: "person",
    views: [], // contributed by the characters module (modules/characters/editor)
    leftTitle: "Catalog",
  },
  {
    id: "gameplay", label: "Gameplay", icon: "table_view",
    views: [], // contributed by the gameplay module (modules/gameplay/editor)
    leftTitle: "Tables · Developer surface",
  },
  {
    id: "dungeons", label: "Dungeons & PCG", icon: "castle",
    views: [], // contributed by the dungeons module (modules/dungeons/editor)
    leftTitle: "Library",
  },
  {
    id: "liveops", label: "Live ops", icon: "groups",
    views: [], // contributed by the liveops module (modules/liveops/editor)
    leftTitle: "Live ops",
  },
  {
    id: "network", label: "Network", icon: "lan",
    views: [], // contributed by the network module (modules/network/editor)
    leftTitle: "Network",
  },
  {
    id: "debug", label: "Debug", icon: "monitoring",
    views: [], // contributed by the debug module (modules/debug/editor)
    leftTitle: "Sessions",
  },
  {
    id: "changes", label: "Changes", icon: "commit",
    views: [], // contributed by the changes module (modules/changes/editor)
    leftTitle: "Changes",
  },
  {
    id: "database", label: "Database", icon: "database",
    views: [], // contributed by the database module (modules/database/editor)
    leftTitle: "Schema · Developer surface",
  },
  {
    id: "story", label: "Story", icon: "auto_stories",
    views: [], // quest & dialog editor, quest list and strings grid contributed by the story module (modules/story/editor)
    leftTitle: "Stories",
  },
  {
    id: "artaudio", label: "Art & audio", icon: "movie",
    views: [], // assets/materials/scale contributed by the art module; animation by characters; VFX and audio by the vfx/audio modules
    leftTitle: "Library",
  },
  {
    id: "release", label: "Release", icon: "rocket_launch",
    views: [], // pipeline/playtests/valgrind contributed by the release module; HUD layout editor by the hud module (modules/hud/editor)
    leftTitle: "Profiles",
  },
  {
    id: "modules", label: "Modules", icon: "extension",
    views: [], // contributed by the core module (modules/core/editor)
    leftTitle: "Modules",
  },
];

// Module contributions (EA3): each workspace shows its own views plus the panels enabled
// modules add; a workspace left with none says which module would fill it. The registry
// refreshes after every enable/disable, and App re-renders on its version (useModuleRegistry).
const OWN_VIEWS = new Map(WORKSPACES.map((w) => [w.id, w.views]));

/**
 * Every contributed panel by its id, with the workspace and view it came
 * from (EP1).
 *
 * The shell routes by panel now — a stage is a panel, a widget is a
 * panel — but the left tree, the details pane and the deep links still
 * speak the old workspace/view pair, so this keeps the two in step
 * instead of forking the router.
 */
const PANEL_INDEX = new Map<string, { workspace: WorkspaceId; view: string; title: string; icon: string; element: React.JSX.Element }>();

/** The contributed panels as the widget layer wants them. */
function widgetPanels(): WidgetPanel[] {
  return [...PANEL_INDEX].map(([id, p]) => ({ id, title: p.title, icon: p.icon, render: () => p.element }));
}

function syncModuleViews(): void {
  PANEL_INDEX.clear();
  for (const w of WORKSPACES) {
    const added = moduleRegistry.panels(w.id).map((p) => ({ id: p.id, label: p.title, icon: p.icon, kind: "panel" as const, panel: p.render() as React.JSX.Element }));
    const all = [...(OWN_VIEWS.get(w.id) ?? []), ...added];
    for (const v of all) {
      if (v.kind !== "panel" || v.panel === undefined) continue;
      PANEL_INDEX.set(v.id, { workspace: w.id, view: v.id, title: v.label, icon: v.icon, element: v.panel });
    }
    w.views = all.length > 0 ? all : [{ id: "none", label: "Disabled", icon: "extension_off", kind: "soon", soon: { icon: "extension_off", title: `No module contributes to ${w.label}`, body: "Enable one in the Modules workspace." } }];
  }
}
syncModuleViews();
moduleRegistry.subscribe(syncModuleViews);

/** Words that find a view in Ctrl K beyond its label. */
const VIEW_KEYWORDS: Record<string, string> = {
  authoring: "authoring design designer viewport widgets hierarchy no-code verbs provenance",
  terrain: "terrain sculpt brush heightmap regenerate world map",
  ecs: "ecs inspector entities components live",
  scene: "scene document outliner nodes viewport place",
  flow: "flow graph screens login character select transitions",
  hud: "hud layout frames chat bag widgets",
  records: "characters records accounts saved",
  grids: "creatures items skills spells species stats balance",
  content: "content browser catalog assets prefabs",
  tables: "tables rules items loot",
  rules: "rules editor combat death body",
  dungeons: "dungeon rooms layout",
  bake: "dungeon bake paint layout rock floor pool portal theme layers shell triangles provenance",
  crafting: "crafting recipes units fittings rune stone reagent craft skill smithing",
  runs: "dungeon runs instances entrances party time limit traps chests loot rolls",
  towns: "towns settlements generator rules industry guilds resources",
  graphs: "picg graph nodes procedural",
  play: "play mode debugger overlays navmesh waypoints server",
  changes: "git commit diff merge locks version control",
  grid: "database sqlite tables rows",
  query: "database sql query",
  audit: "database audit log undo",
  "story-editor": "quest dialog npc story graph",
  assets: "art assets models textures import",
  scale: "scale size factor global buildings trees rocks height meters gauge",
  modules: "modules enable disable apply",
};

// ---------------------------------------------------------------- shell

/** Edit / Simulate / Play (§3.2): a shortcut for where the shell looks.
 *  Edit opens the Scene workspace over documents; Simulate and Play open
 *  Play mode, which owns the server lifecycle. */

export function App(): React.JSX.Element {
  const registryVersion = useModuleRegistry().version;
  const [workspace, setWorkspace] = React.useState<WorkspaceId>(() => initialHashLocation().workspace);
  const [view, setView] = React.useState<string>(() => initialHashLocation().view);
  const [leftTab, setLeftTab] = React.useState<string>("left");
  const [rightTab, setRightTab] = React.useState<string>("details");
  const [bottomTab, setBottomTab] = React.useState<string>("output");
  const [playMenu, setPlayMenu] = React.useState(false);
  const [layoutMenu, setLayoutMenu] = React.useState(false);
  const [mode, setMode] = React.useState<RunMode>("edit");
  const [palette, setPalette] = React.useState(false);
  // Play setup: owned here so the toolbar chip and the Play menu stay in
  // sync; every change persists (the Play button / F5 runs the last one,
  // and the Play mode panel reads it back on start for bots → MMO_BOTS).
  const [playSetup, setPlaySetup] = React.useState<PlaySetup>(() => loadLastSetup());
  function updatePlaySetup(next: PlaySetup): void {
    setPlaySetup(next);
    saveLastSetup(next);
  }
  // Play tint + read-only Details (§3.4/§3.5): entering play swaps what
  // panels show, never where they are.
  const { pmState } = playUiStore.useValue();
  const output = useServerOutput();
  const problems = useDocProblems();
  const diskProblems = useDiskProblems();
  const problemTotal = problemCount(diskProblems, problems);
  // The bottom dock's four tabs (EU5). A layout saved before the fold
  // names Output or Bakes; resolveTab lands it on the Console both are
  // inside now, rather than on nothing.
  const bottomTabs = React.useMemo(() => dockTabs({ problems: problemTotal }), [problemTotal]);
  const activeBottomTab = resolveTab(bottomTabs, bottomTab);
  // EU15: the shortcuts and about dialogs moved up here from the menu
  // bar with the Help menu that used to open them. The palette opens
  // them now, so the state has to live where the palette is built.
  const [dialog, setDialog] = React.useState<ShellDialogId | null>(null);
  const playing = pmState === "running" || pmState === "starting";

  // T2: which shell surfaces mount comes from the shell slot's pinned
  // template and follows the pin live — the layout state below only
  // shows/hides and sizes the docks the composition includes.
  const shell = useShellComposition();

  // Dock layout: visibility + sizes persist locally; named layouts snapshot all of it.
  const [docks, setDocks] = useLocalStorage("mmo-editor.docks", { left: true, right: true, bottom: true });
  const [leftW, setLeftW] = useLocalStorage("mmo-editor.leftW", 256);
  const [rightW, setRightW] = useLocalStorage("mmo-editor.rightW", 320);
  const [bottomH, setBottomH] = useLocalStorage("mmo-editor.bottomH", 144);
  const [savedLayouts, setSavedLayouts] = useLocalStorage<Record<string, LayoutSnapshot>>("mmo-editor.layouts", {});

  // Dock element refs for transient (per-frame) resize without re-render.
  const leftRef = React.useRef<HTMLDivElement>(null);
  const rightRef = React.useRef<HTMLDivElement>(null);
  const bottomRef = React.useRef<HTMLDivElement>(null);

  function liveResize(ref: React.RefObject<HTMLDivElement | null>, edge: "l" | "r" | "b", dx: number, dy: number): void {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (edge === "l") el.style.width = `${Math.min(480, Math.max(200, rect.width + dx))}px`;
    else if (edge === "r") el.style.width = `${Math.min(480, Math.max(240, rect.width - dx))}px`;
    else el.style.height = `${Math.min(480, Math.max(96, rect.height - dy))}px`;
  }

  function commitResize(ref: React.RefObject<HTMLDivElement | null>, edge: "l" | "r" | "b"): void {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (edge === "l") setLeftW(Math.round(rect.width));
    else if (edge === "r") setRightW(Math.round(rect.width));
    else setBottomH(Math.round(rect.height));
  }

  const ws = WORKSPACES.find((w) => w.id === workspace) ?? WORKSPACES[0];

  const selection = useEditorSelection();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const panels = React.useMemo(() => widgetPanels(), [registryVersion]);

  // EP1: which stage of the current workspace is up. The reference's
  // own viewport switch (SCENE · GAME · PREFAB) read onto what we have:
  // Design's three viewports are three ways of looking at one world.
  const [stageId, setStageId] = React.useState<string | null>(null);

  // EP1: which of the five workspaces the command bar shows as current.
  // It is state rather than a derivation of `workspace`, because a widget
  // opened over the Design viewport changes `workspace` (so the details
  // pane follows it) without moving you out of Design.
  const [forge, setForge] = React.useState<ForgeWorkspace>(() => {
    // A deep link names a panel, and the catalogue says which of the
    // five workspaces that panel belongs to — so an old link to
    // #gameplay/grids opens Design with the grids summoned, rather than
    // a workspace that is not on the bar any more.
    const home = homeFor(initialHashLocation().view);
    return home.where === "widget" || home.where === "stage" ? home.workspace : "design";
  });

  /** The panel that is this workspace's stage, if a module contributes it. */
  const stageIds = React.useMemo(() => stagesOf(forge), [forge]);
  const stagePanel = React.useMemo(() => {
    const id = stageId !== null && stageIds.includes(stageId) ? stageId : stageOf(forge);
    return id === null ? null : (PANEL_INDEX.get(id) ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forge, stageId, stageIds, registryVersion]);

  /**
   * The scopes that are live, which decides what the strip offers.
   * `project` is always live; a selection adds `selection`; an attached
   * server adds `world`.
   */
  const widgetContext = React.useMemo<{ workspace: ForgeWorkspace; scopes: ReadonlySet<WidgetScope>; label: string | null }>(() => {
    const scopes = new Set<WidgetScope>(["project"]);
    if (selection !== null) {
      scopes.add("selection");
      // The selection says which kind of editor applies: an asset row
      // brings the art widgets up, a content row the data ones.
      if (selection.kind.includes("asset")) scopes.add("asset");
      if (TABLE_KINDS.has(selection.kind)) scopes.add("table");
    }
    if (playing) scopes.add("world");
    return { workspace: forge, scopes, label: selection?.label ?? null };
  }, [forge, selection, playing]);

  // EP1: a deep link to a panel that is a widget now opens it as one.
  const summonedOnce = React.useRef(false);
  React.useEffect(() => {
    if (summonedOnce.current) return;
    const linked = initialHashLocation().view;
    const panel = PANEL_INDEX.get(linked);
    if (panel === undefined) return;
    summonedOnce.current = true;
    if (homeFor(linked).where === "widget") summon(linked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registryVersion]);

  /** Switch which of a workspace's stages is up, without leaving it. */
  function pickStage(id: string): void {
    const panel = PANEL_INDEX.get(id);
    if (panel === undefined) return;
    setStageId(id);
    React.startTransition(() => setWorkspace(panel.workspace));
    setView(panel.view);
  }

  function pickForge(id: ForgeWorkspace): void {
    closeAllWidgets();
    setForge(id);
    setStageId(null);
    const stage = stageOf(id);
    const panel = stage === null ? undefined : PANEL_INDEX.get(stage);
    if (panel !== undefined) {
      React.startTransition(() => setWorkspace(panel.workspace));
      setView(panel.view);
    }
    setPlayMenu(false);
  }

  /** Summon a panel as a widget, and point the docks at it while it is open. */
  function summon(panelId: string): void {
    const panel = PANEL_INDEX.get(panelId);
    if (panel === undefined) return;
    const home = homeFor(panelId);
    openWidget({
      panelId,
      title: panel.title,
      icon: panel.icon,
      scopeLabel: home.where === "widget" && home.scope !== "project" ? widgetContext.label : null,
    });
    React.startTransition(() => setWorkspace(panel.workspace));
    setView(panel.view);
  }

  function pickWorkspace(id: WorkspaceId): void {
    React.startTransition(() => setWorkspace(id));
    const next = WORKSPACES.find((w) => w.id === id) ?? WORKSPACES[0];
    setView(next.views[0].id);
    setPlayMenu(false);
  }

  /** Open the Play mode panel without starting anything. */
  function showPlay(): void {
    pickWorkspace("debug");
    setView("play");
  }

  /** Play with the last setup: open the panel and start the server unless one is already running. */
  function goPlay(): void {
    pickWorkspace("debug");
    setView("play");
    requestPlayStart();
  }

  /** A saved setup becomes the last one and plays; while a run is live it asks for Stop first. */
  function playSaved(s: { name: string; setup: PlaySetup }): void {
    const st = playUiStore.get().pmState;
    if (st === "running" || st === "starting" || st === "stopping") {
      notify(`Stop play first (Shift+F5) to start “${s.name}”`);
      return;
    }
    updatePlaySetup(s.setup);
    goPlay();
  }

  const playSavedRef = React.useRef(playSaved);
  playSavedRef.current = playSaved;
  // The Scenes workspace's Game segment (EU6) asks the shell to play,
  // because play mode is a workspace of its own: ui/go-play.ts. It is the
  // same goPlay the toolbar's Play and F5 run, so there is one path in.
  const goPlayRef = React.useRef(goPlay);
  goPlayRef.current = goPlay;
  React.useEffect(() => onGoPlayRequest(() => goPlayRef.current()), []);
  const savedSetups = savedSetupsStore.useValue();

  /** The shell's own commands for Ctrl K: what the menus, toolbar and shortcuts do, plus the layout and play settings. */
  function shellCommands(): PaletteCommand[] {
    const doc = getDocActions();
    const close = (run: () => void) => () => {
      setPalette(false);
      run();
    };
    const cmds: PaletteCommand[] = [];
    if (doc?.canSave) cmds.push({ id: "cmd:save", label: `Save ${doc.label}`, group: "Command", hint: "Ctrl S", icon: "save", run: close(() => doc.save()) });
    if (doc?.canUndo) cmds.push({ id: "cmd:undo", label: `Undo ${doc.label}`, group: "Command", hint: "Ctrl Z", icon: "undo", run: close(() => doc.undo()) });
    if (doc?.canRedo) cmds.push({ id: "cmd:redo", label: `Redo ${doc.label}`, group: "Command", hint: "Ctrl Y", icon: "redo", run: close(() => doc.redo()) });
    // EU15: the File, Edit and Help menus' items, which have no menu bar
    // to live on any more. ui/menu-map.ts is the list and the test reads
    // it, so an item cannot be dropped here without the test naming it.
    // Document commands appear only when the open document supports
    // them, which is the palette's own convention: the menus greyed them
    // out with a reason instead, and that reason is now the empty-result
    // line rather than a row nobody can press.
    cmds.push(
      { id: "cmd:new-scene", label: "New scene", group: "Command", icon: "add_box", run: close(() => { requestNewScene(); go("scenes"); }) },
      { id: "cmd:open-scene", label: "Open scene", group: "Command", icon: "folder_open", run: close(() => go("scenes")) },
    );
    if (doc?.canSaveAll ?? doc?.canSave) {
      cmds.push({ id: "cmd:save-all", label: "Save all", group: "Command", icon: "save_as", run: close(() => (doc?.saveAll ?? doc?.save)?.()) });
    }
    if (doc?.canRevert ?? (!!doc?.revert && doc.canSave)) {
      cmds.push({ id: "cmd:revert", label: `Revert ${doc?.label ?? "document"}`, group: "Command", icon: "history", run: close(() => void revertActive()) });
    }
    if (canImport(doc)) cmds.push({ id: "cmd:import", label: "Import…", group: "Command", icon: "file_upload", run: close(() => void importActive()) });
    if (canExport(doc)) cmds.push({ id: "cmd:export", label: "Export…", group: "Command", icon: "file_download", run: close(() => exportActive()) });
    if (doc?.canDuplicate && doc.duplicate) {
      cmds.push({ id: "cmd:duplicate", label: "Duplicate", group: "Command", hint: "Ctrl D", icon: "content_copy", run: close(() => doc.duplicate?.()) });
    }
    if (screenshotBlocked() === null) {
      cmds.push({ id: "cmd:screenshot", label: "Screenshot the viewport", group: "Command", icon: "photo_camera", run: close(() => void screenshotViewport()) });
    }
    cmds.push(
      { id: "cmd:shortcuts", label: "Keyboard shortcuts", group: "Command", hint: "?", icon: "keyboard", run: close(() => setDialog("shortcuts")) },
      { id: "cmd:about", label: "About the editor", group: "Command", icon: "info", run: close(() => setDialog("about")) },
    );
    cmds.push(
      { id: "cmd:tool-select", label: "Tool: Select", group: "Command", hint: "V", icon: "nearby", run: close(() => setTool("select")) },
      { id: "cmd:tool-move", label: "Tool: Move", group: "Command", hint: "W", icon: "open_with", run: close(() => setTool("move")) },
      { id: "cmd:tool-rotate", label: "Tool: Rotate", group: "Command", hint: "E", icon: "rotate_right", run: close(() => setTool("rotate")) },
      { id: "cmd:tool-scale", label: "Tool: Scale", group: "Command", hint: "R", icon: "expand", run: close(() => setTool("scale")) },
      { id: "cmd:layout-reset", label: "Reset layout", group: "Command", icon: "restart_alt", run: close(() => applyLayout(defaultLayout())) },
      { id: "cmd:layout-save", label: "Save layout…", group: "Command", hint: "Ctrl Shift S", icon: "dashboard", run: close(() => setLayoutMenu(true)) },
      { id: "cmd:fullscreen", label: "Toggle fullscreen", group: "Command", hint: "F11", icon: "fullscreen", run: close(() => {
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
        else void document.documentElement.requestFullscreen().catch(() => notify("Fullscreen was blocked by the browser"));
      }) },
      { id: "set:dock-left", label: `${docks.left ? "Hide" : "Show"} the left dock`, group: "Setting", icon: "left_panel_open", run: close(() => toggleDock("left")) },
      { id: "set:dock-right", label: `${docks.right ? "Hide" : "Show"} the right dock`, group: "Setting", icon: "right_panel_open", run: close(() => toggleDock("right")) },
      { id: "set:dock-bottom", label: `${docks.bottom ? "Hide" : "Show"} the bottom dock`, group: "Setting", icon: "bottom_panel_open", run: close(() => toggleDock("bottom")) },
      { id: "set:tint", label: `Play tint: ${playSetup.tint ? "on" : "off"} (click to turn ${playSetup.tint ? "off" : "on"})`, group: "Setting", icon: "palette", run: close(() => updatePlaySetup({ ...playSetup, tint: !playSetup.tint })) },
    );
    for (const n of ["0", "10", "50", "200"]) {
      cmds.push({ id: `set:bots-${n}`, label: `Play setup: ${n} bots${playSetup.bots === n ? " (current)" : ""}`, group: "Setting", icon: "smart_toy", run: close(() => updatePlaySetup({ ...playSetup, bots: n })) });
    }
    for (const s of savedSetups) {
      cmds.push({ id: `play:${s.name}`, label: `Play: ${s.name}`, group: "Command", ...(s.shortcut ? { hint: s.shortcut.replaceAll("+", " ") } : {}), icon: "play_arrow", run: close(() => playSaved(s)) });
    }
    return cmds;
  }

  function go(ws: WorkspaceId, view?: string): void {
    pickWorkspace(ws);
    if (view) setView(view);
  }

  interface LayoutSnapshot {
    workspace: WorkspaceId;
    view: string;
    leftTab: string;
    rightTab: string;
    bottomTab: string;
    leftW: number;
    rightW: number;
    bottomH: number;
    docks: { left: boolean; right: boolean; bottom: boolean };
  }

  function snapshot(): LayoutSnapshot {
    return { workspace, view, leftTab, rightTab, bottomTab, leftW, rightW, bottomH, docks };
  }

  function applyLayout(s: LayoutSnapshot): void {
    setWorkspace(s.workspace);
    setView(s.view);
    setLeftTab(s.leftTab);
    setRightTab(s.rightTab);
    setBottomTab(s.bottomTab);
    setLeftW(s.leftW);
    setRightW(s.rightW);
    setBottomH(s.bottomH);
    setDocks(s.docks);
    setLayoutMenu(false);
  }

  function defaultLayout(): LayoutSnapshot {
    return {
      ...DESIGN_LANDING, leftTab: "left", rightTab: "details", bottomTab: "output",
      leftW: 256, rightW: 320, bottomH: 144, docks: { left: true, right: true, bottom: true },
    };
  }

  function toggleDock(d: "left" | "right" | "bottom"): void {
    setDocks((p) => ({ ...p, [d]: !p[d] }));
  }

  function setRunMode(m: RunMode): void {
    setMode(m);
    if (m === "edit") pickWorkspace("scene");
    else showPlay();
  }

  // Deep links (#/workspace/view/selection): read once on load and on
  // browser back/forward; write (replaceState, no history spam) on change.
  // Selection changes re-render the shell via the store subscription so the
  // hash — and any pasted link — always reflects the live selection.
  const [, setSelTick] = React.useState(0);
  React.useEffect(() => subscribeDeepSelection(() => setSelTick((t) => t + 1)), []);
  React.useEffect(() => {
    parseHash();
    window.addEventListener("hashchange", parseHash);
    return () => window.removeEventListener("hashchange", parseHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  React.useEffect(() => {
    const sel = readDeepSelection(workspace, view);
    const h = `#/${workspace}/${view}${sel ? `/${encodeURIComponent(sel)}` : ""}`;
    if (window.location.hash !== h) window.history.replaceState(null, "", h);
    rememberView(browserStorage(), workspace, view);
  });
  // Preference: the browser confirms closing the tab while the open document has unsaved edits.
  React.useEffect(() => {
    if (!loadPrefs(browserStorage()).warnUnsaved) return;
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      if (!anyUnsaved()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  function parseHash(): void {
    const loc = parseHashString(window.location.hash);
    if (!loc) return;
    if (loc.sel !== null) {
      const implied = applyDeepSelection(loc.sel);
      if (implied) {
        const iws = WORKSPACES.find((w) => w.id === implied.workspace);
        const iv = iws?.views.find((x) => x.id === implied.view);
        if (iws && iv) {
          setWorkspace(iws.id as WorkspaceId);
          setView(iv.id);
          return;
        }
      }
    }
    setWorkspace(loc.workspace);
    setView(loc.view);
  }

  // Ctrl K opens the command palette (§3.5); Ctrl Shift S opens layout save; Esc closes menus.
  // F5 plays, Shift+F5 stops (same goPlay the transport uses); V/W/E/R
  // click the toolbar's transform buttons so one handler owns each tool.
  // Play/tool keys carry a typing guard and preventDefault (F5 must not reload).
  React.useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      // A saved play setup's own key starts it (EA14); never while typing.
      const saved = shouldSkipShortcut(e.target) || e.repeat ? null : resolveSetupShortcut(e, savedSetupsStore.get());
      if (saved) {
        e.preventDefault();
        playSavedRef.current(saved);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        setLayoutMenu(true);
      } else if (e.key === "F5" && !e.ctrlKey && !e.metaKey) {
        // F5 plays with the last setup (opens Play mode); Shift F5 stops
        // the owned server for real. Ctrl F5 stays the browser's
        // hard-reload — no hint claims it.
        e.preventDefault();
        if (e.shiftKey) void requestPlayStop();
        else goPlay();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "s") {
        // Ctrl S saves the toolbar's open document; refused saves write nothing.
        const target = getDocActions();
        if (target?.canSave) {
          e.preventDefault();
          target.save();
        }
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        const target = getDocActions();
        if (target?.canUndo) {
          e.preventDefault();
          target.undo();
        }
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) {
        const target = getDocActions();
        if (target?.canRedo) {
          e.preventDefault();
          target.redo();
        }
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "x") {
        // Cut / copy / paste / duplicate act on the open document; skip
        // when typing in a field so the OS clipboard keeps working there.
        if (shouldSkipShortcut(e.target)) return;
        const target = getDocActions();
        if (target?.canCut) {
          e.preventDefault();
          target.cut?.();
        }
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "c") {
        if (shouldSkipShortcut(e.target)) return;
        const target = getDocActions();
        if (target?.canCopy) {
          e.preventDefault();
          target.copy?.();
        }
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "v") {
        if (shouldSkipShortcut(e.target)) return;
        const target = getDocActions();
        if (target?.canPaste) {
          e.preventDefault();
          target.paste?.();
        }
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "d") {
        if (shouldSkipShortcut(e.target)) return;
        const target = getDocActions();
        if (target?.canDuplicate) {
          e.preventDefault();
          target.duplicate?.();
        }
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "a") {
        if (shouldSkipShortcut(e.target)) return;
        const target = getDocActions();
        if (target?.canSelectAll) {
          e.preventDefault();
          target.selectAll?.();
        }
      } else if (e.key === "Delete") {
        if (shouldSkipShortcut(e.target)) return;
        const target = getDocActions();
        if (target?.canDelete) {
          e.preventDefault();
          target.deleteSelection?.();
        }
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === "+" || e.key === "=")) {
        // View menu zoom acts on the mounted 3D viewport.
        const vp = getViewportActions();
        if (vp?.canZoomIn) {
          e.preventDefault();
          vp.zoomIn();
        }
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === "-") {
        const vp = getViewportActions();
        if (vp?.canZoomOut) {
          e.preventDefault();
          vp.zoomOut();
        }
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === "0") {
        const vp = getViewportActions();
        if (vp?.canReset) {
          e.preventDefault();
          vp.reset();
        }
      } else if (e.key === "Escape") {
        setPalette(false);
        setPlayMenu(false);
        setLayoutMenu(false);
      } else {
        const action = resolveEditorShortcut({
          key: e.key,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          altKey: e.altKey,
          shiftKey: e.shiftKey,
        });
        if (action === null) return;
        if (shouldSkipShortcut(e.target)) return;
        e.preventDefault();
        if (action === "play") {
          goPlay();
        } else if (action === "stop") {
          // Unreachable today (Shift F5 is handled above with the F5
          // branch), but must stay the real stop, not a navigation.
          void requestPlayStop();
          showPlay();
        } else {
          const label = TOOL_SHORTCUT_BUTTON_LABELS[action];
          const btn = document.querySelector(`button[aria-label="${label}"]`);
          if (btn instanceof HTMLButtonElement) btn.click();
        }
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    
        <div
      className="flex h-screen flex-col"
      style={{
        background: "var(--m3-surface)",
        color: "var(--m3-on-surface)",
        // Play tint (§3.2, §3.5): the window edge goes tertiary while
        // running so nobody edits a live world by mistake.
        ...(playing ? { outline: "2px solid var(--m3-tertiary)", outlineOffset: -2 } : {}),
      }}
    >
      {shell.has(SHELL.menuBar) && (
        <MenuBar
        forge={forge}
        onForge={pickForge}
        onSearch={() => setPalette(true)}
        onDialog={setDialog}
        showWorkspaces={shell.has(SHELL.workspaceNav)}
        />
      )}
      {shell.has(SHELL.toolBar) && (
        <Toolbar
        playMenu={playMenu}
        onTogglePlayMenu={() => setPlayMenu((v) => !v)}
        onClosePlayMenu={() => setPlayMenu(false)}
        onPlay={goPlay}
        onShowPlay={showPlay}
        playSetup={playSetup}
        onPlaySetup={updatePlaySetup}
        mode={mode}
        onMode={setRunMode}
        layoutMenu={layoutMenu}
        onToggleLayoutMenu={() => setLayoutMenu((v) => !v)}
        onCloseLayoutMenu={() => setLayoutMenu(false)}
        savedLayouts={savedLayouts}
        onApplyLayout={applyLayout}
        onSaveLayout={(name) => setSavedLayouts((p) => ({ ...p, [name]: snapshot() }))}
        onDeleteLayout={(name) => setSavedLayouts((p) => {
          const rest = { ...p };
          delete rest[name];
          return rest;
        })}
        onResetLayout={() => applyLayout(defaultLayout())}
        currentSnapshot={snapshot()}
        />
      )}
      {/* The context bar (EU2). Since EU12 it is the editor's chrome, not
          a second one drawn beside the old: it is where the path, the
          selection, the branch, the server and the problem count live,
          and the toolbar above no longer repeats any of them. */}
      {shell.has(SHELL.toolBar) && (
        <ForgeContextBar
          workspaceLabel={FORGE_WORKSPACES.find((w) => w.id === forge)?.label ?? forge}
          viewLabel={PANEL_INDEX.get(view)?.title}
          problems={problemTotal}
          onGoWorkspace={() => pickWorkspace(workspace)}
          onOpenProblems={() => {
            setBottomTab("problems");
            setDocks((d) => ({ ...d, bottom: true }));
          }}
        />
      )}
      {palette && (
        <CommandPalette
          onClose={() => setPalette(false)}
          onGo={(ws, v) => {
            const home = homeFor(v);
            if (home.where === "widget") summon(v);
            else go(ws as WorkspaceId, v);
            setPalette(false);
          }}
          commands={shellCommands()}
          onPlay={() => {
            goPlay();
            setPalette(false);
          }}
          onStop={() => {
            void requestPlayStop();
            showPlay();
            setPalette(false);
          }}
        />
      )}

      
        <div className="flex min-h-0 flex-1 gap-1.5 p-1.5">
        {/* left dock */}
        {shell.hasDock("left") && (
        <div
          ref={leftRef}
          className={`flex-none ${docks.left ? "hidden md:block" : "hidden"}`}
          style={{ width: leftW }}
        >
          <DockPanel
            tabs={[
              { id: "left", label: ws.leftTitle, icon: "list" },
              { id: "content", label: "Content", icon: "folder" },
            ]}
            active={leftTab}
            onTab={setLeftTab}
            actions={
              <OverflowMenu
                label="Left dock options"
                size="sm"
                items={[
                  { label: "Save layout as…", kbd: "Ctrl Shift S", run: () => setLayoutMenu(true) },
                  { label: "Pop panel into a window", run: popOutPanel },
                  { label: "Hide left dock", run: () => toggleDock("left") },
                ]}
              />
            }
          >
            {leftTab === "content" ? <ContentTree onGo={go} /> : <LeftTree workspace={workspace} view={view} onView={setView} views={ws.views} onGo={go} />}
          </DockPanel>
        </div>
        )}
        {shell.hasDock("left") && docks.left && (
          <Divider
            vertical
            title="Drag to resize the left dock (double-click resets)"
            onLive={(dx, dy) => liveResize(leftRef, "l", dx, dy)}
            onCommit={() => commitResize(leftRef, "l")}
            onReset={() => setLeftW(256)}
          />
        )}

        {/* center: viewport tabs + panel + bottom dock */}
        
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          
        {/* EP1: the view-tab strip is gone. The reference UI has one
            surface per workspace and summons the rest; a row of tabs
            over the stage is the old model's second navigation, and it
            was naming panels that are widgets now. What is left on this
            row is where you are and what the viewport itself offers. */}
        {shell.has(SHELL.viewTabs) && (
        <div
            className="flex h-9 flex-none items-center gap-2 rounded-[var(--fg-radius)] px-2.5"
            style={{ background: "var(--fg-canvas)" }}
          >
            <span className="truncate font-mono text-[9px] uppercase tracking-[0.18em]" style={{ color: "var(--fg-text-faint)" }}>
              {FORGE_WORKSPACES.find((w) => w.id === forge)?.label ?? forge}
              {stagePanel === null ? "" : ` · ${stagePanel.title.toLowerCase()}`}
            </span>
            {stageIds.length > 1 && (
              <nav
                aria-label="Viewport"
                className="ml-2 flex items-center gap-0.5 rounded-[var(--fg-radius-chip)] border p-0.5"
                style={{ borderColor: "var(--fg-line)" }}
              >
                {stageIds.map((id) => {
                  const panel = PANEL_INDEX.get(id);
                  const home = homeFor(id);
                  if (panel === undefined || home.where !== "stage") return null;
                  const on = panel.view === (stagePanel?.view ?? "");
                  return (
                    <button
                      key={id}
                      aria-current={on ? "page" : undefined}
                      onClick={() => pickStage(id)}
                      className="m3-focus flex h-[20px] items-center rounded-[var(--fg-radius-chip)] px-2 font-mono text-[9px] uppercase tracking-[0.14em]"
                      style={
                        on
                          ? { background: "color-mix(in srgb, var(--fg-accent) 16%, transparent)", color: "var(--fg-accent)" }
                          : { background: "transparent", color: "var(--fg-text-faint)" }
                      }
                    >
                      {home.label}
                    </button>
                  );
                })}
              </nav>
            )}
            <span className="ml-auto flex items-center gap-0.5">
              <ViewportOptions />
            </span>
          </div>
        )}

          {/* The stage: one surface, always on screen, with the widget
              strip floating over its foot and whatever is summoned over
              the whole of it. */}
        {shell.has(SHELL.stage) && (
        <div
            className="relative min-h-0 flex-1 rounded-[var(--fg-radius)]"
            style={{ background: "var(--fg-surface)" }}
          >
            {/* The stage clips its own scrolling content, not the layer
                over it: a menu opened from the widget strip has to be
                able to leave the stage's bounds. */}
            <div className="m3-scroll absolute inset-0 overflow-auto rounded-[var(--fg-radius)] p-3">
              {stagePanel !== null ? (
                stagePanel.element
              ) : (
                <EmptyState
                  icon="extension_off"
                  title={`No module contributes the ${FORGE_WORKSPACES.find((w) => w.id === forge)?.label ?? forge} surface`}
                  body="Enable one in the Modules widget."
                />
              )}
            </div>
            <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center px-3">
              <WidgetStrip panels={panels} context={widgetContext} onOpen={(panel) => {
                const indexed = PANEL_INDEX.get(panel.id);
                if (indexed === undefined) return;
                React.startTransition(() => setWorkspace(indexed.workspace));
                setView(indexed.view);
              }} />
            </div>
            <WidgetLayer panels={panels} />
          </div>
        )}

          {shell.hasDock("bottom") && docks.bottom && (
            <Divider
              title="Drag to resize the bottom dock (double-click resets)"
              onLive={(dx, dy) => liveResize(bottomRef, "b", dx, dy)}
              onCommit={() => commitResize(bottomRef, "b")}
              onReset={() => setBottomH(144)}
            />
          )}
          
        {shell.hasDock("bottom") && (
        <div ref={bottomRef} className={docks.bottom ? "flex-none" : "hidden"} style={{ height: bottomH }}>
            <DockPanel
              tabs={bottomTabs}
              active={activeBottomTab}
              onTab={setBottomTab}
              actions={
                <OverflowMenu
                  label="Bottom dock options"
                  size="sm"
                  items={[
                    { label: "Clear output", run: output.clear },
                    { label: "Check problems again", run: diskProblems.refresh },
                    { label: "Pop panel into a window", run: popOutPanel },
                    { label: "Hide bottom dock", run: () => toggleDock("bottom") },
                  ]}
                />
              }
            >
              <BottomPane tab={activeBottomTab} output={output} problems={problems} disk={diskProblems} />
            </DockPanel>
          </div>
        )}
        </div>

        {shell.hasDock("right") && docks.right && (
          <Divider
            vertical
            title="Drag to resize the right dock (double-click resets)"
            onLive={(dx, dy) => liveResize(rightRef, "r", dx, dy)}
            onCommit={() => commitResize(rightRef, "r")}
            onReset={() => setRightW(320)}
          />
        )}
        {/* right dock */}
        {shell.hasDock("right") && (
        <div
          ref={rightRef}
          className={`flex-none ${docks.right ? "hidden lg:block" : "hidden"}`}
          style={{ width: rightW }}
        >
          <DockPanel
            tabs={[{ id: "details", label: "Details", icon: "tune" }]}
            active={rightTab}
            onTab={setRightTab}
            actions={
              <OverflowMenu
                label="Right dock options"
                size="sm"
                items={[
                  { label: "Pop panel into a window", run: popOutPanel },
                  { label: "Hide right dock", run: () => toggleDock("right") },
                ]}
              />
            }
          >
            {playing ? (
              
        <div className="flex flex-col gap-2">
                <p
                  className="rounded-xl px-3 py-2 text-xs font-medium"
                  style={{ background: "var(--m3-tertiary-container)", color: "var(--m3-on-tertiary-container)" }}
                >
                  Playing — Details is read-only until play stops.
                </p>
                <fieldset disabled aria-disabled="true" style={{ minWidth: 0 }}>
                  <DetailsPane workspace={workspace} view={view} />
                </fieldset>
              </div>
            ) : (
              <DetailsPane workspace={workspace} view={view} />
            )}
          </DockPanel>
        </div>
        )}
      </div>

      {shell.has(SHELL.statusBar) && (
        <StatusBar problems={problemTotal} onOpenProblems={() => { setBottomTab("problems"); setDocks((d) => ({ ...d, bottom: true })); }} />
      )}
      {dialog === "prefs" && <PreferencesDialog onClose={() => setDialog(null)} />}
      {dialog === "profile" && <ProfileDialog onClose={() => setDialog(null)} />}
      {dialog === "shortcuts" && <ShortcutsDialog onClose={() => setDialog(null)} />}
      {dialog === "about" && <AboutDialog onClose={() => setDialog(null)} />}
      <SnackbarHost />
    </div>
  );
}

/** Draggable divider between dock stacks (UI-only; sizes persist locally).
 *
 *  rerender-use-ref-transient-values: the gesture mutates the dock's width
 *  directly (no React state per pointermove), and commits once on release —
 *  one re-render per drag instead of one per frame.
 */
function Divider({ vertical = false, title, onLive, onCommit, onReset }: {
  vertical?: boolean;
  title: string;
  onLive: (dx: number, dy: number) => void;
  onCommit: () => void;
  onReset: () => void;
}): React.JSX.Element {
  const drag = useDrag<true>({
    threshold: 0,
    start: () => true,
    move: (_e, _s, d) => onLive(d.stepX, d.stepY),
    end: () => onCommit(),
  });
  return (
    <span
      role="separator"
      aria-orientation={vertical ? "vertical" : "horizontal"}
      title={title}
      onDoubleClick={onReset}
      {...drag.handlers}
      className={`flex-none rounded-full hover:bg-white/10 ${vertical ? "w-1.5 cursor-col-resize self-stretch" : "h-1.5 cursor-row-resize"}`}
      style={{ touchAction: "none" }}
    />
  );
}

/** Parse a deep-link hash into shell state (null = not a link; use defaults).
 *  Also feeds the useState initializers so the first paint already matches
 *  the link — no mount-effect race with the hash writer (StrictMode-safe). */
function parseHashString(hash: string): { workspace: WorkspaceId; view: string; sel: string | null } | null {
  const m = hash.match(/^#\/([\w-]+)\/([\w.-]+)(?:\/(.+))?$/);
  if (!m) return null;
  const ws = WORKSPACES.find((w) => w.id === m[1]);
  if (!ws) return null;
  // The view may not be contributed yet: module panels arrive after first paint,
  // and the shell falls back to the workspace's first view until they do. Keeping
  // the id here means a cold-load link survives instead of being overwritten.
  return { workspace: ws.id as WorkspaceId, view: m[2], sel: m[3] !== undefined ? decodeURIComponent(m[3]) : null };
}

let hashClaimed: string | null = null;

/** Selection kinds that mean a row of content, which is what the data widgets edit. */
const TABLE_KINDS: ReadonlySet<string> = new Set(["row", "table", "item", "creature", "recipe", "quest", "string", "record"]);

/** Where the editor opens: the Design workspace's stage. */
const DESIGN_LANDING: { workspace: WorkspaceId; view: string } = { workspace: "design", view: "authoring.design" };

function initialHashLocation(): { workspace: WorkspaceId; view: string } {
  // EP1: the editor opens on the Design stage, as the reference does.
  // It used to open on a content table, which was a reasonable landing
  // when a workspace was the unit of navigation and is a strange one
  // now that there is a viewport that never leaves the screen.
  if (typeof window === "undefined") return DESIGN_LANDING;
  const fromHash = parseHashString(window.location.hash);
  if (!fromHash && loadPrefs(browserStorage()).restoreLastView) {
    const last = recallView(browserStorage());
    const w = last ? WORKSPACES.find((x) => x.id === last.workspace) : undefined;
    if (last && w?.views.some((v) => v.id === last.view)) return { workspace: w.id as WorkspaceId, view: last.view };
  }
  const loc = fromHash ?? { ...DESIGN_LANDING, sel: null };
  // Claim the selection synchronously (not in an effect) so the first
  // hash write already reflects it — idempotent across StrictMode retries.
  if (loc.sel !== null && hashClaimed !== window.location.hash) {
    hashClaimed = window.location.hash;
    applyDeepSelection(loc.sel);
  }
  return loc;
}

// ---------------------------------------------------------------- viewport options

/** The center header's viewport menu: Grid / Gizmos / Axis triad / Wireframe act on the active 3D viewport, Screenshot saves a PNG of it. */
function ViewportOptions(): React.JSX.Element {
  const vp = React.useSyncExternalStore(subscribeViewportActions, getViewportActions);
  const flags = viewportFlags.useValue();
  const toggle = (label: string, key: "grid" | "gizmos" | "wireframe" | "axes"): { label: string; checked: boolean; disabled?: string; run: () => void } => ({
    label,
    checked: flags[key],
    ...(flagBlocked(key) !== null ? { disabled: flagBlocked(key) as string } : {}),
    run: () => toggleViewportFlag(key),
  });
  void vp; // re-render when the active viewport changes
  return (
    <OverflowMenu
      label="Viewport options"
      size="sm"
      items={[
        toggle("Grid", "grid"),
        toggle("Gizmos", "gizmos"),
        toggle("Axis triad", "axes"),
        toggle("Wireframe", "wireframe"),
        "sep",
        { label: "Screenshot viewport", run: () => void screenshotViewport(), ...(screenshotBlocked() !== null ? { disabled: screenshotBlocked() as string } : {}) },
      ]}
    />
  );
}

// ---------------------------------------------------------------- menu bar

/** The dialogs the Help menu used to open (EU15). The palette opens them now. */
export type ShellDialogId = "prefs" | "profile" | "shortcuts" | "about";

function ShortcutsDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  return (
    <ShellDialog title="Keyboard Shortcuts" onClose={onClose}>
              
            <div className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[13px]">
                {[
                  ["Ctrl K", "Command search"],
                  ["Ctrl Shift S", "Save layout as…"],
                  ["F5", "Play with the last settings"],
                  ["Shift F5", "Stop play mode"],
                  ["V / W / E / R", "Select / Move / Rotate / Scale"],
                  ["Esc", "Close menus and dialogs"],
                ].map(([kbd, what]) => (
                  <React.Fragment key={kbd}>
                    <kbd className="rounded border px-1.5 py-0.5 font-mono text-[11px]" style={{ borderColor: "var(--m3-outline-variant)" }}>{kbd}</kbd>
                    <span style={{ color: "var(--m3-on-surface-variant)" }}>{what}</span>
                  </React.Fragment>
                ))}
              </div>
            </ShellDialog>
  );
}

function AboutDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  return (
    <ShellDialog title="MMO Engine — Editor" onClose={onClose}>
              <p className="text-[13px] leading-relaxed" style={{ color: "var(--m3-on-surface-variant)" }}>
                Standalone developer companion to the authoritative simulation. The editor edits validated
                documents (scenes, flows, rules, terrain, modules) and inspects live state — it never writes
                a running simulation's ECS state.
              </p>
              <p className="mt-2 font-mono text-[11px]" style={{ color: "var(--m3-outline)" }}>
                docs/EDITOR.md · docs/internals/EDITOR-ARCHITECTURE.md
              </p>
            </ShellDialog>
  );
}

/**
 * The top row and the mode tabs. Since EU15 it is no longer a menu bar:
 * the five product menus are gone and what is left is what the mockups
 * have — the product mark, the search and the profile — with the mode
 * tabs and workspaces beneath. Where each menu item went is
 * ui/menu-map.ts, which a test holds against the list of what the menus
 * used to carry.
 */
/**
 * The command bar (slice EP1).
 *
 * One row, which is the port's most visible claim: the reference UI
 * says where you are, which of five workspaces you are in, and what
 * the project is doing, on a single strip. We had three — a product
 * row, a row of four mode tabs, and a row of that mode's workspaces —
 * and between them they said the same three things twice.
 *
 * The five workspaces are `FORGE_WORKSPACES`. The seventeen that were
 * here are not gone: each is a panel with a home in
 * `widget-catalogue.ts`, reached as a stage or summoned as a widget.
 */
function MenuBar({ forge, onForge, onSearch, onDialog, showWorkspaces = true }: {
  forge: ForgeWorkspace;
  onForge: (id: ForgeWorkspace) => void;
  onSearch: () => void;
  onDialog: (d: ShellDialogId) => void;
  /** T2: the workspace strip mounts only when the shell template includes workspace navigation. */
  showWorkspaces?: boolean;
}): React.JSX.Element {
  const [open, setOpen] = React.useState<string | null>(null);
  const profile = currentProfile(browserStorage());

  return (
    <>
    
        <div
      className="flex h-12 flex-none items-center gap-1.5 px-3"
      style={{ background: "var(--m3-surface-0)" }}
    >
      <span
        className="flex-none select-none text-[15px] font-extrabold"
        style={{
          letterSpacing: "0.18em",
          background: "linear-gradient(135deg, var(--m3-primary), var(--m3-primary-bright) 55%, var(--m3-tertiary))",
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          color: "transparent",
        }}
        aria-label="Nexus editor"
      >
        NEXUS
      </span>
      {/* EU15: the File / Edit / View / Window / Help menus are gone.
          The mockups have no menu bar, and every one of their items has a
          place in the new chrome instead — ui/menu-map.ts names it, and
          a test fails if an item is in the menus' list with nowhere to
          be. What stays on this row is what the mockups do have: the
          product mark, the search, and the profile. */}
      {showWorkspaces && (
        <nav
          aria-label="Workspaces"
          className="mx-auto flex flex-none items-center gap-0.5 rounded-[var(--fg-radius)] border p-0.5"
          style={{ borderColor: "var(--fg-line)", background: "var(--fg-canvas)" }}
        >
          {FORGE_WORKSPACES.map((w) => {
            const on = w.id === forge;
            return (
              <button
                key={w.id}
                aria-current={on ? "page" : undefined}
                onClick={() => onForge(w.id)}
                className="m3-focus flex h-[26px] flex-none items-center gap-1.5 whitespace-nowrap rounded-[var(--fg-radius-chip)] px-2.5 text-[length:var(--fg-body-size)] font-semibold tracking-[0.06em]"
                style={
                  on
                    ? { background: "color-mix(in srgb, var(--fg-accent) 16%, transparent)", color: "var(--fg-accent)" }
                    : { background: "transparent", color: "var(--fg-text-dim)" }
                }
              >
                <MIcon name={w.icon} size={14} />
                {w.label}
              </button>
            );
          })}
        </nav>
      )}
      <button
        onClick={onSearch}
        className="m3-focus flex h-8 flex-none items-center gap-2 rounded-[var(--fg-radius)] px-3 text-[13px]"
        style={{ background: "var(--m3-surface-2)", color: "var(--m3-on-surface-variant)" }}
        title="Command search — finds any command, panel, asset or setting (Ctrl K)"
      >
        <MIcon name="search" size={18} />
        <span className="hidden xl:inline">Search everything</span>
        <kbd
          className="rounded border px-1 font-mono text-[11px]"
          style={{ borderColor: "var(--m3-outline-variant)", color: "var(--m3-on-surface-variant)" }}
        >
          Ctrl K
        </kbd>
      </button>
      <span className="relative flex-none">
        <button
          onClick={() => setOpen((v) => (v === "profile" ? null : "profile"))}
          aria-expanded={open === "profile"}
          aria-haspopup="menu"
          aria-label={`Profile: ${profile}`}
          title={`Profile ${profile} — preferences are kept per profile`}
          className="m3-focus grid h-9 w-9 place-items-center rounded-[var(--fg-radius)] text-sm font-semibold"
          style={{ background: "var(--m3-primary-container)", color: "var(--m3-on-primary-container)" }}
        >
          {profile.slice(0, 1).toUpperCase()}
        </button>
        {open === "profile" && (
          <>
            <span className="fixed inset-0 z-40" onClick={() => setOpen(null)} aria-hidden="true" />
            <menu
              className="absolute right-0 top-10 z-50 w-72 rounded-xl p-1.5"
              style={{ background: "var(--m3-surface-3)", boxShadow: "var(--fg-shadow-menu)" }}
              aria-label="Profile menu"
            >
              <li className="list-none px-2.5 py-2">
                <p className="text-sm font-medium" style={{ color: "var(--m3-on-surface)" }}>{profile}</p>
                <p className="font-mono text-[11px]" style={{ color: "var(--m3-on-surface-variant)" }}>
                  local profile · play sessions log in through the host
                </p>
              </li>
              {[
                { label: "Switch profile", run: () => onDialog("profile") },
                { label: "Preferences", run: () => onDialog("prefs") },
                {
                  label: "Sign out",
                  run: () => {
                    // Forget the stored session (profile, last view, last play setup) and start fresh.
                    signOut(browserStorage());
                    window.history.replaceState(null, "", window.location.pathname);
                    window.location.reload();
                  },
                },
              ].map((it) => (
                <li key={it.label} className="list-none">
                  <button
                    onClick={() => {
                      setOpen(null);
                      it.run();
                    }}
                    className="m3-focus flex w-full items-center rounded-lg px-2.5 py-2 text-left text-[13px]"
                    style={{ color: "var(--m3-on-surface)" }}
                  >
                    {it.label}
                  </button>
                </li>
              ))}
            </menu>
          </>
        )}
      </span>
    </div>
    
    </>
  );
}

// ---------------------------------------------------------------- toolbar

function ModulesChip(): React.JSX.Element {
  const n = useModuleRegistry().state?.enabled.length;
  return <>{n === undefined ? "modules" : `${n} module${n === 1 ? "" : "s"}`}</>;
}

function Toolbar(props: {
  playMenu: boolean;
  onTogglePlayMenu: () => void;
  onClosePlayMenu: () => void;
  onPlay: () => void;
  onShowPlay: () => void;
  playSetup: PlaySetup;
  onPlaySetup: (s: PlaySetup) => void;
  mode: RunMode;
  onMode: (m: RunMode) => void;
  layoutMenu: boolean;
  onToggleLayoutMenu: () => void;
  onCloseLayoutMenu: () => void;
  savedLayouts: Record<string, {
    workspace: WorkspaceId;
    view: string;
    leftTab: string;
    rightTab: string;
    bottomTab: string;
    leftW: number;
    rightW: number;
    bottomH: number;
    docks: { left: boolean; right: boolean; bottom: boolean };
  }>;
  onApplyLayout: (s: {
    workspace: WorkspaceId;
    view: string;
    leftTab: string;
    rightTab: string;
    bottomTab: string;
    leftW: number;
    rightW: number;
    bottomH: number;
    docks: { left: boolean; right: boolean; bottom: boolean };
  }) => void;
  onSaveLayout: (name: string) => void;
  onDeleteLayout: (name: string) => void;
  onResetLayout: () => void;
  currentSnapshot: {
    workspace: WorkspaceId;
    view: string;
    leftTab: string;
    rightTab: string;
    bottomTab: string;
    leftW: number;
    rightW: number;
    bottomH: number;
    docks: { left: boolean; right: boolean; bottom: boolean };
  };
}): React.JSX.Element {
  // The shared viewport tool: every viewport gates its edit gesture on
  // it (select = camera/pick, move = edit). V/W/E/R switch it (§3.2).
  const tool = React.useSyncExternalStore(subscribeTool, getTool);
  // The toolbar's document target: panels register while they hold an
  // open document; with none the buttons disable with a tooltip.
  const doc = React.useSyncExternalStore(subscribeDocActions, getDocActions);
  // Which transport buttons are live is decided in forge-transport.ts,
  // from this state, rather than recomputed here (EU14).
  const { pmState, paused } = playUiStore.useValue();
  const [cfg, setCfg] = React.useState<ToolbarConfig>(() => loadToolbar());
  const [customize, setCustomize] = React.useState<{ x: number; y: number } | null>(null);
  const change = (next: ToolbarConfig): void => {
    setCfg(next);
    saveToolbar(next);
  };
  const show = (id: string): boolean => isShown(cfg, id);

  React.useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = (e.target as HTMLElement | null)?.tagName;
      if (t === "INPUT" || t === "TEXTAREA" || t === "SELECT" || (e.target as HTMLElement | null)?.isContentEditable) return;
      const k = e.key.toLowerCase();
      if (k === "v") setTool("select");
      else if (k === "w") setTool("move");
      else if (k === "e") setTool("rotate");
      else if (k === "r") setTool("scale");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    
        <div
      className="relative flex h-[52px] flex-none items-center gap-1 px-3"
      style={{
        background: "var(--m3-surface)",
        borderBottom: pmState === "running" || pmState === "starting"
          ? "2px solid var(--m3-tertiary)"
          : "1px solid var(--m3-outline-variant)",
      }}
    >
      
        <div
        className="absolute inset-0"
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest("button, input")) return;
          e.preventDefault();
          setCustomize({ x: e.clientX, y: e.clientY });
        }}
        aria-hidden="true"
      />
      {show("document") && <div className="relative flex items-center gap-0.5" role="toolbar" aria-label="Edit tools">
        <IconButton
          label={doc ? (doc.canSave ? `Save ${doc.label} (Ctrl S)` : `${doc.label} — no unsaved changes`) : "Save — no open document"}
          title={doc ? (doc.canSave ? `Save ${doc.label}` : `${doc.label} — no unsaved changes`) : "Save — no open document"}
          size="sm"
          disabled={!doc?.canSave}
          onClick={() => doc?.save()}
        >
          <MIcon name="save" size={20} />
        </IconButton>
        <IconButton
          label={doc && doc.canUndo ? `Undo ${doc.label} (Ctrl Z)` : "Undo — nothing to undo"}
          title={doc && doc.canUndo ? `Undo ${doc.label}` : "Undo — nothing to undo"}
          size="sm"
          disabled={!doc?.canUndo}
          onClick={() => doc?.undo()}
        >
          <MIcon name="undo" size={20} />
        </IconButton>
        <IconButton
          label={doc && doc.canRedo ? `Redo ${doc.label} (Ctrl Y)` : "Redo — nothing to redo"}
          title={doc && doc.canRedo ? `Redo ${doc.label}` : "Redo — nothing to redo"}
          size="sm"
          disabled={!doc?.canRedo}
          onClick={() => doc?.redo()}
        >
          <MIcon name="redo" size={20} />
        </IconButton>
      </div>}
      {show("transform") && <div
        className="relative mx-1 hidden items-center gap-0.5 lg:flex"
        role="toolbar"
        aria-label="Transform tools"
        style={{ borderLeft: "1px solid var(--m3-outline-variant)", paddingLeft: 8 }}
      >
        <IconButton label="Select (V)" active={tool === "select"} onClick={() => setTool("select")} size="sm"><MIcon name="nearby" size={20} /></IconButton>
        <IconButton label="Move (W)" active={tool === "move"} onClick={() => setTool("move")} size="sm"><MIcon name="open_with" size={20} /></IconButton>
        <IconButton label="Rotate (E)" active={tool === "rotate"} onClick={() => setTool("rotate")} size="sm"><MIcon name="rotate_right" size={20} /></IconButton>
        <IconButton label="Scale (R)" active={tool === "scale"} onClick={() => setTool("scale")} size="sm"><MIcon name="expand" size={20} /></IconButton>
        <IconButton label="Snap" active={tool === "snap"} onClick={() => setTool(tool === "snap" ? "select" : "snap")} size="sm"><MIcon name="grid_on" size={20} /></IconButton>
      </div>}

      {/* The transport (EU14). It was a segmented mode control, a split
          Play button with a dropdown and three loose icon buttons spread
          across the centre of the toolbar — the same capabilities in
          three shapes, with nothing saying which was in charge. It is one
          transport with a mode label now, as the mockups draw it, and
          what it says and offers is decided in ui/forge-transport.tsx so
          a test can ask without mounting an editor. */}
      <div className="absolute left-1/2 hidden -translate-x-1/2 items-center md:flex">
        <ForgeTransport
          mode={props.mode}
          state={pmState}
          paused={paused}
          setupSummary={setupSummary(props.playSetup)}
          onMode={props.onMode}
          onControl={(id) => {
            if (id === "play") props.onPlay();
            else if (id === "pause") void requestPlayTick(paused ? "resume" : "pause");
            else if (id === "step") void requestPlayTick("step");
            else {
              void requestPlayStop();
              props.onShowPlay();
            }
          }}
          onMenu={props.onTogglePlayMenu}
          menuOpen={props.playMenu}
          iconsOnly={cfg.iconsOnly}
        />
      </div>

      
        <div className="ml-auto flex items-center gap-2">
        {show("modules") && <span
          className="hidden h-7 items-center gap-1 whitespace-nowrap rounded-[var(--fg-radius)] px-2.5 text-xs lg:inline-flex"
          style={{ background: "var(--m3-surface-1)", color: "var(--m3-on-surface-variant)" }}
          title="Enabled modules (content/modules.json)"
        >
          <MIcon name="extension" size={15} /><ModulesChip />
        </span>}
        {show("layout") && <span className="relative">
          <IconButton
            label="Layout menu (Ctrl Shift S saves)"
            size="sm"
            onClick={props.onToggleLayoutMenu}
            title="Layouts are saved per workspace; popped-out panels stay in sync"
          >
            <MIcon name="dashboard" size={20} />
          </IconButton>
          {props.layoutMenu && (
            <LayoutMenuBody
              saved={props.savedLayouts}
              onApply={(name) => {
                const s = props.savedLayouts[name];
                if (s) {
                  props.onApplyLayout(s);
                  notify(`Layout “${name}” applied`);
                }
              }}
              onSave={(name) => {
                props.onSaveLayout(name);
                notify(`Layout “${name}” saved in this browser`);
              }}
              onDelete={props.onDeleteLayout}
              onReset={() => {
                props.onResetLayout();
                notify("Layout reset to the workspace default");
              }}
              onClose={props.onCloseLayoutMenu}
            />
          )}
        </span>}
      </div>

      {customize && (
        <>
          <span className="fixed inset-0 z-40" onClick={() => setCustomize(null)} onContextMenu={(e) => (e.preventDefault(), setCustomize(null))} aria-hidden="true" />
          <menu
            className="fixed z-50 w-72 rounded-xl p-2"
            style={{ left: Math.min(customize.x, window.innerWidth - 300), top: customize.y, background: "var(--m3-surface-3)", boxShadow: "var(--fg-shadow-menu)" }}
            aria-label="Customize toolbar"
          >
            <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--m3-on-surface-variant)" }}>Customize toolbar</p>
            {TOOLBAR_GROUPS.map((g) => (
              <li key={g.id} className="list-none">
                <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm" style={{ color: "var(--m3-on-surface)" }}>
                  <input type="checkbox" checked={show(g.id)} onChange={() => change(toggleGroup(cfg, g.id))} />
                  {g.label}
                </label>
              </li>
            ))}
            <li className="list-none">
              <label className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm" style={{ color: "var(--m3-on-surface)" }}>
                <input type="checkbox" checked={cfg.iconsOnly} onChange={() => change({ ...cfg, iconsOnly: !cfg.iconsOnly })} />
                Icons only (no Play label or setup summary)
              </label>
            </li>
            <li className="list-none">
              <button className="m3-focus w-full rounded-lg px-2 py-1.5 text-left text-sm" style={{ color: "var(--m3-primary)" }} onClick={() => change(DEFAULT_TOOLBAR)}>
                Reset to default
              </button>
            </li>
          </menu>
        </>
      )}

      {props.playMenu && (
        <>
          <span className="fixed inset-0 z-40" onClick={props.onClosePlayMenu} aria-hidden="true" />
          
        <div className="absolute left-1/2 top-[52px] z-50 -translate-x-1/2">
            <PlayMenu setup={props.playSetup} onChange={props.onPlaySetup} onPlay={props.onPlay} onClose={props.onClosePlayMenu} />
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- layout menu
// Named dock arrangements, persisted in this browser (§3.4). Applying one
// restores workspace, views, tabs, dock sizes and visibility for real;
// "Pop panel into a window" opens the current deep link in a new window.

function LayoutMenuBody({ saved, onApply, onSave, onDelete, onReset, onClose }: {
  saved: Record<string, {
    workspace: WorkspaceId; view: string; leftTab: string; rightTab: string; bottomTab: string;
    leftW: number; rightW: number; bottomH: number; docks: { left: boolean; right: boolean; bottom: boolean };
  }>;
  onApply: (name: string) => void;
  onSave: (name: string) => void;
  onDelete: (name: string) => void;
  onReset: () => void;
  onClose: () => void;
}): React.JSX.Element {
  const [naming, setNaming] = React.useState(false);
  const [name, setName] = React.useState("");
  const names = Object.keys(saved);
  return (
    <>
      <span className="fixed inset-0 z-40" onClick={onClose} aria-hidden="true" />
      <menu
        className="absolute right-0 top-10 z-50 w-80 rounded-xl p-2"
        style={{ background: "var(--m3-surface-3)", boxShadow: "var(--fg-shadow-menu)" }}
        aria-label="Layout menu"
      >
        <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--m3-on-surface-variant)" }}>
          Layout
        </p>
        {names.length === 0 && (
          <li className="list-none px-2.5 py-2 text-[13px]" style={{ color: "var(--m3-on-surface-variant)" }}>
            No saved layouts yet — arrange the docks, then save one by name.
          </li>
        )}
        {names.map((n) => (
          <li key={n} className="group flex list-none items-center gap-1 rounded-lg px-2 py-1.5 text-sm" style={{ color: "var(--m3-on-surface)" }}>
            <button onClick={() => onApply(n)} className="m3-focus flex flex-1 items-center gap-2 text-left">
              <MIcon name="dashboard" size={16} />{n}
            </button>
            <button
              onClick={() => onDelete(n)}
              aria-label={`Delete layout ${n}`}
              title={`Delete layout ${n}`}
              className="m3-focus rounded-[var(--fg-radius)] p-1 opacity-0 group-hover:opacity-100"
            >
              <MIcon name="delete" size={16} />
            </button>
          </li>
        ))}
        {naming ? (
          <li className="flex list-none items-center gap-1.5 rounded-lg px-2 py-1.5" style={{ borderTop: "1px solid var(--m3-outline-variant)", marginTop: 4, paddingTop: 8 }}>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && name.trim() !== "") {
                  onSave(name.trim());
                  setName("");
                  setNaming(false);
                }
                if (e.key === "Escape") setNaming(false);
              }}
              placeholder="Layout name…"
              aria-label="Layout name"
              className="h-9 min-w-0 flex-1 rounded-md border bg-transparent px-2 text-sm outline-none"
              style={{ borderColor: "var(--m3-outline)" }}
            />
            <button
              onClick={() => {
                if (name.trim() !== "") {
                  onSave(name.trim());
                  setName("");
                  setNaming(false);
                }
              }}
              className="m3-focus h-9 rounded-[var(--fg-radius)] px-3 text-sm font-medium"
              style={{ background: "var(--m3-secondary-container)", color: "var(--m3-on-secondary-container)" }}
            >
              Save
            </button>
          </li>
        ) : (
          <li className="list-none" style={{ borderTop: "1px solid var(--m3-outline-variant)", marginTop: 4, paddingTop: 4 }}>
            <button onClick={() => setNaming(true)} className="m3-focus flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm" style={{ color: "var(--m3-on-surface-variant)" }}>
              <MIcon name="save" size={16} /> Save layout as…
              <kbd className="ml-auto font-mono text-[11px]">Ctrl Shift S</kbd>
            </button>
            <button onClick={popOutPanel} className="m3-focus flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm" style={{ color: "var(--m3-on-surface-variant)" }}>
              <MIcon name="open_in_new" size={16} /> Pop panel into a window
            </button>
            <button onClick={onReset} className="m3-focus flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm" style={{ color: "var(--m3-on-surface-variant)" }}>
              <MIcon name="restart_alt" size={16} /> Reset to default
            </button>
          </li>
        )}
      </menu>
    </>
  );
}
// ---------------------------------------------------------------- command palette

function CommandPalette({ onClose, onGo, onPlay, onStop, commands: shell }: {
  onClose: () => void;
  onGo: (workspace: string, view: string) => void;
  onPlay: () => void;
  onStop: () => void;
  commands: PaletteCommand[];
}): React.JSX.Element {
  const [q, setQ] = React.useState("");
  const [cursor, setCursor] = React.useState(0);
  const [assets, setAssets] = React.useState<PaletteCommand[]>([]);
  const inputRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => inputRef.current?.focus(), []);
  // Assets come from the content catalog (the host reads the files); the palette works without them.
  React.useEffect(() => {
    let live = true;
    loadCatalog().then(
      (c) => live && setAssets(catalogCommands(c.entries, onGo, requestOpenAsset)),
      () => undefined,
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // EP1: the palette says what each panel now is. A stage is somewhere
  // to go; a widget is something to summon, and saying so here is the
  // difference between the search finding the data grids and the search
  // sending you to a workspace that no longer exists.
  const commands: PaletteCommand[] = [
    ...WORKSPACES.flatMap((w) =>
      w.views.map((v) => {
        const home = homeFor(v.id);
        const kind = home.where === "widget" ? "widget" : home.where === "stage" ? "workspace" : home.where;
        return {
          id: `go:${w.id}:${v.id}`,
          label: home.where === "widget" ? `Open ${v.label}` : `${w.label} → ${v.label}`,
          group: "Go to" as const,
          hint: kind,
          icon: v.icon,
          keywords: VIEW_KEYWORDS[v.id],
          run: () => onGo(w.id, v.id),
        };
      }),
    ),
    { id: "cmd:play", label: "Play with the last settings", group: "Command", hint: "F5", icon: "play_arrow", run: onPlay },
    { id: "cmd:stop", label: "Stop play mode", group: "Command", hint: "Shift F5", icon: "stop", run: onStop },
    ...shell,
    ...assets,
  ];
  const hits = rankCommands(commands, q, 12);
  const at = Math.min(cursor, Math.max(hits.length - 1, 0));

  return (
    <>
      <span className="fixed inset-0 z-40" onClick={onClose} aria-hidden="true" style={{ background: "var(--fg-scrim)" }} />
      
        <div
        className="fixed left-1/2 top-24 z-50 w-[32rem] max-w-[90vw] overflow-hidden rounded-2xl"
        role="dialog"
        aria-label="Command search"
        style={{ background: "var(--m3-surface-3)", boxShadow: "var(--fg-shadow-menu)" }}
      >
        
        <div className="flex items-center gap-2 border-b px-4 py-3" style={{ borderColor: "var(--m3-outline-variant)" }}>
          <MIcon name="search" size={20} />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor(Math.min(at + 1, hits.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor(Math.max(at - 1, 0));
              } else if (e.key === "Enter" && hits.length > 0) hits[at].run();
            }}
            placeholder="Find any command, panel, asset or setting…"
            aria-label="Command search"
            className="h-8 flex-1 bg-transparent text-sm outline-none"
            style={{ color: "var(--m3-on-surface)" }}
          />
          <kbd className="rounded border px-1 font-mono text-[11px]" style={{ borderColor: "var(--m3-outline-variant)", color: "var(--m3-on-surface-variant)" }}>
            Ctrl K
          </kbd>
        </div>
        <ul className="m3-scroll max-h-80 overflow-y-auto p-2">
          {hits.map((h, i) => (
            <li key={h.id}>
              <button
                onClick={h.run}
                onMouseEnter={() => setCursor(i)}
                aria-current={i === at ? "true" : undefined}
                className="m3-focus flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm"
                style={i === at ? { background: "var(--fg-active)" } : undefined}
              >
                <span style={{ color: "var(--m3-on-surface-variant)" }}>
                  <MIcon name={h.icon} size={18} />
                </span>
                <span className="min-w-0 truncate">{h.label}</span>
                <span className="ml-auto flex-none font-mono text-[11px]" style={{ color: "var(--m3-outline)" }}>{h.hint ?? h.group}</span>
              </button>
            </li>
          ))}
          {hits.length === 0 && (
            <li className="px-3 py-6 text-center text-sm" style={{ color: "var(--m3-on-surface-variant)" }}>
              No command, asset or setting matches “{q}”.
            </li>
          )}
        </ul>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- trees
// Drill-down outliner rows with per-item CRUD. Inspect/select runs against
// real shell state; Rename/Duplicate/Delete stage honestly for their slice.

function useTree(): {
  open: string[];
  sel: string | null;
  toggle: (id: string) => void;
  pick: (id: string) => void;
} {
  const [open, setOpen] = React.useState<string[]>([]);
  const [sel, setSel] = React.useState<string | null>(null);
  return {
    open,
    sel,
    toggle: (id: string) => setOpen((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])),
    pick: (id: string) => setSel(id),
  };
}

function LeftTree(props: { workspace: WorkspaceId; view: string; onView: (v: string) => void; views: Workspace["views"]; onGo: (ws: WorkspaceId, view?: string) => void }): React.JSX.Element {
  if (props.workspace === "world") return <WorldTree />;
  if (props.workspace === "database") return <TreeHint text="Tables are listed in the grid itself; edits apply with the game server stopped." />;
  if (props.workspace === "flow") return <FlowScreens />;
  if (props.workspace === "story") return props.view === "quests" ? <QuestsTree onView={props.onView} /> : <StoryTree onOpen={() => props.onGo("story", "story-editor")} />;
  if (props.workspace === "artaudio") {
    if (props.view === "assets") return <AssetLibraryTree />;
    if (props.view === "animation") return <ClipList />;
    if (props.view === "materials") return <p className="px-2 text-xs" style={{ color: "var(--m3-on-surface-variant)" }}>The toon look and the terrain surfaces live in content/materials/materials.json; edit them in the panel.</p>;
    return <TreeHint text="Each editor lists its own content inside it." />;
  }
  if (props.workspace === "release") return <ReleaseProfiles />;
  if (props.workspace === "liveops") return <TreeHint text="Every control sends one of the running server's admin commands." />;
  if (props.workspace === "network") return <TreeHint text="Routes are content/edge/routes.json; connections are the running server's." />;
  if (props.workspace === "gameplay" || props.workspace === "dungeons") {
    return <TreeHint text="Row-level tables (items, creatures, loot…) live inside the Tables widget." />;
  }
  if (props.workspace === "debug") {
    return <DebugTree />;
  }
  if (props.workspace === "scenes" || props.workspace === "design") {
    return (
      
        <div className="flex flex-col gap-0.5">
        <OwnedFiles
          kind="scene"
          onOpen={(name) => {
            props.onGo("scenes", "scene");
            requestOpenAsset("scene", name);
          }}
        />
        <p className="px-3 pt-1 font-mono text-[11px]" style={{ color: "var(--m3-on-surface-variant)" }}>content/scenes · the ⋯ menu on a row renames, duplicates or deletes</p>
      </div>
    );
  }
  return <TreeHint text="This surface's content is inside it; the Content tab browses every file." />;
}

/**
 * EP1: the left dock used to list the workspace's views, which was the
 * editor's third navigation after the mode tabs and the workspace
 * strip. Those views are widgets now and the strip over the viewport
 * offers them, so what is left here is a line on where the content
 * actually lives.
 */
function TreeHint({ text }: { text: string }): React.JSX.Element {
  return (
    <p className="px-3 text-xs leading-relaxed" style={{ color: "var(--fg-text-dim)" }}>{text}</p>
  );
}

/** Debug sessions dock: live server state plus the overlay controls the
 *  Play mode panel itself uses — same store, both directions. */
function DebugTree(): React.JSX.Element {
  const t = useTree();
  const { entityId, autoRefresh, pmState } = playUiStore.useValue();
  return (
    
        <div className="flex flex-col gap-0.5">
      <TreeItem
        icon="dns" label="Owned server" trailing={pmState}
        hasKids expanded={t.open.includes("server")} onToggle={() => t.toggle("server")}
        selected={false} onPick={() => t.toggle("server")}
      />
      {t.open.includes("server") && (
        <p className="px-3 py-1 pl-11 text-xs leading-relaxed" style={{ color: "var(--m3-on-surface-variant)" }}>
          Start and Stop live in the Play mode panel; this dock mirrors its state and overlays.
        </p>
      )}
      
        <div className="flex items-center gap-2 py-1.5 pl-11 pr-1.5">
        <input
          value={entityId}
          onChange={(e) => setPlayEntityId(e.target.value)}
          placeholder="Entity wire id…"
          aria-label="Overlay entity wire id"
          title="Waypoint overlay entity — same field as the Play mode panel"
          className="m3-focus h-8 min-w-0 flex-1 rounded-lg border bg-transparent px-2 font-mono text-xs"
          style={{ borderColor: "var(--m3-outline-variant)", color: "var(--m3-on-surface)" }}
        />
      </div>
      <button
        onClick={() => setPlayAutoRefresh(!autoRefresh)}
        aria-pressed={autoRefresh}
        className="m3-focus flex h-9 items-center gap-3 rounded-[var(--fg-radius)] px-3 text-left text-sm"
        style={{ color: "var(--m3-on-surface)" }}
      >
        <MIcon name={autoRefresh ? "check_box" : "check_box_outline_blank"} size={19} />
        Auto-refresh overlays
        <span className="ml-auto font-mono text-[11px]" style={{ color: "var(--m3-on-surface-variant)" }}>2 s</span>
      </button>
      {/* EU7's budget view. It replaced a top-five list under forge and
          stood beside it until EU16; there is one design language now,
          so there is one profiler. */}
      <ForgeProfilerPanel />
      <p className="mt-2 px-3 text-xs leading-relaxed" style={{ color: "var(--m3-on-surface-variant)" }}>
        Timings come from the running play server via the debug API.
      </p>
    </div>
  );
}

/** Content browser: real content paths, explorable.
 *  Clicking a document navigates to the workspace that owns it today. */
function ContentTree({ onGo }: { onGo: (ws: WorkspaceId, view?: string) => void }): React.JSX.Element {
  useModuleRegistry();
  const openScene = (name: string): void => {
    onGo("scenes", "scene");
    requestOpenAsset("scene", name);
  };
  const t = useTree();
  const RULES = ["appearance", "body", "combat", "creatures", "death", "disciplines", "gathering", "ingress", "items", "loot", "movement", "needs", "skills", "social", "spells", "stats"];
  const folder = (id: string, label: string, icon: string, kids: React.ReactNode): React.JSX.Element => (
    
        <div key={id}>
      <TreeItem
        icon={icon} label={label} mono
        hasKids expanded={t.open.includes(id)} onToggle={() => t.toggle(id)}
        selected={t.sel === id} onPick={() => { t.pick(id); t.toggle(id); }}
      />
      {t.open.includes(id) && kids}
    </div>
  );
  // Files the editor does not own open in their workspace; rename / duplicate / delete are for owned files (OwnedFiles).
  const file = (path: string, name: string, go?: [WorkspaceId, string?], depth = 1): React.JSX.Element => (
    <TreeItem
      key={path}
      icon="description" label={name} depth={depth} mono
      selected={t.sel === path} onPick={() => {
        t.pick(path);
        if (go) onGo(go[0], go[1]);
      }}
      menu={go ? [{ label: `Open ${name}`, icon: "open_in_new", run: () => onGo(go[0], go[1]) }] : undefined}
    />
  );
  return (
    
        <div className="flex flex-col gap-0.5">
      {folder("rules", "content/rules", "folder", (
        <>
          {RULES.map((r) => file(`content/rules/${r}.json`, `${r}.json`, ["gameplay", ["creatures", "items", "combat", "body", "movement", "skills", "social"].includes(r) ? "tables" : undefined]))}
        </>
      ))}
      {folder("pcg", "content/pcg", "folder", (
        <>
          {file("content/pcg/index.json", "index.json", undefined)}
          {["trees/oak.pcg", "trees/birch.pcg", "trees/pine.pcg", "parts/trunk.pcgsubgraph"].map((f) => file(`content/pcg/${f}`, f.split("/")[1], ["dungeons", "graphs"]))}
        </>
      ))}
      {folder("quests", "content/quests", "folder", (
        <>
          {["quests.json", "steps.json", "npcs.json", "dialogs.json"].map((f) => file(`content/quests/${f}`, f, ["story", "quests"]))}
        </>
      ))}
      {folder("settlements", "content/settlements", "folder", (
        <>
          {file("content/settlements/rules.json", "rules.json", ["dungeons", "towns"])}
        </>
      ))}
      {folder("crafting", "content/crafting", "folder", (
        <>{file("content/crafting/recipes.json", "recipes.json", ["gameplay", "crafting"])}</>
      ))}
      {folder("vfx", "content/vfx", "folder", (
        <>{file("content/vfx/budgets.json", "budgets.json", ["artaudio", "vfx.budgets"])}</>
      ))}
      {folder("server", "content/server", "folder", (
        <>{["persistence.json", "world.json"].map((f) => file(`content/server/${f}`, f, ["liveops", "settings"]))}</>
      ))}
      {folder("dungeons", "content/dungeons", "folder", (
        <>
          {["instances.json", "entrances.json"].map((f) => file(`content/dungeons/${f}`, f, ["dungeons", "runs"]))}
        </>
      ))}
      {folder("edge", "content/edge", "folder", (
        <>{file("content/edge/routes.json", "routes.json", ["network"])}</>
      ))}
      {folder("scenes", "content/scenes", "folder", (
        <OwnedFiles kind="scene" onOpen={openScene} />
      ))}
      {folder("playtests", "content/playtests", "folder", (
        <OwnedFiles kind="playtest" onOpen={() => onGo("release", "playtests")} />
      ))}
      {folder("build", "content/build/profiles", "folder", (
        <OwnedFiles kind="build" onOpen={() => onGo("release", "pipeline")} />
      ))}
      {folder("modules", `modules · ${moduleRegistry.state?.enabled.length ?? "?"} enabled`, "extension", (
        <>
          {(moduleRegistry.state?.modules ?? []).map((m) => file(`modules/${m.name}/module.json`, m.name, ["modules", "modules"]))}
        </>
      ))}
      <p className="px-3 pt-1 text-xs leading-relaxed" style={{ color: "var(--m3-on-surface-variant)" }}>
        Files open in the workspace that owns them. Scenes, playtests and build profiles can be renamed, duplicated and deleted here.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- right dock

function GameplayDetails(): React.JSX.Element {
  const report = usePendingChanges();
  const icon = { edit: "edit", add: "add_circle", remove: "remove_circle", error: "error" } as const;
  return (
    
        <div className="flex flex-col gap-3">
      
        <div
        className="rounded-xl p-2.5 text-[12.5px]"
        style={{ background: "var(--m3-success-container)", color: "var(--m3-on-success-container)" }}
      >
        <MIcon name="bolt" size={16} /> Saved tables hot-reload into the running server
      </div>
      <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--m3-on-surface-variant)" }}>
        Unsaved changes
      </p>
      {report === null ? (
        <p className="text-xs leading-relaxed" style={{ color: "var(--m3-on-surface-variant)" }}>
          Nothing changed. Edits in the grid list here until you save; a refused save writes nothing.
        </p>
      ) : (
        <ul className="text-[12.5px]" aria-label={`Unsaved changes in ${report.label}`}>
          {report.changes.map((c, i) => (
            <li key={`${c.kind}:${c.path}:${i}`} className="flex items-center gap-2 border-b py-1.5" style={{ borderColor: "var(--m3-outline-variant)" }}>
              <MIcon name={icon[c.kind]} size={16} />
              <span className="font-mono text-xs">{c.path}</span>
              <span className="ml-auto text-right" style={{ color: c.kind === "error" ? "var(--m3-error)" : "var(--m3-on-surface-variant)" }}>{c.change}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SelectionDetails({ selection }: { selection: NonNullable<ReturnType<typeof useEditorSelection>> }): React.JSX.Element {
  const linkState = useServerLink();
  const isWireId = /^\d+$/.test(selection.id);
  const liveAdmin = React.useMemo(
    () => (linkState.phase === "live" && isWireId ? { admin: (c: string, a?: unknown) => serverLink.admin(c, a) } : undefined),
    [linkState.phase, isWireId],
  );
  return (
    <div className="flex flex-col gap-3 text-xs">
      <div>
        <p className="text-sm font-semibold">{selection.label}</p>
        <p className="mt-1 font-mono text-[11px]" style={{ color: "var(--m3-on-surface-variant)" }}>
          {selection.kind} · {selection.id}
        </p>
      </div>
      <span className="w-fit rounded-md px-2 py-1 text-[11px] font-medium" style={{ background: "var(--m3-secondary-container)", color: "var(--m3-on-secondary-container)" }}>
        Selected from {selection.source.replace("-", " ")}
      </span>
      {selection.components.length === 0 ? (
        <p style={{ color: "var(--m3-on-surface-variant)" }}>no details for {selection.kind} {selection.id} — pick something else.</p>
      ) : (
        selection.components.map((component) => (
          <section key={component.name} className="rounded-lg p-2.5" style={{ background: "var(--m3-surface-2)" }}>
            <p className="mb-2 font-medium">{component.name}</p>
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 font-mono text-[11px]">
              {component.fields.map((field) => (
                <React.Fragment key={field.key}>
                  <dt style={{ color: "var(--m3-on-surface-variant)" }}>{field.key}</dt>
                  <dd className="text-right">{field.value}</dd>
                </React.Fragment>
              ))}
            </dl>
          </section>
        ))
      )}
      <EcsFootprintSection
        componentNames={selection.components.map((c) => c.name)}
        wireId={isWireId ? selection.id : undefined}
        objectId={isWireId ? undefined : selection.id}
        admin={liveAdmin}
      />
    </div>
  );
}


function DetailsPane({ workspace, view }: { workspace: WorkspaceId; view: string }): React.JSX.Element {
  const selection = useEditorSelection();
  if (selection && isSelectionVisible(selection, workspace, view)) return <SelectionDetails selection={selection} />;
  if (workspace === "liveops") return <LiveOpsDetailsLive />;
  if (workspace === "network") return <NetworkDetailsLive />;
  if (workspace === "database") return <DatabaseNote />;
  if (workspace === "release") return view === "playtests" ? <PlaytestDetails /> : <ReleaseNote />;
  if (workspace === "flow") return <FlowNote />;
  if (workspace === "story" && view === "quests") return <QuestDetailsLive />;
  if (workspace === "artaudio" && view === "animation") return <AnimDetails />;
  if (workspace === "artaudio" && view === "scale") return <ScaleNote />;
  if (workspace === "gameplay") return <GameplayDetails />;

  return (
    <EmptyState
      icon="tune"
      title="No selection"
      body="Pick in the viewport, the outliner or the entity list — one shared selection feeds every Details panel."
    />
  );
}

// ---------------------------------------------------------------- bottom dock

function BottomPane({ tab, output, problems, disk }: { tab: string; output: ServerOutput; problems: ReturnType<typeof useDocProblems>; disk: DiskProblems }): React.JSX.Element {
  if (tab === "problems") return <ProblemsPane doc={problems} disk={disk} />;
  if (tab === "bakes") return <BakesPane visible={tab === "bakes"} />;
  // The forge dock's four (EU5): Output and Bakes folded into the console,
  // Source Control moved in from its workspace, Integrations beside them.
  if (tab === "console") return <ForgeConsolePanel />;
  if (tab === "changes") return <ChangesPanel />;
  if (tab === "integrations") return <ForgeIntegrationsPanel />;
  return <OutputPane output={output} />;
}

// ---------------------------------------------------------------- status bar

function StatusBar({ problems, onOpenProblems }: { problems: number; onOpenProblems: () => void }): React.JSX.Element {
  // fg-statusbar swaps the tonal step for the dock ground and a 1px
  // hairline. It used to apply only under [data-theme="forge"]; since
  // EU16 there is one language, so it simply applies.
  return (
    <footer
      className="fg-statusbar flex h-7 flex-none items-center gap-3 px-3 text-[11px]"
      style={{ color: "var(--m3-on-surface-variant)", background: "var(--m3-surface-0)" }}
    >
      <span className="hidden sm:inline">Server stays authoritative — the editor inspects live state, never a running simulation.</span>
      <span className="sm:hidden">Authoritative server · read-only inspect</span>
      <span className="ml-auto font-mono">docs/EDITOR.md</span>
      <button
        className="m3-focus rounded px-1 font-mono hover:underline"
        title="Open the Problems tab"
        onClick={onOpenProblems}
      >
        {problems === 0 ? "no problems" : `${problems} problem${problems === 1 ? "" : "s"}`}
      </button>
    </footer>
  );
}
