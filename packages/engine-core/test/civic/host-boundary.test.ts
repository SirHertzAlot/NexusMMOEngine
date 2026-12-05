/**
 * The engine does not name, and no longer holds, the civic slice
 * (roadmap `ES6a` and `ES6c`).
 *
 * `ES6a` was the run-up before the files moved, the same shape `ES5s` was
 * for the dungeons and `ES5u` for the social books: nothing in the engine's
 * *host* reaches the slice by name. `ES6c` then moved the nine files to
 * `@mmo-engine/kit-logistics`, so the last three cases hold the stronger
 * thing — that the engine has no civic file left at all.
 *
 * There were four holds, and each was a different kind:
 *
 * 1. **The GM console.** `net/gateway.ts` imported `runCivicAdminCommand`,
 *    cast the extension registered under `"civic"` to `CivicService` to
 *    pass it, and had `civic` written into its own `help` line. A game's
 *    recovery commands were part of the engine's console. An extension
 *    names its own word now (`AdminExtension`, `net/extension.ts`); the
 *    live exercise of that seam is in `net/gateway-admin.test.ts`.
 * 2. **A class used as a type.** `services.ts` imported `CivicService` —
 *    1,900 lines of bridge wear, escrow and vein rotation — to type a
 *    field the host calls twice. Two methods are declared there now.
 * 3. **A snapshot codec.** `server.ts` called `exportCivicSnapshot`, and at
 *    recall opened an `SqliteCivicStore` of its own to import ten tables of
 *    a game's schema into, *before any module had run*. It keeps the blob
 *    now, the way `resource_nodes` is kept, and the module seeds itself.
 * 4. **A constructor.** `new CivicWorldBridge(...)`, plus a reach through
 *    `civic.store` for the site list. A factory the module publishes, for
 *    the reason `SocialBooks` is one: the host has the `SimWorld` and the
 *    ground height, the module has the rules and the sites.
 *
 * A fifth was in the net layer rather than the host: `net/health.ts` had
 * `/metrics/civic` written into it. The path comes from whoever publishes
 * the gauges.
 *
 * What is *not* gated here, and is written down rather than worked around:
 * `@mmo-engine/rules` still holds the civic schema, because
 * `pools/spawn-pool-solver.ts` takes a `CivicRules` to read one array out of
 * it. That is a hold of kind 2 above, and it is `ES6d`'s work; the kit's own
 * boundary test fails when it is fixed, as the reminder to move the schema in
 * the same change.
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

/** This test runs from packages/engine-core/dist/test/civic. */
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "src");
const REPO = resolve(SRC, "..", "..", "..");
const read = (rel: string): string => readFileSync(join(SRC, rel), "utf8");

/** Lines that are not comments, which is where a name counts as a reference. */
function code(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");
}

/** Every module specifier a file imports, static or dynamic — including `import("...")` types. */
function specifiers(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)) found.push(m[1] as string);
  return found;
}

/** The engine files that make up the host and its net layer. */
/** Every `.ts` under the engine's `src`, recursively. */
function sources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) sources(full, out);
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

const HOST = ["server.ts", "services.ts", "net/gateway.ts", "net/health.ts"] as const;

/** What the host used to name. None of these may appear in it. */
const CIVIC_NAMES = [
  "CivicWorldBridge",
  "SqliteCivicStore",
  "CivicTelemetryMetrics",
  "exportCivicSnapshot",
  "importCivicSnapshot",
  "runCivicAdminCommand",
  "CivicAdminArgsSchema",
  "CivicClientMessageSchema",
] as const;

