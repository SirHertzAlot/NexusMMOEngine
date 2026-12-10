/**
 * Where the checkout is, and where the game's content is, for a test to ask
 * instead of counting `../` (roadmap `ES7b`).
 *
 * `ES7a` asked these two questions once for `engine-core/src`. Its tests, and
 * forty-one others across eleven workspaces, still answered for themselves:
 * 112 call sites spelling `new URL("../../../../content/rules", …)` at three
 * different depths, because the right count depends on how deep inside
 * `dist/test/` the compiled file lands. A depth count is a string `tsc` never
 * checks, which is how `#776` reddened `main`.
 *
 * None of them survives `ES7` moving the game into `games/nexus/`, which is
 * the reason this file exists rather than a tidier sweep: after it, the move
 * is a change to `GAME_CONTENT_ROOT` below and nothing else.
 *
 * Plain `.mjs` with hand-written types on purpose. Every workspace's test
 * script builds its dependencies before it runs, so a package that needed
 * compiling would have to be threaded into eleven build chains; a package
 * that needs no build is simply there. It has no dependencies and must not
 * grow any: it is loaded by the tests of packages far below `engine-core`.
 */

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * The checkout: walking up, the first directory holding both a
 * `package.json` and a `packages/` folder, with a `game.json` beside it
 * settling it either way. Found by what marks it, never by counting, so it
 * is the same answer from `src/`, from `dist/test/` and from a nested
 * fixture directory.
 */
function findCheckoutRoot() {
  let dir = HERE;
  for (;;) {
    const looksLikeRoot =
      existsSync(join(dir, "package.json")) &&
      (existsSync(join(dir, "packages")) || existsSync(join(dir, "game.json")));
    if (looksLikeRoot) return dir;
    const up = dirname(dir);
    if (up === dir) return resolve(HERE, "..", ".."); // nothing to find: packages/<this>
    dir = up;
  }
}

export const CHECKOUT_ROOT = findCheckoutRoot();

/** The game's content root. `ES7` moves this and nothing else moves with it. */
export const GAME_CONTENT_ROOT = join(CHECKOUT_ROOT, "content");

/** A path under the checkout: `checkoutPath("docs", "ROADMAP.md")`. */
export function checkoutPath(...segments) {
  return join(CHECKOUT_ROOT, ...segments);
}

/** A path under the game's content: `contentPath("rules", "social.json")`. */
export function contentPath(...segments) {
  return join(GAME_CONTENT_ROOT, ...segments);
}
