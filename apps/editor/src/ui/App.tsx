/**
 * Editor shell — the SDK UI, which is the editor (EP1, EP2, EP3).
 *
 * One screen, as the reference draws it: the command bar with the five
 * workspaces, the toolbar and its transport, the outliner on the left,
 * the viewport in the middle with the contextual modules dock over its
 * foot, the inspector on the right, the four-tab dock below and the
 * status bar under everything. The five workspaces change what is on
 * that screen; they are not five screens.
 *
 * EP3 is the slice that made this the whole editor rather than new
 * chrome around the old one. The owner, 2026-12-16: "you ARE adding the
 * new UI as the replacement for the old UI but in terms of integrating
 * old UI elements into the new UI, we aren't doing that." So the
 * forty-eight panels the modules contribute are no longer mounted
 * anywhere, the seventeen workspaces and their trees and details panes
 * are gone with them, and every surface on this screen is wired to a
 * route the editor already served. docs/EDITOR-UI-2026.md §6 lists what
 * that dropped.
 *
 * T2: WHICH of these surfaces mount at all is decided by the shell
 * slot's pinned interface template (shell-presentation.ts /
 * shell-composition.ts); the default pin is this shell.
 */

import * as React from "react";
import { playUiStore, requestPlayStart, requestPlayStop, requestPlayTick } from "./play-mode.js";
import { onGoPlayRequest } from "./go-play.js";
import { Button, DockPanel, IconButton, MIcon, OverflowMenu, SnackbarHost, notify, useLocalStorage } from "./components.js";
import { flagBlocked, getViewportActions, screenshotBlocked, subscribeViewportActions, toggleViewportFlag, viewportFlags } from "./viewport-actions.js";
import { getTool, setTool, subscribeTool } from "./tool-store.js";
import { getDocActions, subscribeDocActions, useDocActions, type DocActions } from "./doc-actions.js";
import { TOOLBAR_GROUPS, isShown, loadToolbar, saveToolbar, toggleGroup, DEFAULT_TOOLBAR, type ToolbarConfig } from "../toolbar-config.js";
import { rankCommands, type PaletteCommand } from "../palette.js";
import { BakesPane, OutputPane, ProblemsPane, problemCount, useDiskProblems, useDocProblems, useServerOutput, type DiskProblems, type ServerOutput } from "./dock-panes.js";
import { PreferencesDialog, ProfileDialog, ShellDialog } from "./shell-dialogs.js";
import { anyUnsaved, screenshotViewport } from "./shell-actions.js";
import { SHELL } from "./shell-composition.js";
import {
  FORGE_WORKSPACES, componentOfWidget, widgetById, widgetTitle, widgetsFor, type ForgeWorkspace,
} from "./widget-catalogue.js";
import { ModulesDock, WidgetLayer } from "./forge-widgets.js";
import { closeAllWidgets, closeWidget, openWidget } from "./widget-stack.js";
import { WidgetBody } from "./context-widgets.js";
import { useSceneSession } from "./scene-session.js";
import { SceneOutliner, outlineRows } from "./scene-outliner.js";
import { SceneInspector } from "./scene-inspector.js";
import { DockHint, SceneStage } from "./scene-stage.js";
import { ForgeTransport, type RunMode } from "./forge-transport.js";
import { dockTabs, resolveTab } from "./dock-tabs.js";
import { ForgeConsolePanel } from "./forge-console.js";
import { ForgeIntegrationsPanel } from "./forge-integrations.js";
import { ChangesPanel } from "./vcs-panel.js";
import { ForgeContextBar } from "./forge-chrome.js";
import { useShellComposition } from "./use-shell.js";
import { browserStorage, currentProfile, loadPrefs, signOut } from "./editor-prefs.js";
import { loadLastSetup, saveLastSetup, setupSummary, type PlaySetup } from "./play-setup.js";
import { PlayMenu } from "./play-menu.js";
import { savedSetupsStore } from "./play-setups-store.js";
import { resolveSetupShortcut } from "./play-shortcuts.js";
import { TOOL_SHORTCUT_BUTTON_LABELS, resolveEditorShortcut, shouldSkipShortcut } from "./shortcuts.js";
import { useDrag } from "./use-drag.js";

// ---------------------------------------------------------------- shell

/** Edit / Simulate / Play (§3.2): a shortcut for where the shell looks.
 *  Edit opens the Scene workspace over documents; Simulate and Play open
 *  Play mode, which owns the server lifecycle. */

