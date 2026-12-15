/**
 * The canvases follow the stylesheet (slice EU17).
 *
 * A picture of a palette proves nothing: the colours in it could still
 * be written into the drawing code, and would look exactly the same.
 * So this loads the palette sheet twice — once as it is, once with
 * three tokens overridden before the page runs — and fails unless the
 * canvas and the swatches came out different the second time. That is
 * the whole claim of EU17 stated as something that can fail: **the
 * stylesheet, not the TypeScript, decides what gets drawn.**
 *
 * It also fails on any name the stylesheet does not declare, which the
 * source test cannot see: a declaration can exist in the file and still
 * not reach the element the drawing code asks.
 *
 * Run: node apps/editor/src/ui/forge/capture-palette.mjs [outDir]
 * Default outDir: /mnt/project-files/marketing/editor-port-2026
 *
 * Needs esbuild and playwright. Set CHROMIUM_PATH where Playwright's own
 * browser download is not on the machine.
 */

import { chromium } from "playwright";
import { build } from "esbuild";
import http from "node:http";
import { createHash } from "node:crypto";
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
  entryPoints: [resolve(here, "palette-sheet.tsx")],
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  target: "chrome120",
  loader: { ".tsx": "tsx", ".ts": "ts", ".css": "css", ".woff2": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"' },
  absWorkingDir: repoRoot,
  outdir: resolve(repoRoot, "tmp_forge_eu17_palette"),
  logLevel: "warning",
});
const js = bundled.outputFiles.find((f) => !f.path.endsWith(".css"))?.text ?? "";
if (!js) throw new Error("palette sheet bundle came out empty");

const css = execFileSync(
  resolve(repoRoot, "node_modules/.bin/tailwindcss"),
  ["-c", resolve(editorRoot, "tailwind.config.js"), "-i", resolve(editorRoot, "src/app.css"), "--minify"],
  { cwd: editorRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
const forgeCss = readFileSync(resolve(editorRoot, "src/forge.css"), "utf8");

/**
 * The override is served, not injected. The page's own script runs
 * before any load event and the palette is read once and cached, so a
 * style added from the test side always arrives too late; served after
 * forge.css it is simply part of the stylesheet, which is the thing
 * under test anyway.
 */
const page = (override) => `<!doctype html><html><head><meta charset="utf-8">
<style>${css}</style><style>${forgeCss}</style>
${override === null ? "" : `<style>:root{${Object.entries(override).map(([k, v]) => `${k}:${v}`).join(";")}}</style>`}
<style>html,body{margin:0;background:#05080e}</style>
</head><body><div id="root"></div><script>${js}</script></body></html>`;

const server = http.createServer((req, res) => {
  const query = new URL(req.url, "http://x").searchParams.get("o");
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(page(query === null ? null : JSON.parse(Buffer.from(query, "base64url").toString())));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({
  args: ["--no-sandbox"],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});

/** Three colours changed to something nobody would choose. */
const OVERRIDE = {
  "--fg-mark-spawn": "#ff00ff",
  "--fg-cat-housing": "#00ff00",
  "--fg-plot-bg": "#3b0a0a",
};

async function load(override) {
  const tab = await browser.newPage({ viewport: { width: 1180, height: 620 }, deviceScaleFactor: 2 });
  const errors = [];
  tab.on("pageerror", (e) => errors.push(e.message));
  const at = override === null ? url : `${url}?o=${Buffer.from(JSON.stringify(override)).toString("base64url")}`;
  await tab.goto(at, { waitUntil: "networkidle" });
  await tab.waitForSelector('[data-shot="canvas"]');
  await tab.waitForFunction(() => globalThis.__paletteProblems !== undefined);
  await tab.waitForTimeout(250);
  const problems = await tab.evaluate(() => globalThis.__paletteProblems);
  const values = await tab.evaluate(() => globalThis.__paletteValues);
  const canvas = await tab.evaluate(() => document.querySelector('[data-shot="canvas"]').toDataURL());
  return { tab, errors, problems, values, canvas: createHash("sha256").update(canvas).digest("hex").slice(0, 12) };
}

// ---- as it is ---------------------------------------------------------
const plain = await load(null);
if (plain.problems.length > 0) {
  throw new Error(`forge.css does not declare: ${plain.problems.join(" | ")}`);
}
const empty = Object.entries(plain.values).filter(([, v]) => v === "");
if (empty.length > 0) throw new Error(`these read back empty: ${empty.map(([k]) => k).join(", ")}`);
await plain.tab.locator('[data-shot="sheet"]').screenshot({ path: resolve(outDir, "eu17-palette-sheet.png") });
console.log(`wrote eu17-palette-sheet.png — ${Object.keys(plain.values).length} colours, no problems`);

// ---- with three of them overridden ------------------------------------
const changed = await load(OVERRIDE);
if (changed.problems.length > 0) throw new Error(`overridden load has problems: ${changed.problems.join(" | ")}`);
if (changed.canvas === plain.canvas) {
  throw new Error("the canvas is identical with three tokens overridden, so it is not reading the stylesheet");
}
for (const [id, token] of [["mark-spawn", "--fg-mark-spawn"], ["district-housing", "--fg-cat-housing"], ["plot-bg", "--fg-plot-bg"]]) {
  if (changed.values[id] === plain.values[id]) {
    throw new Error(`${id} ignored ${token}: still ${plain.values[id]}`);
  }
}
// Everything else has to be untouched: an override of three names that
// moves a fourth colour means something is deriving a colour it should
// be reading.
const strays = Object.keys(plain.values).filter(
  (id) => !["mark-spawn", "district-housing", "plot-bg"].includes(id) && changed.values[id] !== plain.values[id],
);
if (strays.length > 0) throw new Error(`overriding three colours moved others: ${strays.join(", ")}`);
await changed.tab.locator('[data-shot="sheet"]').screenshot({ path: resolve(outDir, "eu17-palette-overridden.png") });
console.log(
  `wrote eu17-palette-overridden.png — canvas ${plain.canvas} became ${changed.canvas} from the stylesheet alone`,
);

const errors = [...plain.errors, ...changed.errors];
if (errors.length > 0) throw new Error(`page errors: ${errors.join(" | ")}`);

await browser.close();
server.close();
