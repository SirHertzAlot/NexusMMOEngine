/**
 * The shared primitives, across four workspaces (slice EU18).
 *
 * `EU12`–`EU16` ported the editor's chrome. The panels inside it kept
 * the shapes and sizes of the twelve primitives in `ui/components.tsx`
 * — 40px pill buttons, 6px radii, 14px text — so the chrome read as the
 * reference and the panel interiors did not. This shoots four
 * workspaces that between them mount most of those primitives, so the
 * change can be looked at rather than argued about.
 *
 * It asserts what a picture cannot: that the primitives are reading the
 * language's own metrics rather than their old fixed ones. A radius or
 * a control height that still comes back as the shadcn default fails
 * the run, because that is exactly the thing a screenshot at a glance
 * will not catch.
 *
 * Start the editor first:
 *   npm run dev --workspace apps/editor
 *   node apps/editor/src/ui/forge/capture-primitives.mjs [outDir] [url] [tag]
 *
 * `tag` is the filename suffix: pass `before` on the commit before the
 * change and `after` on the one after, which is how the pair is made.
 *
 * Needs playwright. Set CHROMIUM_PATH where Playwright's own browser
 * download is not on the machine.
 */

import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

const outDir = process.argv[2] ?? "/mnt/project-files/marketing/editor-ui-2026";
const url = process.argv[3] ?? "http://127.0.0.1:5173/";
const tag = process.argv[4] ?? "after";
mkdirSync(outDir, { recursive: true });

/**
 * [name, the workspace, the widget to summon].
 *
 * `EP1` replaced the mode tabs and the workspace strip these used to
 * press with five workspaces and a widget layer, so the same four
 * panels are reached by summoning them. The panels themselves are
 * unchanged, which is what keeps the before/after pair comparable.
 */
const SHOTS = [
  ["tables", "Design", "Data grids"],
  ["database", "Design", "Data grid"],
  ["modules", "Design", "Modules"],
  ["release", "Runtime", "Pipeline"],
];

const browser = await chromium.launch({
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const tab = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
const errors = [];
tab.on("pageerror", (e) => errors.push(e.message));
await tab.goto(url, { waitUntil: "networkidle", timeout: 60_000 });
await tab.waitForTimeout(2500);

let measured = null;
for (const [name, workspace, widget] of SHOTS) {
  await tab.keyboard.press("Escape");
  await tab.getByRole("navigation", { name: "Workspaces" }).getByRole("button", { name: workspace, exact: true }).click();
  await tab.waitForTimeout(600);
  await tab.getByRole("button", { name: "All widgets" }).click();
  await tab.waitForTimeout(350);
  await tab.getByRole("menuitem", { name: widget, exact: true }).click();
  await tab.waitForTimeout(1800);
  await tab.screenshot({ path: resolve(outDir, `eu18-${name}-${tag}.png`) });
  console.log(`wrote eu18-${name}-${tag}.png`);
  // The tables widget is the one that mounts all three controls at
  // once, so it is where they are measured.
  if (name === "tables") measured = await metricsOf(tab);
}

// ---- the primitives read the language, not their own fixed metrics ----
// Only on the `after` run: on `before` these are expected to be the old
// values, which is the point of taking the pair.
if (tag === "after") {
  if (measured === null) throw new Error("the tables panel never came up, so nothing was measured");
  const { token, ...controls } = measured;
  for (const [what, m] of Object.entries(controls)) {
    if (m === null) throw new Error(`no ${what} rendered in the tables panel, so the metrics went unchecked`);
    if (m.radius !== token.radius && m.radius !== token.chip) {
      throw new Error(`the ${what} has a ${m.radius}px radius; the language says ${token.radius} or ${token.chip}`);
    }
    if (m.height > 28) throw new Error(`the ${what} is ${m.height}px tall, which is the old control height`);
    if (m.font > token.body + 1) {
      throw new Error(`the ${what} is set at ${m.font}px; the language's body size is ${token.body}`);
    }
  }
  console.log(
    `primitives read the language: radius ${token.radius}/${token.chip}px, body ${token.body}px, ` +
      `button ${controls.button.height}px, input ${controls.input.height}px, select ${controls.select.height}px`,
  );
}

if (errors.length > 0) throw new Error(`page errors: ${errors.join(" | ")}`);
await browser.close();

/** What the three controls a panel is mostly made of actually rendered as. */
async function metricsOf(page) {
  return page.evaluate(() => {
    const px = (v) => Math.round(parseFloat(v));
    const probe = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const s = getComputedStyle(el);
      return { radius: px(s.borderTopLeftRadius), height: px(s.height), font: px(s.fontSize) };
    };
    const root = getComputedStyle(document.documentElement);
    return {
      token: {
        radius: px(root.getPropertyValue("--fg-radius")),
        chip: px(root.getPropertyValue("--fg-radius-chip")),
        body: px(root.getPropertyValue("--fg-body-size")),
      },
      button: probe('[data-fg="button"]'),
      input: probe('[data-fg="input"]'),
      select: probe('[data-fg="select"]'),
    };
  });
}
