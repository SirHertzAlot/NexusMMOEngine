/**
 * Editing a prefab on its own, away from the scenes that place it
 * (roadmap EU6, the viewport's Scene / Game / Prefab segment).
 *
 * A prefab file and a scene node are almost the same document — a kind,
 * a component bundle and children — which is why the whole scene
 * editor's machinery already applies to one: the outliner, the details
 * form, the gizmos, multi-select, align, undo. What was missing was the
 * pair of conversions that let a prefab be handed to that machinery and
 * taken back afterwards, so editing one meant editing the JSON.
 *
 *   `prefabAsScene`    the prefab as a one-root scene (the "stage")
 *   `prefabFromStage`  the stage back as a prefab document
 *   `stageProblems`    why this stage cannot be saved back
 *
 * The round trip is the property worth testing, and
 * `prefab-stage.test.ts` tests exactly that: a prefab opened and saved
 * with nothing touched comes back deep-equal, so a prefab cannot lose
 * anything by being looked at.
 *
 * Two things a scene node can carry and a prefab cannot are refusals
 * rather than silent drops, because both are a position the author put
 * something in and would not see undone:
 *
 *   - the root's own transform — a prefab has no transform of its own;
 *     where it sits is the placing node's business, so moving the stage
 *     root is moving nothing and is refused with that said;
 *   - a second root — a prefab has one root, so a node added beside it
 *     is refused with the drag that fixes it named.
 *
 * Pure, and the host's own `validatePrefab` still has the last word on
 * the document that comes out.
 */

import { PREFAB_VERSION, validatePrefab, type PrefabDoc } from "./prefab.js";
import { SCENE_VERSION, type SceneDoc, type SceneIssue, type SceneKind, type SceneNode } from "./index.js";

/** The id the stage gives the prefab's root. Stable: scene ops cannot rename an id. */
export const STAGE_ROOT = "prefab";

/**
 * The stage's scene kind. A stage is not a world — no terrain, no
 * streaming, nothing beyond the prefab itself — and `instance` is the
 * kind the engine already uses for a space that stands on its own. (It
 * has to be one of SCENE_KINDS at all because the stage goes through
 * `validateScene`, which is the point: the stage is a real scene
 * document, not a parallel shape with its own rules.)
 */
export const STAGE_KIND: SceneKind = "instance";

/** A prefab with nothing in it yet, for "new prefab" in the stage. */
export function emptyPrefab(name: string): PrefabDoc {
  return { version: PREFAB_VERSION, name, kind: "group" };
}

/**
 * The prefab as a scene with one root node: what the Scenes workspace
 * edits in prefab mode. The root carries the prefab's kind, components
 * and children exactly as written, so every other panel sees an
 * ordinary node.
 */
export function prefabAsScene(prefab: PrefabDoc): SceneDoc {
  const root: SceneNode = {
    id: STAGE_ROOT,
    name: prefab.name,
    ...(prefab.kind !== undefined ? { kind: prefab.kind } : {}),
    ...(prefab.components !== undefined ? { components: prefab.components } : {}),
    ...(prefab.children !== undefined ? { children: prefab.children } : {}),
  };
  return { version: SCENE_VERSION, name: prefab.name, kind: STAGE_KIND, nodes: [root] };
}

/**
 * The stage back as a prefab called `name`. Call `stageProblems` first:
 * this one takes the first root and ignores what the refusals describe,
 * because a save that is going to happen has already been checked.
 */
export function prefabFromStage(doc: SceneDoc, name: string): PrefabDoc {
  const root = doc.nodes[0] as SceneNode | undefined;
  return {
    version: PREFAB_VERSION,
    name,
    ...(root?.kind !== undefined ? { kind: root.kind } : {}),
    ...(root?.components !== undefined ? { components: root.components } : {}),
    ...(root?.children !== undefined ? { children: root.children } : {}),
  };
}

/** Does `ref` name the prefab called `name`? The lookup rule in prefab.ts: whole, else last segment. */
const refersTo = (ref: string, name: string): boolean => ref === name || ref.split("/").pop() === name;

/** Every node in `list`, depth first, with the path a scene issue would carry. */
function walk(list: readonly SceneNode[], path: string): Array<{ node: SceneNode; path: string }> {
  return list.flatMap((n, i) => {
    const p = `${path}[${i}]`;
    return [{ node: n, path: p }, ...walk(n.children ?? [], `${p}.children`)];
  });
}

/**
 * Why this stage cannot be saved as the prefab called `name` — empty
 * when it can. The editor asks before it offers Save, so a refusal is
 * something to read and fix rather than a failed write.
 */
export function stageProblems(doc: SceneDoc, name: string): SceneIssue[] {
  const out: SceneIssue[] = [];
  const root = doc.nodes[0] as SceneNode | undefined;
  if (!root) return [{ path: "nodes", message: "the stage is empty: a prefab needs its root node" }];
  if (doc.nodes.length > 1) {
    const extra = doc.nodes.slice(1).map((n) => `"${n.id}"`).join(", ");
    out.push({
      path: "nodes[1]",
      message: `a prefab has one root, and the stage has ${doc.nodes.length}: drag ${extra} inside "${root.id}" to make ${doc.nodes.length > 2 ? "them" : "it"} part of the prefab`,
    });
  }
  if (root.transform !== undefined) {
    out.push({
      path: "nodes[0].transform",
      message: "a prefab has no transform of its own — where it sits is the placing node's — so move its children instead and put the root back at the origin",
    });
  }
  if (root.prefab !== undefined) {
    out.push({
      path: "nodes[0].prefab",
      message: `the root cannot place another prefab ("${root.prefab}"): a prefab is its own bundle, so put that one among the children`,
    });
  }
  // A child placing this very prefab is a cycle expandPrefabs would only
  // report at spawn time, by which point the file is written.
  for (const { node, path } of walk(root.children ?? [], "nodes[0].children")) {
    if (node.prefab !== undefined && refersTo(node.prefab, name)) {
      out.push({ path: `${path}.prefab`, message: `"${node.id}" places "${name}", the prefab being edited: a prefab cannot place itself` });
    }
  }
  // The document the save would write, checked by the same validator the host runs.
  for (const issue of validatePrefab(prefabFromStage(doc, name))) {
    out.push({ path: issue.path === "" ? "nodes[0]" : `nodes[0].${issue.path}`, message: issue.message });
  }
  return out;
}
