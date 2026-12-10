/**
 * Box-select captures for slice EB2b.
 *
 * The page is the real `ScenesPanel` over the editor host's own route
 * handlers, exactly as `capture-scenes.mjs` builds it, and the drag is a
 * real pointer drag driven through the browser — press, move, release —
 * not a call into the component. So the rectangle in the frames is the one
 * `SceneView` reported and the panel drew, and the "N nodes selected"
 * line under it is what `applyMarquee` made of the hits.
 *
 * It also asserts: a drag that selects nothing would fail the run rather
 * than write a picture of an empty rectangle.
 *
 * Run: node apps/editor/src/ui/forge/capture-box-select.mjs [outDir]
 * Default outDir: /mnt/project-files/marketing/editor-ui-2026
 *
 * Needs esbuild, playwright, ffmpeg and a Chromium that can give WebGL
 * (SwiftShader is fine). Set CHROMIUM_PATH where Playwright's own browser
 * download is absent.
 */

import { build } from "esbuild";
import { chromium } from "playwright";
import http from "node:http";
import { mkdirSync, readFileSync, existsSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const editorRoot = resolve(here, "..", "..", "..");
const repoRoot = resolve(editorRoot, "..", "..");
const outDir = process.argv[2] ?? "/mnt/project-files/marketing/editor-ui-2026";
const SCENE = process.env.SCENE ?? "test-arena";
const frameDir = resolve(repoRoot, "tmp_forge_eb2b_frames");
mkdirSync(outDir, { recursive: true });
rmSync(frameDir, { recursive: true, force: true });
mkdirSync(frameDir, { recursive: true });

const dist = (file) => {
  const path = resolve(editorRoot, "dist/src", file);
  if (!existsSync(path)) throw new Error("build the editor first: npm run build:lib --workspace=@mmo-engine/editor");
  return pathToFileURL(path).href;
};
const { handleScenesRoute } = await import(dist("scenes-host.js"));
const { handleContentRoute } = await import(dist("scene-play.js"));
const { handleSceneVisualsRoute } = await import(dist("scene-visuals-host.js"));

// ------------------------------------------------------------------ bundle

const bundled = await build({
  entryPoints: [resolve(here, "scenes.tsx")],
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  target: "chrome120",
  loader: { ".tsx": "tsx", ".ts": "ts", ".css": "css", ".woff2": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"' },
  absWorkingDir: repoRoot,
  outdir: resolve(repoRoot, "tmp_forge_eb2b_preview"),
  logLevel: "warning",
});
const js = bundled.outputFiles.find((f) => !f.path.endsWith(".css"))?.text ?? "";
if (!js) throw new Error("scenes bundle came out empty");

const css = execFileSync(
  resolve(repoRoot, "node_modules/.bin/tailwindcss"),
  ["-c", resolve(editorRoot, "tailwind.config.js"), "-i", resolve(editorRoot, "src/app.css"), "--minify"],
  { cwd: editorRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
const forgeCss = readFileSync(resolve(editorRoot, "src/forge.css"), "utf8");

const page = `<!doctype html><html><head><meta charset="utf-8">
<style>${css}</style><style>${forgeCss}</style>
<style>html,body{margin:0;background:#05080e;overflow:hidden}</style>
</head><body><div id="root"></div><script>${js}</script></body></html>`;

// ------------------------------------------------- serve, with real routes

const readBody = (req) =>
  new Promise((ok) => {
    let text = "";
    req.on("data", (c) => (text += c));
    req.on("end", () => ok(text || undefined));
  });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const fontMatch = /^\/fonts\/([a-z0-9.-]+\.woff2)$/.exec(url.pathname);
  if (fontMatch) {
    const file = resolve(editorRoot, "src/fonts", fontMatch[1]);
    if (existsSync(file)) {
      res.writeHead(200, { "content-type": "font/woff2" });
      res.end(readFileSync(file));
      return;
    }
    res.writeHead(404).end();
    return;
  }
  if (url.pathname.startsWith("/api/")) {
    const method = req.method ?? "GET";
    const body = method === "GET" ? undefined : await readBody(req);
    const reply =
      handleScenesRoute(repoRoot, method, url.pathname, body) ??
      handleContentRoute(repoRoot, method, url.pathname) ??
      handleSceneVisualsRoute(repoRoot, method, url.pathname);
    const answer = reply ?? { status: 404, body: { ok: false, error: "not served by the capture host" } };
    res.writeHead(answer.status, { "content-type": "application/json" });
    res.end(JSON.stringify(answer.body));
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(page);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/`;

// ------------------------------------------------------------------- shoot

const browser = await chromium.launch({
  args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const tab = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
const errors = [];
tab.on("pageerror", (e) => errors.push(e.message));
await tab.goto(url, { waitUntil: "networkidle" });
await tab.waitForSelector('[data-shot="scenes"]');
await tab.waitForFunction(() => window.__scenesReady === true);

const shot = tab.locator('[data-shot="scenes"]');
await tab.getByLabel("Open scene").selectOption(SCENE);
await tab.waitForTimeout(1200);

// Select is the tool that frees the left button; the rectangle only exists
// there, so the capture presses it rather than assuming the default.
await tab.getByRole("button", { name: "Select", exact: true }).click();
await tab.waitForTimeout(150);

const canvas = await tab.locator('[data-testid="scene-viewport"] canvas').boundingBox();
if (!canvas) throw new Error("the viewport canvas has no box: is WebGL off?");
const count = () => tab.getByTestId("selection-count").innerText();

let frame = 0;
/** Was the rectangle on screen in the frame that was kept? */
let drawn = false;

/** A drag over the canvas, filmed: the frames are the browser's own. */
async function dragBox(from, to, { modifiers = [], film = false, label = "" } = {}) {
  const at = (p) => [canvas.x + canvas.width * p[0], canvas.y + canvas.height * p[1]];
  const [x0, y0] = at(from);
  const [x1, y1] = at(to);
  for (const key of modifiers) await tab.keyboard.down(key);
  await tab.mouse.move(x0, y0);
  await tab.mouse.down();
  const steps = film ? 8 : 4;
  for (let i = 1; i <= steps; i += 1) {
    await tab.mouse.move(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps);
    await tab.waitForTimeout(60);
    if (film) {
      await shot.screenshot({ path: resolve(frameDir, `f${String(frame).padStart(4, "0")}.png`) });
      frame += 1;
    }
  }
  if (label) {
    drawn = (await tab.locator('[data-testid="scene-marquee"]').count()) > 0;
    await shot.screenshot({ path: resolve(outDir, label) });
    console.log(`wrote ${resolve(outDir, label)}`);
  }
  await tab.mouse.up();
  for (const key of modifiers) await tab.keyboard.up(key);
  await tab.waitForTimeout(250);
  if (film) {
    // Hold on the result, so the GIF ends on what was selected.
    for (let i = 0; i < 8; i += 1) {
      await shot.screenshot({ path: resolve(frameDir, `f${String(frame).padStart(4, "0")}.png`) });
      frame += 1;
    }
  }
}

// 1. The rectangle mid-drag, and what it left selected. The drag starts
//    below the floating toolbar (EB4), which covers the top of the canvas.
await dragBox([0.20, 0.32], [0.97, 0.80], { film: true, label: "eb2b-box-select-dragging.png" });
const after = await count();
console.log(`after the drag: ${after}`);
await shot.screenshot({ path: resolve(outDir, "eb2b-box-select-selected.png") });
console.log(`wrote ${resolve(outDir, "eb2b-box-select-selected.png")}`);

// 2. Ctrl takes part of it away again, which is the half a picture of one
//    rectangle cannot show.
await dragBox([0.20, 0.32], [0.58, 0.72], { modifiers: ["Control"] });
const subtracted = await count();
console.log(`after ctrl-drag: ${subtracted}`);
await shot.screenshot({ path: resolve(outDir, "eb2b-box-select-subtract.png") });
console.log(`wrote ${resolve(outDir, "eb2b-box-select-subtract.png")}`);

await browser.close();
server.close();
rmSync(resolve(repoRoot, "tmp_forge_eb2b_preview"), { recursive: true, force: true });

// ------------------------------------------------------------------- gif

const gif = resolve(outDir, "eb2b-box-select.gif");
execFileSync(
  "ffmpeg",
  [
    "-y", "-framerate", "8", "-i", resolve(frameDir, "f%04d.png"),
    "-filter_complex", "[0:v]scale=900:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer",
    "-loop", "0", gif,
  ],
  { stdio: ["ignore", "ignore", "pipe"] },
);
console.log(`wrote ${gif}`);
rmSync(frameDir, { recursive: true, force: true });

// ------------------------------------------------------------------ assert

const nodes = (text) => Number(/^(\d+)/.exec(text)?.[1] ?? 0);
const problems = [];
if (!drawn) problems.push("no rectangle was on screen mid-drag");
if (nodes(after) < 2) problems.push(`the drag selected ${after} — a box-select that takes one node proves nothing`);
if (nodes(subtracted) >= nodes(after)) problems.push(`ctrl-drag left ${subtracted} of ${after}: it did not take anything away`);
if (errors.length > 0) problems.push(`page errors:\n${errors.join("\n")}`);
if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("box-select drove the real panel: drag selected, ctrl-drag subtracted");
