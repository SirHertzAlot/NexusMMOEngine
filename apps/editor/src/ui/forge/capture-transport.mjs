/**
 * The transport, in every state the server can be in (slice EU14).
 *
 * Shoots the REAL `ForgeTransport` component — the one the toolbar
 * mounts — once per server state, and asserts its own result rather
 * than trusting the picture:
 *
 *   - the mode label has to change between states, because a transport
 *     that says EDIT MODE while the game runs is the duplication EU12
 *     set out to remove, in a new place;
 *   - every disabled button has to carry a reason, which is the habit
 *     the old toolbar's grey icons did not have;
 *   - step has to be off while running and on while paused.
 *
 * Run: node apps/editor/src/ui/forge/capture-transport.mjs [outDir]
 * Default outDir: /mnt/project-files/marketing/editor-port-2026
 *
 * Needs esbuild and playwright. Set CHROMIUM_PATH where Playwright's own
 * browser download is not on the machine.
 */

import { chromium } from "playwright";
import { build } from "esbuild";
import http from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const editorRoot = resolve(here, "..", "..", "..");
const repoRoot = resolve(editorRoot, "..", "..");
const outDir = process.argv[2] ?? "/mnt/project-files/marketing/editor-port-2026";
mkdirSync(outDir, { recursive: true });

const bundled = await build({
  entryPoints: [resolve(here, "transport.tsx")],
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  target: "chrome120",
  loader: { ".tsx": "tsx", ".ts": "ts", ".css": "css", ".woff2": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"' },
  absWorkingDir: repoRoot,
  outdir: resolve(repoRoot, "tmp_forge_eu14_preview"),
  logLevel: "warning",
});
const js = bundled.outputFiles.find((f) => !f.path.endsWith(".css"))?.text ?? "";
if (!js) throw new Error("transport bundle came out empty");

const css = execFileSync(
  resolve(repoRoot, "node_modules/.bin/tailwindcss"),
  ["-c", resolve(editorRoot, "tailwind.config.js"), "-i", resolve(editorRoot, "src/app.css"), "--minify"],
  { cwd: editorRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
const forgeCss = readFileSync(resolve(editorRoot, "src/forge.css"), "utf8");

const page = `<!doctype html><html><head><meta charset="utf-8">
<style>${css}</style><style>${forgeCss}</style>
<style>html,body{margin:0;background:#05080e}</style>
</head><body data-theme="forge"><div id="root"></div><script>${js}</script></body></html>`;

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
const tab = await browser.newPage({ viewport: { width: 980, height: 560 }, deviceScaleFactor: 2 });
const errors = [];
tab.on("pageerror", (e) => errors.push(e.message));
await tab.goto(url, { waitUntil: "networkidle" });
await tab.waitForSelector('[data-shot="transport"]');
await tab.waitForFunction(() => window.__transportReady === true);
await tab.waitForTimeout(200);

// The five mode labels, in the order the preview stacks them.
const labels = await tab.$$eval('[data-shot="transport"] [aria-label^="Mode: "]', (els) =>
  els.map((e) => e.textContent.trim()),
);
if (labels.length !== 5) throw new Error(`expected five transports, found ${labels.length}`);
if (new Set(labels).size !== 5) throw new Error(`the label does not follow the state: ${labels.join(", ")}`);

// Every button that is off has to say why. "—" is how the editor's
// menus have always written a reason, so that is what is looked for.
const unexplained = await tab.$$eval('[data-shot="transport"] button[disabled]', (els) =>
  els.map((e) => e.getAttribute("aria-label") ?? "").filter((l) => !l.includes("—")),
);
if (unexplained.length > 0) throw new Error(`buttons off with no reason: ${unexplained.join(" | ")}`);

// Step: off while running, on while paused. Rows 3 and 4 of the preview.
const step = await tab.$$eval('[data-shot="transport"] button[aria-label^="Step"]', (els) =>
  els.map((e) => e.disabled),
);
if (step[2] !== true || step[3] !== false) throw new Error(`step is wrong while running/paused: ${step.join(", ")}`);

await tab.locator('[data-shot="transport"]').screenshot({ path: resolve(outDir, "eu14-transport-states.png") });
console.log(`wrote ${resolve(outDir, "eu14-transport-states.png")}`);
console.log(`labels: ${labels.join(" · ")}`);
if (errors.length > 0) throw new Error(`page errors: ${errors.join(" | ")}`);

await browser.close();
server.close();
