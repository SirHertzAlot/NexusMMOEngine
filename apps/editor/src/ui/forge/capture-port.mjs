/**
 * Captures for the editor port (roadmap EU12 and the slices after it).
 *
 * This one shoots the REAL running editor, not a preview component,
 * because what the port is about is the chrome everyone actually loads.
 * Start the dev server first, as `capture-dock.mjs` does:
 *
 *   npm run dev --workspace apps/editor      # wait for "Local:"
 *   node apps/editor/src/ui/forge/capture-port.mjs [outDir] [url]
 *
 * Default outDir: /mnt/project-files/marketing/editor-port-2026
 * Default url:    http://127.0.0.1:5173/
 *
 * It asserts its own result rather than writing whatever appears:
 *
 *   - with no `?theme=` AND a stale `m3` left in localStorage, the
 *     editor must still come up in the new language. That second half
 *     is the whole of EU12 — the old default wrote itself into storage
 *     on every load, so an install that has never been touched still
 *     carries `m3`, and a port that honoured it would hand the old
 *     chrome back to the people it is for;
 *   - the server's state must have exactly ONE home on screen. Before
 *     EU12 the toolbar said "Server idle" while the context bar said
 *     "stopped", one above the other, which is what a reskin layered
 *     over the old chrome looks like.
 *
 * Needs playwright. Set CHROMIUM_PATH where Playwright's own browser
 * download is absent.
 */

import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const outDir = process.argv[2] ?? "/mnt/project-files/marketing/editor-port-2026";
const url = process.argv[3] ?? "http://127.0.0.1:5173/";
mkdirSync(outDir, { recursive: true });

const THEME_KEY = "mmo-editor.theme";
/**
 * Every wording a chip uses for "what is the server doing" — the
 * toolbar's (left) and the context bar's (right). Matched against a
 * leaf element's WHOLE text, not against the page's prose: "running"
 * and "starting" are ordinary words and the editor says both in
 * sentences that have nothing to do with the server.
 */
const SERVER_STATE = [
  "Server idle", "Playing", "Starting…",
  "stopped", "running", "starting", "stopping", "failed",
];

const browser = await chromium.launch({
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const tab = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 2 });
const errors = [];
tab.on("pageerror", (e) => errors.push(e.message));

/** Load `at`, let the shell settle, and report what the chrome says. */
const load = async (at, stored) => {
  await tab.goto(at, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await tab.evaluate(
    ([key, value]) => {
      try {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      } catch {
        /* storage blocked: the default applies, which is what we are shooting */
      }
    },
    [THEME_KEY, stored],
  );
  await tab.goto(at, { waitUntil: "networkidle", timeout: 60_000 });
  await tab.waitForTimeout(2500);
  return tab.evaluate((words) => {
    const chips = [...document.querySelectorAll("body *")].filter(
      (el) => el.children.length === 0 && words.includes((el.textContent ?? "").trim()),
    );
    return {
      theme: document.documentElement.dataset.theme,
      serverChips: chips.length,
      chipText: chips.map((el) => (el.textContent ?? "").trim()),
    };
  }, SERVER_STATE);
};

// ------------------------------- the old token set, still pinnable by URL
// This is the comparison escape hatch, not a picture of the editor as it
// was: the duplicated chrome EU12 removed is gone from both token sets,
// because it was removed from the components rather than hidden under a
// theme. The "before" of that duplication is the shot taken on the
// commit before this one; EU16 removes this load path entirely.
const before = await load(`${url}?theme=m3`, "m3");
if (before.theme !== "m3") throw new Error(`?theme=m3 did not pin the old look: ${before.theme}`);
await tab.screenshot({ path: resolve(outDir, "port-m3-tokens.png") });
console.log(`wrote port-m3-tokens.png (server state on ${before.serverChips} chip(s): ${before.chipText.join(", ")})`);

// ------------------------------------------------ what the editor is now
const after = await load(url, "m3");
if (after.theme !== "forge") {
  throw new Error(`a stale stored m3 still won the default: data-theme=${after.theme}`);
}
if (after.serverChips !== 1) {
  throw new Error(
    `the server's state has ${after.serverChips} homes on screen, not 1 ` +
      `(${after.chipText.join(", ")}) — the old chrome is being drawn beside the new one again`,
  );
}
await tab.screenshot({ path: resolve(outDir, "port-after-eu12.png") });
console.log(`wrote port-after-eu12.png (server state on ${after.serverChips} chip: ${after.chipText.join(", ")})`);

await browser.close();

if (errors.length > 0) {
  console.error(`page errors:\n${errors.join("\n")}`);
  process.exit(1);
}
