/**
 * The widget layer says what it is scoped to (slices EP1, EP3).
 *
 * A widget that does not say what it edits is worse than the full-screen
 * pane it replaced, because a pane at least had a workspace around it to
 * say where you were. These cases pin the three things the frame has to
 * carry — the body, the scope it is bound to, and a way out — and the
 * modules dock's one rule: it is drawn for the object in hand, and for
 * nothing else.
 *
 * The real shell is driven by `ui/forge/capture-widgets.mjs`; this is
 * the half that can be stated without a browser.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { SceneNode } from "@mmo-engine/scene";
import { ModulesDock, WidgetLayer } from "../src/ui/forge-widgets.js";
import { openWidget, openWidgets, closeWidget, closeTopWidget, resetWidgetStack } from "../src/ui/widget-stack.js";

const body = (id: string): React.ReactNode => React.createElement("p", null, `the body of ${id}`);

const node: SceneNode = {
  id: "brazier",
  name: "Arena_Brazier",
  kind: "group",
  components: { Light: { color: "#ffd9a0" } },
};

beforeEach(() => resetWidgetStack());

describe("the widget stack", () => {
  it("raises a widget that is already open rather than stacking a copy", () => {
    openWidget({ panelId: "create", title: "New game object", icon: "add_box", scopeLabel: null });
    openWidget({ panelId: "transform", title: "Transform", icon: "open_with", scopeLabel: "Arena_Brazier" });
    openWidget({ panelId: "create", title: "New game object", icon: "add_box", scopeLabel: null });
    assert.deepEqual(openWidgets().map((w) => w.panelId), ["transform", "create"]);
  });

  it("closes the top one, and says when there was none", () => {
    assert.equal(closeTopWidget(), false);
    openWidget({ panelId: "create", title: "New game object", icon: "add_box", scopeLabel: null });
    assert.equal(closeTopWidget(), true);
    assert.equal(openWidgets().length, 0);
  });

  it("closes one from the middle without disturbing the rest", () => {
    for (const id of ["create", "transform", "script"]) {
      openWidget({ panelId: id, title: id, icon: "x", scopeLabel: null });
    }
    closeWidget("transform");
    assert.deepEqual(openWidgets().map((w) => w.panelId), ["create", "script"]);
  });
});

describe("the widget frame", () => {
  it("renders the body it is handed", () => {
    openWidget({ panelId: "create", title: "New game object", icon: "add_box", scopeLabel: null });
    const html = renderToStaticMarkup(React.createElement(WidgetLayer, { render: body }));
    assert.match(html, /the body of create/);
  });

  it("names what a scoped widget edits, in the header and the footer", () => {
    openWidget({ panelId: "transform", title: "Transform", icon: "open_with", scopeLabel: "Arena_Brazier" });
    const html = renderToStaticMarkup(React.createElement(WidgetLayer, { render: body }));
    assert.match(html, /Edits are scoped to/);
    assert.match(html, /Arena_Brazier/);
  });

  it("says plainly when a widget is not scoped to anything", () => {
    openWidget({ panelId: "create", title: "New game object", icon: "add_box", scopeLabel: null });
    const html = renderToStaticMarkup(React.createElement(WidgetLayer, { render: body }));
    assert.match(html, /Edits apply to the project/);
  });

  it("is a dialog with a way out", () => {
    openWidget({ panelId: "create", title: "New game object", icon: "add_box", scopeLabel: null });
    const html = renderToStaticMarkup(React.createElement(WidgetLayer, { render: body }));
    assert.match(html, /role="dialog"/);
    assert.match(html, /aria-label="New game object"/);
    assert.match(html, /Close New game object/);
  });

  it("keeps a covered widget mounted, dimmed, rather than unmounting it", () => {
    openWidget({ panelId: "transform", title: "Transform", icon: "open_with", scopeLabel: "Arena_Brazier" });
    openWidget({ panelId: "create", title: "New game object", icon: "add_box", scopeLabel: null });
    const html = renderToStaticMarkup(React.createElement(WidgetLayer, { render: body }));
    assert.match(html, /the body of transform/);
    assert.match(html, /data-covered="true"/);
  });

  it("draws nothing at all when nothing is open", () => {
    assert.equal(renderToStaticMarkup(React.createElement(WidgetLayer, { render: body })), "");
  });
});

describe("the modules dock", () => {
  it("is not drawn at all with nothing selected", () => {
    const html = renderToStaticMarkup(
      React.createElement(ModulesDock, { node: undefined, onOpen: () => undefined }),
    );
    assert.equal(html, "");
  });

  it("offers the selected object's own modules, and says whose they are", () => {
    const html = renderToStaticMarkup(React.createElement(ModulesDock, { node, onOpen: () => undefined }));
    assert.match(html, /Transform/);
    assert.match(html, /Script/);
    // The component the object carries, by the registry's label.
    assert.match(html, /Light/);
    assert.match(html, /Arena_Brazier/);
  });

  it("does not offer the project widgets, which live on the bars", () => {
    const html = renderToStaticMarkup(React.createElement(ModulesDock, { node, onOpen: () => undefined }));
    assert.doesNotMatch(html, /New game object/);
    assert.doesNotMatch(html, /Attach runtime/);
  });
});