export function App(): React.JSX.Element {
  // The open scene, which the outliner, the viewport and the inspector
  // are three views of (ui/scene-session.ts).
  const session = useSceneSession();
  const [forge, setForge] = React.useState<ForgeWorkspace>(() => initialWorkspace());
  const [bottomTab, setBottomTab] = React.useState<string>("console");
  const [playMenu, setPlayMenu] = React.useState(false);
  const [layoutMenu, setLayoutMenu] = React.useState(false);
  const [mode, setMode] = React.useState<RunMode>("edit");
  const [palette, setPalette] = React.useState(false);
  // Play setup: owned here so the toolbar chip and the Play menu stay in
  // sync; every change persists (the Play button / F5 runs the last one).
  const [playSetup, setPlaySetup] = React.useState<PlaySetup>(() => loadLastSetup());
  function updatePlaySetup(next: PlaySetup): void {
    setPlaySetup(next);
    saveLastSetup(next);
  }
  const { pmState } = playUiStore.useValue();
  const output = useServerOutput();
  const problems = useDocProblems();
  const diskProblems = useDiskProblems();
  const problemTotal = problemCount(diskProblems, problems);
  const bottomTabs = React.useMemo(() => dockTabs({ problems: problemTotal }), [problemTotal]);
  const activeBottomTab = resolveTab(bottomTabs, bottomTab);
  const [dialog, setDialog] = React.useState<ShellDialogId | null>(null);
  const playing = pmState === "running" || pmState === "starting";

  // T2: which shell surfaces mount comes from the shell slot's pinned
  // template and follows the pin live.
  const shell = useShellComposition();

  // Dock layout: visibility + sizes persist locally; named layouts snapshot all of it.
  const [docks, setDocks] = useLocalStorage("mmo-editor.docks", { left: true, right: true, bottom: true });
  const [leftW, setLeftW] = useLocalStorage("mmo-editor.leftW", 268);
  const [rightW, setRightW] = useLocalStorage("mmo-editor.rightW", 312);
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

  /**
   * The toolbar's Save / Undo / Redo and Ctrl S act on the open scene.
   *
   * The scene is the editor's document now, so the shell registers it
   * rather than waiting for a panel to: there is no panel to wait for.
   *
   * The registration has to keep its identity between renders. The
   * registry writes to a store this component reads (`useDocProblems`),
   * so handing it a fresh object every render is a render that causes
   * the next one — which is exactly what it did the first time this was
   * written. The commands close over a ref instead, and the object is
   * rebuilt only when something it states has actually changed.
   */
  const live = React.useRef(session);
  live.current = session;
  const docActions = React.useMemo<DocActions | null>(
    () =>
      session.open === null
        ? null
        : {
            label: `scene "${session.open}"`,
            canSave: session.dirty && !session.saving,
            canUndo: session.canUndo,
            canRedo: session.canRedo,
            save: () => live.current.save(),
            undo: () => live.current.undo(),
            redo: () => live.current.redo(),
            canDelete: session.selected !== null,
            deleteSelection: () => {
              const id = live.current.selected;
              if (id !== null) live.current.remove(id);
            },
            problems: session.issues.map((issue) => ({ severity: "error" as const, where: issue.path, message: issue.message })),
          },
    [session.open, session.dirty, session.saving, session.canUndo, session.canRedo, session.selected, session.issues],
  );
  useDocActions(() => docActions);

  /** Summon a contextual widget over the viewport. */
  function summon(id: string): void {
    const component = componentOfWidget(id);
    const spec = component === null ? widgetById(id) : null;
    const selectionScoped = component !== null || spec?.scope === "selection";
    const label = session.node === undefined ? null : (session.node.name ?? session.node.id);
    openWidget({
      panelId: id,
      title: widgetTitle(id),
      icon: component === null ? (spec?.icon ?? "widgets") : "tune",
      scopeLabel: selectionScoped ? label : null,
    });
  }

  /**
   * Move between the five workspaces.
   *
   * The reference does not change screen: Code and Git open the dock on
   * their tab, Runtime turns the viewport live, UI Kit lays the client's
   * HUD over it. So this moves the dock and the stage, never the layout.
   */
  function pickForge(id: ForgeWorkspace): void {
    closeAllWidgets();
    setForge(id);
    setPlayMenu(false);
    if (id === "code" || id === "git") {
      setBottomTab(id === "git" ? "changes" : "console");
      setDocks((d) => ({ ...d, bottom: true }));
    }
    if (id === "runtime") setMode("play");
    else setMode("edit");
  }

  /** Open the Runtime workspace without starting anything. */
  function showPlay(): void {
    setForge("runtime");
  }

  /** Play with the last setup: show Runtime and start the server unless one is already running. */
  function goPlay(): void {
    setForge("runtime");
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
  const goPlayRef = React.useRef(goPlay);
  goPlayRef.current = goPlay;
  React.useEffect(() => onGoPlayRequest(() => goPlayRef.current()), []);
  const savedSetups = savedSetupsStore.useValue();

  /** What Ctrl K offers: the workspaces, what can be summoned, and the scene's own objects. */
  function paletteCommands(): PaletteCommand[] {
    const close = (run: () => void) => () => {
      setPalette(false);
      run();
    };
    const cmds: PaletteCommand[] = [];
    for (const w of FORGE_WORKSPACES) {
      cmds.push({
        id: `go:${w.id}`,
        label: w.label,
        group: "Go to",
        hint: "workspace",
        icon: w.icon,
        run: close(() => pickForge(w.id)),
      });
    }
    for (const widget of widgetsFor(session.node)) {
      cmds.push({
        id: `widget:${widget.id}`,
        label: `Open ${widget.title}`,
        group: "Go to",
        hint: "widget",
        icon: widget.icon,
        run: close(() => summon(widget.id)),
      });
    }
    for (const { node } of outlineRows(session.doc.nodes)) {
      cmds.push({
        id: `node:${node.id}`,
        label: node.name ?? node.id,
        group: "Go to",
        hint: node.kind ?? "group",
        icon: "widgets",
        keywords: node.prefab,
        run: close(() => session.select(node.id)),
      });
    }
    for (const name of session.names) {
      if (name === session.open) continue;
      cmds.push({
        id: `scene:${name}`,
        label: `Open scene ${name}`,
        group: "Command",
        icon: "folder_open",
        run: close(() => session.openScene(name)),
      });
    }
    const doc = getDocActions();
    if (doc?.canSave) cmds.push({ id: "cmd:save", label: `Save ${doc.label}`, group: "Command", hint: "Ctrl S", icon: "save", run: close(() => doc.save()) });
    if (doc?.canUndo) cmds.push({ id: "cmd:undo", label: `Undo ${doc.label}`, group: "Command", hint: "Ctrl Z", icon: "undo", run: close(() => doc.undo()) });
    if (doc?.canRedo) cmds.push({ id: "cmd:redo", label: `Redo ${doc.label}`, group: "Command", hint: "Ctrl Y", icon: "redo", run: close(() => doc.redo()) });
    if (screenshotBlocked() === null) {
      cmds.push({ id: "cmd:screenshot", label: "Screenshot the viewport", group: "Command", icon: "photo_camera", run: close(() => void screenshotViewport()) });
    }
    cmds.push(
      { id: "cmd:shortcuts", label: "Keyboard shortcuts", group: "Command", hint: "?", icon: "keyboard", run: close(() => setDialog("shortcuts")) },
      { id: "cmd:about", label: "About the editor", group: "Command", icon: "info", run: close(() => setDialog("about")) },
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
      { id: "set:dock-left", label: `${docks.left ? "Hide" : "Show"} the outliner`, group: "Setting", icon: "left_panel_open", run: close(() => toggleDock("left")) },
      { id: "set:dock-right", label: `${docks.right ? "Hide" : "Show"} the inspector`, group: "Setting", icon: "right_panel_open", run: close(() => toggleDock("right")) },
      { id: "set:dock-bottom", label: `${docks.bottom ? "Hide" : "Show"} the dock`, group: "Setting", icon: "bottom_panel_open", run: close(() => toggleDock("bottom")) },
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

  interface LayoutSnapshot {
    forge: ForgeWorkspace;
    bottomTab: string;
    leftW: number;
    rightW: number;
    bottomH: number;
    docks: { left: boolean; right: boolean; bottom: boolean };
  }

  function snapshot(): LayoutSnapshot {
    return { forge, bottomTab, leftW, rightW, bottomH, docks };
  }

  function applyLayout(s: LayoutSnapshot): void {
    setForge(s.forge);
    setBottomTab(s.bottomTab);
    setLeftW(s.leftW);
    setRightW(s.rightW);
    setBottomH(s.bottomH);
    setDocks(s.docks);
    setLayoutMenu(false);
  }

  function defaultLayout(): LayoutSnapshot {
    return {
      forge: "design", bottomTab: "console",
      leftW: 268, rightW: 312, bottomH: 144, docks: { left: true, right: true, bottom: true },
    };
  }

  function toggleDock(d: "left" | "right" | "bottom"): void {
    setDocks((p) => ({ ...p, [d]: !p[d] }));
  }

  function setRunMode(m: RunMode): void {
    setMode(m);
    if (m === "edit") setForge("design");
    else showPlay();
  }

  // Deep links (#/workspace/node): read once on load and on browser
  // back/forward; write (replaceState, no history spam) on change, so a
  // pasted link opens the same workspace with the same object selected.
  React.useEffect(() => {
    parseHash();
    window.addEventListener("hashchange", parseHash);
    return () => window.removeEventListener("hashchange", parseHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  React.useEffect(() => {
    const h = `#/${forge}${session.selected === null ? "" : `/${encodeURIComponent(session.selected)}`}`;
    if (window.location.hash !== h) window.history.replaceState(null, "", h);
  });
  // Preference: the browser confirms closing the tab while the open document has unsaved edits.
  React.useEffect(() => {
    if (!loadPrefs(browserStorage()).warnUnsaved) return;
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      if (!session.dirty && !anyUnsaved()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  });

  function parseHash(): void {
    const loc = parseHashString(window.location.hash);
    if (loc === null) return;
    setForge(loc.workspace);
    if (loc.node !== null) session.select(loc.node);
  }

  // Ctrl K opens the command palette; Ctrl Shift S opens layout save; Esc
  // closes menus. F5 plays, Shift+F5 stops. V/W/E/R switch the tool.
  React.useEffect(() => {
    function onKey(e: KeyboardEvent): void {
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
        e.preventDefault();
        if (e.shiftKey) void requestPlayStop();
        else goPlayRef.current();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "s") {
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
      } else if (e.key === "Delete") {
        if (shouldSkipShortcut(e.target)) return;
        const target = getDocActions();
        if (target?.canDelete) {
          e.preventDefault();
          target.deleteSelection?.();
        }
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === "+" || e.key === "=")) {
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
          goPlayRef.current();
        } else if (action === "stop") {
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

  /** The surface this workspace puts on the stage. */
  function stage(): React.JSX.Element {
    if (forge === "uikit") {
      return (
        <DockHint
          icon="layers"
          title="The client's UI kit is not on this screen"
          body="The HUD layout editor was a module panel, and the port does not mount module panels. Say the word and it comes back as a surface of its own."
        />
      );
    }
    if (forge === "code") {
      return (
        <DockHint
          icon="code"
          title="Code opens in your editor"
          body="Systems are source, not scene data. The Console below carries the server's own output, and the Script widget on a selected object hands its document to VS Code."
        />
      );
    }
    if (forge === "git") {
      return (
        <DockHint
          icon="fork_right"
          title="Source control is in the dock"
          body="Changes, diffs and commits are the Source Control tab below, over the same working tree the server reads."
        />
      );
    }
    return <SceneStage session={session} />;
  }

  return (
    <div
      className="flex h-screen flex-col"
      style={{
        background: "var(--m3-surface)",
        color: "var(--m3-on-surface)",
        // Play tint: the window edge goes tertiary while running so
        // nobody edits a live world by mistake.
        ...(playing ? { outline: "2px solid var(--m3-tertiary)", outlineOffset: -2 } : {}),
      }}
    >
      {shell.has(SHELL.menuBar) && (
        <MenuBar
          forge={forge}
          onForge={pickForge}
          onSearch={() => setPalette(true)}
          onDialog={setDialog}
          onRuntime={() => summon("runtime")}
          attached={playing}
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
          onCreate={() => summon("create")}
          canCreate={session.open !== null}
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
      {shell.has(SHELL.toolBar) && (
        <ForgeContextBar
          workspaceLabel={FORGE_WORKSPACES.find((w) => w.id === forge)?.label ?? forge}
          viewLabel={session.open ?? undefined}
          problems={problemTotal}
          onGoWorkspace={() => pickForge("design")}
          onOpenProblems={() => {
            setBottomTab("problems");
            setDocks((d) => ({ ...d, bottom: true }));
          }}
        />
      )}
      {palette && (
        <CommandPalette
          onClose={() => setPalette(false)}
          commands={paletteCommands()}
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
        {/* the outliner */}
        {shell.hasDock("left") && (
          <div
            ref={leftRef}
            className={`flex-none ${docks.left ? "hidden md:block" : "hidden"}`}
            style={{ width: leftW }}
          >
            <DockPanel
              tabs={[{ id: "outliner", label: "Outliner", icon: "account_tree" }]}
              active="outliner"
              onTab={() => undefined}
              actions={
                <OverflowMenu
                  label="Outliner options"
                  size="sm"
                  items={[
                    { label: "New game object", run: () => summon("create") },
                    { label: "Save layout as…", kbd: "Ctrl Shift S", run: () => setLayoutMenu(true) },
                    { label: "Hide the outliner", run: () => toggleDock("left") },
                  ]}
                />
              }
            >
              <SceneOutliner session={session} onCreate={() => summon("create")} />
            </DockPanel>
          </div>
        )}
        {shell.hasDock("left") && docks.left && (
          <Divider
            vertical
            title="Drag to resize the outliner (double-click resets)"
            onLive={(dx, dy) => liveResize(leftRef, "l", dx, dy)}
            onCommit={() => commitResize(leftRef, "l")}
            onReset={() => setLeftW(268)}
          />
        )}

        {/* the viewport and the dock under it */}
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {shell.has(SHELL.viewTabs) && (
            <div
              className="flex h-9 flex-none items-center gap-2 rounded-[var(--fg-radius)] px-2.5"
              style={{ background: "var(--fg-canvas)" }}
            >
              <span className="truncate font-mono text-[9px] uppercase tracking-[0.18em]" style={{ color: "var(--fg-text-faint)" }}>
                {FORGE_WORKSPACES.find((w) => w.id === forge)?.label ?? forge}
              </span>
              <span className="ml-auto flex items-center gap-0.5">
                <ViewportOptions />
              </span>
            </div>
          )}

          {/* The stage: one surface, always on screen, with the modules
              dock floating over its foot and whatever is summoned over
              the whole of it. */}
          {shell.has(SHELL.stage) && (
            <div className="fg-grained relative min-h-0 flex-1 rounded-[var(--fg-radius)]">
              {/* The stage clips its own content, not the layer over it:
                  a menu opened from the dock has to be able to leave. */}
              <div className="absolute inset-0 overflow-hidden rounded-[var(--fg-radius)]">{stage()}</div>
              <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center px-3">
                <ModulesDock node={session.node} onOpen={(widget) => summon(widget.id)} />
              </div>
              <WidgetLayer render={(id) => <WidgetBody id={id} session={session} onDone={() => closeWidget(id)} />} />
            </div>
          )}

          {shell.hasDock("bottom") && docks.bottom && (
            <Divider
              title="Drag to resize the dock (double-click resets)"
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
                    label="Dock options"
                    size="sm"
                    items={[
                      { label: "Clear output", run: output.clear },
                      { label: "Check problems again", run: diskProblems.refresh },
                      { label: "Hide the dock", run: () => toggleDock("bottom") },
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
            title="Drag to resize the inspector (double-click resets)"
            onLive={(dx, dy) => liveResize(rightRef, "r", dx, dy)}
            onCommit={() => commitResize(rightRef, "r")}
            onReset={() => setRightW(312)}
          />
        )}
        {/* the inspector */}
        {shell.hasDock("right") && (
          <div
            ref={rightRef}
            className={`flex-none ${docks.right ? "hidden lg:block" : "hidden"}`}
            style={{ width: rightW }}
          >
            <DockPanel
              tabs={[{ id: "inspector", label: "Inspector", icon: "tune" }]}
              active="inspector"
              onTab={() => undefined}
              actions={
                <OverflowMenu
                  label="Inspector options"
                  size="sm"
                  items={[
                    { label: "Delete the selected object", run: () => session.selected !== null && session.remove(session.selected) },
                    { label: "Hide the inspector", run: () => toggleDock("right") },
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
                    Playing — the inspector is read-only until play stops.
                  </p>
                  <fieldset disabled aria-disabled="true" style={{ minWidth: 0 }}>
                    <SceneInspector session={session} onModule={summon} />
                  </fieldset>
                </div>
              ) : (
                <SceneInspector session={session} onModule={summon} />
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

/**
 * Parse a deep link into shell state (null = not a link; use defaults).
 *
 * `#/design/brazier-2` — the workspace, and the object selected in it.
 * The old form named a workspace and a panel; a panel is not somewhere
 * to be any more, so a link that names one resolves to its workspace and
 * drops the rest rather than 404ing into an empty screen.
 */
function parseHashString(hash: string): { workspace: ForgeWorkspace; node: string | null } | null {
  const m = hash.match(/^#\/([\w-]+)(?:\/([^/]+))?$/);
  if (!m) return null;
  const workspace = FORGE_WORKSPACES.find((w) => w.id === m[1]);
  if (workspace === undefined) return null;
  return { workspace: workspace.id, node: m[2] !== undefined ? decodeURIComponent(m[2]) : null };
}

/** Which workspace the editor opens on: the link's, else Design. */
function initialWorkspace(): ForgeWorkspace {
  if (typeof window === "undefined") return "design";
  return parseHashString(window.location.hash)?.workspace ?? "design";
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
 * here are gone with the panels that filled them (EP3): the reference
 * has one screen, and these five change what is on it.
 */
function MenuBar({ forge, onForge, onSearch, onDialog, onRuntime, attached = false, showWorkspaces = true }: {
  forge: ForgeWorkspace;
  onForge: (id: ForgeWorkspace) => void;
  onSearch: () => void;
  onDialog: (d: ShellDialogId) => void;
  /** Opens the runtime-discovery widget — the reference's ATTACH RUNTIME. */
  onRuntime: () => void;
  /** True while a server this editor owns is running. */
  attached?: boolean;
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
      <Button variant="outline" onClick={onRuntime} title="Find the servers running on this machine">
        <MIcon name="sensors" size={14} />
        <span className="hidden sm:inline">{attached ? "Runtime linked" : "Attach runtime"}</span>
      </Button>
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

function Toolbar(props: {
  playMenu: boolean;
  onTogglePlayMenu: () => void;
  onClosePlayMenu: () => void;
  onPlay: () => void;
  onShowPlay: () => void;
  /** Opens the create widget — the reference's "Game Object" button. */
  onCreate: () => void;
  canCreate: boolean;
  playSetup: PlaySetup;
  onPlaySetup: (s: PlaySetup) => void;
  mode: RunMode;
  onMode: (m: RunMode) => void;
  layoutMenu: boolean;
  onToggleLayoutMenu: () => void;
  onCloseLayoutMenu: () => void;
  savedLayouts: Record<string, {
    forge: ForgeWorkspace;
    bottomTab: string;
    leftW: number;
    rightW: number;
    bottomH: number;
    docks: { left: boolean; right: boolean; bottom: boolean };
  }>;
  onApplyLayout: (s: {
    forge: ForgeWorkspace;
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
    forge: ForgeWorkspace;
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
        {/* The reference's own "Game Object" button, beside Save: the
            one thing on this bar that makes something rather than
            changing what is already there (EP3). */}
        <Button
          variant="outline"
          size="sm"
          className="mr-1"
          disabled={!props.canCreate}
          title={props.canCreate ? "Make a game object in the open scene" : "Open a scene first"}
          onClick={props.onCreate}
        >
          <MIcon name="add" size={14} />
          Game object
        </Button>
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
// restores the workspace, the dock tab, and the docks' sizes and
// visibility for real.

function LayoutMenuBody({ saved, onApply, onSave, onDelete, onReset, onClose }: {
  saved: Record<string, {
    forge: ForgeWorkspace; bottomTab: string;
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

function CommandPalette({ onClose, onPlay, onStop, commands: shell }: {
  onClose: () => void;
  onPlay: () => void;
  onStop: () => void;
  commands: PaletteCommand[];
}): React.JSX.Element {
  const [q, setQ] = React.useState("");
  const [cursor, setCursor] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => inputRef.current?.focus(), []);

  // EP3: the palette's own list is the transport, and everything else
  // comes from the shell — the workspaces, what can be summoned over the
  // viewport, and the objects in the open scene. It used to list
  // seventeen workspaces and their panels, which are not places any more.
  const commands: PaletteCommand[] = [
    { id: "cmd:play", label: "Play with the last settings", group: "Command", hint: "F5", icon: "play_arrow", run: onPlay },
    { id: "cmd:stop", label: "Stop play mode", group: "Command", hint: "Shift F5", icon: "stop", run: onStop },
    ...shell,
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
