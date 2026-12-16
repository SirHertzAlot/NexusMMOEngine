/**
 * What "New game object" makes (slice EP3).
 *
 * The owner's ask, 2026-12-16: "a create button that lets you just make
 * a game object and define it's core properties via entities to further
 * incorporate it into the game engine as a whole."
 *
 * A game object in this engine is a scene node: a name, a node kind, a
 * transform, and a bag of components from `COMPONENTS` — the registry
 * the modules themselves extend. So "its core properties via entities"
 * needs nothing invented here. The draft names components the registry
 * already knows, each one arrives at the defaults the registry states,
 * and the node is written into the open scene document through the save
 * route the editor already has (`/api/editor/scenes/<name>`). The engine
 * spawns it from that document like any other node.
 *
 * Pure on purpose — no React, no fetch. The shell turns a draft into a
 * node, applies it with the document's own `addNode`, and saves. The
 * test exercises the rules here against the real registry rather than a
 * copy of it, which is why none of these names are repeated in this
 * file.
 */

import { COMPONENTS, NODE_KINDS, findNode, type SceneDoc, type SceneNode } from "@mmo-engine/scene";

/** What the Create widget collects before anything is written. */
export interface NewObjectDraft {
  /** What a person will call it in the outliner. */
  readonly name: string;
  /** A node kind from NODE_KINDS. */
  readonly kind: string;
  /** A prefab to instance, for `kind: "prefab"`. Empty otherwise. */
  readonly prefab: string;
  /** Component names from the registry, each added at its defaults. */
  readonly components: readonly string[];
  /** Where it lands, in world units. */
  readonly position: readonly [number, number, number];
}

export const EMPTY_DRAFT: NewObjectDraft = {
  name: "",
  kind: "group",
  prefab: "",
  components: [],
  position: [0, 0, 0],
};

/** Every component a game object can be given, with the registry's own label. */
export function componentChoices(): Array<{ name: string; label: string; fields: number }> {
  return Object.entries(COMPONENTS)
    .map(([name, def]) => ({ name, label: def.label, fields: Object.keys(def.fields).length }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** The node kinds a game object can be, in the registry's order. */
export function kindChoices(): readonly string[] {
  return NODE_KINDS;
}

/**
 * A slug of the name, which is what the node's id is built from.
 *
 * Ids are what every other document references, so they stay ascii and
 * stable while the name is free text a person can rewrite.
 */
export function slugify(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug;
}

/**
 * An id for this draft that the document does not already carry.
 *
 * A person naming two objects "Torch" is not an error worth refusing —
 * the second becomes `torch-2`, the way duplicating a node does.
 */
export function freeNodeId(doc: SceneDoc, name: string): string {
  const base = slugify(name) || "object";
  if (!findNode(doc, base)) return base;
  for (let n = 2; n < 10_000; n += 1) {
    const candidate = `${base}-${n}`;
    if (!findNode(doc, candidate)) return candidate;
  }
  // Only reachable with ten thousand same-named nodes; still never a collision.
  return `${base}-${Date.now().toString(36)}`;
}

/**
 * What is wrong with this draft, in the words the form shows.
 *
 * Empty while the draft is writable, so the Create button's enabled
 * state is this list being empty and not a second rule somewhere else.
 */
export function draftProblems(draft: NewObjectDraft): string[] {
  const problems: string[] = [];
  if (draft.name.trim() === "") problems.push("Give the object a name.");
  else if (slugify(draft.name) === "") problems.push("The name needs a letter or a number in it.");
  if (!NODE_KINDS.includes(draft.kind)) problems.push(`"${draft.kind}" is not a node kind.`);
  if (draft.kind === "prefab" && draft.prefab.trim() === "") problems.push("A prefab node needs a prefab to instance.");
  if (draft.kind !== "prefab" && draft.prefab.trim() !== "") problems.push("Only a prefab node instances a prefab.");
  for (const name of draft.components) {
    if (!Object.hasOwn(COMPONENTS, name)) problems.push(`No component is registered as "${name}".`);
  }
  for (const axis of draft.position) {
    if (!Number.isFinite(axis)) problems.push("Position needs three numbers.");
  }
  return problems;
}

/**
 * The node this draft writes.
 *
 * Every component arrives at the registry's defaults — the same values
 * the engine would read if the node had been written by hand — so the
 * object is complete the moment it exists, rather than a shell that
 * fails validation until somebody fills it in.
 */
export function nodeFromDraft(doc: SceneDoc, draft: NewObjectDraft): SceneNode {
  const components: Record<string, Record<string, unknown>> = {};
  for (const name of draft.components) {
    const def = COMPONENTS[name];
    if (def !== undefined) components[name] = def.defaults();
  }
  const node: SceneNode = {
    id: freeNodeId(doc, draft.name),
    name: draft.name.trim(),
    kind: draft.kind,
    transform: { position: [draft.position[0], draft.position[1], draft.position[2]] },
  };
  if (draft.kind === "prefab" && draft.prefab.trim() !== "") {
    return { ...node, prefab: draft.prefab.trim(), ...(Object.keys(components).length > 0 ? { components } : {}) };
  }
  return Object.keys(components).length > 0 ? { ...node, components } : node;
}

/** One line naming what was made, for the console and the toast. */
export function createdLine(node: SceneNode): string {
  const components = Object.keys(node.components ?? {});
  const parts = [`${node.name ?? node.id} created`, `kind ${node.kind ?? "group"}`];
  parts.push(components.length === 0 ? "no components" : components.join(" · "));
  return parts.join(" — ");
}
