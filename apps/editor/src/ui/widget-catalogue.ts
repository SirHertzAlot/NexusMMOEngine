/**
 * Where every editor function lives in the ported shell (slice EP1).
 *
 * The reference UI is not another skin over the same seventeen
 * workspaces: it has five, one viewport that is always on screen, and
 * everything else arrives as a widget summoned by what you have
 * selected. So the port has to answer one question for each of the
 * forty-eight panels the modules contribute — where does this land —
 * and that answer is data, here, not a decision scattered through the
 * shell.
 *
 * Four homes, and the difference between them is what the person
 * looking at the screen is doing:
 *
 * - `stage`     the workspace's main surface. One per workspace; it is
 *               what you see when nothing is summoned.
 * - `inspector` the right dock, which follows the selection.
 * - `dock`      a tab of the bottom dock, for things that stream.
 * - `widget`    summoned over the viewport, scoped to a context, and
 *               dismissed. This is where the data grids and the
 *               customization panes went.
 *
 * `catalogueProblems` fails in both directions: a contributed panel with
 * no home here, and a home here for a panel nothing contributes. A
 * catalogue that only caught the first would quietly rot as modules are
 * renamed.
 *
 * Pure: no React, no DOM, no registry. The shell reads it; the test
 * reads it against the modules' own source.
 */

/** The five workspaces of the reference UI. */
export type ForgeWorkspace = "design" | "runtime" | "code" | "git" | "uikit";

export const FORGE_WORKSPACES: ReadonlyArray<{ id: ForgeWorkspace; label: string; icon: string }> = [
  { id: "design", label: "Design", icon: "near_me" },
  { id: "runtime", label: "Runtime", icon: "sports_esports" },
  { id: "code", label: "Code", icon: "code" },
  { id: "git", label: "Git", icon: "fork_right" },
  { id: "uikit", label: "UI Kit", icon: "layers" },
];

/**
 * What summons a widget. A widget is offered when its scope matches the
 * context the editor is in, which is why the strip over the viewport
 * changes as you select things rather than listing everything at once.
 */
export type WidgetScope =
  /** Something is selected in the scene. */
  | "selection"
  /** An asset is selected in the library. */
  | "asset"
  /** A content table or database table is in play. */
  | "table"
  /** A world or server is attached. */
  | "world"
  /** Always available for the open project. */
  | "project";

export type PanelHome =
  | {
      readonly where: "stage";
      readonly workspace: ForgeWorkspace;
      /**
       * Where it sits in the workspace's viewport switch. A workspace
       * with one stage shows no switch; `0` is what opens.
       */
      readonly order: number;
      /**
       * What the switch calls it. Two modules both contribute a panel
       * titled "Viewport" — true of each on its own, useless beside the
       * other — so the switch names them, not the panels.
       */
      readonly label: string;
    }
  | { readonly where: "inspector" }
  | { readonly where: "dock"; readonly tab: string }
  | {
      readonly where: "widget";
      readonly workspace: ForgeWorkspace;
      readonly scope: WidgetScope;
      /** The strip group it appears under. */
      readonly group: string;
    };

const stage = (workspace: ForgeWorkspace, label: string, order = 0): PanelHome =>
  ({ where: "stage", workspace, order, label });
const dock = (tab: string): PanelHome => ({ where: "dock", tab });
const widget = (workspace: ForgeWorkspace, scope: WidgetScope, group: string): PanelHome =>
  ({ where: "widget", workspace, scope, group });

/**
 * Every panel the modules contribute, by its contributed id.
 *
 * Ids are the modules' own and are unique across them; a module that
 * renames one fails the catalogue test rather than losing its panel.
 */