describe("ES6a: the host does not name the civic slice", () => {
  it("imports nothing from civic/ or world/civic-sync", () => {
    for (const file of HOST) {
      for (const spec of specifiers(read(file))) {
        assert.doesNotMatch(spec, /\bcivic\b/, `${file} imports ${spec}`);
      }
    }
  });

  it("names none of the classes, stores or codecs", () => {
    for (const file of HOST) {
      const text = code(read(file));
      for (const name of CIVIC_NAMES) {
        assert.doesNotMatch(text, new RegExp(`\\b${name}\\b`), `${file} still names ${name}`);
      }
    }
  });

  it("the gateway's console has no civic branch and no civic in its help", () => {
    const gw = code(read("net/gateway.ts"));
    assert.doesNotMatch(gw, /cmd\.command === "civic"/, "the console should look through its extensions");
    assert.doesNotMatch(gw, /commands: help[^`]*civic/, "the help line should be built, not written");
    assert.match(gw, /this\.adminExtension\(cmd\.command\)/, "and the look-through should be there");
    // The engine's own words are a list, and the lookup skips them, so a
    // game cannot shadow `pause` or `help`.
    assert.match(gw, /const ADMIN_COMMANDS: readonly string\[\]/);
    assert.match(gw, /if \(ADMIN_COMMANDS\.includes\(command\)\) return undefined;/);
  });

  it("net/health.ts takes a path rather than knowing one", () => {
    const h = code(read("net/health.ts"));
    assert.doesNotMatch(h, /metrics\/civic/, "the engine should not hold one game's metrics path");
    assert.match(h, /metrics\?: \{ readonly path: string; render\(\): string \}/);
    assert.match(h, /path === opts\.metrics\.path/);
  });

  it("the host reads the three seams off ctx.stores", () => {
    const server = code(read("server.ts"));
    for (const key of ["civicRecords", "civicBridges", "gameMetrics"]) {
      assert.match(server, new RegExp(`stores!\\.${key}`), `server.ts should read ${key} from the modules`);
    }
    // The blob is kept, not decoded: recall used to open a store here.
    assert.match(server, /recalledCivic = places\["civic"\];/);
    assert.match(server, /civicRecords \? \{ civic: civicRecords\.export\(\) \} : \{\}/);
    // `syncAll` takes no site list: the module knows its own sites.
    assert.match(server, /civicWorldBridgeRef\.syncAll\(\);/);
  });

  it("services.ts declares what the host calls, which is two things", () => {
    const decl = code(read("services.ts"));
    assert.match(decl, /export interface CivicService extends GatewayExtension \{/);
    assert.match(decl, /provenanceOf\(itemId: number\)/);
    assert.match(decl, /bindCraftedItemProvenance\(/);
    assert.match(decl, /export interface CivicRecords \{/);
    assert.match(decl, /export interface CivicBridges \{/);
    assert.match(decl, /export interface CivicBridge \{/);
  });

  it("the civic module publishes all three, and seeds its own recall", () => {
    const mod = readFileSync(join(REPO, "modules", "civic", "server.js"), "utf8");
    for (const key of ["civicRecords", "civicBridges", "gameMetrics"]) {
      assert.match(mod, new RegExp(`ctx\\.stores\\.${key} =`), `the module should publish ${key}`);
    }
    assert.match(mod, /importCivicSnapshot\(store, recalled, \{ authoritative: true \}\)/);
    assert.match(mod, /exportCivicSnapshot\(store\)/);
    assert.match(mod, /path: "\/metrics\/civic"/, "the path the engine used to hold");
    // And it clears every one of them on dispose, so a reload does not leave
    // a dead bridge or a closed store behind.
    for (const key of ["civicStore", "civicRecords", "civicBridges", "gameMetrics"]) {
      assert.match(mod, new RegExp(`"${key}"`), `dispose should clear ${key}`);
    }
  });

});

describe("ES6c: the engine has no civic code left", () => {
  const files = sources(SRC);

  it("has no civic source file: not a civic/ directory, not the sync, not the metrics", () => {
    // These three were the last holdouts, and two of them were reachable
    // from the engine's own barrels (`index.ts` re-exported `civic/index.js`,
    // `logging/index.ts` re-exported the metrics), which is why a reviewer
    // would not have spotted them as a game's code.
    for (const gone of [join("world", "civic-sync.ts"), join("logging", "civic-metrics.ts")]) {
      assert.equal(existsSync(join(SRC, gone)), false, `src/${gone} should be in @mmo-engine/kit-logistics now`);
    }
    // The directory, if a working tree still has it: `git mv` leaves it
    // behind empty and git does not track an empty directory, so asserting
    // it is gone would pass in CI and fail in the container that did the
    // move. What matters is that it holds nothing.
    const civicDir = join(SRC, "civic");
    assert.deepEqual(existsSync(civicDir) ? readdirSync(civicDir) : [], []);
    assert.equal(
      files.filter((f) => /civic/i.test(f.slice(SRC.length))).length,
      0,
      "no engine source file is named after the slice",
    );
  });

  it("no engine source imports the slice, or any kit", () => {
    // The second half is the one that matters beyond civic: an engine that
    // imports a kit is an engine with that kit as a dependency, whatever the
    // package manifest says.
    for (const file of files) {
      for (const spec of specifiers(readFileSync(file, "utf8"))) {
        const rel = file.slice(SRC.length + 1);
        assert.doesNotMatch(spec, /civic/i, `src/${rel} imports ${spec}`);
        assert.doesNotMatch(spec, /^@mmo-engine\/kit-/, `src/${rel} imports a kit (${spec})`);
      }
    }
  });

  it("names none of the slice's classes anywhere in src, and exports none of them", () => {
    // `CIVIC_NAMES` was the host's list at `ES6a`; it is the whole package's
    // now. The one civic word the engine still has is the *schema's*, through
    // `@mmo-engine/rules`, for the reason in this file's header.
    for (const file of files) {
      const text = code(readFileSync(file, "utf8"));
      for (const name of CIVIC_NAMES) {
        assert.doesNotMatch(text, new RegExp(`\\b${name}\\b`), `src/${file.slice(SRC.length + 1)} names ${name}`);
      }
    }
    // The public entry *does* name four civic words, and should: the
    // interfaces `services.ts` declares (`CivicService`, `CivicRecords`,
    // `CivicBridges`, `CivicBridge`) are what the host calls, and `ES6a`
    // declared them without exporting them — so until `ES6c` a kit could not
    // show its class satisfies the thing the host asks for. What the entry
    // must not do is name an implementation.
    const entry = code(read("index.ts"));
    for (const name of CIVIC_NAMES) {
      assert.doesNotMatch(entry, new RegExp(`\\b${name}\\b`), `the public entry exports ${name}`);
    }
    for (const declared of ["CivicService", "CivicRecords", "CivicBridges", "CivicBridge"]) {
      assert.match(entry, new RegExp(`\\b${declared}\\b`), `${declared} is declared here, so a kit must be able to import it`);
    }
  });
});

/**
 * `ES6d`: the running engine no longer reads a game's civic rules.
 *
 * `ES6c` moved the code and `ES6a`'s gate was happy, but two holds survived
 * both because neither is a civic *name*: `server.ts` called
 * `loadCivicRules(GAME.paths.civicRulesFile)` and handed the parsed rules to
 * the module that owns them, and `pools/spawn-pool-solver.ts` took a whole
 * `CivicRules` as an option to read one array out of it. The specifier was
 * `@mmo-engine/rules`, which is the engine's own package, and `loadCivicRules`
 * was not in `CIVIC_NAMES` — so a gate asking "does the host name the slice?"
 * answered no while the host was parsing the slice's rules file.
 *
 * Which is the `ES5u` lesson in a third costume: a gate over names sees names.
 * So this block asks what the code *does* — who loads, who declares, and
 * whether the one thing the host still needs from a game (its trait list) has
 * something on the other end publishing it.
 */
describe("ES6d: the engine's run time does not read a game's civic rules", () => {
  const files = sources(SRC);

  it("the host loads no rules of its own", () => {
    for (const rel of HOST) {
      const text = code(read(rel));
      assert.doesNotMatch(text, /loadCivicRules/, `src/${rel} loads a game's civic rules`);
      assert.doesNotMatch(text, /\bCivicRules\b/, `src/${rel} names a game's civic rules type`);
    }
    // And it hands over the path instead, the way every other module is given
    // one. `modules/civic/server.js` has read `config.rulesFile` since `ES6a`.
    assert.match(code(read("server.ts")), /rulesFile: GAME\.paths\.civicRulesFile/);
  });

  it("nothing in the engine names them at all (ES6e)", () => {
    // `ES6d` left exactly one: `pools/bake-pools.ts`, a CLI that read
    // `civic.json` *as civic rules* to find the array the solver wanted.
    // `ES6e` reads it as a file of finite nodes — six fields, a loose schema,
    // other keys none of the baker's business — and the civic schema moved to
    // the kit that implements it. A list rather than a count, so a new one is
    // named in review rather than counted past.
    const names = files
      .filter((f) => /\bCivicRules\b|loadCivicRules|parseCivicRules/.test(code(readFileSync(f, "utf8"))))
      .map((f) => f.slice(SRC.length + 1))
      .sort();
    assert.deepEqual(names, [], "a file in the engine reads a game's civic rules");

    // What the engine keeps is the trait definition, and it keeps it because
    // `items/trait-modifiers.ts` is its implementor (`ES5v`'s rule).
    assert.match(code(read("items/trait-modifiers.ts")), /VeinTraitDef/);
  });

  it("the solver declares the six fields it reads", () => {
    // The replacement, not just the removal. A game's `CivicVeinTemplate`
    // satisfies this structurally, so nothing on the other side had to change
    // — what changed is that placing an ore vein no longer requires the engine
    // to know what a foundry or an escrow contract is.
    const solver = code(read("pools/spawn-pool-solver.ts"));
    assert.match(solver, /export interface FiniteNodeInput \{/);
    for (const field of ["id", "material", "stock", "respawnDelayMs", "isBaseline", "spawnAnchors"]) {
      assert.match(solver, new RegExp(`readonly ${field}`), `FiniteNodeInput should declare ${field}`);
    }
    assert.match(solver, /finiteNodes\?: readonly FiniteNodeInput\[\]/);
  });

  it("names none of the game's trait ids, and no civic word in the pool (ES6f)", () => {
    // Two things `ES6d`'s own gate could not see, because neither is a name
    // it was looking for.
    //
    // `items/trait-modifiers.ts` had `trait.id === "bog-standard"` in it
    // twice: a game's trait id, as a string literal, in the engine's item
    // maths. It was also redundant — four zero percentages already do
    // nothing — so it is gone, and `kit-combat`'s `trait-combat.test.ts`
    // holds that claim as a test. The id is a declaration in the rules now
    // (`baselineTraitId`).
    //
    // And the pool's third `RespawnKind` was `CivicVein`: one game's word
    // for its ore seams, in the engine's binary format, where `ES6d` had
    // already made the *input* generic. It is `FiniteNode` — the number
    // stays `3`, because that is written into baked files.
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      const rel = file.slice(SRC.length + 1);
      for (const literal of [/"bog-standard"/, /'bog-standard'/, /"masterwork"/]) {
        assert.doesNotMatch(code(text), literal, `src/${rel} names a game's trait id`);
      }
      assert.doesNotMatch(code(text), /CivicVein\b/, `src/${rel} names a civic pool kind`);
    }
    const soa = code(read("pools/spawn-pool-soa.ts"));
    assert.match(soa, /FiniteNode: 3,/, "the value is in the MMOS binary and must not move");
    assert.doesNotMatch(code(read("pools/spawn-pool-solver.ts")), /civic:/, "the pool key prefix is not a kit's namespace");
  });

  it("the one thing the host still needs from a game has something publishing it", () => {
    // What a trait *does* to an item stays in the engine: `VeinTraitDef` and
    // `items/trait-modifiers.ts` are item vocabulary, because "made of that
    // material, and a little better for it" is not a civic idea. *Which*
    // traits exist is the game's, and the host used to read them off rules it
    // had parsed. A `stores` key with nothing writing it would be the `ES5u`
    // mistake again, so both ends are held here.
    assert.match(code(read("server.ts")), /stores!\.itemTraits as readonly VeinTraitDef\[\]/);
    const module = readFileSync(join(REPO, "modules", "civic", "server.js"), "utf8");
    assert.match(code(module), /ctx\.stores\.itemTraits = rules\.traits/, "modules/civic should publish the trait list");
    assert.match(code(module), /"itemTraits"/, "and drop it again on dispose, like its other publications");
  });
});
