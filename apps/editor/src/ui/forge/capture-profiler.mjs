/**
 * Profiler captures for slice EU7.
 *
 * The snapshot in these shots is measured, not written: this script
 * boots the built engine-core server on a scratch data directory (the
 * recipe `playtest-server.ts` uses — a seeded user, its own port, its
 * own temp dir, bots for load), connects the same mirror client the
 * game connects, and asks it `query: "timings"` over the real 0x0a
 * debug path. The page then renders the real `ForgeProfilerView` with
 * that snapshot, so the window, the tick durations, the system names
 * and their costs all came off a real tick loop on this machine.
 *
 * Two shots, because the panel says different things:
 *   1. the window still filling, which is the state the old panel
 *      presented as if it were a full one;
 *   2. a window that has filled.
 *
 * It asserts its own result rather than writing whatever appears: a
 * shot with no sparkline, no stated window or no `ran` column is a
 * failure, not a picture.
 *
 * Run: node apps/editor/src/ui/forge/capture-profiler.mjs [outDir]
 * Default outDir: /mnt/project-files/marketing/editor-ui-2026
 *
 * Needs esbuild and playwright. Set CHROMIUM_PATH where Playwright's
 * own browser download is absent.
 */

import { build } from "esbuild";
import { chromium } from "playwright";
import http from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const editorRoot = resolve(here, "..", "..", "..");
const repoRoot = resolve(editorRoot, "..", "..");
const outDir = process.argv[2] ?? "/mnt/project-files/marketing/editor-ui-2026";
mkdirSync(outDir, { recursive: true });

/** The window the server keeps; the full-window shot waits for it. */
const FULL_WINDOW_TICKS = 1000;
/** Ticks for the first shot — enough to measure, far short of the window. */
const FILLING_TICKS = 120;
const LISTEN_RE = /listening on ws:\/\/[^:]+:(\d+)/;
const READY_MS = 120_000;

const serverJs = join(repoRoot, "packages", "engine-core", "dist", "src", "server.js");
const seedJs = join(repoRoot, "packages", "engine-core", "dist", "src", "auth", "seed-user.js");
for (const f of [serverJs, seedJs]) {
  if (!existsSync(f)) throw new Error(`not built: ${f} — run npm run build --workspace=@mmo-engine/engine-core`);
}

const freePort = () =>
  new Promise((ok, fail) => {
    const s = createServer();
    s.once("error", fail);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });

// ------------------------------------------------- a real server, ticking

const dataDir = mkdtempSync(join(tmpdir(), "mmo-eu7-profiler-"));
const username = `shot-${randomBytes(3).toString("hex")}`;
const password = randomBytes(12).toString("hex");
execFileSync(process.execPath, [seedJs, "--csv", join(dataDir, "users.csv"), username], {
  cwd: repoRoot,
  env: { ...process.env, MMO_DEV_PASSWORD: password },
  stdio: ["ignore", "pipe", "pipe"],
});

const port = await freePort();
const child = spawn(process.execPath, [serverJs], {
  cwd: join(repoRoot, "packages", "engine-core"),
  env: {
    ...process.env,
    MMO_PORT: String(port),
    MMO_DATA_DIR: dataDir,
    MMO_WORLD_SEED: "20261205",
    // Bots give the systems real entities to step over, so the costs in
    // the shot are a loaded tick rather than an empty one.
    MMO_BOTS: "60",
    MMO_ADMINS: username,
    MMO_SCATTER: "pcg",
  },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});

let output = "";
await new Promise((ok, fail) => {
  const t = setTimeout(
    () => fail(new Error(`the server did not start within ${READY_MS / 1000} s:\n${output.slice(-600)}`)),
    READY_MS,
  );
  const on = (d) => {
    output = (output + d.toString("utf8")).slice(-4000);
    if (LISTEN_RE.test(output)) {
      clearTimeout(t);
      ok();
    }
  };
  child.stdout?.on("data", on);
  child.stderr?.on("data", on);
  child.once("exit", (code) => {
    clearTimeout(t);
    fail(new Error(`the server exited (code ${code}):\n${output.slice(-600)}`));
  });
});

const mirror = await import(pathToFileURL(join(repoRoot, "packages", "mirror", "dist", "src", "index.js")).href);
const { MirrorClient, BrowserSocket } = mirror;
let ticks = 0;
const client = new MirrorClient((u) => new BrowserSocket(u), {
  onWelcome: () => {},
  onState: () => void ticks++,
  onError: () => {},
  onClose: () => {},
});
await client.connect(`ws://127.0.0.1:${port}`, "mmo-eu7-profiler", { username, password });

