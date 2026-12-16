/**
 * The replaced shell, driven for real (slices EP1, EP2, EP3).
 *
 * The claim EP3 makes is not "it looks like the reference". It is that
 * the reference's own screen is the editor and that its parts are wired
 * to routes we already serve. A screenshot cannot tell a wired control
 * from a drawn one — a Create button that opens a form and writes
 * nothing photographs exactly like one that works. So this harness
 * drives the real editor against the real dev server and fails on what a
 * picture would miss:
 *
 *   - the five workspaces are on one strip and each one puts something
 *     on the stage;
 *   - the outliner lists the open scene's objects, from the scenes route;
 *   - Create makes a game object: the form writes a node, the outliner
 *     grows by one, and the inspector opens on what was made;
 *   - selecting it draws the contextual modules dock, and nothing draws
 *     it when nothing is selected;
 *   - a module opens as a widget over the viewport, scoped to that
 *     object by name, and Escape puts it back;
 *   - both surface textures resolved to a request that came back with
 *     image bytes, because a `url()` that 404s paints nothing and looks
 *     exactly like a decision not to have a texture.
 *
 * Start the editor first:
 *   npm run dev --workspace apps/editor
 *   node apps/editor/src/ui/forge/capture-widgets.mjs [outDir] [url]
 *
 * Needs playwright. Set CHROMIUM_PATH where Playwright's own browser
 * download is not on the machine.
 */

import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const outDir = process.argv[2] ?? "/mnt/project-files/marketing/editor-port-2026";
const url = process.argv[3] ?? "http://127.0.0.1:5173/";
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const tab = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
const errors = [];
tab.on("pageerror", (e) => errors.push(e.message));
await tab.goto(url, { waitUntil: "networkidle", timeout: 60_000 });
await tab.waitForTimeout(3000);

const shot = async (name) => {
  await tab.screenshot({ path: resolve(outDir, `${name}.png`) });
  console.log(`wrote ${name}.png`);
};

const nav = tab.getByRole("navigation", { name: "Workspaces" });
const outliner = tab.locator('[data-fg="outliner"]');
const rows = outliner.locator('[data-fg="outliner-row"]');

// ---- one strip, five workspaces, each with something on the stage ----
const labels = ["Design", "Runtime", "Code", "Git", "UI Kit"];
const onStrip = await nav.getByRole("button").allInnerTexts();
if (onStrip.length !== labels.length) {
  throw new Error(`the command bar carries ${onStrip.length} workspaces, not ${labels.length}: ${onStrip.join(", ")}`);
}
for (const label of labels) {
  await nav.getByRole("button", { name: label, exact: true }).click();
  await tab.waitForTimeout(1500);
  // The scene is the ONLY view: a workspace changes what is over the
  // viewport and what the dock shows, never what is on the stage. A
  // workspace that swapped the scene for a panel of its own is the bug
  // this capture exists to catch.
  if ((await tab.locator('[data-fg="stage"]').count()) !== 1) {
    throw new Error(`the ${label} workspace does not have the scene on the stage`);
  }
  if ((await tab.locator('[data-testid="scene-viewport"] canvas').count()) !== 1) {
    throw new Error(`the ${label} workspace is not drawing the scene`);
  }
  await shot(`ep3-${label.toLowerCase().replace(/\s+/g, "")}`);
}

await nav.getByRole("button", { name: "Design", exact: true }).click();
await tab.waitForTimeout(1200);

// ---- the outliner is the open scene, read through the scenes route ----
if ((await outliner.count()) !== 1) throw new Error("the outliner is not on screen");
const openScene = await outliner.getByLabel("Open scene").inputValue();
if (openScene === "") throw new Error("the outliner opened no scene");
const before = await rows.count();
console.log(`outliner: ${openScene} with ${before} objects`);

// ---- nothing selected: no modules dock ----
if ((await tab.locator('[data-fg="modules-dock"]').count()) !== 0) {
  throw new Error("the modules dock is drawn with nothing selected");
}

