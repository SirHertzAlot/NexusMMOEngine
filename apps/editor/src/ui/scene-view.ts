/**
 * SceneView - the Scenes workspace's three.js viewport (roadmap EA5).
 *
 * Draws the open scene's nodes (a marker each, at the node's scene-space
 * transform) over the world terrain, with the same chunk meshes the
 * Terrain panel and the client use. Picking, the translate / rotate / scale
 * gizmo and drops from the content browser are reported through
 * `handlers`; the view never edits the document itself, so every change
 * goes through the scene command stack (History) in the panel.
 *
 * Heights: a node's y is an offset above the ground at its x/z (the server
 * adds the ground height when it spawns the node), so the view draws a node
 * at ground + y and, with terrain snapping on, keeps that offset at 0.
 */

import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { ViewHelper } from "three/examples/jsm/helpers/ViewHelper.js";
import { worldNodes, type LiveTransform, type SceneDoc, type Vec3 } from "@mmo-engine/scene";
import { buildChunkGeometry, writeChunkGeometry } from "../terrain/terrain-view.js";
import { visualFor, type NodeVisual } from "../scene-visuals.js";
import { NO_SELECTION, selectedSet, type SceneSelection } from "../scene-selection.js";
import { marqueeHits, marqueeRect, type ScreenRect } from "../scene-marquee.js";
import { pastDragThreshold } from "./drag-threshold.js";
import { makeHeightSampler, markerFor, type HeightTile } from "../viewport-model.js";
import { FLY_BOOST, FLY_KEYS, FLY_SPEED, flyAxes } from "./scene-camera.js";

export type GizmoMode = "translate" | "rotate" | "scale";

export interface SceneViewHandlers {
  /**
   * A click picked a node (or empty space: null). `mods` carries the keys
   * held down, so the panel can decide what the click means (EB2): ctrl or
   * cmd adds to the selection, shift extends it.
   */
  onSelect(id: string | null, mods: { additive: boolean; range: boolean }): void;
  /**
   * The box-select rectangle changed, in canvas pixels, or null when the
   * drag ended or has not passed the threshold yet (EB2b). The panel draws
   * it; the view does not, so the rectangle is a DOM element over the
   * canvas and not a thing in the scene.
   */
  onMarquee?(rect: ScreenRect | null): void;
  /**
   * A box-select finished over these node ids, in document order. `mods`
   * carries what the keys held at the start of the drag make of it: shift
   * adds to the selection, ctrl or cmd takes away, neither replaces.
   */
  onMarqueeSelect?(ids: readonly string[], mods: { additive: boolean; subtractive: boolean }): void;
  /** A gizmo drag finished: the node's new scene-space transform. */
  onTransform(id: string, t: LiveTransform): void;
  /** A content-browser item was dropped on the ground at `position`. */
  onPlace(prefab: string, position: Vec3): void;
  /** The orbit camera moved: ground (x, z) it looks at. */
  onCameraGround?(pos: { x: number; z: number }): void;
  /** Free-fly turned on or off (Escape turns it off from the canvas). */
  onFly?(on: boolean): void;
}

const DEG = 180 / Math.PI;

function markerGeometry(shape: "box" | "cone" | "octahedron"): THREE.BufferGeometry {
  // All unit-sized with their base on y = 0, so scale reads as size.
  if (shape === "cone") return new THREE.ConeGeometry(0.5, 1.4, 16).translate(0, 0.7, 0);
  if (shape === "octahedron") return new THREE.OctahedronGeometry(0.4).translate(0, 0.4, 0);
  return new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
}

/**
 * The stand-in body for a node of known size (EB1): a capsule at the
 * engine's own body size for a creature, a box at the scale document's size
 * for a prop. Both stand on y = 0, like the markers, so the node's own
 * transform still reads as its position.
 */
function visualGeometry(visual: NodeVisual): THREE.BufferGeometry {
  const [x, y, z] = visual.size;
  if (visual.shape === "capsule") {
    const radius = Math.max(x / 2, 0.01);
    // THREE's capsule length is the cylinder between the two caps.
    const cylinder = Math.max(y - radius * 2, 0.01);
    return new THREE.CapsuleGeometry(radius, cylinder, 8, 12).translate(0, y / 2, 0);
  }
  return new THREE.BoxGeometry(Math.max(x, 0.01), Math.max(y, 0.01), Math.max(z, 0.01)).translate(0, y / 2, 0);
}

