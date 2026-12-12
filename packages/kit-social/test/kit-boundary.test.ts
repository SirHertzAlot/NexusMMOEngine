/**
 * This kit's boundary with the engine.
 *
 * `kit-combat`, `kit-economy` and `kit-quests` have the same file; the
 * cross-kit scan lives in `kit-economy`'s copy, because that is the kit that
 * holds the only test dependency on another kit and the rule belongs beside
 * its exception. What is left to hold here is this kit's own side of the
 * engine line.
 *
 * It is worth holding separately rather than trusting the other three,
 * because this kit is the one whose line is least obvious. The guilds left,
 * but `GuildRecord` and `GuildStore` did not: a region's guilds are a hot
 * cache of the world server's copy, `world/social-sync.ts` keeps the two in
 * step, and that file stays in the engine. So the engine still names a guild
 * record — and the temptation, while moving the rest, is to let it name a
 * little more each time. The named list in the third case is what makes that
 * visible in a review.
 *
 * The engine's side of the same rule — that the gateway builds none of these
 * books and names none of these classes — is pinned in
 * `engine-core/test/net/social-books.test.ts`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

/** This test runs from packages/kit-social/dist/test. */
const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = join(REPO, "packages", "kit-social", "src");

/** Every `.ts` under a directory, recursively. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) sources(full, out);
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

/** Every module specifier a file imports, static or dynamic. */
function specifiers(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) found.push(m[1] as string);
  return found;
}

describe("kit boundary (ES5v)", () => {
  const files = sources(SRC);

  it("reaches the engine only through its public entry", () => {
    // A kit written outside this repository would have the bare specifier
    // and nothing more, so these sources have the same. A deep `dist/src/...`
    // path would compile and work, and would also be a claim this kit cannot
    // be written by anyone else. (The *tests* do reach
    // `engine-core/dist/test` for the headless client, as the other kits'
    // gateway tests do; that is a harness, not a dependency of the code.)
    assert.ok(files.length >= 7, `expected this kit's sources, found ${files.length}`);
    const specs = files.flatMap((f) => specifiers(readFileSync(f, "utf8")));
    assert.ok(specs.includes("@mmo-engine/engine-core"), "this kit should reach the engine");
    for (const spec of specs) {
      assert.doesNotMatch(
        spec,
        /^@mmo-engine\/engine-core\//,
        `a source imports an engine internal (${spec}); a kit outside this repo could not`,
      );
    }
  });

  it("imports no other kit", () => {
    for (const file of files) {
      for (const spec of specifiers(readFileSync(file, "utf8"))) {
        if (!spec.startsWith("@mmo-engine/kit-")) continue;
        const other = spec.split("/").slice(0, 2).join("/");
        assert.equal(other, "@mmo-engine/kit-social", `${file.slice(REPO.length)} imports ${other}`);
      }
    }
  });

  it("asks the engine for the social vocabulary and nothing more", () => {
    // Named, not counted: this list is the kit's half of the contract and
    // should be read in a review rather than inferred from a number. Every
    // one of them is a word the engine still has to know — the result shape
    // the gateway replies from,
    // the records its world store syncs, the store interfaces a book writes
    // through, and the social store the chat rules' block lists share.
    const imported = new Set<string>();
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"@mmo-engine\/engine-core"/g)) {
        for (const part of (m[1] as string).split(",")) {
          const name = part.trim().replace(/^type\s+/, "");
          if (name) imported.add(name);
        }
      }
    }
    // `ES8a` took `GUILD_MOTD_MAX` off this list and added nothing: the rank
    // names and this game's MOTD cap are in `src/guild.ts` now, and the
    // bounds the wire affords are the schema's business, not this kit's.
    assert.deepEqual(
      [...imported].sort(),
      [
        "FriendResult",
        "GuildLogEntry",
        "GuildMemberInfo",
        "GuildRank",
        "GuildRecord",
        "GuildResult",
        "GuildStore",
        "PartyMember",
        "PartyRecord",
        "PartyResult",
        "PartyStore",
        "SocialStore",
        "memorySocialStore",
      ],
      "this kit's demand on the engine changed; say so in the roadmap if it grew",
    );
  });

  it("brings no book interface of its own, so the engine's are the contract", () => {
    // The three `*Api` interfaces are the engine's (`net/social.ts`). If one
    // were redeclared here, a game implementing the engine's copy could
    // still fail to satisfy this kit's, and the declaration would stop being
    // a contract.
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const name of ["GuildBookApi", "PartyBookApi", "FriendBookApi"]) {
        assert.doesNotMatch(
          text,
          new RegExp(`(interface|type)\\s+${name}\\b`),
          `${file.slice(REPO.length)} redeclares ${name}; it belongs to the engine`,
        );
      }
    }
  });
});
