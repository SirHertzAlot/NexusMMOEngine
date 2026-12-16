/**
 * The open scene, for the whole screen (slice EP3).
 *
 * The SDK UI is one screen: an outliner, a viewport and an inspector
 * that are three views of the same document, not three panels that each
 * fetch their own. So the document lives here — loaded through
 * `scenes-client` (the `/api/editor/scenes` routes the editor already
 * serves), edited with the pure operations in `@mmo-engine/scene`, and
 * saved back through the same route.
 *
 * It follows the anti-drift rule the rest of the editor is held to: one
 * hook per data source, taking an injectable client, mounted by every
 * presentation. The tests and the capture harness pass a client that
 * answers from a fixture, which is how a screen with no server behind it
 * still renders the real components.
 *
 * What it deliberately does not own: three.js, the gizmos, play mode.
 * Those read the same `editorSelection` and `openScene` stores this
 * writes, as they did before.
 */

import * as React from "react";
import {
  History,
  addComponent as addComponentTo,
  addNode,
  emptyScene,
  findNode,
  removeComponent as removeComponentFrom,
  removeNode,
  setComponentField as setField,
  setNodeProp,
  setTransform,
  validateScene,
  type SceneDoc,
  type SceneIssue,
  type SceneNode,
} from "@mmo-engine/scene";
import { getScene, listScenes, saveScene } from "../scenes-client.js";
import { openScene } from "../open-scene.js";
import { nodeSelection } from "../viewport-model.js";
import { editorSelection, type SelectionSource } from "./editor-selection.js";
import { draftProblems, nodeFromDraft, type NewObjectDraft } from "./new-object.js";

/** The scene routes, injectable so a test or a capture can answer them. */
export interface SceneClient {
  list: () => Promise<string[]>;
  get: (name: string) => Promise<SceneDoc>;
  save: (name: string, doc: SceneDoc) => Promise<void>;
}

export const liveSceneClient: SceneClient = {
  list: () => listScenes(),
  get: (name) => getScene(name),
  save: (name, doc) => saveScene(name, doc),
};

export interface SceneSession {
  /** Every scene in the project, as the route lists them. */
  readonly names: readonly string[];
  /** Which one is open, null before one is. */
  readonly open: string | null;
  readonly doc: SceneDoc;
  readonly selected: string | null;
  readonly node: SceneNode | undefined;
  readonly issues: readonly SceneIssue[];
  readonly dirty: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** The last thing that happened, in a person's words. Empty when nothing has. */
  readonly status: string;
  readonly saving: boolean;
  openScene: (name: string) => void;
  select: (id: string | null, source?: SelectionSource) => void;
  /** Make a game object from a draft. Returns its node id, or null when the draft is not writable. */
  create: (draft: NewObjectDraft, parentId?: string | null) => string | null;
  /** Rename, re-kind or re-prefab the selected node. */
  setProp: (id: string, prop: "name" | "kind" | "prefab", value: string | undefined) => void;
  /** The whole transform at once — what a gizmo drag writes. */
  setTransform: (id: string, t: { position?: readonly number[]; rotation?: readonly number[]; scale?: readonly number[] }) => void;
  setPosition: (id: string, axis: 0 | 1 | 2, value: number) => void;
  setRotation: (id: string, axis: 0 | 1 | 2, value: number) => void;
  setScale: (id: string, axis: 0 | 1 | 2, value: number) => void;
  /** Add a registry component at its defaults, or remove one. */
  addComponent: (id: string, name: string) => void;
  removeComponent: (id: string, name: string) => void;
  /** Change one field of one component. */
  setComponentField: (id: string, component: string, field: string, value: unknown) => void;
  remove: (id: string) => void;
  save: () => void;
  undo: () => void;
  redo: () => void;
}

const AXES = ["position", "rotation", "scale"] as const;
type Axis = (typeof AXES)[number];

const DEFAULTS: Record<Axis, [number, number, number]> = {
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
};

/**
 * The open document as React state.
 *
 * `History` is mutable and lives across renders, so every edit goes
 * through `apply` and then bumps a counter: the same pattern the scenes
 * panel used, kept because it is what makes undo a document operation
 * rather than a stack of React states.
 */
