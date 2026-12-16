/**
 * What the new UI can summon, and nothing else (slices EP1, EP3).
 *
 * EP1's catalogue was a map of where the forty-eight contributed panels
 * went, and this test read the modules' own source to prove none was
 * dropped. The owner replaced that reading on 2026-12-16: the new UI is
 * the editor and the old panels are not in it. So the thing worth
 * failing on changed with it.
 *
 * What matters now is that the contextual widgets are derived from the
 * selected object rather than listed by hand. A fixed list of module
 * chips would stop offering a component the moment a module registered a
 * new one, and the screen would look exactly as correct as before —
 * which is the failure EP1 learned to test for, in its new form.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { COMPONENTS, type SceneNode } from "@mmo-engine/scene";
import {
  FORGE_WORKSPACES,
  WIDGETS,
  componentOfWidget,
  componentWidgetId,
  widgetById,
  widgetTitle,
  widgetsFor,
  widgetsForNode,
} from "../src/ui/widget-catalogue.js";

const node = (components: Record<string, Record<string, unknown>> = {}): SceneNode => ({
  id: "brazier",
  name: "Arena_Brazier",
  kind: "group",
  components,
});

describe("the five workspaces", () => {
  it("are the reference's five, in its order", () => {
    assert.deepEqual(
      FORGE_WORKSPACES.map((w) => w.id),
      ["design", "runtime", "code", "git", "uikit"],
    );
  });

  it("each carry a label and an icon", () => {
    for (const w of FORGE_WORKSPACES) {
      assert.notEqual(w.label, "", `${w.id} has no label`);
      assert.notEqual(w.icon, "", `${w.id} has no icon`);
    }
  });
});

describe("the widget catalogue", () => {
  it("offers create and runtime with nothing selected, and nothing else", () => {
    assert.deepEqual(
      widgetsFor(undefined).map((w) => w.id),
      ["create", "runtime"],
    );
  });

  it("gives every widget a title and an icon", () => {
    for (const w of WIDGETS) {
      assert.notEqual(w.title, "", `${w.id} has no title`);
      assert.notEqual(w.icon, "", `${w.id} has no icon`);
      assert.ok(w.group !== "", `${w.id} has no group`);
    }
  });

  it("has unique ids", () => {
    const ids = WIDGETS.map((w) => w.id);
    assert.equal(new Set(ids).size, ids.length);
  });

  it("finds a widget by id, and says so when there is none", () => {
    assert.equal(widgetById("create")?.title, "New game object");
    assert.equal(widgetById("nothing-like-this"), null);
  });
});

describe("what a selected object summons", () => {
  it("is nothing at all with no selection", () => {
    assert.deepEqual(widgetsForNode(undefined), []);
  });

  it("is the fixed selection widgets plus one per component it carries", () => {
    const ids = widgetsForNode(node({ Light: { color: "#fff" }, Collider: { shape: "box" } })).map((w) => w.id);
    assert.deepEqual(ids, ["transform", "script", "component:Light", "component:Collider"]);
  });

  it("names a component widget with the registry's own label", () => {
    const [light] = widgetsForNode(node({ Light: {} })).filter((w) => w.id === "component:Light");
    assert.equal(light?.title, COMPONENTS.Light?.label);
    assert.equal(widgetTitle("component:Light"), COMPONENTS.Light?.label);
  });

  it("still offers a component the registry does not know, under its own name", () => {
    // The document can carry it, so the editor has to be able to show
    // it: hiding it would hide what is in the file.
    const ids = widgetsForNode(node({ FromSomeModule: {} })).map((w) => w.id);
    assert.ok(ids.includes("component:FromSomeModule"));
    assert.equal(widgetTitle("component:FromSomeModule"), "FromSomeModule");
  });

  it("round-trips a component through its widget id", () => {
    assert.equal(componentOfWidget(componentWidgetId("Spawner")), "Spawner");
    assert.equal(componentOfWidget("transform"), null);
  });

  it("adds the selection's widgets to the project ones, never replacing them", () => {
    const ids = widgetsFor(node({ Vendor: {} })).map((w) => w.id);
    assert.deepEqual(ids, ["create", "runtime", "transform", "script", "component:Vendor"]);
  });
});