/**
 * Free what a node group owns. A loaded model's clone shares its geometry
 * and material with the template in the view's cache (userData.shared), so
 * a redraw must leave those alone or the next node draws nothing.
 */
function disposeOwned(o: THREE.Object3D): void {
  if (o.userData.shared === true) return;
  const m = o as THREE.Mesh;
  m.geometry?.dispose();
  const material = m.material as THREE.Material | THREE.Material[] | undefined;
  if (Array.isArray(material)) for (const one of material) one.dispose();
  else material?.dispose();
  for (const child of o.children) disposeOwned(child);
}

export class SceneView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(55, 1, 0.1, 5000);
  private readonly orbit: OrbitControls;
  private readonly gizmo: TransformControls;
  /** Corner axis triad (both 2026 mockups show one): says which way is up
   *  and which way is north, and clicking an axis snaps the camera to it. */
  private readonly axes: ViewHelper;
  private readonly raycaster = new THREE.Raycaster();
  private readonly grid = new THREE.GridHelper(200, 100, 0x445066, 0x2a3040);
  private gizmosOn = true;
  private axesOn = true;
  private wireframe = false;
  private readonly nodes = new THREE.Group();
  private readonly terrain = new THREE.Group();
  private readonly ground = new THREE.Mesh(
    new THREE.PlaneGeometry(2000, 2000).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  private readonly objects = new Map<string, THREE.Object3D>();
  /** The visual table (EB1): placeable id → the size and model the engine gives it. */
  private visuals: Readonly<Record<string, NodeVisual>> = {};
  /** Loaded model templates by URL; null once a URL has answered with nothing. */
  private readonly modelTemplates = new Map<string, THREE.Object3D | null>();
  private readonly modelLoads = new Set<string>();
  private loader: GLTFLoader | null = null;
  private alive = true;
  private heightAt: (x: number, z: number) => number | null = () => null;
  private snapTerrain = true;
  private selection: SceneSelection = NO_SELECTION;
  private last: [SceneDoc, SceneSelection, ReadonlySet<string>] | null = null;
  private mode: GizmoMode = "translate";
  /** Left-drag draws a selection rectangle instead of orbiting (EB2b). */
  private boxSelect = false;
  /** Ground height under the dragged object at the last change (to keep its offset). */
  private lastGround = 0;
  private frameId = 0;
  private readonly observer: ResizeObserver;
  private readonly cleanup: Array<() => void> = [];
  /** Free-fly camera: WASD, Q/E, Shift; the orbit controls are off meanwhile. */
  private flying = false;
  private readonly keys = new Set<string>();
  private lastFrame = 0;
  /** Test hook: the last frame's draw-call count. */
  drawCalls = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly handlers: SceneViewHandlers,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene.background = new THREE.Color(0x0b1020);
    this.scene.add(new THREE.HemisphereLight(0xbdd4ff, 0x2a2118, 0.9));
    const sun = new THREE.DirectionalLight(0xfff2dd, 1.6);
    sun.position.set(30, 60, 20);
    this.scene.add(sun);
    this.grid.position.y = -0.02;
    this.scene.add(this.grid, this.terrain, this.nodes, this.ground);

    this.camera.position.set(28, 22, 28);
    this.orbit = new OrbitControls(this.camera, canvas);
    this.orbit.enableDamping = false;
    this.orbit.target.set(0, 0, 0);
    // Publish the ground point the camera looks at (Play menu "Start from
    // camera position"). Fires on orbit changes; the initial view publishes
    // once below.
    this.orbit.addEventListener("change", () => {
      this.handlers.onCameraGround?.({ x: this.orbit.target.x, z: this.orbit.target.z });
    });

    this.axes = new ViewHelper(this.camera, canvas);
    // It draws itself over the scene in its own pass; it is never part of
    // the scene graph, so nothing picks it and nothing shadows it.
    this.axes.setLabels("X", "Y", "Z");

    this.gizmo = new TransformControls(this.camera, canvas);
    this.gizmo.setSize(0.8);
    this.scene.add(this.gizmo.getHelper());
    this.gizmo.addEventListener("dragging-changed", (e) => {
      const dragging = (e as unknown as { value: boolean }).value;
      this.orbit.enabled = !dragging;
      const id = this.selection.primary;
      const obj = id ? this.objects.get(id) : undefined;
      if (dragging && obj) this.lastGround = this.heightAt(obj.position.x, obj.position.z) ?? 0;
      if (!dragging && id && obj) this.commit(id, obj);
    });
    this.gizmo.addEventListener("objectChange", () => {
      const primary = this.selection.primary;
      const obj = primary ? this.objects.get(primary) : undefined;
      if (obj) this.followGround(obj);
    });

    const down = { x: 0, y: 0, onGizmo: false };
    /** The live box-select, from the press point (EB2b). */
    let marquee: { x: number; y: number; mods: { additive: boolean; subtractive: boolean } } | null = null;
    const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
      const r = this.canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const endMarquee = (): void => {
      if (marquee === null) return;
      marquee = null;
      this.orbit.enabled = !this.flying && !this.gizmo.dragging;
      this.handlers.onMarquee?.(null);
    };
    // OrbitControls owns the left button, and it reads its own state as the
    // button goes down — so the only place to hand a left-drag to the
    // marquee instead is before it sees the event. This listener is on the
    // window in the capture phase, which runs ahead of the canvas's own
    // listeners whatever order they were added in. Alt is left alone, so
    // alt-drag still orbits while the Select tool holds the left button.
    const onDownCapture = (e: PointerEvent): void => {
      if (e.target !== this.canvas) return;
      const mine =
        this.boxSelect && e.button === 0 && !e.altKey && !this.flying && this.gizmo.axis === null;
      if (!mine) return;
      const at = local(e);
      marquee = { x: at.x, y: at.y, mods: { additive: e.shiftKey, subtractive: e.ctrlKey || e.metaKey } };
      this.orbit.enabled = false;
    };
    const onDown = (e: PointerEvent): void => {
      down.x = e.clientX;
      down.y = e.clientY;
      down.onGizmo = this.gizmo.axis !== null;
    };
    const onMove = (e: PointerEvent): void => {
      if (marquee === null) return;
      const at = local(e);
      // Nothing is drawn until the drag is a drag, so pointer jitter on a
      // click never flashes a rectangle.
      const live = pastDragThreshold(marquee.x, marquee.y, at.x, at.y);
      this.handlers.onMarquee?.(live ? marqueeRect(marquee.x, marquee.y, at.x, at.y) : null);
    };
    const onUp = (e: PointerEvent): void => {
      const box = marquee;
      if (box !== null) {
        const at = local(e);
        const dragged = pastDragThreshold(box.x, box.y, at.x, at.y);
        endMarquee();
        if (dragged) {
          const rect = marqueeRect(box.x, box.y, at.x, at.y);
          this.handlers.onMarqueeSelect?.(marqueeHits(rect, this.screenBoxes()), box.mods);
          return;
        }
        // Under the threshold it was a click, so it falls through to the
        // pick below and selects the one node under the pointer.
      }
      // Released over the toolbar, the palette or off the window: the
      // camera is already back, and nothing was picked.
      if (e.target !== this.canvas) return;
      if (e.button !== 0 || down.onGizmo || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      // A click on the corner triad is a camera snap, not a pick.
      if (this.handleAxesClick(e)) return;
      this.handlers.onSelect(this.pick(e), { additive: e.ctrlKey || e.metaKey, range: e.shiftKey });
    };
    const onDragOver = (e: DragEvent): void => e.preventDefault();
    const onDrop = (e: DragEvent): void => {
      e.preventDefault();
      const id = e.dataTransfer?.getData("text/plain") ?? "";
      if (!id.startsWith("mmo-placeable:")) return;
      const p = this.groundPoint(e);
      if (p) this.handlers.onPlace(id.slice("mmo-placeable:".length), [round(p.x), 0, round(p.z)]);
    };
    window.addEventListener("pointerdown", onDownCapture, true);
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("dragover", onDragOver);
    canvas.addEventListener("drop", onDrop);
    // A drag that leaves the canvas, or one the browser cancels, must put
    // the camera back: the marquee turned the orbit controls off.
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", endMarquee);
    this.cleanup.push(
      () => window.removeEventListener("pointerdown", onDownCapture, true),
      () => window.removeEventListener("pointermove", onMove),
      () => window.removeEventListener("pointerup", onUp),
      () => window.removeEventListener("pointercancel", endMarquee),
      () => canvas.removeEventListener("pointerdown", onDown),
      () => canvas.removeEventListener("dragover", onDragOver),
      () => canvas.removeEventListener("drop", onDrop),
    );

    // Fly keys are read from the window so they work with the canvas focused
    // or not; typing in an input never moves the camera.
    const typing = (e: KeyboardEvent): boolean => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (!this.flying || typing(e)) return;
      if (e.key === "Escape") {
        this.setFly(false);
        this.handlers.onFly?.(false);
        return;
      }
      const k = e.key.toLowerCase();
      if (!FLY_KEYS.has(k) && k !== "shift") return;
      e.preventDefault();
      this.keys.add(k);
    };
    const onKeyUp = (e: KeyboardEvent): void => {
      this.keys.delete(e.key.toLowerCase());
    };
    const onBlur = (): void => this.keys.clear();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    this.cleanup.push(
      () => window.removeEventListener("keydown", onKeyDown),
      () => window.removeEventListener("keyup", onKeyUp),
      () => window.removeEventListener("blur", onBlur),
    );

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas.parentElement ?? canvas);
    this.resize();
    const loop = (): void => {
      this.frameId = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = this.lastFrame === 0 ? 0 : Math.min(0.1, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      if (this.flying) this.fly(dt);
      this.renderer.render(this.scene, this.camera);
      this.drawCalls = this.renderer.info.render.calls;
      // The triad renders last, into the bottom-right corner, with the
      // depth buffer cleared so it is never hidden by the scene.
      if (this.axesOn) {
        if (this.axes.animating) this.axes.update(dt);
        this.renderer.autoClear = false;
        this.axes.render(this.renderer);
        this.renderer.autoClear = true;
      }
    };
    loop();
  }

  private resize(): void {
    const box = (this.canvas.parentElement ?? this.canvas).getBoundingClientRect();
    const w = Math.max(1, Math.floor(box.width));
    const h = Math.max(1, Math.floor(box.height));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private ndc(e: { clientX: number; clientY: number }): THREE.Vector2 {
    const r = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  private pick(e: PointerEvent): string | null {
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    const hit = this.raycaster.intersectObjects(this.nodes.children, true)[0];
    let o: THREE.Object3D | null = hit?.object ?? null;
    while (o && !o.userData.nodeId) o = o.parent;
    return (o?.userData.nodeId as string | undefined) ?? null;
  }

  /** Where a screen point meets the terrain (or the y = 0 plane). */
  private groundPoint(e: { clientX: number; clientY: number }): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    const hit = this.raycaster.intersectObjects([...this.terrain.children, this.ground], false)[0];
    return hit ? hit.point : null;
  }

  /** Keep the dragged object at ground + offset while it moves across the terrain. */
  private followGround(obj: THREE.Object3D): void {
    const g = this.heightAt(obj.position.x, obj.position.z) ?? 0;
    const offset = this.snapTerrain ? 0 : obj.position.y - this.lastGround;
    obj.position.y = g + offset;
    this.lastGround = g;
  }

  private commit(id: string, obj: THREE.Object3D): void {
    const g = this.heightAt(obj.position.x, obj.position.z) ?? 0;
    this.handlers.onTransform(id, {
      position: [round(obj.position.x), round(obj.position.y - g), round(obj.position.z)],
      yawDeg: round(obj.rotation.y * DEG),
      scale: [round(obj.scale.x), round(obj.scale.y), round(obj.scale.z)],
    });
  }

  setMode(mode: GizmoMode): void {
    this.mode = mode;
    this.gizmo.setMode(mode);
    // Yaw is the only rotation the game world uses; snapped to terrain, a node cannot leave the ground.
    this.gizmo.showX = mode !== "rotate";
    this.gizmo.showZ = mode !== "rotate";
    this.gizmo.showY = mode !== "translate" || !this.snapTerrain;
  }

  /** View toggles (the toolbar's viewport options). */
  setGrid(on: boolean): void {
    this.grid.visible = on;
  }

  /** Show or hide the corner axis triad. */
  setAxes(on: boolean): void {
    this.axesOn = on;
  }

  /**
   * A click in the viewport's bottom-right corner may be the triad asking
   * for a camera snap. Returns true when the triad took the click, so the
   * caller does not also treat it as a pick.
   */
  handleAxesClick(e: PointerEvent): boolean {
    if (!this.axesOn) return false;
    return this.axes.handleClick(e);
  }

  /**
   * Whether a left-drag draws a selection rectangle (EB2b). The Scenes
   * panel turns it on with the Select tool, where there is no gizmo to
   * fight over the button; the move, rotate and scale tools keep the
   * left-drag orbit the viewport has always had.
   */
  setBoxSelect(on: boolean): void {
    this.boxSelect = on;
  }

  /**
   * Every drawn node as the rectangle it covers on screen, in canvas
   * pixels, in document order. Corners at or behind the eye are dropped
   * rather than projected, because projecting those mirrors them to the
   * far side of the screen; a node with no corner in front of the camera
   * is not on screen at all and is left out.
   */
  private screenBoxes(): Array<{ id: string; box: ScreenRect }> {
    const r = this.canvas.getBoundingClientRect();
    const bounds = new THREE.Box3();
    const corner = new THREE.Vector3();
    const eye = new THREE.Vector3();
    const out: Array<{ id: string; box: ScreenRect }> = [];
    this.camera.updateMatrixWorld();
    for (const [id, obj] of this.objects) {
      if (!obj.visible) continue;
      bounds.setFromObject(obj);
      if (bounds.isEmpty()) continue;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < 8; i++) {
        corner.set(
          i & 1 ? bounds.max.x : bounds.min.x,
          i & 2 ? bounds.max.y : bounds.min.y,
          i & 4 ? bounds.max.z : bounds.min.z,
        );
        eye.copy(corner).applyMatrix4(this.camera.matrixWorldInverse);
        if (eye.z > -1e-4) continue;
        corner.project(this.camera);
        const x = (corner.x * 0.5 + 0.5) * r.width;
        const y = (-corner.y * 0.5 + 0.5) * r.height;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
      if (minX === Infinity) continue;
      out.push({ id, box: { x: minX, y: minY, w: maxX - minX, h: maxY - minY } });
    }
    return out;
  }

  setGizmos(on: boolean): void {
    this.gizmosOn = on;
    this.gizmo.getHelper().visible = on;
    this.gizmo.enabled = on;
  }

  setWireframe(on: boolean): void {
    this.wireframe = on;
    const apply = (o: THREE.Object3D): void => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m && "wireframe" in m) (m as THREE.MeshStandardMaterial).wireframe = on;
    };
    this.terrain.children.forEach(apply);
    this.nodes.traverse(apply);
  }

  /** A PNG of the viewport as drawn now (renders first, so the buffer is current). */
  screenshot(): Promise<Blob | null> {
    this.renderer.render(this.scene, this.camera);
    return new Promise((resolve) => this.canvas.toBlob((b) => resolve(b), "image/png"));
  }

  setSnap(opts: { terrain: boolean; grid: boolean }): void {
    this.snapTerrain = opts.terrain;
    this.setMode(this.mode);
    this.gizmo.setTranslationSnap(opts.grid ? 0.5 : null);
    this.gizmo.setRotationSnap(opts.grid ? Math.PI / 12 : null);
  }

  /** The world terrain under the scene (chunk meshes), also used for snapping and drops. */
  setTerrain(tiles: readonly HeightTile[], chunkSize: number): void {
    for (const m of [...this.terrain.children]) {
      (m as THREE.Mesh).geometry.dispose();
      this.terrain.remove(m);
    }
    this.heightAt = makeHeightSampler(tiles, chunkSize);
    let min = Infinity;
    let max = -Infinity;
    for (const t of tiles) {
      for (let i = 0; i < t.heights.length; i++) {
        min = Math.min(min, t.heights[i]);
        max = Math.max(max, t.heights[i]);
      }
    }
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, wireframe: this.wireframe });
    for (const t of tiles) {
      const mesh = new THREE.Mesh(buildChunkGeometry(chunkSize), material);
      mesh.position.set(t.cx * chunkSize + chunkSize / 2, 0, t.cz * chunkSize + chunkSize / 2);
      writeChunkGeometry(mesh.geometry, Float32Array.from(t.heights), { min, max });
      this.terrain.add(mesh);
    }
    // Nodes sit on the ground: redraw them now the ground is known.
    if (this.last) this.setDoc(...this.last);
  }

  /**
   * Hand the view the visual table (scene-visuals-host.ts). Nodes redraw at
   * the engine's own sizes, and any model the art pack names starts loading.
   */
  setVisuals(visuals: Readonly<Record<string, NodeVisual>>): void {
    this.visuals = visuals;
    if (this.last) this.setDoc(...this.last);
  }

  /**
   * The loaded template for `url`, or null while it loads (or if it never
   * arrives — a checkout without the art pack answers 404 for every model,
   * and the stand-in body is then what the node keeps).
   */
  private requestModel(url: string): THREE.Object3D | null {
    const cached = this.modelTemplates.get(url);
    if (cached !== undefined) return cached;
    if (!this.modelLoads.has(url)) {
      this.modelLoads.add(url);
      this.loader ??= new GLTFLoader();
      this.loader.load(
        url,
        (gltf) => {
          if (!this.alive) return;
          this.modelTemplates.set(url, gltf.scene);
          if (this.last) this.setDoc(...this.last);
        },
        undefined,
        () => void this.modelTemplates.set(url, null),
      );
    }
    return null;
  }

  /**
   * Redraw the nodes for `doc`, highlight everything in `selection` and
   * attach the gizmo to its primary (EB2: the whole set lights up, the
   * gizmo rides the one node, and the panel moves the rest by the delta).
   */
  setDoc(doc: SceneDoc, selection: SceneSelection, species: ReadonlySet<string>): void {
    this.last = [doc, selection, species];
    this.gizmo.detach();
    for (const o of this.objects.values()) {
      this.nodes.remove(o);
      disposeOwned(o);
    }
    this.objects.clear();
    for (const w of worldNodes(doc)) {
      const marker = markerFor(w.node, species);
      // Spawn points and groups keep their marker shapes: they are not
      // things in the world, so they have no size to be accurate about.
      const visual = marker.shape === "box" ? visualFor(w.node, this.visuals) : null;
      const group = new THREE.Group();
      group.userData.nodeId = w.node.id;
      const mesh = new THREE.Mesh(
        visual ? visualGeometry(visual) : markerGeometry(marker.shape),
        new THREE.MeshStandardMaterial({ color: marker.color, roughness: 0.6, wireframe: this.wireframe }),
      );
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: 0x000000 })));
      group.add(mesh);
      // The pack's model, at the scale the server spawns it with — never
      // stretched to fit the stand-in. Wireframe keeps the stand-in on
      // screen instead, so the toggle always shows something.
      const model = visual?.model && !this.wireframe ? this.requestModel(visual.model) : null;
      if (model && visual) {
        const drawn = model.clone(true);
        // Its geometry and material belong to the template in the cache, so
        // a redraw must not dispose them with the node.
        drawn.traverse((c) => void (c.userData.shared = true));
        drawn.scale.setScalar(visual.factor);
        group.add(drawn);
        mesh.visible = false;
      }
      group.position.set(w.position[0], (this.heightAt(w.position[0], w.position[2]) ?? 0) + w.position[1], w.position[2]);
      group.rotation.y = (w.yawDeg / DEG);
      group.scale.set(...w.scale);
      this.nodes.add(group);
      this.objects.set(w.node.id, group);
    }
    const live = selection.ids.filter((id) => this.objects.has(id));
    this.selection = {
      ids: live,
      primary: selection.primary && this.objects.has(selection.primary) ? selection.primary : (live[live.length - 1] ?? null),
    };
    const lit = selectedSet(this.selection);
    for (const [id, o] of this.objects) {
      const mesh = o.children[0] as THREE.Mesh;
      // The primary is brighter than the rest of the set, so "which one is
      // the gizmo on" is answered by looking rather than by dragging.
      const glow = id === this.selection.primary ? 0x666666 : lit.has(id) ? 0x33373f : 0x000000;
      (mesh.material as THREE.MeshStandardMaterial).emissive.setHex(glow);
    }
    if (this.selection.primary) this.gizmo.attach(this.objects.get(this.selection.primary)!);
    this.gizmo.getHelper().visible = this.gizmosOn;
  }

  /** Move the camera to look at the selection (or the scene's centre). */
  frame(): void {
    const target = new THREE.Vector3();
    // Framing a set frames all of it, not just the node the gizmo is on.
    const picked = this.selection.ids.map((id) => this.objects.get(id)).filter((o): o is THREE.Object3D => o !== undefined);
    if (picked.length > 0) {
      for (const o of picked) target.add(o.position);
      target.divideScalar(picked.length);
    } else if (this.objects.size > 0) {
      for (const o of this.objects.values()) target.add(o.position);
      target.divideScalar(this.objects.size);
    }
    this.orbit.target.copy(target);
    this.camera.position.copy(target).add(new THREE.Vector3(18, 14, 18));
  }

  /** Move the camera and its target to ground point (x, z), keeping the view angle. */
  lookAt(x: number, z: number): void {
    const y = this.heightAt(x, z) ?? 0;
    const delta = new THREE.Vector3(x, y, z).sub(this.orbit.target);
    this.orbit.target.add(delta);
    this.camera.position.add(delta);
    this.orbit.update();
  }

  /** Turn the free-fly camera on or off. Off hands control back to orbit, looking ahead. */
  setFly(on: boolean): void {
    if (on === this.flying) return;
    this.flying = on;
    this.keys.clear();
    this.orbit.enabled = !on && !this.gizmo.dragging;
    if (!on) {
      const ahead = new THREE.Vector3();
      this.camera.getWorldDirection(ahead);
      this.orbit.target.copy(this.camera.position).addScaledVector(ahead, 20);
      this.orbit.update();
    }
  }

  get isFlying(): boolean {
    return this.flying;
  }

  /** One frame of free-fly movement, along the view (flat) and up/down. */
  private fly(dt: number): void {
    const axes = flyAxes(this.keys);
    if (dt === 0 || (axes.forward === 0 && axes.right === 0 && axes.up === 0)) return;
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1);
    forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0));
    const boost = this.keys.has("shift") ? FLY_BOOST : 1;
    const step = FLY_SPEED * boost * dt;
    const move = new THREE.Vector3()
      .addScaledVector(forward, axes.forward * step)
      .addScaledVector(right, axes.right * step)
      .add(new THREE.Vector3(0, axes.up * step, 0));
    this.camera.position.add(move);
    this.orbit.target.add(move);
  }

  /** Where the camera looks, on the ground (for "place at the view centre"). */
  centre(): Vec3 {
    return [round(this.orbit.target.x), 0, round(this.orbit.target.z)];
  }

  /** Dolly the camera toward the orbit target (View menu Zoom In). */
  zoomIn(): void {
    const dir = this.camera.position.clone().sub(this.orbit.target);
    const len = dir.length();
    if (len > 1) {
      dir.setLength(len * 0.8);
      this.camera.position.copy(this.orbit.target).add(dir);
    }
  }

  /** Dolly the camera away from the orbit target (View menu Zoom Out). */
  zoomOut(): void {
    const dir = this.camera.position.clone().sub(this.orbit.target);
    const len = dir.length();
    if (len < 1000) {
      dir.setLength(len * 1.25);
      this.camera.position.copy(this.orbit.target).add(dir);
    }
  }

  dispose(): void {
    this.alive = false;
    cancelAnimationFrame(this.frameId);
    this.cleanup.forEach((f) => f());
    this.observer.disconnect();
    this.gizmo.dispose();
    this.axes.dispose();
    this.orbit.dispose();
    this.renderer.dispose();
  }
}

const round = (n: number): number => Math.round(n * 1e4) / 1e4 + 0;
