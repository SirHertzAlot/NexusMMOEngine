/**
 * Editor host platform helpers: loopback-only guard for the art and
 * play-mode routes, npm resolution that can't pick up a foreign npm/Node,
 * and process-tree termination that works on Windows.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  editorLoadUsers,
  MAX_LOAD_CLIENTS,
  isLoopbackAddress,
  killProcessTree,
  modulesRouteNeedsBody,
  npmInvocation,
  readBody,
} from "../src/host.js";
import { handleModulesRoute } from "../src/modules-host.js";

describe("isLoopbackAddress", () => {
  it("accepts local connections", () => {
    for (const a of ["127.0.0.1", "127.8.9.10", "::1", "::ffff:127.0.0.1"]) {
      assert.equal(isLoopbackAddress(a), true, a);
    }
  });
  it("rejects everything else", () => {
    for (const a of ["192.168.1.20", "10.0.0.5", "::ffff:192.168.1.20", "fe80::1", "", undefined]) {
      assert.equal(isLoopbackAddress(a), false, String(a));
    }
  });
});

describe("npmInvocation", () => {
  const args = ["run", "server", "--silent"];

  it("reuses the npm + Node that launched the editor, without a shell", () => {
    const inv = npmInvocation(
      args,
      { npm_execpath: "C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js" },
      "win32",
      "C:\\Program Files\\nodejs\\node.exe",
    );
    assert.deepEqual(inv, {
      command: "C:\\Program Files\\nodejs\\node.exe",
      args: ["C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js", ...args],
      shell: false,
    });
  });

  it("ignores a non-npm launcher (pnpm/yarn) and falls back", () => {
    const inv = npmInvocation(args, { npm_execpath: "/x/pnpm.cjs" }, "linux", "/usr/bin/node");
    assert.deepEqual(inv, { command: "npm", args, shell: false });
  });

  it("Windows fallback goes through npm.cmd in a shell", () => {
    const inv = npmInvocation(args, {}, "win32", "node.exe");
    assert.deepEqual(inv, {
      command: "npm.cmd run server --silent",
      args: [],
      shell: true,
    });
  });
});

describe("killProcessTree", () => {
  it("terminates a spawned child tree on this platform", async () => {
    // A child that would otherwise live for a minute.
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    const exited = new Promise<void>((r) => child.once("exit", () => r()));
    await new Promise((r) => setTimeout(r, 200));
    killProcessTree(child.pid!, "SIGKILL");
    await Promise.race([
      exited,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("child survived killProcessTree")), 10_000),
      ),
    ]);
  });

  it("is a no-op for invalid pids", () => {
    killProcessTree(-1, "SIGTERM");
    killProcessTree(0, "SIGTERM");
  });
});

describe("readBody", () => {
  it("gives every caller on a request the same body (a route chain reads it more than once)", async () => {
    const server = createServer((req, res) => {
      void (async () => {
        const first = await readBody(req);
        const second = await readBody(req);
        res.end(JSON.stringify({ first, second }));
      })();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/`, { method: "PUT", body: '{"content":1}', signal: AbortSignal.timeout(5000) });
      assert.deepEqual(await res.json(), { first: '{"content":1}', second: '{"content":1}' });
    } finally {
      server.close();
    }
  });
});

describe("editorLoadUsers", () => {
  it("one valid, distinct login per extra client, even from a long play login", () => {
    for (const base of ["editor-1a2b3c4d", "x".repeat(32)]) {
      const users = editorLoadUsers(base);
      assert.equal(users.length, MAX_LOAD_CLIENTS);
      assert.equal(new Set(users).size, users.length);
      assert.ok(!users.includes(base));
      for (const u of users) assert.match(u, /^[A-Za-z0-9_-]{3,32}$/);
    }
  });
});

/**
 * The host reads a request body only where it says to, so a route whose
 * handler parses one has to be named there. EB8's scaffold was not, and
 * every "New module" press came back 400 "body must be JSON" through the
 * real server while the capture, which calls the handler directly with a
 * body, showed it working.
 */
describe("modulesRouteNeedsBody", () => {
  it("names the module routes whose handler parses a body", () => {
    assert.equal(modulesRouteNeedsBody("PUT", "/api/editor/modules"), true);
    assert.equal(modulesRouteNeedsBody("POST", "/api/editor/modules/scaffold"), true);
  });

  it("asks for nothing the handler does not read", () => {
    // Apply takes no body, and a GET has none to take.
    assert.equal(modulesRouteNeedsBody("POST", "/api/editor/modules/apply"), false);
    assert.equal(modulesRouteNeedsBody("GET", "/api/editor/modules"), false);
    assert.equal(modulesRouteNeedsBody("POST", "/api/editor/modules"), false);
    assert.equal(modulesRouteNeedsBody("PUT", "/api/editor/modules/scaffold"), false);
    assert.equal(modulesRouteNeedsBody("DELETE", "/api/editor/modules"), false);
  });

  it("gets the scaffold route past its own JSON check", async () => {
    // Composed the way the host composes it: the predicate decides, the
    // handler parses. The request below is refused on its contents, which
    // is the point — the refusal has to be about the module, never about
    // the body being missing.
    const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
    const pathname = "/api/editor/modules/scaffold";
    const body = JSON.stringify({ name: "", systems: [] });
    const reply = await handleModulesRoute(
      repoRoot,
      "POST",
      pathname,
      modulesRouteNeedsBody("POST", pathname) ? body : undefined,
      { running: () => null, apply: async () => ({ restarted: false }) },
    );
    assert.ok(reply, "the scaffold route is served");
    assert.notEqual(
      (reply.body as { error?: string }).error,
      "body must be JSON",
      "the host did not hand the route its body",
    );
  });
});
