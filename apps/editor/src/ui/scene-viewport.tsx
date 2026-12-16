/**
 * Scene viewport panel (roadmap EA5): the three.js view of the open scene
 * (scene-view.ts), its toolbar (gizmo mode, snapping) and the content
 * browser to drag species, props and PICG assets from. It owns no document
 * state: the Scenes panel passes the document and applies every change
 * through the scene command stack.
 */

import * as React from "react";
import type { LiveTransform, SceneDoc, Vec3 } from "@mmo-engine/scene";
import type { SceneSelection } from "../scene-selection.js";
import type { ScreenRect } from "../scene-marquee.js";
import { usePlaceables } from "./placeables-store.js";
import { fetchSceneVisuals } from "../scene-visuals-client.js";
import { loadTerrain } from "../terrain/terrain-api.js";
import { SceneView, type GizmoMode } from "./scene-view.js";
import { Button, CheckField, MIcon, OverflowMenu } from "./components.js";
import { clearViewportActions, flagBlocked, getViewportActions, registerViewportActions, screenshotBlocked, subscribeViewportActions, toggleViewportFlag, viewportFlags } from "./viewport-actions.js";
import { screenshotViewport } from "./shell-actions.js";
import { setSceneCameraPos } from "./camera-position.js";
import { parseGoTo } from "./scene-camera.js";
import { setTool, useTool } from "./tool-store.js";
import { gizmoModeFor, toolForGizmoMode } from "./viewport-tools.js";

export interface SceneViewportProps {
  doc: SceneDoc;
  /** Every selected node; the gizmo rides its primary (EB2). */
  selection: SceneSelection;
  onSelect(id: string | null, mods: { additive: boolean; range: boolean }): void;
  /** A box-select finished over these nodes, in document order (EB2b). */
  onMarquee(ids: readonly string[], mods: { additive: boolean; subtractive: boolean }): void;
  onTransform(id: string, t: LiveTransform): void;
  onPlace(prefab: string, position: Vec3): void;
  onDelete(id: string): void;
  /**
   * How the viewport wears its own controls (EP3).
   *
   * `"bar"` is the panel chrome this viewport has always drawn: one
   * toolbar across the top of the canvas. `"hud"` is the reference UI's
   * shape — the canvas is the screen, so the tools ride its left edge as
   * a rail and the camera controls sit in the top-right corner, leaving
   * the middle and the foot clear for the scene and the modules dock.
   */
  chrome?: "bar" | "hud";
}

const MODES: Array<[GizmoMode, string, string]> = [
  ["translate", "Move", "w"],
  ["rotate", "Rotate", "e"],
  ["scale", "Scale", "r"],
];

/** Select is a tool too: it is how you put the gizmo away and just look. */
const SELECT_KEY = "v";

/**
 * Grid, gizmos, axes, wireframe and the screenshot — what you draw rather
 * than what you edit, so it rides the viewport's own corner (EP3) instead
 * of a shell bar over it.
 */