export const PANEL_HOMES: Readonly<Record<string, PanelHome>> = {
  // ---- stages: the surface a workspace opens on, always on screen ----
  //
  // Design has three, which is the reference's own viewport switch
  // (SCENE · GAME · PREFAB) read onto what we have: the authoring view,
  // the ECS viewport and the terrain viewport are three ways of looking
  // at the same world, not three places to be. Putting them in a modal
  // would have been the catalogue's first obvious mistake.
  "authoring.design": stage("design", "Authoring", 0),
  ecs: stage("design", "Scene", 1),
  terrain: stage("design", "World", 2),
  play: stage("runtime", "Play"),
  "ecs-systems": stage("code", "Systems"),
  changes: stage("git", "Changes"),
  "hud.editor": stage("uikit", "HUD layout"),

  // ---- the right dock, which follows the selection ----
  "ecs-forge": { where: "inspector" },

  // ---- the bottom dock, for what streams ----
  "ecs-console": dock("console"),
  "ecs-integrations": dock("integrations"),

  // ---- widgets: summoned over the viewport, scoped, dismissed ----
  // The scene's documents, beside the viewport rather than replacing it.
  "scenes.document": widget("design", "project", "Scene"),
  "flow.graph": widget("design", "project", "Scene"),

  // Data. These were full workspaces with their own navigation; they are
  // widgets now, which is the point of the slice.
  grids: widget("design", "table", "Data"),
  tables: widget("design", "table", "Data"),
  rules: widget("design", "table", "Data"),
  crafting: widget("design", "table", "Data"),
  content: widget("design", "project", "Data"),
  grid: widget("design", "table", "Data"),
  query: widget("design", "table", "Data"),
  audit: widget("design", "project", "Data"),

  // Characters.
  "characters.records": widget("design", "table", "Characters"),
  "characters.creation": widget("design", "project", "Characters"),

  // Art and audio: the customization panes. Each one edits the thing
  // that is selected, so each one is scoped to the selection.
  animation: widget("design", "selection", "Art"),
  materials: widget("design", "selection", "Art"),
  scale: widget("design", "selection", "Art"),
  "audio.panel": widget("design", "selection", "Art"),
  "vfx.editor": widget("design", "selection", "Art"),
  assets: widget("design", "asset", "Art"),
  "vfx.budgets": widget("design", "project", "Art"),
  "ecs-blender": widget("design", "project", "Art"),

  // Story.
  "story.editor": widget("design", "project", "Story"),
  quests: widget("design", "table", "Story"),
  strings: widget("design", "table", "Story"),

  // Procedural content.
  dungeons: widget("design", "project", "PCG"),
  bake: widget("design", "project", "PCG"),
  graphs: widget("design", "project", "PCG"),
  runs: widget("design", "project", "PCG"),
  towns: widget("design", "project", "PCG"),

  // A running world: offered in Runtime, where there is one to look at.
  overview: widget("runtime", "world", "Live"),
  console: widget("runtime", "world", "Live"),
  telemetry: widget("runtime", "world", "Live"),
  routes: widget("runtime", "world", "Live"),
  connections: widget("runtime", "world", "Live"),

  // Shipping it.
  pipeline: widget("runtime", "project", "Release"),
  playtests: widget("runtime", "project", "Release"),
  valgrind: widget("runtime", "project", "Release"),

  // The project itself.
  modules: widget("design", "project", "Project"),
  game: widget("design", "project", "Project"),
};

/**
 * The home of a contributed panel.
 *
 * A panel with no entry is not dropped: it comes back as a project-scoped
 * widget under `Unsorted`, which is a name a person will see and report.
 * A silent default here would be a panel nobody could reach and nobody
 * would miss.
 */
export function homeFor(panelId: string): PanelHome {
  return PANEL_HOMES[panelId] ?? widget("design", "project", "Unsorted");
}

/** True when this panel has a home of its own rather than the fallback. */
export function isCatalogued(panelId: string): boolean {
  return Object.hasOwn(PANEL_HOMES, panelId);
}

/** Widgets offered for a context, in catalogue order, grouped. */
export function widgetsFor(
  panels: ReadonlyArray<{ id: string; title: string; icon: string }>,
  context: { workspace: ForgeWorkspace; scopes: ReadonlySet<WidgetScope> },
): Array<{ id: string; title: string; icon: string; group: string; scope: WidgetScope }> {
  const out: Array<{ id: string; title: string; icon: string; group: string; scope: WidgetScope }> = [];
  for (const panel of panels) {
    const home = homeFor(panel.id);
    if (home.where !== "widget") continue;
    if (home.workspace !== context.workspace) continue;
    if (!context.scopes.has(home.scope)) continue;
    out.push({ id: panel.id, title: panel.title, icon: panel.icon, group: home.group, scope: home.scope });
  }
  return out;
}

/** A workspace's stages, in switch order. Empty when no module contributes one. */
export function stagesOf(workspace: ForgeWorkspace): string[] {
  return Object.entries(PANEL_HOMES)
    .filter(([, home]) => home.where === "stage" && home.workspace === workspace)
    .sort((a, b) => (a[1] as { order: number }).order - (b[1] as { order: number }).order)
    .map(([id]) => id);
}

/** The stage a workspace opens on. */
export function stageOf(workspace: ForgeWorkspace): string | null {
  return stagesOf(workspace)[0] ?? null;
}

/**
 * Both directions: a contributed panel with no home, and a home with no
 * panel behind it.
 */
export function catalogueProblems(contributed: ReadonlyArray<string>): string[] {
  const problems: string[] = [];
  const have = new Set(contributed);
  for (const id of contributed) {
    if (!isCatalogued(id)) problems.push(`the module panel "${id}" has no home in the catalogue`);
  }
  for (const id of Object.keys(PANEL_HOMES)) {
    if (!have.has(id)) problems.push(`the catalogue gives "${id}" a home, but no module contributes it`);
  }
  return problems;
}
