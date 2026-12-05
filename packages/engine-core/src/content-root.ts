/**
 * Two questions, asked once: where is the game's content, and where is the
 * engine's own bundled content?
 *
 * Thirteen files in this package used to answer them for themselves, in two
 * incompatible shapes, and that is the point of this file. Seven carried a
 * `candidate5` / `candidate4` / `cwd` ladder of `existsSync` probes; six
 * spelled a fixed depth into the URL — `../../../../content/scale.json` and
 * the like — which is right only when the module runs from `dist/`, because
 * the extra level the build adds is baked into the count. Run the same
 * module from `src/` and a fixed-depth path lands above the checkout. The
 * ladders exist because somebody hit exactly that.
 *
 * Neither shape survives the game moving (`ES7`). A depth count is a string
 * `tsc` never type-checks, which is how `#776` reddened `main`; thirteen of
 * them is thirteen chances to miss one. So the roots are found by looking
 * for what marks them rather than by counting directories, and a move
 * becomes a change here instead of a sweep.
 *
 * This is a *default*, not the resolver. `@mmo-engine/sdk`'s
 * `openGameProject()` is what a run actually reads a game through —
 * `MMO_*` variables, then `game.json`, then these constants, in that order.
 * `test/game-project-defaults.test.ts` pins every constant below against
 * that table, seam by seam.
 */

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** The nearest directory at or above `from` holding a `package.json`. */
function packageRootOf(from: string): string {
  let dir = from;
  for (;;) {
    if (existsSync(join(dir, "package.json"))) return dir;
    const up = dirname(dir);
    if (up === dir) return from; // filesystem root: nothing to find
    dir = up;
  }
}

/**
 * This package's own folder, `packages/engine-core`, whether this module
 * runs from `src/` or from `dist/src/`.
 */
export const ENGINE_PACKAGE_ROOT = packageRootOf(HERE);

/**
 * The checkout. Walking up from the package, the first directory that holds
 * both a `package.json` and a `packages/` folder is the workspace root; a
 * `game.json` beside it settles it either way. Falls back to the parent of
 * `packages/` so a checkout with neither marker still resolves.
 */
function findCheckoutRoot(): string {
  let dir = dirname(ENGINE_PACKAGE_ROOT);
  for (;;) {
    const looksLikeRoot =
      existsSync(join(dir, "package.json")) &&
      (existsSync(join(dir, "packages")) || existsSync(join(dir, "game.json")));
    if (looksLikeRoot) return dir;
    const up = dirname(dir);
    if (up === dir) return dirname(ENGINE_PACKAGE_ROOT);
    dir = up;
  }
}

export const CHECKOUT_ROOT = findCheckoutRoot();

/**
 * The game's content root: `<checkout>/content` when that folder is there,
 * else `content` under the working directory.
 *
 * The second half is not decoration. It is what the old ladders ended with,
 * and it is what lets the engine run as an installed dependency, where the
 * game's content sits beside the process rather than beside the engine.
 *
 * The question is asked about the *root*, not about each leaf, which is one
 * deliberate difference from the ladders: they probed for the file or folder
 * they wanted and fell back to the working directory when it was absent, so
 * a checkout with a `content/` but no `content/rules` answered with a path
 * under the cwd. It answers with the checkout now, which is where the game
 * is, and which is what the six fixed-depth constants always did. A loader
 * that tolerates an absent default still tolerates it.
 */
export const GAME_CONTENT_ROOT = existsSync(join(CHECKOUT_ROOT, "content"))
  ? join(CHECKOUT_ROOT, "content")
  : resolve(process.cwd(), "content");

/** A path under {@link GAME_CONTENT_ROOT}. */
export function gameContentPath(...segments: readonly string[]): string {
  return join(GAME_CONTENT_ROOT, ...segments);
}

/**
 * A path under the engine's *own* bundled content,
 * `packages/engine-core/content/...`: the sample biome registry, ecology
 * plan and wildlife tables that ship with the engine. A game points its
 * seams at its own files and none of ours is read.
 *
 * No cwd fallback: these files travel with this package, so if one is
 * missing the path should say where it was meant to be.
 */
export function engineContentPath(...segments: readonly string[]): string {
  return join(ENGINE_PACKAGE_ROOT, "content", ...segments);
}
