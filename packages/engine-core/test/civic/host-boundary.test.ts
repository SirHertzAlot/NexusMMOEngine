/**
 * The host stops naming the civic slice (roadmap `ES6a`).
 *
 * The run-up before the files move, the same shape `ES5s` was for the
 * dungeons and `ES5u` for the social books. The civic code is still in
 * `engine-core/src/civic/` — that is `ES6b` — but nothing in the engine's
 * *host* reaches it by name any more, and this file is what says so.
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
 * What is *not* gated here, deliberately: `logging/civic-metrics.ts` and
 * `@mmo-engine/rules`'s civic schema are still the engine's, and
 * `world/civic-sync.ts` still holds the codec. Those move at `ES6b`. The
 * line this file draws is the host's, not the package's.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

  it("the console word is the service's own, declared beside the rules it enforces", () => {
    // `CivicService` carries `adminCommand` and `runAdminCommand`, so when
    // the class moves to the kit at `ES6b` the console command moves with
    // it and the engine needs no edit.
    const svc = code(read("civic/civic-service.ts"));
    assert.match(svc, /readonly adminCommand = "civic";/);
    assert.match(svc, /runAdminCommand\(args: unknown, actor: string, ctx: AdminCommandContext\)/);
  });
});