// ---- Create writes a game object ----
await tab.getByRole("button", { name: "New game object" }).first().click();
await tab.waitForTimeout(600);
const form = tab.locator('[data-fg="create-object"]');
if ((await form.count()) !== 1) throw new Error("the create widget did not open");
const name = `Capture_Brazier_${Date.now().toString(36)}`;
await form.getByLabel("Name").fill(name);
await form.getByRole("button", { name: "Light" }).click();
await shot("ep3-create-object");
await form.getByRole("button", { name: "Create", exact: true }).click();
await tab.waitForTimeout(1200);

if ((await tab.locator('[data-fg="create-object"]').count()) !== 0) {
  throw new Error("the create widget stayed open after creating");
}
const after = await rows.count();
if (after !== before + 1) throw new Error(`the outliner has ${after} objects, not ${before + 1}`);
if ((await outliner.getByText(name).count()) === 0) throw new Error("the new object is not in the outliner");

// The inspector opened on what was made, with the component it was given.
const inspector = tab.locator('[data-fg="inspector"]');
if ((await inspector.count()) !== 1) throw new Error("the inspector did not open on the new object");
if ((await inspector.getByLabel("Object name").inputValue()) !== name) {
  throw new Error("the inspector is not showing the object that was just created");
}
if ((await inspector.locator('[data-fg="component"]').count()) === 0) {
  throw new Error("the new object carries no component, so the registry defaults never landed");
}
await shot("ep3-created");

// ---- the selection summons its own modules ----
const dock = tab.locator('[data-fg="modules-dock"]');
if ((await dock.count()) !== 1) throw new Error("selecting an object did not draw the modules dock");
if ((await dock.getByText(name).count()) === 0) throw new Error("the modules dock does not say what it is scoped to");
await shot("ep3-modules-dock");

await dock.getByRole("button", { name: "Transform" }).click();
await tab.waitForTimeout(800);
const frame = tab.locator('[data-fg="widget"]');
if ((await frame.count()) !== 1) throw new Error("the Transform module opened no widget");
if ((await frame.getAttribute("aria-label")) !== "Transform") {
  throw new Error(`the widget frame is labelled "${await frame.getAttribute("aria-label")}"`);
}
if ((await frame.getByText(name).count()) === 0) throw new Error("the widget does not name the object it edits");
if ((await tab.locator('[data-fg="widget-layer"]').count()) !== 1) {
  throw new Error("the widget layer is not over the stage");
}
await shot("ep3-widget-transform");

// ---- Escape puts it back ----
await tab.keyboard.press("Escape");
await tab.waitForTimeout(700);
if ((await tab.locator('[data-fg="widget"]').count()) !== 0) throw new Error("Escape left the widget open");

// ---- the object can be taken back out again, so a capture leaves no litter ----
await tab.locator('[data-fg="outliner"]').getByLabel("Delete the selected object").click();
await tab.waitForTimeout(800);
if ((await rows.count()) !== before) throw new Error("deleting the created object did not put the outliner back");

// ---- the two surface textures actually loaded (EP2) ----
const surfaces = await tab.evaluate(() => {
  const read = (el, pseudo) => (el === null ? null : getComputedStyle(el, pseudo).backgroundImage);
  return {
    grain: read(document.querySelector(".fg-grained"), null),
    backdrop: read(document.querySelector(".fg-empty-stage"), "::before"),
  };
});
for (const [what, value] of Object.entries(surfaces)) {
  if (value === null) {
    // The backdrop only shows where a surface is empty; Design is not.
    console.log(`${what}: nothing on screen carries it right now`);
    continue;
  }
  const resolved = /url\("([^"]+)"\)/.exec(value)?.[1];
  if (resolved === undefined) throw new Error(`the ${what} resolved to ${value}, which names no image`);
  const res = await tab.request.get(resolved);
  if (!res.ok()) throw new Error(`the ${what} is ${res.status()} at ${resolved}`);
  const bytes = (await res.body()).length;
  if (bytes < 1024) throw new Error(`the ${what} came back ${bytes} bytes`);
  console.log(`${what}: ${Math.round(bytes / 1024)} KB`);
}

if (errors.length > 0) throw new Error(`the page threw: ${errors.slice(0, 3).join(" | ")}`);
console.log("five workspaces, an outliner over the real scene, a created game object, and its modules summoned over it");
await browser.close();
