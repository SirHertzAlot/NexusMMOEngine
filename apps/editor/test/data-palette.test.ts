/**
 * The colours the editor draws are named, not spelled (roadmap EU17).
 *
 * `EU12`-`EU18` put the editor on forge.css. What a stylesheet could
 * not reach was the drawing code: a canvas takes `ctx.fillStyle =
 * "#f59e0b"`, not a `var()`, and an SVG fill picked per row of data is
 * chosen in TypeScript. Those 35 colours were the last things on screen
 * that would not follow the language, and the reason they are worth a
 * test is that nothing else would notice: a district drawn in a stale
 * hex looks deliberate.
 *
 * So the rule this guards is narrow and total — **a colour the editor
 * draws is declared in forge.css and named in `data-palette.ts`, and
 * nowhere else.** Both directions fail: a name nothing declares, and a
 * declaration nothing draws with. The second matters more than it
 * sounds, because an orphan token is how a palette rots: it reads as
 * in-use to whoever finds it.
 *
 * Source text cannot prove the browser resolved any of it, which is
 * what `ui/forge/capture-palette.mjs` does: it loads the palette sheet
 * twice, the second time with three tokens overridden, and fails unless
 * the canvas came out different.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DATA_COLOURS, paletteProblems } from "../src/ui/data-palette.js";

// Compiled from apps/editor/dist/test.
const editorRoot = fileURLToPath(new URL("../../", import.meta.url));
const forgeCss = readFileSync(`${editorRoot}src/forge.css`, "utf8");

describe("the data palette (EU17)", () => {
  it("declares every colour the drawing code asks for", () => {
    assert.deepEqual(paletteProblems(forgeCss), []);
  });

  it("names each colour once, and says what it marks", () => {
    const ids = DATA_COLOURS.map((c) => c.id);
    const tokens = DATA_COLOURS.map((c) => c.token);
    assert.equal(new Set(ids).size, ids.length, "two colours share an id");
    assert.equal(new Set(tokens).size, tokens.length, "two colours share a token");
    for (const c of DATA_COLOURS) {
      assert.match(c.token, /^--fg-/, `${c.id} is not a forge.css name`);
      assert.ok(c.what.length > 3, `${c.id} does not say what it marks`);
    }
  });

  it("has a colour for a category it does not know", () => {
    // The drawing code used to carry `?? "#777"` in three places, and
    // the legend carried a different fallback from the map, so an
    // unknown district was one colour in the plan and another in the
    // key beside it. One name, read by both.
    assert.ok(DATA_COLOURS.some((c) => c.id === "cat-unknown"));
  });

  // Whether a colour is still written out by hand is one question with
  // one home: test/raw-colours.test.ts, which has counted them since
  // EU11 and walks more of the tree than this does. Two tests with two
  // exemption lists would be two answers.
});
