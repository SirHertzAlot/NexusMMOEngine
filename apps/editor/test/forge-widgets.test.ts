/**
 * The widget layer says what it is scoped to (slice EP1).
 *
 * A widget that does not say what it edits is worse than the
 * full-screen pane it replaced, because a pane at least had a
 * workspace around it to say where you were. These cases pin the three
 * things the frame has to carry — the panel itself, the scope it is
 * bound to, and a way out — and the strip's one rule, that it offers
 * what the live scopes cover and nothing else.
 *
 * The real shell is driven by `ui/forge/capture-widgets.mjs`; this is
 * the half that can be stated without a browser.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { WidgetLayer, WidgetStrip, type WidgetPanel } from "../src/ui/forge-widgets.js";
import { openWidget, openWidgets, closeWidget, closeTopWidget, resetWidgetStack } from "../src/ui/widget-stack.js";

const PANELS: WidgetPanel[] = [
  { id: "materials", title: "Materials", icon: "palette", render: () => React.createElement("p", null, "the material editor") },
  { id: "grids", title: "Data grids", icon: "grid_on", render: () => React.createElement("p", null, "the creature table") },
  { id: "modules", title: "Modules", icon: "extension", render: () => React.createElement("p", null, "the module list") },
];

beforeEach(() => resetWidgetStack());

describe("the widget stack (EP1)", () => {
  it("raises a widget that is already open rather than stacking a copy", () => {
    openWidget({ panelId: "grids", title: "Data grids", icon: "grid_on", scopeLabel: null });
    openWidget({ panelId: "materials", title: "Materials", icon: "palette", scopeLabel: "Door_Frame" });
    openWidget({ panelId: "grids", title: "Data grids", icon: "grid_on", scopeLabel: null });
    assert.deepEqual(openWidgets().map((w) => w.panelId), ["materials", "grids"]);
  });

  it("closes the top one, and says when there was none", () => {
    assert.equal(closeTopWidget(), false);
    openWidget({ panelId: "grids", title: "Data grids", icon: "grid_on", scopeLabel: null });
    assert.equal(closeTopWidget(), true);
    assert.equal(openWidgets().length, 0);
  });

  it("closes one from the middle without disturbing the rest", () => {
    for (const id of ["grids", "materials", "modules"]) {
      openWidget({ panelId: id, title: id, icon: "x", scopeLabel: null });
    }
    closeWidget("materials");
    assert.deepEqual(openWidgets().map((w) => w.panelId), ["grids", "modules"]);
  });
});

describe("the widget frame (EP1)", () => {
  it("renders the panel the module contributed, untouched", () => {
    openWidget({ panelId: "grids", title: "Data grids", icon: "grid_on", scopeLabel: null });
    const html = renderToStaticMarkup(React.createElement(WidgetLayer, { panels: PANELS }));
    assert.match(html, /the creature table/);
  });

  it("says what a scoped widget is bound to", () => {
    openWidget({ panelId: "materials", title: "Materials", icon: "palette", scopeLabel: "SM_Env_Door_Frame" });
    const html = renderToStaticMarkup(React.createElement(WidgetLayer, { panels: PANELS }));
    assert.match(html, /Edits are scoped to/);
    assert.match(html, /SM_Env_Door_Frame/);
  });

  it("says so when it is not scoped to anything", () => {
    openWidget({ panelId: "modules", title: "Modules", icon: "extension", scopeLabel: null });
    const html = renderToStaticMarkup(React.createElement(WidgetLayer, { panels: PANELS }));
    assert.match(html, /Edits apply to the project/);
  });

  it("names a panel no module contributes any more, instead of an empty frame", () => {
    openWidget({ panelId: "gone", title: "Gone", icon: "x", scopeLabel: null });
    const html = renderToStaticMarkup(React.createElement(WidgetLayer, { panels: PANELS }));
    assert.match(html, /No module contributes &quot;gone&quot;/);
  });

  it("draws nothing at all when nothing is open", () => {
    assert.equal(renderToStaticMarkup(React.createElement(WidgetLayer, { panels: PANELS })), "");
  });
});

describe("the widget strip (EP1)", () => {
  it("offers a selection-scoped widget only once something is selected", () => {
    const without = renderToStaticMarkup(React.createElement(WidgetStrip, {
      panels: PANELS,
      context: { workspace: "design" as const, scopes: new Set(["project" as const]), label: null },
    }));
    const withSelection = renderToStaticMarkup(React.createElement(WidgetStrip, {
      panels: PANELS,
      context: { workspace: "design" as const, scopes: new Set(["project" as const, "selection" as const]), label: "Door_Frame" },
    }));
    // Materials is behind "All widgets" until a selection makes it apply.
    assert.match(without, /All widgets/);
    assert.match(withSelection, /Materials/);
    assert.match(withSelection, /Door_Frame/);
  });

  it("keeps every widget reachable, live scope or not", () => {
    const html = renderToStaticMarkup(React.createElement(WidgetStrip, {
      panels: PANELS,
      context: { workspace: "design" as const, scopes: new Set(["project" as const]), label: null },
    }));
    // Nothing is dropped: what is not on the strip is behind the one popup.
    assert.match(html, /All widgets/);
  });

  it("draws nothing in a workspace with no widgets of its own", () => {
    const html = renderToStaticMarkup(React.createElement(WidgetStrip, {
      panels: PANELS,
      context: { workspace: "git" as const, scopes: new Set(["project" as const]), label: null },
    }));
    assert.equal(html, "");
  });
});
