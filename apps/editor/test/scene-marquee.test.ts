/**
 * Box-select in the scene viewport (EB2b).
 *
 * `EB2` shipped the click rules and left the rectangle out, because a
 * left-drag belonged to the camera. The rules that go wrong quietly here
 * are the ones about what a rectangle catches and what the keys make of
 * it — a drag that demands it swallow a tree whole, a plain drag that
 * adds instead of replacing so the selection only ever grows, a subtract
 * that takes the primary and leaves the gizmo with nothing to ride — so
 * each one is pinned below.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  applyMarquee,
  marqueeHits,
  marqueeRect,
  rectsOverlap,
  type ScreenRect,
} from "../src/scene-marquee.js";
import { NO_SELECTION } from "../src/scene-selection.js";
import { SceneViewport } from "../src/ui/scene-viewport.js";

const box = (x: number, y: number, w: number, h: number): ScreenRect => ({ x, y, w, h });

/** Three nodes in a row on screen, as the document orders them. */
const ROW = [
  { id: "a", box: box(10, 10, 20, 20) },
  { id: "b", box: box(50, 10, 20, 20) },
  { id: "c", box: box(90, 10, 20, 20) },
];

describe("the rectangle", () => {
  it("is the same whichever way the drag went", () => {
    const down = marqueeRect(10, 20, 110, 220);
    assert.deepEqual(down, { x: 10, y: 20, w: 100, h: 200 });
    assert.deepEqual(marqueeRect(110, 220, 10, 20), down);
  });

  it("is empty when the pointer has not moved", () => {
    assert.deepEqual(marqueeRect(40, 40, 40, 40), { x: 40, y: 40, w: 0, h: 0 });
  });
});

describe("what the rectangle catches", () => {
  it("counts a node it only clips, not only one it swallows", () => {
    // A rectangle through the middle of the row, taller than it is tall:
    // it covers none of the three boxes whole.
    const hits = marqueeHits(box(20, 0, 60, 40), ROW);
    assert.deepEqual(hits, ["a", "b"]);
  });

  it("leaves out a node it misses", () => {
    assert.deepEqual(marqueeHits(box(0, 100, 200, 50), ROW), []);
  });

  it("gives its hits in document order, not the order of the drag", () => {
    const reversed = [...ROW].reverse();
    assert.deepEqual(marqueeHits(box(0, 0, 200, 50), ROW), ["a", "b", "c"]);
    assert.deepEqual(marqueeHits(box(0, 0, 200, 50), reversed), ["c", "b", "a"]);
  });

  it("counts a touching edge", () => {
    // The rectangle's right edge lands exactly on b's left edge.
    assert.ok(rectsOverlap(box(0, 10, 50, 20), box(50, 10, 20, 20)));
    assert.ok(!rectsOverlap(box(0, 10, 49, 20), box(50, 10, 20, 20)));
  });

  it("catches a node that contains the whole rectangle", () => {
    // Dragging a small box inside one big node still takes it.
    assert.deepEqual(marqueeHits(box(12, 12, 4, 4), ROW), ["a"]);
  });
});

describe("what the keys make of it", () => {
  it("replaces the selection on a plain drag", () => {
    const sel = applyMarquee({ ids: ["x"], primary: "x" }, ["a", "b"]);
    assert.deepEqual(sel, { ids: ["a", "b"], primary: "b" });
  });

  it("clears the selection when a plain drag catches nothing", () => {
    assert.deepEqual(applyMarquee({ ids: ["x"], primary: "x" }, []), NO_SELECTION);
  });

  it("adds with shift, keeping what was selected", () => {
    const sel = applyMarquee({ ids: ["x"], primary: "x" }, ["a", "b"], { additive: true });
    assert.deepEqual(sel, { ids: ["x", "a", "b"], primary: "b" });
  });

  it("adds nothing twice", () => {
    const before = { ids: ["a", "b"], primary: "a" };
    const sel = applyMarquee(before, ["a", "b"], { additive: true });
    assert.equal(sel, before, "a shift-drag over what is already selected changes nothing, primary included");
  });

  it("takes away with ctrl or cmd", () => {
    const sel = applyMarquee({ ids: ["a", "b", "c"], primary: "a" }, ["b"], { subtractive: true });
    assert.deepEqual(sel, { ids: ["a", "c"], primary: "a" });
  });

  it("hands the primary on when it is the one taken away", () => {
    const sel = applyMarquee({ ids: ["a", "b", "c"], primary: "b" }, ["b"], { subtractive: true });
    assert.deepEqual(sel, { ids: ["a", "c"], primary: "c" });
  });

  it("leaves the selection alone when it takes nothing away", () => {
    const before = { ids: ["a"], primary: "a" };
    assert.equal(applyMarquee(before, ["z"], { subtractive: true }), before);
  });

  it("empties the selection when the last of it is taken away", () => {
    assert.deepEqual(applyMarquee({ ids: ["a"], primary: "a" }, ["a"], { subtractive: true }), NO_SELECTION);
  });

  it("subtracting wins over adding, so no gesture means both", () => {
    const sel = applyMarquee({ ids: ["a", "b"], primary: "b" }, ["b"], { additive: true, subtractive: true });
    assert.deepEqual(sel, { ids: ["a"], primary: "a" });
  });
});

describe("the viewport says a drag selects", () => {
  it("names the gesture on the Select tool", () => {
    // The rectangle is invisible until it is drawn, so the tool that owns
    // the left button has to say what the button now does.
    const html = renderToStaticMarkup(
      React.createElement(SceneViewport, {
        doc: { version: 1, name: "s", kind: "world", nodes: [] },
        selection: NO_SELECTION,
        onSelect: () => undefined,
        onMarquee: () => undefined,
        onTransform: () => undefined,
        onPlace: () => undefined,
        onDelete: () => undefined,
      }),
    );
    assert.match(html, /box-select/);
    assert.match(html, /alt-drag orbits/);
  });
});
