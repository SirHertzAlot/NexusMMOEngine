/**
 * The two surface textures stay wired to the surfaces (slice EP2).
 *
 * The owner's own art, confirmed theirs to publish: a metal grain under
 * the panel surfaces and a backdrop behind an empty stage. Both are the
 * kind of thing that can fall off without anything failing — a class
 * renamed, a `style={{ background }}` added back over the top, a file
 * moved — and the only symptom is that the editor goes slightly flatter
 * than it was, which nobody reports.
 *
 * So the rules are pinned here:
 *   - the grain and the backdrop are declared once, as tokens, like
 *     every other look decision in forge.css;
 *   - each file they name actually exists, because a `url()` that 404s
 *     paints nothing and looks exactly like a decision;
 *   - every rule that draws one states a colour first, so a texture
 *     that fails to load degrades to the flat surface rather than to
 *     whatever is behind it;
 *   - the grain is on surfaces, never on a control.
 *
 * What a browser computed is `ui/forge/capture-widgets.mjs`'s job;
 * source text can only say what was asked for.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Compiled from apps/editor/dist/test.
const editorRoot = fileURLToPath(new URL("../../", import.meta.url));
const css = readFileSync(`${editorRoot}src/forge.css`, "utf8");

/** The texture tokens, and the file each one names. */
const TEXTURES = [
  { token: "--fg-grain", what: "the panel grain" },
  { token: "--fg-backdrop", what: "the empty-stage backdrop" },
];

function declaredUrl(token: string): string | null {
  const m = css.match(new RegExp(`${token}:\\s*url\\("([^"]+)"\\)`));
  return m === null ? null : m[1]!;
}

/** The body of a CSS rule, by its selector. */
function rule(selector: string): string {
  const i = css.indexOf(`\n${selector} {`);
  assert.notEqual(i, -1, `forge.css has no ${selector} rule`);
  return css.slice(i, css.indexOf("}", i));
}

describe("the surface textures (EP2)", () => {
  it("declares each one once, as a token", () => {
    for (const { token, what } of TEXTURES) {
      const occurrences = css.split(`${token}:`).length - 1;
      assert.equal(occurrences, 1, `${what} is declared ${occurrences} times`);
      assert.notEqual(declaredUrl(token), null, `${what} is not a url()`);
    }
  });

  it("names a file that is actually there", () => {
    for (const { token, what } of TEXTURES) {
      const url = declaredUrl(token)!;
      // forge.css sits at src/, so its urls resolve from there.
      const path = `${editorRoot}src/${url.replace(/^\.\//, "")}`;
      assert.ok(existsSync(path), `${what} points at ${url}, which is not in the repo`);
      assert.ok(statSync(path).size > 1024, `${what} is an empty file`);
    }
  });

  it("keeps them small enough to ship", () => {
    // They are drawn at 320px (tiled) and 1280px (cover). A source three
    // times that size is the same picture and three times the download.
    for (const { token, what } of TEXTURES) {
      const path = `${editorRoot}src/${declaredUrl(token)!.replace(/^\.\//, "")}`;
      const kb = statSync(path).size / 1024;
      assert.ok(kb < 256, `${what} is ${Math.round(kb)} KB; resize it to the size it is drawn at`);
    }
  });

  it("degrades to a flat surface when a texture does not load", () => {
    // Each rule states its colour before its image, so a url() that
    // fails paints nothing instead of showing what is behind the panel.
    const grained = rule(".fg-grained");
    assert.match(grained, /background-color:\s*var\(--fg-grained-base, var\(--fg-panel\)\)/);
    assert.ok(
      grained.indexOf("background-color") < grained.indexOf("background-image"),
      "the grain is set before its colour, so a failed load shows through",
    );
    assert.match(rule(".fg-empty-stage"), /background-color:\s*var\(--fg-canvas\)/);
  });

  it("blends the grain rather than printing it", () => {
    // soft-light under a near-opaque wash of the surface colour is what
    // makes it a material instead of wallpaper: the texture is
    // ornamental, so at full strength it reads as a picture. Change the
    // surface colour and the panel still reads as that colour.
    const grained = rule(".fg-grained");
    assert.match(grained, /background-blend-mode:\s*normal,\s*soft-light/);
    const washes = [...grained.matchAll(/color-mix\(in srgb, var\(--fg-grained-base[^)]*\)[^)]*\) (\d+)%/g)]
      .map((m) => Number(m[1]));
    assert.ok(washes.length >= 2, "the grain has no wash over it, so it prints at full strength");
    for (const w of washes) assert.ok(w >= 90, `the wash is only ${w}%; the texture will read as wallpaper`);
  });

  it("keeps the backdrop behind what the empty stage says", () => {
    const before = rule(".fg-empty-stage::before");
    assert.match(before, /pointer-events:\s*none/);
    const opacity = before.match(/opacity:\s*([\d.]+)/);
    assert.notEqual(opacity, null, "the backdrop has no opacity, so it is at full strength");
    assert.ok(Number(opacity![1]) <= 0.4, `the backdrop is at ${opacity![1]}; it is a backdrop, not a picture`);
  });

  it("puts the grain on surfaces, never on a control", () => {
    // A 24px input with a 320px texture under it is noise. The twelve
    // shared primitives must not carry the class.
    const primitives = readFileSync(`${editorRoot}src/ui/components.tsx`, "utf8");
    for (const tag of ["ButtonImpl", "InputImpl", "SelectImpl", "BadgeImpl", "NumberInputImpl"]) {
      const i = primitives.indexOf(`function ${tag}`);
      assert.notEqual(i, -1, `${tag} is gone; this test needs updating`);
      const body = primitives.slice(i, i + 2200);
      assert.ok(!body.includes("fg-grained"), `${tag} carries the panel grain`);
    }
  });
});
