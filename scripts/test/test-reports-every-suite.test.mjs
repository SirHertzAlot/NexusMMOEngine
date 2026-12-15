/**
 * A test command may not pass `--test-force-exit`, because on Node 22 it
 * throws away results and still exits 0.
 *
 * Measured 2026-12-12 on Node 22.23.5, each set of runs on one unchanged
 * tree with no rebuild between them. On this tree engine-core's own command
 * reported 1,455 tests with the flag and 1,523 without; on the tree before
 * `ES8a` added six cases, 1,462 and then 1,500 with it against 1,517 twice
 * without. So the without-flag number is exactly reproducible and only moves
 * when tests are added, while the with-flag number wanders by up to 68.
 *
 * The losses are whole `describe` blocks, not stray cases — one run reported
 * 5 of the 17 suites in `server-modules.test.ts`, the file that pins all 38
 * systems in order. Every one of those runs exited 0, so nothing said a word.
 *
 * Why that is worse than a wrong number: a test that never reports cannot
 * fail. The project's merge gate is one full root `npm test` on `main` after
 * a batch, and threads check a suite before pushing; both run in a container
 * on Node 22. CI is on Node 24, where the flag happens not to truncate, so
 * CI was never the thing at risk — the local runs everyone reads were.
 *
 * The flag arrived with the persistence benchmark (`#626`, 2 Nov) and the
 * obvious reading is that something there held the event loop open. It does
 * not any more, and nothing else does either: all nine workspaces that
 * carried the flag were run without it on Node 22 **and** Node 24, and every
 * one exited on its own, engine-core in 79-84 s and the rest in 1-41 s.
 * `test:perf`, the persistence case the flag came in for, exits instantly.
 * So there is no handle left to find, and the flag was buying nothing.
 *
 * This gate reads the scripts themselves rather than a proxy for them, and
 * reports a **list of workspace names**, because a gate over a count is one
 * nobody reads in a review. If a suite ever does hang, find what holds the
 * loop open; re-adding this flag would hide the hang and the results with
 * it.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkoutPath } from "@mmo-engine/test-paths";

const ROOT = checkoutPath();

/** Every workspace the root `package.json` lists, plus the root itself. */
const workspaces = () => {
  const root = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.ok(Array.isArray(root.workspaces) && root.workspaces.length > 10, "root workspaces list");
  return ["", ...root.workspaces];
};

/**
 * A command that runs the node test runner. It cannot be a search for the
 * text `node --test`: every one of these scripts says
 * `node --expose-gc --test`, so that substring is not in them and a gate
 * built on it quietly scans nothing. Flags come between, and `--test` has to
 * end on a boundary so `--test-skip-pattern` alone does not count.
 */
const RUNS_NODE_TEST = /\bnode\b[^&|;]*?\s--test(?=\s|$)/;

/** Its `scripts` block, or null where a workspace has none. */
const scriptsOf = (rel) => {
  try {
    const pkg = JSON.parse(readFileSync(join(ROOT, rel, "package.json"), "utf8"));
    return pkg.scripts ?? null;
  } catch {
    return null;
  }
};

describe("a test command reports every suite", () => {
  it("no workspace passes --test-force-exit", () => {
    const offenders = [];
    for (const rel of workspaces()) {
      const scripts = scriptsOf(rel);
      if (scripts === null) continue;
      for (const [name, body] of Object.entries(scripts)) {
        if (typeof body === "string" && body.includes("--test-force-exit")) {
          offenders.push(`${rel || "<root>"} → ${name}`);
        }
      }
    }
    assert.deepEqual(
      offenders,
      [],
      `--test-force-exit discards results on Node 22. Remove it from:\n  ${offenders.join("\n  ")}`,
    );
  });

  it("is actually looking at the scripts it claims to scan", () => {
    // A gate that finds nothing because it is reading nothing passes just as
    // quietly as one that is working, so say out loud what it found: the
    // workspaces that really do run `node --test`. If this number collapses,
    // the case above stopped meaning anything.
    const runners = workspaces().filter((rel) => {
      const s = scriptsOf(rel);
      return s !== null && Object.values(s).some((b) => typeof b === "string" && RUNS_NODE_TEST.test(b));
    });
    // 50 at the time of writing. The nine that carried the flag are a small
    // part of that, and the case above covers all of them, so a collapse here
    // means the predicate stopped matching and the gate stopped looking.
    assert.ok(
      runners.length >= 40,
      `expected most workspaces to run node --test, found ${runners.length}: ${runners.join(", ")}`,
    );
  });

  it("removing the flag left each command able to run", () => {
    // A string edit across nine files can take a command with it, or leave a
    // doubled space that a shell forgives and a reader does not.
    const bad = [];
    for (const rel of workspaces()) {
      const scripts = scriptsOf(rel);
      if (scripts === null) continue;
      for (const [name, body] of Object.entries(scripts)) {
        if (typeof body !== "string") continue;
        const m = RUNS_NODE_TEST.exec(body);
        if (m === null) continue;
        const where = `${rel || "<root>"} → ${name}`;
        // Taking a flag out of the middle of a command is what leaves these.
        const tail = body.slice(m.index);
        if (/\s{2,}/.test(tail)) bad.push(`${where} (doubled space: ${JSON.stringify(tail)})`);
        if (!/\.m?js/.test(tail)) bad.push(`${where} (names no files to run: ${JSON.stringify(tail)})`);
      }
    }
    assert.deepEqual(bad, [], `broken test commands:\n  ${bad.join("\n  ")}`);
  });
});
