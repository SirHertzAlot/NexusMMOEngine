/**
 * Civic module server entry: builds SqliteCivicStore + CivicService from
 * moduleCtx.config.civic and ctx.stores.wallet. Publishes ctx.stores.civicStore
 * for shutdown cleanup, state inspection, and fleet snapshot checks.
 *
 * Since `ES6a` it also publishes the three things the host used to do for
 * itself, each of which made the engine name a piece of this game:
 *
 *   civicRecords  the snapshot codec. The host carried ten tables of this
 *                 schema by calling `exportCivicSnapshot` itself, and opened
 *                 an `SqliteCivicStore` of its own at recall to import into,
 *                 before any module had run. It keeps the recalled blob now
 *                 and hands it over as `config.recalled`.
 *   civicBridges  a factory for the world bridge. Only the host has the
 *                 `SimWorld` and the ground height; only this module has the
 *                 rules and the site list. So it publishes the knowing-how.
 *   gameMetrics   the Prometheus gauges and the path they answer on. The
 *                 engine's `net/health.ts` had `/metrics/civic` written into
 *                 it; the path comes from here now.
 */
import fs from "node:fs";
import { join } from "node:path";
import { loadCivicRules } from "../../packages/rules/dist/src/index.js";
import {
  CivicService,
  CivicWorldBridge,
  SqliteCivicStore,
} from "../../packages/engine-core/dist/src/civic/index.js";
import { CivicTelemetryMetrics } from "../../packages/engine-core/dist/src/logging/civic-metrics.js";
import {
  exportCivicSnapshot,
  importCivicSnapshot,
} from "../../packages/engine-core/dist/src/world/civic-sync.js";

export function createSystems(ctx) {
  const config = ctx.config?.civic ?? {};
  // No configured dataDir means a harness, not a server: ./data (gitignored)
  // rather than the working directory. See docs/MODULES.md, "Where a store lives".
  const dataDir = typeof config.dataDir === "string" ? config.dataDir : "./data";
  fs.mkdirSync(dataDir, { recursive: true });
  const store = new SqliteCivicStore(join(dataDir, "civic.db"));
  ctx.stores = ctx.stores ?? {};
  ctx.stores.civicStore = store;

  // `ES6a`: what recall handed the host, seeded here because the codec is
  // this game's. Authoritative — the world server's copy wins over whatever
  // this region had before it went away.
  const recalled = typeof config.recalled === "function" ? config.recalled() : undefined;
  if (recalled !== undefined) importCivicSnapshot(store, recalled, { authoritative: true });

  const rules = config.rules ?? loadCivicRules(config.rulesFile);
  const metrics = config.metrics ?? new CivicTelemetryMetrics();
  const wallet = ctx.stores.wallet;
  let lastTick = 0;

  const civic = new CivicService({
    rules,
    store,
    now: config.now,
    sweepEveryTicks: config.sweepEveryTicks,
    dayOf: config.dayOf,
    countMaterial: config.countMaterial ?? (() => 0),
    takeMaterial: config.takeMaterial ?? (() => false),
    grantMaterial: config.grantMaterial ?? (() => false),
    hasMaterialRoom: config.hasMaterialRoom ?? (() => false),
    balanceOf: config.balanceOf ?? ((charId) => wallet?.balanceOf(charId) ?? 0),
    spendGold: config.spendGold ?? ((charId, amount, tick) => wallet?.spend(charId, amount, tick ?? lastTick) ?? false),
    grantGold: config.grantGold ?? ((charId, amount, tick) => wallet?.grant(charId, amount, tick ?? lastTick) ?? false),
    hasBagRoom: config.hasBagRoom ?? (() => false),
    craftAndGrantItem: config.craftAndGrantItem ?? (() => null),
    ownsItem: config.ownsItem,
    onSiteStateChange: config.onSiteStateChange,
    onEscortAmbush: config.onEscortAmbush,
    nearbyEscortCount: config.nearbyEscortCount,
    escortOptions: config.escortOptions,
    metrics,
    activeAvatars: config.activeAvatars,
    respawnPool: config.respawnPool,
  });

  // The snapshot codec (`ES6a`): the host moves the blob and never reads in.
  ctx.stores.civicRecords = { export: () => exportCivicSnapshot(store) };

  // The world bridge's factory (`ES6a`). `syncAll` takes no argument: the
  // site list is this module's to know.
  ctx.stores.civicBridges = {
    open: ({ sim, groundHeightAt }) => {
      const bridge = new CivicWorldBridge({ sim, rules, groundHeightAt });
      return {
        syncAll: () => bridge.syncAll(store.listSites()),
        syncSite: (siteId, stage, damaged) => bridge.syncSite(siteId, stage, damaged),
      };
    },
  };

  // The gauges and the path they answer on (`ES6a`, C7a).
  ctx.stores.gameMetrics = { path: "/metrics/civic", render: () => metrics.renderPrometheusMetrics() };

  ctx.log(
    `[civic] ${rules.sites.length} site(s), ${rules.veins.length} vein template(s), ${rules.foundries.length} foundry(s) (${dataDir})`,
  );

  return { civic };
}

export function dispose(ctx) {
  const store = ctx.stores?.civicStore;
  if (store && typeof store.close === "function") {
    store.close();
  }
  if (ctx.stores) {
    for (const key of ["civicStore", "civicRecords", "civicBridges", "gameMetrics"]) {
      if (key in ctx.stores) delete ctx.stores[key];
    }
  }
}
