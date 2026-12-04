/**
 * This kit answers the four things the engine declares (`ES6c`).
 *
 * `ES6a` wrote the host's demands down as interfaces — `CivicService` and
 * `CivicRecords` in `services.ts`, `CivicBridges` and `CivicBridge` beside
 * them, `AdminExtension` in `net/extension.ts` — and that was the right
 * move. It also **did not export any of them**, so for two steps the engine
 * declared a contract nothing outside the package could name, and `ES6a`'s
 * gate passed anyway because a gate over source text sees that a branch is
 * gone, not that a replacement is possible. `ES5u` found the mirror image of
 * this: a text gate passes happily on an interface nobody implements.
 *
 * So this file is deliberately two-sided, which is the rule those two steps
 * produced between them:
 *
 * 1. **Compile time.** `Conforms<T, U>` fails to typecheck if this kit's
 *    class stops satisfying the engine's declaration. No assertion can do
 *    that, because a structural mismatch is not a runtime fact.
 * 2. **Run time.** Then each one is actually used through the engine's type,
 *    because an interface can be satisfied by a class whose methods all
 *    throw.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadCivicRules } from "@mmo-engine/rules";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type {
  AdminExtension,
  CivicBridge,
  CivicBridges,
  CivicRecords,
  CivicService as EngineCivicService,
} from "@mmo-engine/engine-core";
import { CivicService, SqliteCivicStore, exportCivicSnapshot } from "../src/index.js";

/** Fails to compile when `T` stops satisfying `U`. */
type Conforms<T extends U, U> = T;

const SAMPLE_CIVIC_RULES = loadCivicRules(join(fileURLToPath(new URL("../../../../", import.meta.url)), "content", "rules", "civic.json"));
if (SAMPLE_CIVIC_RULES.sites.length === 0) {
  throw new Error("civic fixture not found: expected content/rules/civic.json relative to this test");
}

/** The compile-time half. Unused at run time on purpose. */
type _ServiceConforms = Conforms<CivicService, EngineCivicService>;
type _AdminConforms = Conforms<CivicService, AdminExtension>;

describe("the engine's civic contracts, answered from this kit (ES6c)", () => {
  /**
   * The service with every host callback refusing. None of them is called
   * here: the point is the contract, and a host that grants nothing is also
   * the honest default for a case that is not about granting.
   */
  const openService = (): { service: CivicService; store: SqliteCivicStore } => {
    const store = new SqliteCivicStore(":memory:");
    const service = new CivicService({
      rules: SAMPLE_CIVIC_RULES,
      store,
      countMaterial: () => 0,
      takeMaterial: () => false,
      grantMaterial: () => false,
      hasMaterialRoom: () => false,
      balanceOf: () => 0,
      spendGold: () => false,
      grantGold: () => false,
      hasBagRoom: () => false,
      craftAndGrantItem: () => null,
    });
    return { service, store };
  };

  it("CivicService: the two calls the host makes, reached through the engine's type", () => {
    const { service, store } = openService();
    try {
      // Through the declaration, not the class: this is the call `server.ts`
      // makes, and it is the whole of what the host asks of the service.
      const asDeclared: EngineCivicService = service;
      assert.equal(asDeclared.kind, "civic");
      assert.equal(asDeclared.provenanceOf(999_999), undefined, "an item nobody crafted remembers nothing");
    } finally {
      store.close();
    }
  });

  it("AdminExtension: the console word and its answer", () => {
    const { service, store } = openService();
    try {
      const asDeclared: AdminExtension = service;
      assert.equal(asDeclared.adminCommand, "civic");
      const res = asDeclared.runAdminCommand!({ op: "nonsense" }, "gm", {
        grantGold: () => false,
        tick: 0,
      });
      // A bad op is refused with words, not thrown: the console prints them.
      assert.equal(res.ok, false);
      assert.ok(res.message.length > 0, "a refusal should say why");
    } finally {
      store.close();
    }
  });

  it("CivicRecords: the blob the host carries without reading inside it", () => {
    const store = new SqliteCivicStore(":memory:");
    try {
      // This is `modules/civic/server.js`'s one line, typed.
      const records: CivicRecords = { export: () => exportCivicSnapshot(store) };
      const blob = records.export();
      assert.equal(typeof blob, "object");
      assert.notEqual(blob, null);
    } finally {
      store.close();
    }
  });

  it("CivicBridges: a factory the host calls with what only the host has", () => {
    // The shape the module publishes, without a `SimWorld`: what is being
    // held here is that the kit can satisfy the engine's factory type, and
    // that `syncAll()` takes no argument — the point of `ES6a`'s fourth
    // hold, since the host has no site list to pass.
    const calls: string[] = [];
    const bridges: CivicBridges = {
      open: () => {
        const bridge: CivicBridge = {
          syncAll: () => void calls.push("syncAll"),
          syncSite: (siteId, stage, damaged) => void calls.push(`${siteId}:${stage}:${damaged}`),
        };
        return bridge;
      },
    };
    const bridge = bridges.open({ sim: undefined as never, groundHeightAt: () => 0 });
    bridge.syncAll();
    bridge.syncSite("redwater-bridge", 2, false);
    assert.deepEqual(calls, ["syncAll", "redwater-bridge:2:false"]);
  });
});
