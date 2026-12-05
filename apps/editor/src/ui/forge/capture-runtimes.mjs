/**
 * Captures for slice EU8: finding what is running on this machine.
 *
 * The page is the real `FoundRuntimes` line in a stand-in connect form
 * (`runtimes.tsx`), and the little server under it answers
 * `/api/editor/runtimes` with the host's own handler and its own real
 * probe — so the fetch, the identification and the drawing are all the
 * shipped code.
 *
 * What is stubbed is what would otherwise be a built region and a data
 * directory: two throwaway HTTP servers answer exactly what the real
 * ones answer on `GET /health` — "ok" for the region gateway
 * (packages/engine-core/src/net/health.ts) and `{"core":"up"}` for the
 * edge (apps/edge). Nothing else is arranged: the host asks every known
 * port and the page draws what came back, the closed ones included.
 *
 * Run: node apps/editor/src/ui/forge/capture-runtimes.mjs [outDir]
 * Default outDir: /mnt/project-files/marketing/editor-ui-2026
 *
 * Needs esbuild and playwright. Set CHROMIUM_PATH where Playwright's own
 * browser download is absent.
 */

import { build } from "esbuild";
import { chromium } from "playwright";
import http from "node:http";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const editorRoot = resolve(here, "..", "..", "..");
const repoRoot = resolve(editorRoot, "..", "..");
const outDir = process.argv[2] ?? "/mnt/project-files/marketing/editor-ui-2026";
mkdirSync(outDir, { recursive: true });

const dist = (file) => {
  const path = resolve(editorRoot, "dist/src", file);
  if (!existsSync(path)) throw new Error("build the editor first: npm run build:lib --workspace=@mmo-engine/editor");
  return pathToFileURL(path).href;
};
const { askPort, handleRuntimesRoute } = await import(dist("runtime-host.js"));

// ----------------------------------------------- the runtimes to be found

/** The edge reports what it can see of the region, so the stub does too. */
let core = "up";

/** A server that answers one path the way the real one does. */
const stub = (port, path, body, type) =>
  new Promise((ok, fail) => {
    const s = http.createServer((req, res) => {
      if ((req.url ?? "/").split("?")[0] === path) {
        res.writeHead(200, { "content-type": type });
        res.end(typeof body === "function" ? body() : body);
        return;
      }
      res.writeHead(404).end();
    });
    s.on("error", fail);
    s.listen(port, "127.0.0.1", () => ok(s));
  });

const stubs = [];
for (const [port, path, body, type] of [
  [7777, "/health", "ok", "text/plain"],
  [3000, "/health", () => JSON.stringify({ core }), "application/json"],
]) {
  try {
    stubs.push(await stub(port, path, body, type));
  } catch (e) {
    throw new Error(`port ${port} is already in use on this machine, so the shot would not be of these stubs: ${e.message}`);
  }
}

// ------------------------------------------------------------------ bundle

const tmpOut = resolve(repoRoot, "tmp_forge_eu8_preview");
const bundled = await build({
  entryPoints: [resolve(here, "runtimes.tsx")],
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  target: "chrome120",
  loader: { ".tsx": "tsx", ".ts": "ts", ".css": "css", ".woff2": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"' },
  absWorkingDir: repoRoot,
  outdir: tmpOut,
  logLevel: "warning",
});
const js = bundled.outputFiles.find((f) => !f.path.endsWith(".css"))?.text ?? "";
if (!js) throw new Error("runtimes bundle came out empty");

const css = execFileSync(
  resolve(repoRoot, "node_modules/.bin/tailwindcss"),
  ["-c", resolve(editorRoot, "tailwind.config.js"), "-i", resolve(editorRoot, "src/app.css"), "--minify"],
  { cwd: editorRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
const forgeCss = readFileSync(resolve(editorRoot, "src/forge.css"), "utf8");

const page = `<!doctype html><html><head><meta charset="utf-8">
<style>${css}</style><style>${forgeCss}</style>
<style>html,body{margin:0;background:#05080e}</style>
</head><body><div id="root"></div><script>${js}</script></body></html>`;

// ------------------------------------------- serve, with the real route

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname.startsWith("/api/")) {
    const reply =
      (await handleRuntimesRoute(req.method ?? "GET", url.pathname, url.search, { ask: askPort, ourPort: () => 7777 })) ??
      { status: 404, body: { ok: false, error: "not served by the capture host" } };
    res.writeHead(reply.status, { "content-type": "application/json" });
    res.end(JSON.stringify(reply.body));
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(page);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/`;

// ------------------------------------------------------------------- shoot

const browser = await chromium.launch({
  args: ["--no-sandbox"],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const tab = await browser.newPage({ viewport: { width: 1000, height: 320 }, deviceScaleFactor: 2 });
const errors = [];
tab.on("pageerror", (e) => errors.push(e.message));
await tab.goto(url, { waitUntil: "networkidle" });
await tab.waitForSelector('[data-shot="runtimes"]');
await tab.waitForFunction(() => window.__runtimesReady === true);
await tab.waitForTimeout(200);

const shot = tab.locator('[data-shot="runtimes"]');
await shot.screenshot({ path: resolve(outDir, "eu8-found-runtimes.png") });
console.log(`wrote ${resolve(outDir, "eu8-found-runtimes.png")}`);

// Pressing one fills the field in; it does not connect.
await tab.getByTestId("use-runtime-7777").click();
await tab.waitForTimeout(150);
const filled = await tab.getByLabel("Server URL").inputValue();
if (filled !== "ws://127.0.0.1:7777") throw new Error(`the button did not fill the field in: "${filled}"`);
await shot.screenshot({ path: resolve(outDir, "eu8-attach-filled.png") });
console.log(`wrote ${resolve(outDir, "eu8-attach-filled.png")}`);

// With the region gone, the same page says so rather than offering it —
// and the edge says it has lost the region, which is the state that looks
// like the game being broken and is worth being able to see.
stubs[0].close();
core = "down";
await tab.reload({ waitUntil: "networkidle" });
await tab.waitForSelector('[data-shot="runtimes"]');
await tab.waitForFunction(() => window.__runtimesReady === true);
await tab.waitForTimeout(200);
await shot.screenshot({ path: resolve(outDir, "eu8-region-gone.png") });
console.log(`wrote ${resolve(outDir, "eu8-region-gone.png")}`);

await browser.close();
server.close();
for (const s of stubs) s.close();
rmSync(tmpOut, { recursive: true, force: true });

if (errors.length > 0) {
  console.error(`page errors:\n${errors.join("\n")}`);
  process.exit(1);
}
