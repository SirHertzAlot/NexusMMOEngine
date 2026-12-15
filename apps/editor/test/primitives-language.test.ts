/**
 * The panels are drawn in the editor's own language too (roadmap EU18).
 *
 * `EU12`-`EU16` ported the chrome. The panels inside it kept the metrics
 * the primitives were scaffolded with — 40px controls, 6px radii, a 14px
 * body — so the chrome read as the reference and the panel interiors did
 * not. `EU18` moved every one of those numbers into forge.css tokens.
 *
 * Two things can quietly undo that, and this test is about both. The
 * first is a primitive stating a metric of its own again, which is how
 * the drift started. The second is subtler and is what the sweep
 * actually found: a panel writing `className="h-8"` on an `Input`. Those
 * existed only to shrink a control that was too tall, so after EU18 they
 * do the opposite — they make one control taller than the eighty-nine
 * around it, and nothing but a screenshot would say so.
 *
 * What a source read cannot tell you is what the browser computed, so
 * this is half the gate; the other half is the capture harness
 * (ui/forge/capture-primitives.mjs), which measures what rendered.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Compiled from apps/editor/dist/test.
const editorRoot = fileURLToPath(new URL("../../", import.meta.url));
const components = readFileSync(`${editorRoot}src/ui/components.tsx`, "utf8");
const tailwind = readFileSync(`${editorRoot}tailwind.config.js`, "utf8");
const uiDir = `${editorRoot}src/ui`;

/** Every .tsx under src/ui, with the already-ported chrome left out. */
function panelFiles(): Array<{ name: string; src: string }> {
  return readdirSync(uiDir)
    .filter((f) => f.endsWith(".tsx"))
    .map((name) => ({ name, src: readFileSync(`${uiDir}/${name}`, "utf8") }));
}

describe("the primitives speak the language (EU18)", () => {
  it("states no text size of its own", () => {
    const sizes = components.match(/text-(xs|sm|base|lg|\[\d+(\.\d+)?px\])/g) ?? [];
    assert.deepEqual(
      sizes,
      [],
      `components.tsx sets a text size directly (${sizes.join(", ")}); sizes come from --fg-body-size / --fg-label-size / --fg-data-size`,
    );
  });

  it("states no radius of its own, bar what is genuinely round", () => {
    // `rounded-full` is allowed on the switch: a knob is a circle, not a
    // 4px corner. Everything else takes --fg-radius or --fg-radius-chip.
    const radii = (components.match(/rounded-(sm|md|lg|xl|2xl|3xl|t-lg|full)\b/g) ?? []).filter(
      (r) => r !== "rounded-full",
    );
    assert.deepEqual(radii, [], `components.tsx sets a radius directly (${radii.join(", ")})`);
  });

  it("states no control height of its own above the language's tallest", () => {
    const tailwindHeights = components.match(/\bh-(?:7|8|9|10|11|12)\b/g) ?? [];
    assert.deepEqual(tailwindHeights, [], `components.tsx uses Tailwind's height scale (${tailwindHeights.join(", ")})`);
    for (const [, px] of components.matchAll(/\bh-\[(\d+)px\]/g)) {
      assert.ok(
        Number(px) <= 30,
        `a primitive is ${px}px tall; the language's tallest control is 30px (--fg-toolbar-h is 36px with its padding)`,
      );
    }
  });

  it("reads the language's own names, not the aliases it was scaffolded on", () => {
    assert.equal(components.includes("--m3-"), false, "a primitive still reads an --m3-* name");
    for (const name of ["--fg-radius", "--fg-body-size", "--fg-label-size", "--fg-accent"]) {
      assert.ok(components.includes(name), `the primitives never read ${name}`);
    }
  });

  it("marks the three controls a panel is mostly made of, so they can be measured", () => {
    for (const marker of ['data-fg="button"', 'data-fg="input"', 'data-fg="select"']) {
      assert.ok(components.includes(marker), `${marker} is gone, so the capture harness measures nothing`);
    }
  });
});

describe("the scales the panels write against (EU18)", () => {
  it("maps Tailwind's type scale onto the language", () => {
    assert.match(tailwind, /xs:\s*\["var\(--fg-data-size\)"/, "text-xs is not the language's data size");
    assert.match(tailwind, /sm:\s*\["var\(--fg-body-size\)"/, "text-sm is not the language's body size");
  });

  it("maps Tailwind's radius scale onto the language", () => {
    for (const key of ["md", "lg", "xl"]) {
      assert.match(
        tailwind,
        new RegExp(`${key}:\\s*"var\\(--fg-radius\\)"`),
        `rounded-${key} is not the language's radius, so a panel that writes it drifts`,
      );
    }
    assert.match(tailwind, /full:\s*"9999px"/, "rounded-full must stay round: dots and knobs use it");
  });
});

describe("no panel shrinks a primitive by hand (EU18)", () => {
  it("writes no height override on a shared control", () => {
    const offenders: string[] = [];
    for (const { name, src } of panelFiles()) {
      // An element start tag, which may run over several lines.
      for (const [tag] of src.matchAll(/<(?:Input|Button|NumberInput|Select)\b[^<>]*?\/?>/gs)) {
        const height = tag.match(/\bh-(?:7|8|9|10|11)\b/);
        if (height) offenders.push(`${name}: ${height[0]}`);
      }
    }
    assert.deepEqual(
      offenders,
      [],
      `a panel sets a shared control's height (${offenders.join(", ")}); the primitive is the right height now`,
    );
  });
});