function ViewOptions(): React.JSX.Element {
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
      label="View options"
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

/** One square button on the viewport's own furniture (EP3). */
function RailButton({ on = false, icon, label, onClick }: {
  on?: boolean;
  icon: string;
  label: string;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={on}
      onClick={onClick}
      className="m3-focus grid h-8 w-8 place-items-center rounded-[var(--fg-radius-chip)] border backdrop-blur"
      style={{
        background: on ? "var(--fg-accent-wash)" : "var(--fg-popup-bg)",
        borderColor: on ? "var(--fg-accent-line)" : "var(--fg-line)",
        color: on ? "var(--fg-accent-text)" : "var(--fg-text-dim)",
      }}
    >
      <MIcon name={icon} size={16} />
    </button>
  );
}

export function SceneViewport(props: SceneViewportProps): React.JSX.Element {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const viewRef = React.useRef<SceneView | null>(null);
  const latest = React.useRef(props);
  latest.current = props;
  // The gizmo follows the SHARED tool (tool-store.ts) — the same store the
  // toolbar, the shell's context bar and every other viewport read, so the
  // mode on screen and the tool the rest of the editor reports are one thing.
  const tool = useTool();
  const gizmo = gizmoModeFor(tool);
  const mode: GizmoMode = gizmo ?? "translate";
  const setMode = (next: GizmoMode): void => setTool(toolForGizmoMode(next));
  const [snapTerrain, setSnapTerrain] = React.useState(true);
  const [snapGrid, setSnapGrid] = React.useState(false);
  const [note, setNote] = React.useState("");
  const [webgl, setWebgl] = React.useState(true);
  const [flying, setFlying] = React.useState(false);
  const [goTo, setGoTo] = React.useState("");
  /** The live box-select rectangle, in canvas pixels (EB2b). */
  const [marquee, setMarquee] = React.useState<ScreenRect | null>(null);
  const [goToError, setGoToError] = React.useState<string | null>(null);
  // One hook for the placeables, shared with the palette (EB4): the
  // viewport needs it only to know which ids are creatures.
  const { content } = usePlaceables();
  /** False once the host says the art pack resolved no model at all. */
  const [art, setArt] = React.useState(true);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let view: SceneView;
    try {
      view = new SceneView(canvas, {
        onSelect: (id, mods) => latest.current.onSelect(id, mods),
        onMarquee: (rect) => setMarquee(rect),
        onMarqueeSelect: (ids, mods) => latest.current.onMarquee(ids, mods),
        onTransform: (id, t) => latest.current.onTransform(id, t),
        onPlace: (prefab, position) => latest.current.onPlace(prefab, position),
        // Play menu "Start from camera position" reads this store.
        onCameraGround: (p) => setSceneCameraPos(p),
        onFly: (on) => setFlying(on),
      });
    } catch {
      setWebgl(false);
      return;
    }
    // Publish the initial view (orbit 'change' only fires on interaction).
    setSceneCameraPos({ x: 0, z: 0 });
    viewRef.current = view;
    // The View menu's Zoom/Reset act on the mounted viewport.
    const viewport = {
      label: "scene viewport",
      canZoomIn: true,
      canZoomOut: true,
      canReset: true,
      zoomIn: () => view.zoomIn(),
      zoomOut: () => view.zoomOut(),
      reset: () => view.frame(),
      supports: { grid: true, gizmos: true, wireframe: true, axes: true },
      screenshot: () => view.screenshot(),
    };
    registerViewportActions(viewport);
    let alive = true;
    loadTerrain().then(
      (t) => alive && view.setTerrain(t.tiles, t.chunkWorldSize),
      () => alive && setNote("No terrain (grid only)"),
    );
    // The sizes and models the engine gives each placeable (EB1). Without
    // the table every node is a marker, which is what the viewport drew
    // before, so a failure here costs nothing but accuracy.
    fetchSceneVisuals().then(
      (t) => {
        if (!alive) return;
        view.setVisuals(t.visuals);
        if (!t.art) setArt(false);
      },
      () => undefined,
    );
    return () => {
      alive = false;
      viewRef.current = null;
      clearViewportActions(viewport);
      view.dispose();
    };
  }, []);

  // Grid / gizmos / wireframe follow the toolbar's viewport options.
  const flags = viewportFlags.useValue();
  React.useEffect(() => viewRef.current?.setGrid(flags.grid), [flags.grid, webgl]);
  React.useEffect(() => viewRef.current?.setWireframe(flags.wireframe), [flags.wireframe, webgl, content]);

  const species = React.useMemo(() => new Set(content?.species.map((s) => s.id) ?? []), [content]);
  React.useEffect(() => {
    viewRef.current?.setDoc(props.doc, props.selection, species);
  }, [props.doc, props.selection, species, content]);
  React.useEffect(() => viewRef.current?.setMode(mode), [mode]);
  // With select, the gizmo goes away entirely and the left button is free,
  // so a drag draws a selection rectangle (EB2b) and alt-drag orbits. With
  // a gizmo tool on, left-drag keeps the orbit it has always had.
  React.useEffect(
    () => viewRef.current?.setGizmos(flags.gizmos && gizmo !== null),
    [flags.gizmos, gizmo, webgl],
  );
  React.useEffect(() => viewRef.current?.setBoxSelect(gizmo === null), [gizmo, webgl]);
  React.useEffect(() => viewRef.current?.setAxes(flags.axes), [flags.axes, webgl]);
  React.useEffect(() => viewRef.current?.setSnap({ terrain: snapTerrain, grid: snapGrid }), [snapTerrain, snapGrid]);

  const onKey = (e: React.KeyboardEvent): void => {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    // While flying, W/A/S/D/Q/E move the camera, not the gizmo mode.
    if (flying) return;
    const hit = MODES.find(([, , key]) => key === e.key.toLowerCase());
    if (hit) setMode(hit[0]);
    else if (e.key.toLowerCase() === SELECT_KEY) setTool("select");
    else if (e.key === "Delete" || e.key === "Backspace") {
      if (props.selection.primary) props.onDelete(props.selection.primary);
    } else if (e.key.toLowerCase() === "f") viewRef.current?.frame();
  };
  const toggleFly = (): void => {
    const view = viewRef.current;
    if (!view) return;
    view.setFly(!view.isFlying);
    setFlying(view.isFlying);
  };
  const goToPoint = (): void => {
    const p = parseGoTo(goTo);
    if (!p) {
      setGoToError("Enter two numbers, like 344, 576");
      return;
    }
    setGoToError(null);
    viewRef.current?.lookAt(p.x, p.z);
  };
  const statusLine = [note, goToError, art ? null : "Stand-in sizes (no art pack)"].filter(Boolean) as string[];

  const hud = props.chrome === "hud";

  return (
    <div
      className={hud ? "relative h-full min-h-0 w-full overflow-hidden" : "relative h-full min-h-0 overflow-hidden rounded-md border"}
      style={hud ? { background: "var(--fg-viewport-bg)" } : { borderColor: "var(--m3-outline-variant)", background: "var(--fg-viewport-bg)" }}
      data-testid="scene-viewport"
      tabIndex={0}
      onKeyDown={onKey}
    >
      {webgl ? <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" /> : <p className="p-3 text-xs">WebGL is not available here.</p>}
      {/* EB2b: the box-select rectangle is a DOM element over the canvas,
          not a thing in the scene, so it never picks and never renders. */}
      {marquee && (
        <div
          className="pointer-events-none absolute border"
          data-testid="scene-marquee"
          style={{
            left: `${marquee.x}px`,
            top: `${marquee.y}px`,
            width: `${marquee.w}px`,
            height: `${marquee.h}px`,
            borderColor: "var(--m3-primary)",
            background: "color-mix(in srgb, var(--m3-primary) 14%, transparent)",
          }}
        />
      )}
      {/* EP3: in the reference's shape the canvas IS the screen, so the
          tools ride its left edge and the camera controls its top-right
          corner. Same tools, same handlers — only the furniture moves. */}
      {hud ? (
        <>
          <div
            className="absolute left-3 top-1/2 z-10 flex -translate-y-1/2 flex-col gap-1"
            role="toolbar"
            aria-label="Viewport tools"
          >
            <RailButton on={gizmo === null} icon="near_me" label="Select (V) — click to pick, drag to box-select, shift adds, ctrl or cmd takes away, alt-drag orbits" onClick={() => setTool("select")} />
            {MODES.map(([m, label, key]) => (
              <RailButton
                key={m}
                on={gizmo === m}
                icon={m === "translate" ? "open_with" : m === "rotate" ? "rotate_right" : "height"}
                label={`${label} (${key.toUpperCase()})`}
                onClick={() => setMode(m)}
              />
            ))}
            <span className="my-1 h-px w-8 self-center" style={{ background: "var(--fg-line)" }} aria-hidden="true" />
            <RailButton on={snapTerrain} icon="terrain" label="Snap to terrain" onClick={() => setSnapTerrain(!snapTerrain)} />
            <RailButton on={snapGrid} icon="grid_4x4" label="Grid snap" onClick={() => setSnapGrid(!snapGrid)} />
          </div>

          <div className="absolute right-3 top-3 z-10 flex items-center gap-1.5">
            <label
              className="flex h-7 items-center gap-1.5 rounded-[var(--fg-radius-chip)] border px-2 font-mono text-[9px]"
              style={{ background: "var(--fg-popup-bg)", borderColor: "var(--fg-line)", color: "var(--fg-text-faint)" }}
            >
              <span className="uppercase tracking-[0.14em]">Go to x, z</span>
              <input
                aria-label="Go to x, z"
                aria-invalid={goToError ? true : undefined}
                data-testid="scene-goto"
                value={goTo}
                placeholder="344, 576"
                onChange={(e) => setGoTo(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") goToPoint();
                }}
                className="w-20 bg-transparent outline-none"
                style={{ color: "var(--fg-text)" }}
              />
            </label>
            <RailButton icon="my_location" label="Move the view to that ground point" onClick={goToPoint} />
            <RailButton icon="filter_center_focus" label="Frame selection (F)" onClick={() => viewRef.current?.frame()} />
            <RailButton on={flying} icon="flight" label="Free camera: W/S forward and back, A/D left and right, Q/E down and up, Shift faster, Esc to stop" onClick={toggleFly} />
            <span
              className="grid h-8 w-8 place-items-center rounded-[var(--fg-radius-chip)] border backdrop-blur"
              style={{ background: "var(--fg-popup-bg)", borderColor: "var(--fg-line)" }}
            >
              <ViewOptions />
            </span>
          </div>
        </>
      ) : (
        /* EB4: the canvas is the workspace, so the controls sit on it
           rather than pushing it down the page. */
        <div className="pointer-events-none absolute inset-x-2 top-2 flex flex-wrap items-start gap-1.5">
        <div
          className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-lg border px-2 py-1.5 shadow-lg backdrop-blur"
          style={{
            borderColor: "var(--m3-outline-variant)",
            background: "color-mix(in srgb, var(--m3-surface) 82%, transparent)",
          }}
          role="toolbar"
          aria-label="Viewport tools"
        >
          <Button
            size="sm"
            variant={gizmo === null ? "default" : "outline"}
            aria-pressed={gizmo === null}
            title="Select (V) — click to pick, drag to box-select, shift adds, ctrl or cmd takes away, alt-drag orbits"
            onClick={() => setTool("select")}
          >
            Select
          </Button>
          {MODES.map(([m, label, key]) => (
            <Button key={m} size="sm" variant={gizmo === m ? "default" : "outline"} aria-pressed={gizmo === m} title={`${label} (${key.toUpperCase()})`} onClick={() => setMode(m)}>
              {label}
            </Button>
          ))}
          <span className="mx-0.5 h-5 w-px" style={{ background: "var(--m3-outline-variant)" }} aria-hidden="true" />
          <CheckField checked={snapTerrain} onChange={setSnapTerrain} label="Snap to terrain" />
          <CheckField checked={snapGrid} onChange={setSnapGrid} label="Grid snap" />
          <span className="mx-0.5 h-5 w-px" style={{ background: "var(--m3-outline-variant)" }} aria-hidden="true" />
          <Button size="sm" variant="outline" title="Frame selection (F)" onClick={() => viewRef.current?.frame()}>Frame</Button>
          <label className="flex items-center gap-1 text-xs">
            <span className="opacity-70">Go to x, z</span>
            <input
              aria-label="Go to x, z"
              aria-invalid={goToError ? true : undefined}
              data-testid="scene-goto"
              value={goTo}
              placeholder="344, 576"
              onChange={(e) => setGoTo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") goToPoint();
              }}
              className="w-24 rounded-md border bg-transparent px-2 py-0.5 text-xs"
              style={{ borderColor: "var(--m3-outline-variant)" }}
            />
          </label>
          <Button size="sm" variant="outline" title="Move the view to that ground point" onClick={goToPoint}>Go</Button>
          <Button size="sm" variant={flying ? "default" : "outline"} aria-pressed={flying} title="Free camera: W/S forward and back, A/D left and right, Q/E down and up, Shift faster, Esc to stop" onClick={toggleFly}>
            Fly
          </Button>
          <Button size="sm" variant="outline" disabled={props.selection.ids.length === 0} title="Delete (Del)" onClick={() => props.selection.primary && props.onDelete(props.selection.primary)}>Delete</Button>
        </div>
      </div>
      )}
      {statusLine.length > 0 && (
        <div className="pointer-events-none absolute inset-x-2 bottom-2 flex flex-wrap gap-2">
          <span
            className="pointer-events-auto rounded-md border px-2 py-1 text-xs backdrop-blur"
            data-testid="viewport-status"
            style={{
              borderColor: "var(--m3-outline-variant)",
              background: "color-mix(in srgb, var(--m3-surface) 82%, transparent)",
              color: goToError ? "var(--m3-error)" : "var(--m3-on-surface-variant)",
            }}
            title={
              art
                ? undefined
                : "assets/manifest.json resolved no model, so nodes are drawn at the size the engine spawns them: creatures as their capsule, props as a stand-in at the scale document's factor."
            }
          >
            {statusLine.join(" · ")}
          </span>
        </div>
      )}
    </div>
  );
}