export function useSceneSession(client: SceneClient = liveSceneClient): SceneSession {
  const [hist] = React.useState(() => new History(emptyScene("untitled", "arena")));
  const [, bump] = React.useReducer((n: number) => n + 1, 0);
  const [names, setNames] = React.useState<readonly string[]>([]);
  const [open, setOpen] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [issues, setIssues] = React.useState<readonly SceneIssue[]>([]);
  const [status, setStatus] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  // The scene list, once. A project with no scenes yet answers with an
  // empty list rather than an error, and the outliner says so.
  React.useEffect(() => {
    let live = true;
    client
      .list()
      .then((list) => {
        if (!live) return;
        setNames(list);
        if (list.length > 0) setOpen((cur) => cur ?? list[0]!);
      })
      .catch((e: unknown) => {
        if (live) setStatus(`Could not list scenes: ${(e as Error).message}`);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Whatever is open, loaded through the same route the old panel used.
  React.useEffect(() => {
    if (open === null) return;
    let live = true;
    client
      .get(open)
      .then((doc) => {
        if (!live) return;
        hist.replace(doc);
        setIssues(validateScene(doc));
        setSelected(null);
        bump();
      })
      .catch((e: unknown) => {
        if (live) setStatus(`Could not open "${open}": ${(e as Error).message}`);
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Play mode runs the open document, saved or not (open-scene.ts).
  React.useEffect(() => {
    openScene.set(open === null ? null : { name: open, doc: hist.doc });
  });

  const node = selected === null ? undefined : findNode(hist.doc, selected);

  const edit = (label: string, fn: (doc: SceneDoc) => SceneDoc): boolean => {
    try {
      hist.apply(label, fn);
      setIssues(validateScene(hist.doc));
      setStatus(label);
    } catch (e) {
      setStatus((e as Error).message);
      bump();
      return false;
    }
    bump();
    return true;
  };

  /** Publish to the shared selection so every other surface follows. */
  const publish = (id: string | null, source: SelectionSource, doc: SceneDoc = hist.doc): void => {
    const picked = id === null ? undefined : findNode(doc, id);
    if (picked === undefined) editorSelection.clear(source);
    else editorSelection.select(nodeSelection(source, picked));
  };

  const select = (id: string | null, source: SelectionSource = "outliner"): void => {
    setSelected(id);
    publish(id, source);
  };

  const vector = (id: string, which: Axis, axis: 0 | 1 | 2, value: number): void => {
    const current = findNode(hist.doc, id);
    if (current === undefined) return;
    const from = current.transform?.[which] ?? DEFAULTS[which];
    const next: [number, number, number] = [from[0], from[1], from[2]];
    next[axis] = value;
    if (edit(`${which} ${id}`, (d) => setTransform(d, id, { ...current.transform, [which]: next }))) {
      publish(id, "outliner");
    }
  };

  return {
    names,
    open,
    doc: hist.doc,
    selected,
    node,
    issues,
    dirty: hist.dirty,
    canUndo: hist.canUndo,
    canRedo: hist.canRedo,
    status,
    saving,
    openScene: (name) => {
      setOpen(name);
      setStatus("");
    },
    select,
    create: (draft, parentId = null) => {
      if (draftProblems(draft).length > 0) return null;
      const made = nodeFromDraft(hist.doc, draft);
      if (!edit(`create ${made.name ?? made.id}`, (d) => addNode(d, parentId, made))) return null;
      setSelected(made.id);
      publish(made.id, "outliner", hist.doc);
      return made.id;
    },
    setProp: (id, prop, value) => {
      if (edit(`${prop} ${id}`, (d) => setNodeProp(d, id, prop, value))) publish(id, "outliner");
    },
    setTransform: (id, t) => {
      const next = {
        ...(t.position === undefined ? {} : { position: [t.position[0]!, t.position[1]!, t.position[2]!] as [number, number, number] }),
        ...(t.rotation === undefined ? {} : { rotation: [t.rotation[0]!, t.rotation[1]!, t.rotation[2]!] as [number, number, number] }),
        ...(t.scale === undefined ? {} : { scale: [t.scale[0]!, t.scale[1]!, t.scale[2]!] as [number, number, number] }),
      };
      if (edit(`transform ${id}`, (d) => setTransform(d, id, next))) publish(id, "viewport");
    },
    setPosition: (id, axis, value) => vector(id, "position", axis, value),
    setRotation: (id, axis, value) => vector(id, "rotation", axis, value),
    setScale: (id, axis, value) => vector(id, "scale", axis, value),
    addComponent: (id, name) => {
      if (edit(`add ${name}`, (d) => addComponentTo(d, id, name))) publish(id, "outliner");
    },
    removeComponent: (id, name) => {
      if (edit(`remove ${name}`, (d) => removeComponentFrom(d, id, name))) publish(id, "outliner");
    },
    setComponentField: (id, component, field, value) => {
      if (edit(`${component}.${field}`, (d) => setField(d, id, component, field, value))) publish(id, "outliner");
    },
    remove: (id) => {
      if (!edit(`delete ${id}`, (d) => removeNode(d, id))) return;
      if (selected === id) {
        setSelected(null);
        publish(null, "outliner");
      }
    },
    save: () => {
      if (open === null) {
        setStatus("Open a scene before saving.");
        return;
      }
      setSaving(true);
      client
        .save(open, hist.doc)
        .then(() => {
          hist.markSaved();
          setStatus(`Saved ${open}`);
        })
        .catch((e: unknown) => setStatus(`Save refused: ${(e as Error).message}`))
        .finally(() => {
          setSaving(false);
          bump();
        });
    },
    undo: () => {
      const label = hist.undo();
      setStatus(label === undefined ? "Nothing to undo" : `Undid ${label}`);
      setIssues(validateScene(hist.doc));
      publish(selected, "outliner");
      bump();
    },
    redo: () => {
      const label = hist.redo();
      setStatus(label === undefined ? "Nothing to redo" : `Redid ${label}`);
      setIssues(validateScene(hist.doc));
      publish(selected, "outliner");
      bump();
    },
  };
}