/** Wait until the server has ticked at least `n` times, then snapshot. */
const timingsAfter = async (n) => {
  const deadline = Date.now() + (n / 30) * 3000 + 30_000;
  while (ticks < n) {
    if (Date.now() > deadline) throw new Error(`only ${ticks} ticks in the time allowed, wanted ${n}`);
    await new Promise((ok) => setTimeout(ok, 200));
  }
  const res = await client.debug({ kind: "debug", query: "timings" });
  if (res.query !== "timings") throw new Error(`the server answered ${res.query}, not timings`);
  return res;
};

const filling = await timingsAfter(FILLING_TICKS);
console.log(`filling snapshot: ${filling.ticks} of ${filling.window} ticks, ${filling.systems.length} systems`);
if (filling.ticks >= filling.window) throw new Error("the window had already filled; the filling shot would be a lie");
if (filling.recent.length === 0) throw new Error("the snapshot carries no recent durations, so there is no sparkline to shoot");
if (!filling.systems.some((s) => s.ran > 0)) throw new Error("no system reports having run");

// ------------------------------------------------------------------ bundle

const tmpOut = resolve(repoRoot, "tmp_forge_eu7_preview");
const bundled = await build({
  entryPoints: [resolve(here, "profiler.tsx")],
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
if (!js) throw new Error("profiler bundle came out empty");

const css = execFileSync(
  resolve(repoRoot, "node_modules/.bin/tailwindcss"),
  ["-c", resolve(editorRoot, "tailwind.config.js"), "-i", resolve(editorRoot, "src/app.css"), "--minify"],
  { cwd: editorRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
const forgeCss = readFileSync(resolve(editorRoot, "src/forge.css"), "utf8");

const pageFor = (timings) => `<!doctype html><html><head><meta charset="utf-8">
<style>${css}</style><style>${forgeCss}</style>
<style>html,body{margin:0;background:#05080e}</style>
<script>window.__timings=${JSON.stringify(timings)}</script>
</head><body><div id="root"></div><script>${js}</script></body></html>`;

let serving = pageFor(filling);
const server = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(serving);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/`;

// ------------------------------------------------------------------- shoot

const browser = await chromium.launch({
  args: ["--no-sandbox"],
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
});
const tab = await browser.newPage({ viewport: { width: 500, height: 900 }, deviceScaleFactor: 2 });
const errors = [];
tab.on("pageerror", (e) => errors.push(e.message));

const shoot = async (name, expect) => {
  await tab.goto(url, { waitUntil: "networkidle" });
  await tab.waitForSelector('[data-shot="profiler"]');
  await tab.waitForFunction(() => window.__profilerReady === true);
  await tab.waitForTimeout(250);
  const text = (await tab.locator('[data-shot="profiler"]').innerText()).replace(/\s+/g, " ");
  // The window has to be stated, and the sparkline has to be drawn: a
  // panel that failed to read either looks the same as a working one.
  if (!text.includes(expect)) throw new Error(`the panel does not say "${expect}":\n${text.slice(0, 400)}`);
  const points = await tab.evaluate(() => {
    const el = document.querySelector('[data-shot="profiler"] polyline');
    return el?.getAttribute("points")?.split(" ").length ?? 0;
  });
  if (points < 2) throw new Error(`the sparkline has ${points} points, so nothing was drawn`);
  // Each system row says how many of the window's ticks it ran in; the
  // count is on the row's title, so check there rather than in the text.
  const ranTitles = await tab.evaluate(() =>
    [...document.querySelectorAll('[data-shot="profiler"] [title]')]
      .map((el) => el.getAttribute("title") ?? "")
      .filter((t) => /ran in (\d+ of \d+ ticks|every tick of the window)/.test(t)).length,
  );
  if (ranTitles === 0) throw new Error("no system row says how many of the window's ticks it ran in");
  if (!text.includes("ms measured per tick")) throw new Error("the systems do not add up to a per-tick figure");
  const file = resolve(outDir, name);
  await tab.locator('[data-shot="profiler"]').screenshot({ path: file });
  console.log(`wrote ${file} (${points} sparkline points, ${ranTitles} system rows)`);
};

await shoot("eu7-profiler-window-filling.png", `filling to ${filling.window.toLocaleString()}`);

const full = await timingsAfter(FULL_WINDOW_TICKS + 20);
console.log(`full snapshot: ${full.ticks} ticks, p50 ${full.p50.toFixed(2)} ms, p99 ${full.p99.toFixed(2)} ms`);
if (full.ticks < full.window) throw new Error(`the window still has not filled (${full.ticks} of ${full.window})`);
serving = pageFor(full);
await shoot("eu7-profiler-full-window.png", `last ${full.window.toLocaleString()} ticks`);

await browser.close();
server.close();
client.disconnect();
child.kill();
await new Promise((ok) => child.once("exit", ok));
rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
rmSync(tmpOut, { recursive: true, force: true });

if (errors.length > 0) {
  console.error(`page errors:\n${errors.join("\n")}`);
  process.exit(1);
}
