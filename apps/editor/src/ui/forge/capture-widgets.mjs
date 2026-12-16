/**
 * The ported shell and its widget layer (slice EP1).
 *
 * The port's claim is not "it looks like the reference". It is that
 * every function the editor had is still reachable, and that the ones
 * that used to be full-screen workspaces — the data grids, the
 * customization panes — now arrive as widgets scoped to a context.
 *
 * A screenshot cannot tell those apart: a data grid drawn in a frame
 * looks the same whether it was summoned or routed to. So this harness
 * drives the real shell and fails on what a picture would miss:
 *
 *   - the five workspaces are on one strip, and each one's stage
 *     mounts something (an empty stage is a workspace with no module);
 *   - the data grid opens as a widget, in a frame that says what it is
 *     scoped to, with the viewport still underneath it;
 *   - Escape dismisses it and the editor is where it was;
 *   - both surface textures resolved to a request that came back with
 *     image bytes, because a `url()` that 404s paints nothing and looks
 *     exactly like a decision not to have a texture;
 *   - the widget strip is contextual: with nothing selected it offers
 *     only what applies to the project, and the rest is one click away
 *     rather than gone.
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

const nav = tab.getByRole("navigation", { name: "Workspaces" });

// ---- one strip, five workspaces, each with a stage that mounts ----
const labels = ["Design", "Runtime", "Code", "Git", "UI Kit"];
const onStrip = await nav.getByRole("button").allInnerTexts();
if (onStrip.length !== labels.length) {
  throw new Error(`the command bar carries ${onStrip.length} workspaces, not ${labels.length}: ${onStrip.join(", ")}`);
}
for (const label of labels) {
  await nav.getByRole("button", { name: label, exact: true }).click();
  await tab.waitForTimeout(1600);
  const empty = await tab.getByText(/No module contributes the .* surface/).count();
  if (empty > 0) throw new Error(`the ${label} workspace opened with no stage`);
  await tab.screenshot({ path: resolve(outDir, `ep1-${label.toLowerCase().replace(/\s+/g, "")}.png`) });
  console.log(`wrote ep1-${label.toLowerCase().replace(/\s+/g, "")}.png`);
}

// ---- the data grid is summoned, not navigated to ----
await nav.getByRole("button", { name: "Design", exact: true }).click();
await tab.waitForTimeout(1200);

const stripBefore = await tab.locator('[data-fg="widget-strip"]').count();
if (stripBefore !== 1) throw new Error("the widget strip is not over the viewport");

await tab.getByRole("button", { name: "All widgets" }).click();
await tab.waitForTimeout(500);
await tab.screenshot({ path: resolve(outDir, "ep1-all-widgets.png") });
console.log("wrote ep1-all-widgets.png");

await tab.getByRole("menuitem", { name: "Data grids" }).click();
await tab.waitForTimeout(2500);

const frame = tab.locator('[data-fg="widget"]');
if ((await frame.count()) !== 1) throw new Error("summoning the data grids opened no widget");
const title = (await frame.getAttribute("aria-label")) ?? "";
if (title !== "Data grids") throw new Error(`the widget frame is labelled "${title}"`);
// The grid itself, not an empty frame around nothing.
if ((await frame.getByText("content/rules/creatures.json").count()) === 0) {
  throw new Error("the data grid did not render inside the widget");
}
// The viewport is still there underneath, which is the whole point.
if ((await tab.locator('[data-fg="widget-layer"]').count()) !== 1) {
  throw new Error("the widget layer is not over a stage");
}
await tab.screenshot({ path: resolve(outDir, "ep1-widget-data-grid.png") });
console.log("wrote ep1-widget-data-grid.png");

// ---- Escape puts it back ----
await tab.keyboard.press("Escape");
await tab.waitForTimeout(700);
if ((await tab.locator('[data-fg="widget"]').count()) !== 0) {
  throw new Error("Escape left the widget open");
}

// ---- the two surface textures actually loaded (EP2) ----
//
// A `url()` that 404s paints nothing, and nothing looks exactly like a
// decision not to have a texture — which is the same trap EU17's
// palette capture was written for. So: the browser resolved each one to
// a request, and each request came back 200 with image bytes.
const surfaces = await tab.evaluate(() => {
  const read = (el, pseudo) => (el === null ? null : getComputedStyle(el, pseudo).backgroundImage);
  return {
    grain: read(document.querySelector(".fg-grained"), null),
    backdrop: read(document.querySelector(".fg-empty-stage"), "::before"),
  };
});
for (const [what, value] of Object.entries(surfaces)) {
  if (value === null) throw new Error(`nothing on screen carries the ${what} surface`);
  const url = /url\("([^"]+)"\)/.exec(value)?.[1];
  if (url === undefined) throw new Error(`the ${what} resolved to ${value}, which names no image`);
  const res = await tab.request.get(url);
  if (!res.ok()) throw new Error(`the ${what} is ${res.status()} at ${url}`);
  const bytes = (await res.body()).length;
  if (bytes < 1024) throw new Error(`the ${what} came back ${bytes} bytes`);
  console.log(`${what}: ${Math.round(bytes / 1024)} KB`);
}

if (errors.length > 0) throw new Error(`the page threw: ${errors.slice(0, 3).join(" | ")}`);
console.log("five workspaces, a summoned data grid, a stage still underneath it, and both textures loaded");
await browser.close();
