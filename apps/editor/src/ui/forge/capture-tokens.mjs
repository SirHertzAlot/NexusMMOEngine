/**
 * The semantic colour tokens, in both themes (slice EU11).
 *
 * EU11 replaced 96 hand-written colours in the editor's panels with the
 * `--m3-*` token each one was spelling out, and added the four the editor
 * had been writing by hand because no token existed. A hand-written colour
 * cannot follow a theme, so the proof is this: the same tokens, rendered
 * from the SHIPPED stylesheets — `app.css` through the editor's own
 * Tailwind build, and `forge.css` on top — once per theme.
 *
 * Run: node apps/editor/src/ui/forge/capture-tokens.mjs [outDir]
 * Default outDir: /mnt/project-files/marketing/editor-ui-2026
 *
 * Needs playwright. Set CHROMIUM_PATH when Playwright's own browser
 * download is not on the machine.
 */

import { chromium } from "playwright";
import http from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const editorRoot = resolve(here, "..", "..", "..");
const repoRoot = resolve(editorRoot, "..", "..");
const outDir = process.argv[2] ?? "/mnt/project-files/marketing/editor-ui-2026";
mkdirSync(outDir, { recursive: true });

const css = execFileSync(
  resolve(repoRoot, "node_modules/.bin/tailwindcss"),
  ["-c", resolve(editorRoot, "tailwind.config.js"), "-i", resolve(editorRoot, "src/app.css"), "--minify"],
  { cwd: editorRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
const forgeCss = readFileSync(resolve(editorRoot, "src/forge.css"), "utf8");

/** [token, what the editor used to write instead, where]. "" where nothing did. */
const ROWS = [
  ["--m3-error", "#FFB4AB", "21 panels' error text"],
  ["--m3-error-container", "#93000A", "a failed run's banner"],
  ["--m3-success", "#9CD67D / #6FCF97", "every green tick in the editor"],
  ["--m3-success-container", "#1F5110", "a move's chain window"],
  ["--m3-on-success-container", "#d7f8c3", "NEW: text on that green"],
  ["--m3-warning", "#E8A33D", "NEW: eight panels' amber"],
  ["--m3-warning-container", "", "NEW: a move's branch window"],
  ["--m3-primary", "#B9C3FF / #38bdf8 / #0ea5e9", "links, graph edges, ports"],
  ["--m3-primary-container", "#36449A / #1e3a5f", "the live state, an enter node"],
  ["--m3-primary-bright", "#7f8cff", "NEW: the middle of the brand gradient"],
  ["--m3-tertiary", "#FFB59A / #fbbf24", "a selection, a replay marker"],
  ["--m3-secondary-container", "#434659 / #3a3355", "a move's advance window"],
  ["--m3-on-surface", "#E3E1E9 / #f1f5f9", "node labels, SVG text"],
  ["--m3-on-surface-variant", "#C6C5D0 / #94a3b8", "the line under a label"],
  ["--m3-outline", "#90909A", "graph arrowheads"],
  ["--m3-outline-variant", "#46464F / #2a2b31 / #475569", "every table rule"],
  ["--m3-inverse-on-surface", "#2F3036", "NEW: text on a light chip"],
  ["--m3-surface-2", "#1e293b", "a node's body"],
  ["--m3-surface-3", "#292A2F / #27272a", "an idle state, a structural node"],
];

const panel = (theme, label) => `
<section ${theme ? `data-theme="${theme}"` : ""} style="background:var(--m3-surface);padding:20px 22px;width:560px">
  <h1 style="font:600 14px var(--m3-font-ui, system-ui);color:var(--m3-on-surface);margin:0 0 2px">${label}</h1>
  <p style="font:12px var(--m3-font-ui, system-ui);color:var(--m3-on-surface-variant);margin:0 0 14px">
    Same markup, same tokens. Only the stylesheet below it changed.</p>
  ${ROWS.map(
    ([name, was, where]) => `
  <div style="display:flex;align-items:center;gap:10px;padding:3px 0">
    <span style="width:46px;height:22px;border-radius:5px;background:var(${name});border:1px solid var(--m3-outline-variant);flex:none"></span>
    <span style="font:12px var(--m3-font-mono, monospace);color:var(--m3-on-surface);width:210px">${name}</span>
    <span style="font:11px var(--m3-font-ui, system-ui);color:var(--m3-on-surface-variant);flex:1">${where}</span>
    <span style="font:10px var(--m3-font-mono, monospace);color:var(--m3-outline);width:150px;text-align:right">${was || "—"}</span>
  </div>`,
  ).join("")}
</section>`;

const page = `<!doctype html><html><head><meta charset="utf-8">
<style>${css}</style><style>${forgeCss}</style>
<style>html,body{margin:0;background:#05080e}</style>
</head><body>
<div id="m3">${panel("", "Material 3 — the editor's default theme")}</div>
<div id="forge">${panel("forge", "Forge — the theme from the second mockup")}</div>
</body></html>`;

const server = http.createServer((_req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(page);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({
  args: ["--no-sandbox"],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const tab = await browser.newPage({ viewport: { width: 600, height: 900 }, deviceScaleFactor: 2 });
await tab.goto(url, { waitUntil: "networkidle" });

for (const [id, file] of [
  ["#m3", "eu11-tokens-m3.png"],
  ["#forge", "eu11-tokens-forge.png"],
]) {
  await tab.locator(id).screenshot({ path: resolve(outDir, file) });
  console.log(`wrote ${resolve(outDir, file)}`);
}

await browser.close();
server.close();
