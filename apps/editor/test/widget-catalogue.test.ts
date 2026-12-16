/**
 * Every function the editor has still has somewhere to be (slice EP1).
 *
 * The port replaces seventeen workspaces with five and a widget layer.
 * The failure mode that matters is not an ugly screen — it is a panel
 * that no longer has a route to it. Forty-eight panels come from the
 * modules; if one of them is dropped on the floor during the port, the
 * editor still builds, still boots, still looks right, and a person
 * looking for the crafting rules simply cannot find them.
 *
 * So this reads the modules' own editor entries off disk and checks the
 * catalogue against them in both directions: a contributed panel with
 * no home, and a home for a panel nothing contributes. The second half
 * is what keeps the catalogue from rotting as modules are renamed.
 *
 * It reads source text because `modules/x/editor/index.tsx` is loaded
 * through `import.meta.glob`, which only Vite resolves. Source text
 * proves what is declared, not what renders, so the shell's own
 * capture (`ui/forge/capture-widgets.mjs`) is what proves a widget
 * actually opens.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  FORGE_WORKSPACES, PANEL_HOMES, catalogueProblems, homeFor, isCatalogued, stageOf, widgetsFor,
  stagesOf,
} from "../src/ui/widget-catalogue.js";

// Compiled from apps/editor/dist/test.
const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));

/** The panel ids the modules contribute, read from their editor entries. */
function contributedPanels(): string[] {
  const ids: string[] = [];
  for (const module of readdirSync(`${repoRoot}modules`)) {
    for (const name of ["index.tsx", "index.ts"]) {
      let source: string;
      try {
        source = readFileSync(`${repoRoot}modules/${module}/editor/${name}`, "utf8");
      } catch {
        continue;
      }
      // `panels` is a literal array of objects whose first key is `id`.
      for (const m of source.matchAll(/^\s{4}id:\s*"([^"]+)"/gm)) ids.push(m[1]!);
    }
  }
  return ids;
}

describe("the widget catalogue (EP1)", () => {
  it("finds the modules' panels at all", () => {
    // Guards the regex itself: a catalogue checked against an empty list
    // passes while saying nothing.
    const ids = contributedPanels();
    assert.ok(ids.length >= 40, `only ${ids.length} module panels were found; the reader is broken`);
    assert.ok(ids.includes("grids"), "the gameplay data grids were not found");
  });

  it("gives every contributed panel a home, and every home a panel", () => {
    assert.deepEqual(catalogueProblems(contributedPanels()), []);
  });

  it("names each panel once", () => {
    const ids = contributedPanels();
    assert.equal(new Set(ids).size, ids.length, "two modules contribute the same panel id");
  });

  it("gives each of the five workspaces a stage", () => {
    for (const w of FORGE_WORKSPACES) {
      assert.ok(stageOf(w.id) !== null, `${w.label} has no stage panel, so it would open empty`);
    }
  });

  it("orders a workspace's stages, and never ties two for first", () => {
    for (const w of FORGE_WORKSPACES) {
      const orders = Object.values(PANEL_HOMES)
        .filter((h) => h.where === "stage" && h.workspace === w.id)
        .map((h) => (h as { order: number }).order);
      assert.equal(new Set(orders).size, orders.length, `${w.label} has two stages at the same position`);
    }
  });

  it("names each stage in the switch, since two panels share a title", () => {
    const labels = Object.values(PANEL_HOMES)
      .filter((h) => h.where === "stage")
      .map((h) => (h as { label: string }).label);
    assert.equal(new Set(labels).size, labels.length, "two stages are labelled the same");
    for (const l of labels) assert.ok(l.length > 0, "a stage has no label");
  });

  it("reads the Design viewport switch in the reference's order", () => {
    // The three viewports are three ways of looking at one world, so
    // they are stages behind a switch, never widgets in a modal.
    assert.deepEqual(stagesOf("design"), ["authoring.design", "ecs", "terrain"]);
    for (const id of ["ecs", "terrain"]) assert.equal(homeFor(id).where, "stage");
  });

  it("puts the data grid and the customization panes on the widget layer", () => {
    // The person's ask, as a test: these were full-screen workspaces
    // with their own navigation and are widgets now.
    for (const id of ["grids", "grid", "tables", "rules", "crafting", "materials", "scale", "animation", "audio.panel", "vfx.editor"]) {
      assert.equal(homeFor(id).where, "widget", `${id} is still not a widget`);
    }
  });

  it("scopes the customization panes to what is selected", () => {
    for (const id of ["materials", "scale", "animation", "audio.panel", "vfx.editor"]) {
      const home = homeFor(id);
      assert.equal(home.where, "widget");
      if (home.where !== "widget") return;
      assert.equal(home.scope, "selection", `${id} does not follow the selection`);
    }
  });

  it("offers a widget only where its scope is live", () => {
    const panels = [
      { id: "materials", title: "Materials", icon: "palette" },
      { id: "grids", title: "Data grids", icon: "grid_on" },
      { id: "modules", title: "Modules", icon: "extension" },
    ];
    const nothingSelected = widgetsFor(panels, { workspace: "design", scopes: new Set(["project"] as const) });
    assert.deepEqual(nothingSelected.map((w) => w.id), ["modules"]);

    const selected = widgetsFor(panels, { workspace: "design", scopes: new Set(["project", "selection"] as const) });
    assert.deepEqual(selected.map((w) => w.id), ["materials", "modules"]);
  });

  it("offers a workspace's own widgets and no other's", () => {
    const panels = [
      { id: "telemetry", title: "Telemetry", icon: "monitoring" },
      { id: "modules", title: "Modules", icon: "extension" },
    ];
    const scopes = new Set(["project", "world"] as const);
    assert.deepEqual(widgetsFor(panels, { workspace: "runtime", scopes }).map((w) => w.id), ["telemetry"]);
    assert.deepEqual(widgetsFor(panels, { workspace: "design", scopes }).map((w) => w.id), ["modules"]);
  });

  it("names an uncatalogued panel rather than hiding it", () => {
    assert.equal(isCatalogued("no-such-panel"), false);
    const home = homeFor("no-such-panel");
    assert.equal(home.where, "widget");
    if (home.where !== "widget") return;
    assert.equal(home.group, "Unsorted");
  });
});
