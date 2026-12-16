/**
 * A colour written out by hand cannot follow the language (EU11, EU17).
 *
 * `forge.css` styles the editor by naming roles, not by rewriting
 * components ([EB4b](../../docs/ROADMAP.md)), which works only for colours
 * that are read through a variable. Before EU11 there were 138 hex literals
 * outside the capture harness: 63 of them were a token's own value typed
 * out, so those panels stayed Material 3 purple under the new look, and a
 * panel like the node graph was drawn in Tailwind's palette instead of
 * either.
 *
 * EU11 took the chrome down to 38, and those 38 looked unreachable: a
 * canvas takes `ctx.fillStyle = "#f59e0b"`, not a `var()`, and an SVG
 * fill chosen per row of data is picked in TypeScript. EU17 showed that
 * was the wrong conclusion — the colour can still be *declared* in
 * forge.css and read out of it once (`ui/data-palette.ts`), which is
 * what all of them do now.
 *
 * So the list below is down to the colours that are not interface at
 * all. This test fails when a file's count changes in EITHER direction:
 * a new literal has to be argued for here, and one that gets fixed has
 * to be taken off the list, so the number cannot quietly climb back. It
 * counts `rgba()` and `rgb()` too, since EU17 found six box-shadows and
 * five scrims hiding there — including two scrims at a different opacity
 * from the other three, which is not a choice anybody made.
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
  ["src/vfx/bezier-editor.tsx", 4, "vendored (MIT, three.quarks-editor): upstream's own defaults, so the next update is clean. ui/particle-panel.tsx passes the language in at the call site"],
];

/**
 * Colours outside comments: hex, and the functional notations that were
 * hiding shadows and scrims. A `#749` in prose is a pull request.
 */
function literals(src: string): number {
  const code = src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\s\/\/[^"'`]*$/gm, "");
  return (code.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).length + (code.match(/\b(?:rgba?|hsla?)\(\s*[\d.]/g) ?? []).length;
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
        "Declare it in forge.css and name it in ui/data-palette.ts, or add the file above with the reason it cannot be.",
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
