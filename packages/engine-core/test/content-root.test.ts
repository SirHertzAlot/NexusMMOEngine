/**
 * The one place that works out where content is (ES7a).
 *
 * The two shapes it replaced both encoded a directory count: a ladder of
 * `existsSync` probes at depth 5, then 4, then the working directory, or a
 * fixed `../../../../content/...` in a URL. A fixed depth is right only when
 * the module runs from `dist/`, because the level the build adds is part of
 * the count — the case below shows that directly, since it is the reason the
 * ladders existed at all.
 */

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import {
  CHECKOUT_ROOT,
  ENGINE_PACKAGE_ROOT,
  GAME_CONTENT_ROOT,
  engineContentPath,
  gameContentPath,
} from "../src/content-root.js";

/** This test runs from packages/engine-core/dist/test. */
const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

describe("ES7a: the content roots", () => {
  it("finds this checkout, from dist and from src alike", () => {
    assert.equal(resolve(CHECKOUT_ROOT), resolve(REPO_ROOT));
  });

  it("finds this package, not the folder the build happens to put us in", () => {
    assert.equal(basename(ENGINE_PACKAGE_ROOT), "engine-core");
    assert.equal(resolve(ENGINE_PACKAGE_ROOT), resolve(join(REPO_ROOT, "packages", "engine-core")));
    // The module under test is compiled into dist/src; the package root must
    // be above dist, which is what a depth count gets wrong when the same
    // source is run unbuilt.
    assert.ok(existsSync(join(ENGINE_PACKAGE_ROOT, "package.json")));
  });

  it("the game's content root is the checkout's, and a leaf joins onto it", () => {
    assert.equal(resolve(GAME_CONTENT_ROOT), resolve(join(REPO_ROOT, "content")));
    assert.equal(gameContentPath("rules"), join(GAME_CONTENT_ROOT, "rules"));
    assert.equal(gameContentPath("combat", "moves.json"), join(GAME_CONTENT_ROOT, "combat", "moves.json"));
  });

  it("the engine's own content is this package's, never the game's", () => {
    assert.equal(engineContentPath("biomes.json"), join(ENGINE_PACKAGE_ROOT, "content", "biomes.json"));
    assert.notEqual(dirname(engineContentPath("biomes.json")), GAME_CONTENT_ROOT);
    // The four seams with base "engine" read files that ship with this
    // package. They exist in a fresh clone; the game's content need not.
    for (const rel of [
      ["biomes.json"],
      ["ecology", "wilds.ecology.json"],
      ["wildlife", "wildlife.json"],
      ["wildlife", "natural.json"],
    ]) {
      assert.ok(existsSync(engineContentPath(...rel)), `missing: ${engineContentPath(...rel)}`);
    }
  });

  it("a leaf that is absent still answers inside the checkout", () => {
    // The ladders fell back to the working directory whenever the leaf they
    // probed for was missing, so a checkout with a `content/` but no
    // `content/nope` answered with a cwd path. The question is about the
    // root, so this answers where the game is.
    const absent = gameContentPath("nope", "not-here.json");
    assert.ok(!existsSync(absent));
    assert.equal(absent, join(GAME_CONTENT_ROOT, "nope", "not-here.json"));
  });

  it("the fixed depths it replaced are wrong when run unbuilt (the bug)", () => {
    // `scale.ts` read `../../../../content/scale.json` relative to its own
    // module URL. From dist/src that is the checkout's content; from src it
    // is one level above the checkout, which is nowhere.
    const fromDist = fileURLToPath(new URL("../../../../content/scale.json", new URL("file://" + join(ENGINE_PACKAGE_ROOT, "dist", "src", "scale.js"))));
    const fromSrc = fileURLToPath(new URL("../../../../content/scale.json", new URL("file://" + join(ENGINE_PACKAGE_ROOT, "src", "scale.js"))));
    assert.equal(fromDist, join(REPO_ROOT, "content", "scale.json"));
    assert.notEqual(fromSrc, fromDist);
    assert.equal(fromSrc, resolve(REPO_ROOT, "..", "content", "scale.json"));
    // The resolver gives the same answer either way, because it looks for
    // the checkout rather than counting its way to it.
    assert.equal(gameContentPath("scale.json"), fromDist);
  });
});
