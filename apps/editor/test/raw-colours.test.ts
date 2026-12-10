/**
 * A colour written out by hand cannot follow a theme (roadmap EU11).
 *
 * `forge.css` restyles the editor by redefining roles, not by rewriting
 * components ([EB4b](../../docs/ROADMAP.md)), which works only for colours
 * that are read through a variable. Before EU11 there were 138 hex literals
 * outside the capture harness: 63 of them were an `--m3-*` token's own value
 * typed out, so those panels stayed Material 3 purple under the forge theme,
 * and a panel like the node graph was drawn in Tailwind's palette instead of
 * either theme's.
 *
 * What is left is listed below with the reason it is allowed to be a literal.
 * This test fails when a file's count changes in EITHER direction: a new
 * literal has to be argued for here, and one that gets fixed has to be taken
 * off the list, so the number cannot quietly climb back.
 *
 * `src/ui/forge/` is exempt as a whole: those files are the capture
 * harnesses, whose job is to feed the panels fixed, made-up data.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Compiled from apps/editor/dist/test.
const editorRoot = fileURLToPath(new URL("../../", import.meta.url));

/**
 * Every literal still allowed, and why. A colour belongs here only when a
 * CSS variable genuinely cannot reach it.
 */
const ALLOWED: ReadonlyArray<readonly [string, number, string]> = [
  ["src/ui/AppearanceEditor.tsx", 3, "a character's own skin, hair and eye colour: content, not chrome"],
  ["src/api/appearance.ts", 3, "the same three defaults, on the data side"],
  ["src/ui/settlement-panel.tsx", 16, "the settlement map's categorical legend, plus two `var(--x, #fallback)` fallbacks"],
  ["src/ui/world-map.tsx", 5, "drawn on a canvas: fillStyle takes a colour, not a var()"],
  ["src/vfx/bezier-editor.tsx", 4, "a canvas widget whose colours are its public props"],
  ["src/ui/playtests-live.tsx", 3, "the replay map's own ground and path colours"],
  ["src/ui/dev-tweak-panel.ts", 2, "the third-party tweak pane's inline style, outside our DOM"],
  ["src/ui/play-popup.ts", 1, "a string of HTML for a popup window, which has neither stylesheet"],
  ["src/ui/scene-viewport.tsx", 1, "the 3D viewport's clear colour"],
  ["src/ui/flow-preview-pane.tsx", 1, "the same clear colour behind the flow preview"],
  ["src/ui/scale-panel.tsx", 1, "the preview well's backdrop, matching the client's own canvas"],
  ["src/ui/data-table.tsx", 1, "the picked-row tint, which has no tonal role yet"],
];

/** Hex colours outside comments. A `#749` in prose is a pull request, not a colour. */
function literals(src: string): number {
  const code = src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\s\/\/[^"'`]*$/gm, "");
  return (code.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).length;
}

function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "forge") sources(p, out);
    } else if (name.endsWith(".ts") || name.endsWith(".tsx")) {
      out.push(p);
    }
  }
  return out;
}

const counted = new Map<string, number>();
for (const p of sources(join(editorRoot, "src"))) {
  const n = literals(readFileSync(p, "utf8"));
  if (n > 0) counted.set(p.slice(editorRoot.length), n);
}

describe("colours the themes cannot reach", () => {
  it("has no hand-written colour outside the list above", () => {
    const named = new Set(ALLOWED.map(([f]) => f));
    const strays = [...counted.keys()].filter((f) => !named.has(f)).sort();
    assert.deepEqual(
      strays,
      [],
      `these files write a colour out by hand: ${strays.join(", ")}. ` +
        "Use the --m3-* token for it, or add the file above with the reason it cannot.",
    );
  });

  it("holds each listed file to its exact count", () => {
    for (const [file, budget, why] of ALLOWED) {
      const actual = counted.get(file) ?? 0;
      assert.equal(
        actual,
        budget,
        actual > budget
          ? `${file} has ${actual} hand-written colours, up from ${budget} (${why})`
          : `${file} is down to ${actual}: lower its number here, so it cannot climb back`,
      );
    }
  });

  it("every file in the list still exists", () => {
    for (const [file] of ALLOWED) {
      assert.doesNotThrow(() => readFileSync(join(editorRoot, file)), `${file} is listed but gone`);
    }
  });

  it("exempts the capture harness, and nothing else, by directory", () => {
    const harness = join(editorRoot, "src", "ui", "forge");
    assert.ok(readdirSync(harness).length > 0, "src/ui/forge is gone; drop the exemption");
    const walked = sources(join(editorRoot, "src"));
    assert.equal(
      walked.filter((p) => p.startsWith(harness + "/")).length,
      0,
      "the harness is being counted after all",
    );
    // The exemption is the directory, not the name: ui/forge-profiler.tsx and
    // the other forge-* panels are real UI and are counted like everything else.
    assert.ok(
      walked.some((p) => p.endsWith(join("ui", "forge-profiler.tsx"))),
      "the forge-* panels must still be counted",
    );
  });
});
