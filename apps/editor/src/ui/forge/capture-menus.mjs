/**
 * The menu bar is gone, and nothing went with it (slice EU15).
 *
 * Shoots the REAL running editor and checks the two halves of that
 * claim:
 *
 *   - the top row no longer has a `File / Edit / View / Window / Help`
 *     menu, and still has what the mockups do have — the product mark,
 *     the search and the profile;
 *   - every item `ui/menu-map.ts` sends to the command palette can
 *     actually be found there, by typing what the map says to type.
 *
 * The second half is the one that matters. A map is a promise, and a
 * promise about a UI is worth what a person gets when they look for the
 * thing: the unit test proves the map is complete, this proves it is
 * true.
 *
 * Start the editor first:
 *   npm run dev --workspace apps/editor
 *   node apps/editor/src/ui/forge/capture-menus.mjs [outDir] [url]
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

/**
 * What a person would type for each palette item, and the command the
 * palette must offer. Only the items that are reachable with no document
 * open: the rest need a panel holding one, and the unit test covers that
 * they are mapped.
 */
const LOOK_FOR = [
  ["new scene", "New scene"],
  ["open scene", "Open scene"],
  ["keyboard", "Keyboard shortcuts"],
  ["about", "About the editor"],
  ["reset layout", "Reset layout"],
  ["fullscreen", "Toggle fullscreen"],
  ["left dock", "the left dock"],
];

const browser = await chromium.launch({
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const tab = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
const errors = [];
tab.on("pageerror", (e) => errors.push(e.message));
await tab.goto(url, { waitUntil: "networkidle", timeout: 60_000 });
await tab.waitForTimeout(2500);

// ---- the menus are gone ----------------------------------------------
// A product menu is a button that opens one, so that is what is looked
// for rather than the word: the transport's own Edit button says "Edit"
// too, and it is a mode, not a menu.
const menuButtons = await tab.$$eval('button[aria-haspopup="menu"]', (els) =>
  els.map((e) => (e.textContent ?? "").trim()),
);
for (const menu of ["File", "Edit", "View", "Window", "Help"]) {
  if (menuButtons.includes(menu)) throw new Error(`the ${menu} menu is still on the top row`);
}
const menus = await tab.$$('menu[aria-label$=" menu"]');
if (menus.length > 0) throw new Error(`${menus.length} product menu(s) still mount`);

// ---- and what the mockups keep is still there ------------------------
for (const [what, selector] of [
  ["the product mark", '[aria-label="Nexus editor"]'],
  ["the search", 'button[title^="Command search"]'],
  ["the mode tabs", 'nav[aria-label="Modes"]'],
]) {
  if ((await tab.$(selector)) === null) throw new Error(`${what} went with the menus`);
}
await tab.screenshot({ path: resolve(outDir, "eu15-top-row.png"), clip: { x: 0, y: 0, width: 1600, height: 230 } });

// ---- every mapped palette item is findable ---------------------------
for (const [typed, expect] of LOOK_FOR) {
  await tab.keyboard.press("Control+KeyK");
  await tab.waitForTimeout(200);
  const box = tab.locator('input[placeholder], [role="dialog"] input').first();
  await box.fill(typed);
  await tab.waitForTimeout(250);
  const hits = await tab.$$eval("li button", (els) => els.map((e) => (e.textContent ?? "").trim()));
  const found = hits.some((h) => h.toLowerCase().includes(expect.toLowerCase()));
  if (!found) {
    throw new Error(
      `typing "${typed}" offers no "${expect}" — the map promises it does. Got: ${hits.slice(0, 6).join(" | ")}`,
    );
  }
  await tab.keyboard.press("Escape");
  await tab.waitForTimeout(150);
}
console.log(`${LOOK_FOR.length} palette items found by typing what the map says`);

// One still of the palette with the File menu's items in it.
await tab.keyboard.press("Control+KeyK");
await tab.waitForTimeout(200);
await tab.locator('input[placeholder], [role="dialog"] input').first().fill("scene");
await tab.waitForTimeout(300);
await tab.screenshot({ path: resolve(outDir, "eu15-palette.png"), clip: { x: 400, y: 60, width: 800, height: 420 } });
console.log(`wrote ${resolve(outDir, "eu15-top-row.png")} and eu15-palette.png`);

if (errors.length > 0) throw new Error(`page errors: ${errors.join(" | ")}`);
await browser.close();
