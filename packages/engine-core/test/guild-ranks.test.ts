/**
 * `ES8a`: the engine states a rank's *format* and never the list.
 *
 * `ES5v` left four rank names in `guild.ts` because the wire schema was built
 * from them, which made a game's fifth rank a protocol change. The gate is
 * written over what the code *does* — an unknown rank parses here and is
 * refused by whichever social kit is loaded — and, where it reads source
 * text, over a **list of file names** rather than a count, because a gate
 * over names sees names (`ES5u`, `ES6c`, `ES6d`, `ES6f`, `ES7a` each learnt
 * this the same way).
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { GUILD_MOTD_WIRE_MAX, GUILD_RANK_WIRE_MAX, GuildOpSchema } from "../src/guild.js";
import { NO_GUILDS } from "../src/net/social.js";
import { ENGINE_PACKAGE_ROOT } from "../src/content-root.js";

/** `ES7a`'s answer, rather than counting `../` and being right only from `dist/`. */
const SRC = join(ENGINE_PACKAGE_ROOT, "src") + "/";

const parses = (rank: string): boolean =>
  GuildOpSchema.safeParse({ kind: "guild", op: "setRank", name: "Bob", rank }).success;

function sources(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) sources(p, out);
    else if (e.endsWith(".ts")) out.push(p);
  }
  return out;
}

/** Comments are prose about the old design; the gate is about the code. */
const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

describe("ES8a: guild ranks are the game's vocabulary", () => {
  it("the wire takes a rank the engine has never heard of", () => {
    for (const rank of ["king", "squire", "knight", "Hauptmann", "将軍"]) {
      assert.ok(parses(rank), `${rank} should reach the kit, which judges it`);
    }
  });

  it("it still states a format: non-empty, and short enough to carry", () => {
    assert.equal(parses(""), false);
    assert.equal(parses(" "), false, "trimmed before it is measured");
    assert.ok(parses("x".repeat(GUILD_RANK_WIRE_MAX)));
    assert.equal(parses("x".repeat(GUILD_RANK_WIRE_MAX + 1)), false);
  });

  it("the MOTD cap here is what the wire affords, not what a guild allows", () => {
    const motd = (text: string): boolean => GuildOpSchema.safeParse({ kind: "guild", op: "motd", text }).success;
    assert.ok(GUILD_MOTD_WIRE_MAX >= 2000, "generous on purpose: kit-social's 200 is the game's rule");
    assert.ok(motd("x".repeat(GUILD_MOTD_WIRE_MAX)));
    assert.equal(motd("x".repeat(GUILD_MOTD_WIRE_MAX + 1)), false);
  });

  it("a server with no social module has no ranks rather than ours", () => {
    assert.deepEqual([...NO_GUILDS.ranks()], []);
    assert.equal(NO_GUILDS.rankOf("Ann"), null);
  });

  it("no engine source names a guild rank", () => {
    // `leader` and `member` are also party words (a party has a leader, every
    // book has members), so the pattern is a rank name *in a rank context* —
    // `rank === "leader"`, `rank: "recruit"`, `z.enum([...])` built from them.
    const named = /rank[^;\n]*["'`](leader|officer|member|recruit)["'`]/i;
    const offenders = sources(SRC)
      .filter((f) => named.test(code(readFileSync(f, "utf8"))))
      .map((f) => f.slice(SRC.length));
    assert.deepEqual(offenders, [], "ES8a: which ranks exist is the loaded kit's answer");
  });

  it("the engine's public entry hands out no list of ranks", async () => {
    const engine = await import("../src/index.js");
    assert.equal("GUILD_RANKS" in engine, false, "the list left for kit-social at ES8a");
    assert.ok("GUILD_RANK_WIRE_MAX" in engine, "the bound stayed");
  });
});
