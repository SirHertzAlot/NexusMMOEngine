/**
 * What the editor can summon over the viewport (slices EP1, EP3).
 *
 * EP1 read the reference UI as a new home for the forty-eight panels the
 * modules contributed. The owner corrected that on 2026-12-16: "you ARE
 * adding the new UI as the replacement for the old UI but in terms of
 * integrating old UI elements into the new UI, we aren't doing that."
 * So this is no longer a map of where old panels went. It is the list of
 * the new UI's own contextual widgets, and nothing else reaches the
 * screen.
 *
 * Every widget here is summoned by what is selected, not chosen from a
 * navigation, which is the whole point of the shape:
 *
 * - `project`   always available (the create form, attaching a runtime).
 * - `selection` needs a game object; the dock over the viewport offers
 *               these the moment one is picked.
 *
 * The component widgets are not listed: there is one per component the
 * selected object carries, derived from the object itself by
 * `widgetsForNode`. A fixed list would have to be edited every time a
 * module registers a component, and the editor would quietly stop
 * offering the new one — the failure EP1's catalogue test was written
 * against, in a form a test cannot see.
 *
 * Pure: no React, no DOM, no document. The shell renders it; the test
 * reads it.
 */

import { COMPONENTS, type SceneNode } from "@mmo-engine/scene";

/** The five workspaces of the reference UI. */
export type ForgeWorkspace = "design" | "runtime" | "code" | "git" | "uikit";

export const FORGE_WORKSPACES: ReadonlyArray<{ id: ForgeWorkspace; label: string; icon: string }> = [
  { id: "design", label: "Design", icon: "near_me" },
  { id: "runtime", label: "Runtime", icon: "sports_esports" },
  { id: "code", label: "Code", icon: "code" },
  { id: "git", label: "Git", icon: "fork_right" },
  { id: "uikit", label: "UI Kit", icon: "layers" },
];

/** What has to be true for a widget to be offered. */
export type WidgetScope = "project" | "selection";

export interface WidgetSpec {
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  readonly scope: WidgetScope;
  /** The dock groups these under, as the reference's own strip does. */
  readonly group: string;
}

/** The widget id a component's editor is summoned by. */
export const componentWidgetId = (component: string): string => `component:${component}`;

/** The component a `component:` widget id names, or null for any other id. */
export function componentOfWidget(id: string): string | null {
  return id.startsWith("component:") ? id.slice("component:".length) : null;
}

/**
 * The widgets that do not depend on what a selected object carries.
 *
 * `create` is first because it is the one the owner asked for by name:
 * "a create button that lets you just make a game object".
 */
export const WIDGETS: readonly WidgetSpec[] = [
  { id: "create", title: "New game object", icon: "add_box", scope: "project", group: "Scene" },
  { id: "runtime", title: "Attach runtime", icon: "sensors", scope: "project", group: "Scene" },
  { id: "transform", title: "Transform", icon: "open_with", scope: "selection", group: "Modules" },
  { id: "script", title: "Script", icon: "code", scope: "selection", group: "Modules" },
];

export function widgetById(id: string): WidgetSpec | null {
  return WIDGETS.find((w) => w.id === id) ?? null;
}

/**
 * Everything summonable for one selected object: the fixed
 * selection-scoped widgets, then one for each component it carries.
 *
 * A component the registry does not know still gets a widget — the
 * document can carry it, so the editor has to be able to show it rather
 * than hide what is in the file.
 */
export function widgetsForNode(node: SceneNode | undefined): WidgetSpec[] {
  if (node === undefined) return [];
  const fixed = WIDGETS.filter((w) => w.scope === "selection");
  const components = Object.keys(node.components ?? {}).map<WidgetSpec>((name) => ({
    id: componentWidgetId(name),
    title: COMPONENTS[name]?.label ?? name,
    icon: "tune",
    scope: "selection",
    group: "Components",
  }));
  return [...fixed, ...components];
}

/** Everything summonable right now, selection included. */
export function widgetsFor(node: SceneNode | undefined): WidgetSpec[] {
  return [...WIDGETS.filter((w) => w.scope === "project"), ...widgetsForNode(node)];
}

/** The widget a title belongs to, for the command palette's own list. */
export function widgetTitle(id: string): string {
  const component = componentOfWidget(id);
  if (component !== null) return COMPONENTS[component]?.label ?? component;
  return widgetById(id)?.title ?? id;
}
