/**
 * The design language covers the primitives too (roadmap EB4b, EU16).
 *
 * Every `Button`, `Input` and `Select` in `ui/components.tsx` reads the
 * shadcn-style aliases — `--primary`, `--background`, `--input` — rather
 * than the role names the panels use. When `forge.css` was a theme laid
 * over `app.css`, forgetting one of those aliases left the Scenes
 * workspace Material 3 purple on a dark panel, and this test existed to
 * find that before a screenshot did.
 *
 * EU16 deleted the layering: `app.css` declared each of these names and
 * `forge.css` redeclared every one on top, which is one look with a
 * decoy underneath rather than two looks to choose between. So what
 * this test guards now is the other half of the same promise — each
 * alias is declared **once**, in the file that names the language, and
 * in the channel space the stylesheet reads it in. A second declaration
 * creeping back into `app.css` fails it, which is exactly how the
 * original bug would return.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Compiled from apps/editor/dist/test.
const editorRoot = fileURLToPath(new URL("../../", import.meta.url));
const appCss = readFileSync(`${editorRoot}src/app.css`, "utf8");
const forgeCss = readFileSync(`${editorRoot}src/forge.css`, "utf8");

/** The custom properties declared in a block, by name. */
function declaredIn(css: string, selector: string): Set<string> {
  const at = css.indexOf(selector);
  assert.notEqual(at, -1, `${selector} is missing`);
  const open = css.indexOf("{", at);
  const close = css.indexOf("\n}", open);
  const body = css.slice(open, close);
  return new Set([...body.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
}

const forge = declaredIn(forgeCss, ":root");

/** The aliases ui/components.tsx reads through the Tailwind-style utilities. */
const ALIASES = [
  "--background",
  "--foreground",
  "--primary",
  "--primary-foreground",
  "--secondary",
  "--secondary-foreground",
  "--muted-foreground",
  "--accent",
  "--accent-foreground",
  "--border",
  "--input",
  "--ring",
];

describe("the design language and the shadcn aliases", () => {
  it("declares every alias the primitives read", () => {
    for (const name of ALIASES) {
      assert.ok(forge.has(name), `${name} is not declared in forge.css`);
    }
  });

  it("declares them nowhere else, so there is no second definition to drift", () => {
    // The whole of EU16: app.css used to declare all of these and
    // forge.css redeclared them, so one of the two never won and read
    // to the next person as a working alternative.
    const alsoInAppCss = ALIASES.filter((name) => new RegExp(`^\\s*${name}\\s*:`, "m").test(appCss));
    assert.deepEqual(alsoInAppCss, [], `app.css declares these again: ${alsoInAppCss.join(", ")}`);
  });

  it("declares the role names in one place too", () => {
    const roles = [...forge].filter((n) => n.startsWith("--m3-"));
    assert.ok(roles.length > 20, `forge.css declares only ${roles.length} role names`);
    const dupes = roles.filter((name) => new RegExp(`^\\s*${name}\\s*:`, "m").test(appCss));
    assert.deepEqual(dupes, [], `app.css declares these roles again: ${dupes.join(", ")}`);
  });

  it("keeps each alias in the channel space the stylesheet reads it in", () => {
    const value = (css: string, selector: string, name: string): string => {
      const at = css.indexOf(selector);
      const body = css.slice(at, css.indexOf("\n}", at));
      return new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(body)?.[1].trim() ?? "";
    };
    // hsl(), so these carry percentages.
    for (const name of ["--border", "--input", "--ring"]) {
      assert.match(value(forgeCss, ":root", name), /%/, `${name} is read through hsl()`);
    }
    // rgb(), so these are plain channels.
    for (const name of ["--background", "--primary", "--accent"]) {
      assert.match(value(forgeCss, ":root", name), /^\d+ \d+ \d+$/, `${name} is read through rgb()`);
    }
  });
});
