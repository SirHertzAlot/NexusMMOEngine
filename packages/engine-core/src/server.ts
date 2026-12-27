/**
 * Production server entry (Phase 3): `npm run server`.
 *
 * Wires the full authoritative stack in one Node process:
 *   SimWorld + ChunkStreamer (chunks, scatter, and navmesh tiles load
 *   around players and unload behind them) + IntentSystem +
 *   IntegrateSystem + PropCollisionSystem + Jolt PhysicsSystem + Recast NavigationSystem,
 *   SQLite persistence (save every 300 ticks + on SIGTERM/SIGINT), CSV
 *   auth, and the WebSocket gateway.
 *
 * The browser mirror client (apps/client) connects to this.
 *
 * Environment:
 *   MMO_PORT       WebSocket listen port (default 7777)
 *   MMO_EDGE       "1": players connect to the edge (EDGE_GAME_PORT), which
 *                  relays them over the core channel; the core binds no
 *                  player port (E3b). Unset: players connect here directly.
 *   MMO_DATA_DIR   server state dir: region.db, navmesh/, users.csv,
 *                  characters.db (default ./data, relative to the process cwd)
 *   MMO_CHARACTER_CATALOG the modular part catalog new characters are checked
 *                  against (default: the converted pack's catalog.json under
 *                  the repo's assets/; without it looks are checked
 *                  structurally only)
 *   MMO_WORLD_SEED procgen world seed (default 1234; a world baked from a
 *                  world spec uses the seed recorded at bake time)
 *   MMO_CHUNK_SIZE chunk world size in units (default 16)
 *   MMO_WORLD_RADIUS spawn-area chunk radius, always loaded (default 1 =
 *                  3x3 around the spawn point; a legacy world IS this area)
 *   MMO_STREAM_RADIUS chunks loaded around each player (default 8 = 17x17,
 *                  272 m: past the client's fog)
 *   MMO_PCG_ASSETS PCG asset library dir (default: the repo's content/pcg)
 *   MMO_RULES      game rules dir (default: the repo's content/rules); a
 *                  bad rules file stops the server with every problem named
 *   MMO_COMBAT     combat moves file (default: the repo's content/combat/moves.json)
 *   MMO_SCATTER    what grows on new chunks: "ecology" (natural placement of
 *                  the Synty nature set, content/ecology/wilds.ecology.json)
 *                  or "pcg" (the PCG forest graph with PICG trees). Default:
 *                  ecology when the art is on this machine, else pcg.
 *   MMO_ECOLOGY    an ecology plan file (default: content/ecology/wilds.ecology.json)
 *   MMO_QUESTS     quest and dialog content dir (default: the repo's
 *                  content/quests); a missing dir means no quests, not a boot
 *                  failure. Quest logs live in <data>/quests.db
 *   MMO_DUNGEONS   dungeon instance rules and entrances dir (default: the
 *                  repo's content/dungeons); a missing dir means no dungeons,
 *                  not a boot failure. Layouts come from the pool at
 *                  <data>/dungeons (npm run dungeon:bake), runs are kept in
 *                  <data>/instances.db
 *   MMO_INSTANCE_HOST host clients reach instances at (default localhost;
 *                  each instance listens on its own free port)
 *   MMO_MODULES    the enabled module set document (default: content/modules.json;
 *                  modules/<name>/module.json). `core` is always on. The tick's
 *                  systems are core's plus those the enabled modules add, ordered
 *                  by their after/before; a bad set stops the server with every
 *                  problem named (EA9)
 *   MMO_BIOMES     the biome registry: per-biome scatter multipliers and
 *                  creature tables (default: content/biomes.json)
 *   MMO_WILD_CREATURES=1 spawns the registry's packs as chunks load (on a
 *                  baked world with biomes; default off). Only kinds with
 *                  creature rules spawn.
 *   MMO_WILDLIFE   with MMO_WILD_CREATURES=1: also plan the wildlife table
 *                  (1 = content/wildlife/wildlife.json, or a file): trophic
 *                  ratios, danger ramping with distance from the spawn,
 *                  safe radius (docs/WILDLIFE.md), and turn the table's
 *                  species into creature kinds with a brain (flee, defend,
 *                  territorial, hunt, raid). The boot scene's structures are
 *                  the settlements (livestock ring, safe radius, raids).
 *                  MMO_WILDLIFE_LOG=1 logs each pack spawned.
 *   MMO_SCENE      a scene (content/scenes/<name>.scene.json) whose nodes spawn at boot as
 *                  creatures, props, items and quest posts (roadmap EA6); a comma-separated
 *                  list spawns each, `world` every baked town plus places; MMO_SCENES
 *                  overrides the scenes dir (alias MMO_SCENES_DIR, as bake:all names it),
 *                  MMO_PREFABS the prefab files (content/prefabs)
 *   MMO_SPECIES    the species overlay file (default content/species/species.json),
 *                  merged over the built-in roster; a bad file stops the boot
 *   MMO_CRAFTING   the crafting rules (default content/crafting/recipes.json);
 *                  a missing file means no crafting, not a boot failure; a bad
 *                  file stops the boot
 *   MMO_BOTS       computer-driven characters near the spawn point (default 0):
 *                  sparring pairs and wanderers, with random looks
 *   MMO_BOTS_HOME  "x,z" where they gather (default: beside the spawn point)
 *   MMO_BOTS_RADIUS how far from home they roam, metres (default 18)
 *   MMO_SPAWN_OVERRIDE "x,z" player spawn point, overriding the world's stored
 *                  spawn_point (the editor's Play menu "Start from")
 *   MMO_PLAYER_ABILITIES what new players can do: "swim" (default), or
 *                  "swim,fly" (flight is for expansions; "none" = walk only)
 *   MMO_USERS_CSV  accounts file (default $MMO_DATA_DIR/users.csv); the editor
 *                  points play sessions at a scratch file
 *   MMO_ADMINS     comma-separated admin usernames for the admin console
 *                  (protocol 0x10, roadmap A1; default empty = nobody)
 *   MMO_DEV_SERVER=1 makes every account an admin (development servers
 *                  only — never on a public deployment)
 *   MMO_DAY_SECONDS real seconds in one game day (default 2400 = 40 min;
 *                  0 = no day cycle: clients keep a fixed midday)
 *   MMO_DAY_OFFSET time of day at tick 0, 0..1 (0 midnight, 0.25 dawn,
 *                  0.5 noon; default 0.35, mid-morning)
 *   MMO_TERRAIN_AMPLITUDE  terrain height scale, world units (default 2)
 *   MMO_TERRAIN_FREQUENCY  terrain noise frequency, (0, 1] (default 0.02)
 *                  Must match the values the world was baked with.
 *
 *   CORE_CHANNEL_PORT the edge's internal channel, loopback only (default
 *                  4000; see docs/internals/EDGE-CORE-SPLIT.md). Session tokens are
 *                  kept in region.db's sessions table.
 *
 * Region/world (slice A): when WORLD_URL is set (e.g.
 * http://localhost:7780), this instance registers as a region with the
 * world server, heartbeats off the tick loop, and reports snapshots.
 *   WORLD_URL          world server base URL (unset = standalone region)
 *   WORLD_API_KEY      bootstrap key matching the world's WORLD_API_KEY
 *   REGION_ID          this region's id (default "region-1")
 *   REGION_CHUNK_RANGE "x0,z0,x1,z1" owned chunk bounds; when set, the
 *                      streamer loads only inside it. When WORLD_URL is
 *                      set and this is NOT set, the shard boots
 *                      unassigned (persistence P5): the world assigns a
 *                      range sized by the host's reported resources.
 *   MMO_HOST_ID        host id for assignment mode (default: hostname)
 *   REGION_ENDPOINT    advertised gateway URL (default ws://localhost:<MMO_PORT>)
 *   REGION_CAPACITY    max entities for load reporting (default 1000)
 *
 * First run: create a login with `npm run seed:user` (MMO_DEV_PASSWORD=...
 * npm run seed:user -- <username>), then point the client at
 * ws://localhost:7777.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import * as crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { loadPersistenceSettings, loadWorldSettings } from "./server-settings.js";
import { HybridDataPlaneServer } from "./data-plane-server.js";
import { resolveDataPlaneCredentials, resolveDataPlaneDbUrl } from "./persist-worker.js";
import { DATA_PLANE_ENTITY_CAPACITY } from "./sab-store.js";
import {
  Gateway,
  despawnSessionlessAvatars,
  SimWorld,
  IntentSystem,
  CharacterSystem,
  IntegrateSystem,
  PropCollisionSystem,
  PhysicsSystem,
  ColliderSystem,
  createJoltBackend,
  NavigationSystem,
  createNavigationBackend,
  makeProcgenChunkSource,
  makeTileChunkSource,
  createCachedChunkSource,
  terrainOptionsFromEnv,
  TerrainTileStore,
  SERVER_PID_FILE,
  ChunkEntityStore,
  ChunkNavmesh,
  ChunkStreamer,
  SnapshotStore,
  installShutdownHook,
  NavmeshTileRegistry,
  CsvCredentialStore,
  WorldCredentialStore,
  makeDebugSource,
  WorldClient,
  WebrpcWorldTransport,
  planFleetBoot,
  MigrationCoordinator,
  waterSurfaceFromMaps,
  type ChunkBounds,
} from "./index.js";
import { Ability, timeOfDayAt, type DayClock } from "@mmo-engine/protocol";
import { worldInfoFor } from "./terrain/world-info.js";
import { startPcgService } from "./pcg/boot.js";
import { ShardStateShipper, SNAPSHOT_UPLOAD_EVERY_TICKS } from "./world/state-shipper.js";
import { WorldCharacterSync } from "./world/character-sync.js";
import { SocialWorldSync } from "./world/social-sync.js";
import { LocalEconomyView, WorldAtomicOps } from "./world/atomic-ops.js";
import { recallShardState } from "./world/state-recall.js";
import { makeHealthHttpHandler } from "./net/health.js";
import { clampSpawn, parseSpawnOverride } from "./spawn-override.js";
import { armourFactor, RulesError } from "@mmo-engine/rules";
import { DEFAULT_LADDER } from "@mmo-engine/compose";
import { openGameProject } from "@mmo-engine/sdk";
import { openGameRules, type GameRules, type GameRulesSource } from "./rules/boot.js";
import { assembleServerSystems, mergeModuleConfig, type ServerModuleContext } from "./modules.js";
/**
 * Where this game's content is: `game.json` if there is one, else the
 * engine's own folders, with the `MMO_*` variables still winning over both
 * (ES2, @mmo-engine/sdk). Resolved once and read from everywhere below, so
 * a game that lives outside this checkout needs no engine file edited.
 */
const GAME = openGameProject();

/**
 * Load the chat module's rule bundle (complete-modularity slice 1).
 * Returns undefined when the module is absent/disabled — the gateway
 * falls back to its built-in rules.
 */
async function loadChatRules(): Promise<import("./net/gateway.js").ChatRules | undefined> {
  try {
    const entry = path.join(GAME.paths.modulesDir, "chat", "server.js");
    if (!fs.existsSync(entry)) return undefined;
    const mod = await import(pathToFileURL(entry).href);
    return mod as import("./net/gateway.js").ChatRules;
  } catch (err) {
    console.warn(`[modules] chat module failed to load, using built-in rules: ${(err as Error).message}`);
    return undefined;
  }
}
import { HooksDelegate, RulesReloader } from "./rules/reload.js";
import type { Weapon, CombatSkills, LessonTerms } from "./vocabulary.js";
import type { VeinTraitDef } from "@mmo-engine/rules";
import type { BodyPort, MagicPort, WalletPort } from "./net/ports.js";
import { hasComponent } from "bitecs";
import { CharacterRef, God, Health, Transform } from "./components.js";
import { expandPrefabs, worldNodes } from "@mmo-engine/scene";
import { loadPrefabs, loadScenes, spawnSceneOnBoot } from "./scene-spawn.js";
import { PresenceSystem, presenceObservers } from "./presence/presence-system.js";
import { addCreaturePack, createCreatureKind } from "./presence/creature-kind.js";
import { presenceReport } from "./presence/report.js";
import type { AdminExtension } from "./net/extension.js";
import type { SceneDoc } from "@mmo-engine/scene";
import { editedPack, loadServerRoster, type ServerRoster } from "./species-roster.js";
import { EMPTY_CRAFTING_RULES, loadCraftingRules, type CraftingRules } from "@mmo-engine/crafting";
import { CraftingService } from "./crafting/crafting-service.js";
import { assertEngineSkillContract } from "./rules/skill-contract.js";
import { loadScatterContent } from "./procgen/scatter-spawn.js";
import { landDry, riverAtFromMap, surfaceAt } from "./procgen/habitat.js";
import { NavObstacleSystem } from "./navigation/obstacle-system.js";
import { TILE_CACHE_SETTINGS } from "./navigation/chunk-baker.js";
import { loadCharacterCatalog, loadCreationRules, MemoryCharacterStore } from "./characters/index.js";
import { ART_CATALOG, makeWorldPopulator } from "./procgen/world-populator.js";
import { catalogBounds } from "./procgen/prop-shape.js";
import { loadScale } from "./scale.js";
import { FormationTileStore } from "./persist/formation-tiles.js";
import { ItemLedger } from "./persist/item-ledger.js";
import { migrateLegacyRegionDb } from "./persist/region-db.js";
import { biomeLookup } from "./terrain/biome-lookup.js";
import { checkBiomeRegistry, loadBiomeRegistry } from "./procgen/biome-registry.js";
import { WildCreatures } from "./procgen/wild-creatures.js";
import { DEFAULT_WILDLIFE_TABLE, loadWildlifeTable, planWildlifeChunk } from "./procgen/wildlife-table.js";
import { loadNaturalWeapons, wildlifeCreatures, withWildlife } from "./procgen/wildlife-creatures.js";
import { townSettlements } from "./procgen/wildlife-settlements.js";
import type { RaidSettlement } from "./creatures.js";
import { openEngineServices, type BreakService, type ChestService, type CivicBridge, type CivicBridges, type CivicRecords, type CivicService, type EngineServiceRegistry, type GatheringRecords, type GatheringService, type InstanceResults, type MasteryService, type QuestRecords, type QuestService, type SocialBooks } from "./services.js";

/**
 * A numeric `MMO_*` variable, or `undefined` when it is unset or empty — so
 * the key is left out of a module's config and whatever sets it next (a
 * `game.json` `modules` entry, then the module's own default) applies.
 */
const envNumber = (name: string): number | undefined => {
  const raw = process.env[name];
  return raw === undefined || raw === "" ? undefined : Number(raw);
};
import type { LootDropper } from "./items/loot-dropper.js";
import { ecologySeed32 } from "./procgen/ecology.js";
import { lineDef, rollTable } from "./items/index.js";
import { LivingSimSystem } from "./sim/living-sim-system.js";
import { CollapseSystem, loadStructureBreakables, loadVendors, placeRecordsOf, SqlitePlacesStore } from "./interact/index.js";
import { SqliteSessionStore } from "./auth/index.js";
import { coreChannelPort, startCoreChannel } from "./channel-server.js";
import {
  LogProducer,
  LogProducerClient,
  LogRingBuffer,
  LogWorkerSupervisor,
  logCharacterSyncLog,
  logNavmeshWarn,
  logRecallShardLog,
  logRulesReloaded,
  logServerShutdownSave,
  logServerModuleLog,
  logShardShipperLog,
  logSocialSyncLog,
  logStreamWarn,
  logWildlifeDebugLog,
  logWorldClientError,
  logWorldDungeonReportError,
  logWorldDungeonReported,
  logWorldMigrationAckError,
  logWorldMigrationEvent,
  logWorldMigrationObserveError,
  logWorldPresenceSyncError,
} from "./logging/index.js";
import { ChannelTransport, type EdgePush } from "./net/channel-transport.js";
import { loadCombatContent } from "./combat-content.js";
import { enemyModelPicker, loadEnemyModels } from "./enemy-models.js";
import {
  computePoolSabLayout,
  DEFAULT_L2_CACHE_BYTES,
  DEFAULT_POOL_CAPACITY,
  defaultKeyBufferBytes,
  fnv1a32,
  SpawnPoolSoA,
} from "./pools/spawn-pool-soa.js";
import { loadSpawnPoolFromDisk, saveSpawnPoolToDisk } from "./pools/spawn-pool-io.js";

/** MMO_PLAYER_ABILITIES ("swim", "swim,fly", "none") as protocol Ability bits. */
function playerAbilitiesFromEnv(value: string | undefined): number {
  if (value === undefined || value.trim() === "") return Ability.Swim;
  let bits = 0;
  for (const word of value.split(",").map((w) => w.trim().toLowerCase())) {
    if (word === "swim") bits |= Ability.Swim;
    else if (word === "fly") bits |= Ability.Fly;
    else if (word !== "none") throw new Error(`MMO_PLAYER_ABILITIES: unknown ability "${word}" (want swim, fly, or none)`);
  }
  return bits;
}

/** MMO_DAY_SECONDS / MMO_DAY_OFFSET as the welcome's day clock (null: no day cycle). */
function dayClockFromEnv(seconds: string | undefined, offset: string | undefined): DayClock | null {
  const s = Number(seconds ?? 2400);
  const o = Number(offset ?? 0.35);
  if (!Number.isFinite(s) || s < 0) throw new Error(`MMO_DAY_SECONDS must be a number of seconds >= 0 (got ${seconds})`);
  if (!Number.isFinite(o) || o < 0 || o >= 1) throw new Error(`MMO_DAY_OFFSET must be in [0, 1) (got ${offset})`);
  return s === 0 ? null : { seconds: s, offset: o };
}

function abilityNames(bits: number): string {
  const names = [bits & Ability.Swim ? "swim" : "", bits & Ability.Fly ? "fly" : ""].filter(Boolean);
  return names.length > 0 ? names.join(", ") : "only walk";
}

const PORT = Number(process.env.MMO_PORT ?? 7777);
const EDGE_MODE = process.env.MMO_EDGE === "1";
const DATA_DIR = path.resolve(GAME.paths.dataDir);
const WORLD_SEED = BigInt(process.env.MMO_WORLD_SEED ?? 1234);
const CHUNK_SIZE = Number(process.env.MMO_CHUNK_SIZE ?? 16);
/** The scenes MMO_SCENE names (read once: the spawn, the settlements and the residents share them). */
let bootScenesRead: SceneDoc[] | null = null;
const bootScenes = (): SceneDoc[] =>
  (bootScenesRead ??= loadScenes(GAME.paths.scenesDir, process.env.MMO_SCENE ?? ""));
// Save cadence and history (content/server/persistence.json, EG13; MMO_SERVER_SETTINGS overrides the folder).
const persistenceSettings = loadPersistenceSettings(GAME.paths.serverSettingsDir);
if (persistenceSettings.problem) console.warn(`[server] persistence settings ignored: ${persistenceSettings.problem}`);
// The day cycle and bots (content/server/world.json, EG14); the MMO_DAY_* and MMO_BOTS* variables still win.
const worldSettings = loadWorldSettings(GAME.paths.serverSettingsDir);
if (worldSettings.problem) console.warn(`[server] world settings ignored: ${worldSettings.problem}`);
/** The tick runs at 30 Hz (tick-loop.ts). */
const SAVE_EVERY_TICKS = Math.max(1, Math.round(persistenceSettings.settings.saveEverySeconds * 30));
/** Spawn-area chunk radius, always loaded (1 = 3x3), matching bake:world. */
const WORLD_RADIUS = Number(process.env.MMO_WORLD_RADIUS ?? 1);
if (!Number.isInteger(WORLD_RADIUS) || WORLD_RADIUS < 0) {
  throw new Error(`MMO_WORLD_RADIUS must be a non-negative integer (got ${process.env.MMO_WORLD_RADIUS})`);
}
/** Chunks loaded around each player (Chebyshev radius). */
const STREAM_RADIUS = Number(process.env.MMO_STREAM_RADIUS ?? 8);
if (!Number.isInteger(STREAM_RADIUS) || STREAM_RADIUS < 0) {
  throw new Error(`MMO_STREAM_RADIUS must be a non-negative integer (got ${process.env.MMO_STREAM_RADIUS})`);
}

async function main(): Promise<void> {
  // SAB logging layer (docs/internals/SAB-LOGGING-LAYER-SPEC.md): one ring, one worker thread.
  // Steady-state events go through the ring; boot banners and fatal errors stay on
  // stdio on purpose (they must be visible even when the log worker is not up).
  // MMO_LOG=0 starts no worker: events are then only counted as ring drops.
  const logRing = new LogRingBuffer();
  const logSupervisor = new LogWorkerSupervisor({ ring: logRing, logDir: process.env.MMO_LOG_DIR || path.join(DATA_DIR, "logs") });
  if (process.env.MMO_LOG !== "0") await logSupervisor.start();
  // Every exit path (signal handler, fatal, normal) drains the ring before the process ends.
  process.on("exit", () => {
    try { logSupervisor.stopSync(); } catch { /* exiting: nothing left to protect */ }
  });
  const gatewayLog = new LogProducerClient(LogProducer.GATEWAY, logRing);
  const worldLog = new LogProducerClient(LogProducer.WORLD, logRing);
  // ---- rules first: a bad rules file stops us before the world loads ----
  let game: GameRules;
  // The game's hooks come in beside its rules (rules/hook-overrides.ts).
  // `rulesSource` carries them into every later load, so a hot reload
  // cannot quietly drop a game back to the engine's own defaults.
  let rulesSource: GameRulesSource;
  try {
    // The manifest may name the hooks module; MMO_RULES_HOOKS still wins over it.
    const rulesEnv =
      GAME.hooksFile === undefined || process.env.MMO_RULES_HOOKS !== undefined
        ? process.env
        : { ...process.env, MMO_RULES_HOOKS: GAME.hooksFile };
    rulesSource = await openGameRules(GAME.paths.rulesDir, rulesEnv);
    game = rulesSource.load();
  } catch (err) {
    if (err instanceof RulesError) {
      console.error(`[server] ${err.message}`);
      process.exit(1);
    }
    throw err;
  }
  console.log(`[server] ${GAME.summary} | ${game.summary}`);
  // The engine's skill contract: systems name content-defined skill and
  // technique ids. A pack that declares skills must declare every one the
  // engine needs — fail loud here, never silent 0s mid-game.
  try {
    assertEngineSkillContract(game.rules, game.dir);
  } catch (err) {
    console.error(`[server] ${(err as Error).message}`);
    process.exit(1);
  }
  // The wildlife table's species become creature kinds (docs/WILDLIFE.md), under any the rules define.
  const wildlifeTable = process.env.MMO_WILDLIFE ? loadWildlifeTable(process.env.MMO_WILDLIFE === "1" ? DEFAULT_WILDLIFE_TABLE : process.env.MMO_WILDLIFE) : null;
  const wildlifeKinds = wildlifeTable ? wildlifeCreatures(wildlifeTable, loadNaturalWeapons()) : null;
  if (wildlifeKinds) game.rules.creatures.creatures = withWildlife(game.rules.creatures.creatures, wildlifeKinds);
  // Authored data beyond the rules: the species roster and the crafting rules.
  let speciesRoster: ServerRoster;
  let crafting: CraftingRules | null;
  try {
    speciesRoster = loadServerRoster();
    crafting = loadCraftingRules(GAME.paths.craftingFile);
  } catch (err) {
    console.error(`[server] ${(err as Error).message}`);
    process.exit(1);
  }
  console.log(`[${speciesRoster.summary}]`);
  console.log(
    crafting
      ? `[crafting: ${Object.keys(crafting.refining).length} refining recipe(s), ${Object.keys(crafting.reagents).length} element reagent(s)]`
      : `[crafting: no crafting content]`,
  );
  // The combat moves (content/combat/moves.json, MMO_COMBAT): timing, chaining and travel the fight runs on.
  const combatLine = loadCombatContent(GAME.paths.combatFile);
  if (combatLine) console.log(`[server] ${combatLine}`);

  // region.db is the region hot cache (see persist/region-db.ts). Earlier builds named it world.db.
  const migration = migrateLegacyRegionDb(DATA_DIR);
  if (migration === "renamed") console.log(`[server] renamed world.db to region.db in ${DATA_DIR}`);
  if (migration === "both-present") console.warn(`[server] world.db and region.db both exist in ${DATA_DIR}: using region.db, world.db left as is`);
  fs.mkdirSync(DATA_DIR, { recursive: true });

  // ---- persistence: restore the world if a snapshot exists --------------
  const store = new SnapshotStore({
    dbPath: path.join(DATA_DIR, "region.db"),
    saveEveryTicks: SAVE_EVERY_TICKS,
    keepSnapshots: persistenceSettings.settings.keepSnapshots,
    walSizeLimitBytes: persistenceSettings.settings.walLimitMb * 1024 * 1024,
    // Saves and checkpoint diagnostics become records (0x0302-0x0304, PERSIST).
    logProducer: new LogProducerClient(LogProducer.PERSIST, logRing),
  });
  // A world baked from a spec carries its own seed: scatter, navmesh keys,
  // and anything generated later must agree with its baked terrain.
  const bakedSeed = store.getMeta("world_seed");
  const worldSeed = bakedSeed !== null ? BigInt(bakedSeed) : WORLD_SEED;
  if (bakedSeed !== null && process.env.MMO_WORLD_SEED !== undefined && worldSeed !== WORLD_SEED) {
    console.warn(`[server] MMO_WORLD_SEED=${WORLD_SEED} ignored: this world was baked with seed ${worldSeed}`);
  }
  const sim = new SimWorld({ stats: game.rules.stats, movement: game.rules.movement });

  // ---- persistence P3: fleet boot recall --------------------------------
  // With WORLD_URL set, the world store is the single source of truth
  // and hot-loading from it is the normal boot path: register first
  // (P1 recall reads require an authenticated known region, and
  // registration issues this boot's fresh fencing epoch), recall into
  // the local stores, and only then restore + simulate below. The
  // WorldClient created here is the one the migration coordinator and
  // the P2 shipper use for the rest of the boot, so every post-boot
  // state-plane write carries the post-boot epoch. Standalone mode
  // (no WORLD_URL) engages none of this: local restore, unchanged.
  // Every item change, appended to region.db and written each second
  // (roadmap P2a); created here so recall can import into it.
  const itemLedger = new ItemLedger(path.join(DATA_DIR, "region.db"), { autoCheckpoint: false });
  const WORLD_URL = process.env.WORLD_URL;
  if (WORLD_URL) console.log(`[server] region.db is a hot cache; the world server at ${WORLD_URL} is the source of truth`);
  const REGION_ID = process.env.REGION_ID ?? "region-1";
  const REGION_CAPACITY = Number(process.env.REGION_CAPACITY ?? 1000);
  let worldClient: WorldClient | null = null;
  let migrationCoordinator: MigrationCoordinator | null = null;
  /**
   * The node stocks recall brought back (PL3a), held for the gathering
   * module (`ES5k`).
   *
   * Recall finishes before the gateway ticks and long before the modules are
   * assembled, so the stocks wait here rather than in a store this entry
   * point opens: whatever provides gathering seeds them when it opens its
   * own, and is the only thing that knows which rows are valid.
   */
  let recalledNodes: unknown;
  /** The civic tables as recall handed them over (`ES6a`): the module's codec reads them, not the host's. */
  let recalledCivic: unknown;
  // Persistence P5: the boot mode is planned from the env alone.
  // Standalone (no WORLD_URL) constructs no client and makes no world
  // calls. Explicit (REGION_CHUNK_RANGE set) is the P3 path verbatim.
  // Assigned (WORLD_URL set, no explicit range): the shard boots
  // unassigned, registers with its hostId, and the lease grants its
  // range + epoch — recall below then runs for the assigned range.
  const bootPlan = planFleetBoot(process.env);
  // The range this shard effectively owns, once known: the explicit
  // range, or the assigned range after registration. The streamer
  // bounds below clamp to it exactly as they clamped to the env range.
  let fleetChunkRange: { x0: number; x1: number; z0: number; z1: number } | null =
    bootPlan.mode === "explicit" ? bootPlan.chunkRange : null;
  if (bootPlan.mode !== "standalone") {
    worldClient = new WorldClient({
      transport: new WebrpcWorldTransport(WORLD_URL!),
      regionId: REGION_ID,
      chunkRange: bootPlan.mode === "explicit" ? bootPlan.chunkRange : undefined,
      hostId: bootPlan.mode === "assigned" ? bootPlan.hostId : undefined,
      endpoint: process.env.REGION_ENDPOINT ?? `ws://localhost:${PORT}`,
      capacity: REGION_CAPACITY,
      apiKey: process.env.WORLD_API_KEY ?? "",
      getStats: () => ({
        load: sim.liveEntityCount / REGION_CAPACITY,
        // TODO(slice D): real tick timing from the harness.
        tickJitterMs: 0,
        entityCount: sim.liveEntityCount,
      }),
      onError: (err, ctx) =>
        logWorldClientError(worldLog, String(ctx), (err as Error).message),
      // Region migration (slice B): acks carry registry changes and
      // hand-off outcomes for the coordinator (built after the gateway
      // exists, below; it reads this ref once assigned).
      onAck: (ack) => {
        void migrationCoordinator?.onAck(ack).catch((err: unknown) =>
          logWorldMigrationAckError(worldLog, (err as Error).message));
      },
    });
    await worldClient.start();
    if (worldClient.registered) {
      // In assignment mode the granted range arrives with the lease;
      // the P2 shipper and P4 character sync read it from this same
      // client, so they pick it up unchanged.
      fleetChunkRange = worldClient.chunkRange ?? fleetChunkRange;
      console.log(
        `[server] registered with world at ${WORLD_URL} as ${REGION_ID} (epoch ${worldClient.epoch})` +
          (bootPlan.mode === "assigned" && fleetChunkRange
            ? ` — assigned range ${fleetChunkRange.x0},${fleetChunkRange.z0}..${fleetChunkRange.x1},${fleetChunkRange.z1} via host ${bootPlan.hostId}`
            : ""),
      );
      // Recall completes here, before the restore below and long
      // before the gateway starts ticking: the ordering invariant.
      await recallShardState({
        client: worldClient,
        store,
        ledger: itemLedger,
        log: (line) => logRecallShardLog(worldLog, `[server] ${line}`),
        // Node stocks (PL3a) are kept for the gathering module, which seeds
        // them the moment it opens its store: recall finishes long before
        // assembly, and only that side knows which rows are valid (ES5k).
        seedPlaces: (places) => {
          recalledNodes = places["resource_nodes"];
          // Broken props, opened chests and doors (IX5) go into places.db the same way.
          const records = new SqlitePlacesStore(path.join(DATA_DIR, "places.db"));
          try {
            records.replaceAll(placeRecordsOf(places["place_records"]));
          } finally {
            records.close();
          }
          // `ES6a`: the host used to open an `SqliteCivicStore` of its own
          // here, before any module had run, and import ten tables of a
          // game's schema into it. It keeps the blob now, the way
          // `resource_nodes` is kept, and the civic module seeds its own
          // store from it.
          recalledCivic = places["civic"];
        },
      });
    } else {
      console.warn(`[server] world registration failed; running with local state only`);
    }
  }

  const restoredTick = store.restoreInto(sim);
  const freshBoot = restoredTick == null;
  if (!freshBoot) {
    // Sessions don't survive a restart, so restored login avatars are
    // unreachable ghosts that would accumulate one per restart.
    const ghosts = despawnSessionlessAvatars(sim);
    if (ghosts > 0) console.log(`[server] despawned ${ghosts} sessionless avatar(s) from the snapshot`);
  }

  // Physics domain (slice 8): the physics module builds Jolt, navmesh,
  // obstacles, and the collision/integration systems from this config.
  // See modules/physics/server.js. The nav backend is shared with the
  // creatures module via ctx.shared (creatures depends on physics).
  const physicsConfig = {
    chunkSize: CHUNK_SIZE,
    tileCacheSettings: TILE_CACHE_SETTINGS,
    createChunkNavmesh: (navBackend: any, obstacles: any) => new ChunkNavmesh({
      backend: navBackend,
      registry,
      registryDir: navmeshDir,
      source: procgen,
      seed: worldSeed,
      chunkWorldSize: CHUNK_SIZE,
      worker: true,
      onLoaded: (cx, cz) => obstacles.tileLoaded(cx, cz),
      // Worker fallbacks and bake failures become ring records (0x0602).
      warn: (message) => logNavmeshWarn(worldLog, message),
    }),
    onNavBackend: (navBackend: any, obstacles: any, chunkNavmesh: any) => {
      navBackendRef = navBackend;
      obstaclesRef = obstacles;
      chunkNavmeshRef = chunkNavmesh;
    },
  };

  // ---- terrain ---------------------------------------------------------------
  const terrain = makeProcgenChunkSource(terrainOptionsFromEnv());
  // The world heightmap is DATA once generated: stored tiles (baked or
  // sculpted in the editor) win; chunks without a tile — never baked, the
  // world beyond the edge — come from the generator.
  const tiles = new TerrainTileStore(path.join(DATA_DIR, "region.db"));
  const storedTiles = tiles.count();
  // One memoized source for every consumer (spawn, navmesh bake,
  // grounding, the network height channel): heights are read or generated
  // once per chunk instead of on every snapshot and reconnect.
  const procgen = createCachedChunkSource(makeTileChunkSource(tiles, terrain));
  const terrainVersion = String(terrain.terrainVersion);
  if (freshBoot) {
    store.setMeta("terrain_version", terrainVersion);
  } else if (storedTiles === 0) {
    // Legacy world (baked before tiles were stored): its scatter Y was
    // computed against the generator settings of the time. A different
    // setting restores trees floating or buried — say so loudly.
    const bakedWith = store.getMeta("terrain_version");
    if (bakedWith !== terrainVersion) {
      console.warn(
        `[server] WARNING: region.db was baked for terrain ${bakedWith ?? "(unrecorded)"}, ` +
          `but this server generates terrain ${terrainVersion} ` +
          `(amplitude ${terrain.amplitude}, frequency ${terrain.frequency}). ` +
          `Scatter will not sit on the ground. Rebake: npm run bake:world:force`,
      );
    }
  }
  const navmeshDir = path.join(DATA_DIR, "navmesh");
  const registry = new NavmeshTileRegistry({ dir: navmeshDir });

  // ---- world extent and spawn --------------------------------------------
  // A baked world records its chunk range and spawn point. A legacy world
  // is just the spawn area around the origin.
  const spawnMeta = store.getMeta("spawn_point");
  const storedSpawn = spawnMeta ? (JSON.parse(spawnMeta) as { x: number; z: number }) : { x: 0, z: 0 };
  // The editor's play mode overrides the spawn via MMO_SPAWN_OVERRIDE="x,z"
  // (Play menu "Start from"). Malformed values fall back to the stored point.
  // Clamped into a baked world's chunk range, so it cannot land off the world.
  const spawnOverride = parseSpawnOverride(process.env.MMO_SPAWN_OVERRIDE);
  const boundsMeta = store.getMeta("world_bounds");
  const bakedRange = boundsMeta ? (JSON.parse(boundsMeta) as { minChunk: number; maxChunk: number }) : null;
  const spawn = spawnOverride
    ? bakedRange
      ? clampSpawn(spawnOverride, bakedRange.minChunk, bakedRange.maxChunk, CHUNK_SIZE)
      : spawnOverride
    : storedSpawn;
  const scx = Math.floor(spawn.x / CHUNK_SIZE);
  const scz = Math.floor(spawn.z / CHUNK_SIZE);
  const area: Array<[number, number]> = [];
  for (let dz = -WORLD_RADIUS; dz <= WORLD_RADIUS; dz++) {
    for (let dx = -WORLD_RADIUS; dx <= WORLD_RADIUS; dx++) area.push([scx + dx, scz + dz]);
  }
  let bounds: ChunkBounds;
  if (bakedRange) {
    const { minChunk, maxChunk } = bakedRange;
    bounds = { minCx: minChunk, minCz: minChunk, maxCx: maxChunk, maxCz: maxChunk };
  } else {
    bounds = { minCx: scx - WORLD_RADIUS, minCz: scz - WORLD_RADIUS, maxCx: scx + WORLD_RADIUS, maxCz: scz + WORLD_RADIUS };
  }
  if (fleetChunkRange) {
    // A region streams only the chunks it owns: the explicit
    // REGION_CHUNK_RANGE, or (P5) the range the world assigned.
    const { x0, z0, x1, z1 } = fleetChunkRange;
    bounds = {
      minCx: Math.max(bounds.minCx, x0),
      minCz: Math.max(bounds.minCz, z0),
      maxCx: Math.min(bounds.maxCx, x1),
      maxCz: Math.min(bounds.maxCz, z1),
    };
  }

  if (storedTiles === 0 && (freshBoot || store.getMeta("terrain_version") === terrainVersion)) {
    // Freeze the spawn area's terrain into tiles (fresh worlds, and legacy
    // worlds whose generator settings still match): from here on it is
    // editable data, not a formula.
    tiles.putMany(
      area.map(([cx, cz]) => {
        const heights = new Float32Array(procgen.chunkSamples);
        procgen.generateChunk(worldSeed, cx, cz, 0, heights);
        return { cx, cz, heights };
      }),
    );
  }

  // ---- streaming ---------------------------------------------------------
  // Chunks (terrain entity + scatter + navmesh tile) load around players
  // and unload behind them; unloaded chunks' entities live in region.db
  // (ChunkEntityStore) and come back exactly as they were left. The spawn
  // area stays loaded. Restored chunks are adopted, never loaded twice.
  // Chunk navmesh (slice 8): created by the physics module via
  // physicsConfig.createChunkNavmesh; see onNavBackend below.
  let navBackendRef: any = null;
  let obstaclesRef: any = null;
  let chunkNavmeshRef: any = null;
  let physicsRef: PhysicsSystem | null = null;
  // Unload passes write rows on the tick thread. The snapshot store's
  // background worker already checkpoints region.db after every save, so
  // this connection leaves checkpoints (and their fsync) to it.
  const chunkStore = new ChunkEntityStore(path.join(DATA_DIR, "region.db"), { autoCheckpoint: false });
  const formationTiles = new FormationTileStore(path.join(DATA_DIR, "region.db"), { autoCheckpoint: false });
  // The item ledger (roadmap P2a) is created with the snapshot store
  // above, so the P3 recall could import world events into it.
  // Baked worlds have a sea: nothing is scattered below it.
  const seaLevelMeta = store.getMeta("sea_level");
  // Baked worlds have water: swimming happens against its surface, and
  // shorelines grow reeds.
  const water =
    seaLevelMeta === null
      ? null
      : waterSurfaceFromMaps({ level: tiles.getMap("water_level"), water: tiles.getMap("water") }, Number(seaLevelMeta));
  // What each biome holds: scatter multipliers and creature tables.
  const biomesFile = GAME.paths.biomesFile;
  const { registry: biomes } = loadBiomeRegistry(biomesFile);
  const biomeAt = biomeLookup(store, tiles);
  const worldBiomes = store.getMeta("world_biomes");
  if (worldBiomes) {
    const kinds = [...Object.keys(game.rules.creatures.creatures), ...Object.keys(speciesRoster.roster)];
    for (const p of checkBiomeRegistry(biomes, { worldBiomes: JSON.parse(worldBiomes) as string[], kinds })) console.warn(`[biomes] ${p} (${biomesFile})`);
  }
  // The global scale (content/scale.json, MMO_SCALE): a bad file refuses to boot.
  const scale = loadScale();
  // What grows on new chunks (see world-populator: ecology or PCG).
  const populator = await makeWorldPopulator({
    scale,
    worldSeed,
    chunkWorldSize: CHUNK_SIZE,
    seaLevel: seaLevelMeta === null ? undefined : Number(seaLevelMeta),
    biomeAt: biomeAt ?? undefined,
    biomes,
    waterAt: water ?? undefined,
    terrain: procgen,
    // Formation tiles the bake solved (any it didn't are solved on demand and stored).
    formationTiles: { store: formationTiles, terrainVersion },
    log: (l) => console.log(l),
  });
  const streamer = new ChunkStreamer({
    terrain: procgen,
    worldSeed,
    chunkWorldSize: CHUNK_SIZE,
    store: chunkStore,
    populator,
    navmesh: chunkNavmeshRef,
    // Each loaded chunk is static ground for physics bodies. The hook is
    // lazy (physics assembles after the streamer is built) but must be
    // the ChunkColliderHook object shape ({add, remove}) — an earlier
    // revision wrapped it as a bare function, which crashed warm() with
    // "colliders?.add is not a function".
    colliders: ((() => {
      type Hook = { add(cx: number, cz: number, heights: Float32Array): boolean; remove(cx: number, cz: number): void };
      let hook: Hook | null = null;
      const get = (): Hook => {
        if (hook) return hook;
        if (!physicsRef) throw new Error("physics not yet assembled");
        hook = physicsRef.terrainColliders(CHUNK_SIZE);
        return hook;
      };
      return {
        add: (cx: number, cz: number, heights: Float32Array) => get().add(cx, cz, heights),
        remove: (cx: number, cz: number) => get().remove(cx, cz),
      };
    })() as import("./streaming/chunk-streamer.js").ChunkColliderHook),
    bounds,
    pinned: area,
    loadRadius: STREAM_RADIUS,
    // Runtime warnings become ring records (0x0601/0x0602) instead of stderr.
    warn: (message) => (message.startsWith("[navmesh]")
      ? logNavmeshWarn(worldLog, message)
      : logStreamWarn(worldLog, message)),
  });
  // Streamer warm/adopt runs after assembly (below): it registers terrain
  // colliders, which need the physics module's terrainColliders hook.

  // ---- auth + gateway ----------------------------------------------------
  // Slice C: with a world the accounts live there (the CSV backs sign-ins
  // the world doesn't know yet); without one the region keeps its CSV.
  const usersCsv = new CsvCredentialStore(
    process.env.MMO_USERS_CSV ?? path.join(DATA_DIR, "users.csv"),
  );
  const credentialStore = worldClient?.registered
    ? new WorldCredentialStore(worldClient, usersCsv)
    : usersCsv;
  // Domain stores (characters, guilds, social, parties, instance results)
  // are built by their modules during assembly and published on
  // moduleCtx.stores; server.ts reads them back post-assembly below.
  // credentialStore stays here: auth is irreducible core.
  // The licensed modular pack is only on machines that have the art
  // (assets/ is never committed): elsewhere looks are checked structurally.
  const catalogFile = GAME.paths.characterCatalogFile;
  const characterCatalog = loadCharacterCatalog(catalogFile);
  console.log(
    characterCatalog
      ? `[characters] ${characterCatalog.parts.length} modular parts (${catalogFile})`
      : `[characters] no part catalog at ${catalogFile}: looks are checked structurally`,
  );
  // What a player may choose at creation (EB7). No file is the normal
  // case and means the engine's defaults; a file that is there and wrong
  // is said out loud, because a game that wrote it meant it.
  const creation = loadCreationRules(GAME.paths.characterCreationFile);
  // One line, carrying the problems, rather than one line each: stdio at
  // this boundary is budgeted (scripts/lint-no-console.mjs) and a refused
  // file belongs with the boot banners, not in a list of its own.
  console.log(
    creation.from === null
      ? "[characters] creation: the engine's defaults (no character-creation.json)"
      : creation.problems.length === 0
        ? `[characters] creation: ${creation.rules.parts.length} categories, ${creation.rules.colours.length} colours (${creation.from})`
        : `[characters] creation: the engine's defaults — ${creation.from} was refused: ${creation.problems.join("; ")}`,
  );
  // Kinematic character control (gravity/jump/grounding) corrects the
  // integrated Y in the same tick, before snapshot collection. Players are
  // held inside the world's edge.
  const playerAbilities = playerAbilitiesFromEnv(process.env.MMO_PLAYER_ABILITIES);
  const dayClock = dayClockFromEnv(
    process.env.MMO_DAY_SECONDS ?? String(worldSettings.settings.daySeconds),
    process.env.MMO_DAY_OFFSET ?? String(worldSettings.settings.dayOffset),
  );
  // The game day at a tick (0 is a Sunday); absent when the server keeps no calendar.
  const gameDayOf = dayClock ? (tick: number) => Math.floor(dayClock.offset + tick / 30 / dayClock.seconds) : undefined;
  // The body system is made below with the hooks; hard landings reach it through this.
  /**
   * The enabled modules' services (ES4), read through SERVICE_TABLE. Assigned
   * right after assembly below; every closure above runs later, in a tick or
   * a request, which is why they can read it.
   */
  let services!: EngineServiceRegistry;
  let bodyRef: BodyPort | null = null;
  let magicRef: MagicPort | null = null;
  // Slice 6: creatures domain comes from the creatures module.
  let creaturesRef: {
    creatures: import("./creatures.js").CreatureSystem;
    bots: import("./bots.js").BotSystem | null;
    crowd: import("./navigation/crowd-system.js").CrowdSystem | null;
  } | null = null;
  const creaturesOf = () => {
    if (!creaturesRef) throw new Error("creatures: this path needs the creatures module, which is not enabled");
    return creaturesRef.creatures;
  };
  // Slice 7: character domain comes from the character module.
  // `ES5q`: the progression is a `MasteryService` here, not the class — what
  // this file calls on it is eight things, declared in services.ts.
  let characterRef: {
    character: import("./index.js").CharacterSystem;
    mastery: MasteryService;
  } | null = null;
  const characterOf = () => {
    if (!characterRef) throw new Error("character: this path needs the character module, which is not enabled");
    return characterRef.character;
  };
  const masteryOf = () => {
    if (!characterRef) throw new Error("mastery: this path needs the character module, which is not enabled");
    return characterRef.mastery;
  };
  // Character domain (slice 7): the character module builds character,
  // animation, mastery, and stats from this config during assembly.
  // See modules/character/server.js.
  const characterConfig = {
    chunkSource: procgen,
    worldSeed,
    chunkSize: CHUNK_SIZE,
    dataDir: DATA_DIR,
    bounds: {
      minX: bounds.minCx * CHUNK_SIZE,
      minZ: bounds.minCz * CHUNK_SIZE,
      maxX: (bounds.maxCx + 1) * CHUNK_SIZE,
      maxZ: (bounds.maxCz + 1) * CHUNK_SIZE,
    },
    water: water ?? undefined,
    rules: game.rules,
    getBodyRef: () => bodyRef,
  };
  // Creatures domain (AI1, slice 6): the creatures module builds bots, crowd,
  // creatures, and needs from this config during assembly.
  // See modules/creatures/server.js.
  // Wildlife: the animal models (gitignored local species -> catalog ids, `npm run wildlife:models`) and the towns of the boot scene.
  const wildlifeModelsFile = process.env.MMO_WILDLIFE_MODELS || path.join(GAME.contentDir, "wildlife", "models.local.json");
  const wildlifeModels: Record<string, string[]> = (() => {
    try {
      return wildlifeTable && fs.existsSync(wildlifeModelsFile)
        ? (JSON.parse(fs.readFileSync(wildlifeModelsFile, "utf8")) as Record<string, string[]>)
        : {};
    } catch {
      return {};
    }
  })();
  const modelPick = new Map<string, number>();
  const wildlifeModelOf = (kind: string): string | undefined => {
    const ids = wildlifeModels[kind];
    if (!ids?.length) return undefined;
    const n = modelPick.get(kind) ?? 0;
    modelPick.set(kind, n + 1);
    return ids[n % ids.length];
  };
  // EM1: enemy kinds' art models from the gitignored content/enemies/models.local.json (see enemy-models.ts).
  // Without the licensed art's local map, the committed stand-in map gives the quadrupeds the stand-in models
  // (scripts/gen-placeholder-art.mjs), so an animal gets its rig and corpse on a checkout with no art.
  const enemyModelsFile = (() => {
    if (process.env.MMO_ENEMY_MODELS && fs.existsSync(process.env.MMO_ENEMY_MODELS)) {
      return process.env.MMO_ENEMY_MODELS;
    }
    const localFile = path.join(GAME.contentDir, "enemies", "models.local.json");
    if (fs.existsSync(localFile)) return localFile;
    const pkgLocal = path.join(GAME.engineContentDir, "enemies", "models.local.json");
    if (fs.existsSync(pkgLocal)) return pkgLocal;
    const rootPlaceholder = path.join(GAME.contentDir, "enemies", "models.placeholder.json");
    if (fs.existsSync(rootPlaceholder)) return rootPlaceholder;
    return path.join(GAME.engineContentDir, "enemies", "models.placeholder.json");
  })();
  const parsedEnemyModels = loadEnemyModels(
    enemyModelsFile,
    (msg) => console.warn(`[enemies] ${msg}`),
    (kind) => kind in game.rules.creatures.creatures,
  );
  const enemyModelOf = enemyModelPicker(parsedEnemyModels);

  const wildlifeSpeciesCount = Object.keys(wildlifeModels).length;
  const enemyKindsCount = Object.keys(parsedEnemyModels).length;
  if (wildlifeSpeciesCount > 0 || enemyKindsCount > 0) {
    logServerModuleLog(worldLog, `[creatures] model mappings loaded: ${wildlifeSpeciesCount} wildlife species, ${enemyKindsCount} enemy kinds`);
  }
  const wildlifeSettlements: RaidSettlement[] =
    wildlifeTable && process.env.MMO_SCENE ? townSettlements(bootScenes(), loadPrefabs(GAME.paths.prefabsDir)) : [];
  const botCount = Number(process.env.MMO_BOTS ?? worldSettings.settings.bots.count);
  const botHome = process.env.MMO_BOTS_HOME?.split(",").map(Number) ?? worldSettings.settings.bots.home ?? undefined;
  const respawnPoolPath = path.join(DATA_DIR, "pools", "world-respawns.sab.bin");
  const respawnPool = (() => {
    if (!fs.existsSync(respawnPoolPath)) return new SpawnPoolSoA();
    const loaded = loadSpawnPoolFromDisk(respawnPoolPath);
    if (loaded.capacity >= DEFAULT_POOL_CAPACITY) return loaded;
    const expandedKeyCap = Math.max(loaded.keyBytesUsed, defaultKeyBufferBytes(DEFAULT_POOL_CAPACITY));
    if (computePoolSabLayout(DEFAULT_POOL_CAPACITY, expandedKeyCap).totalBytes <= DEFAULT_L2_CACHE_BYTES) {
      return SpawnPoolSoA.decodeBinary(loaded.encodeBinary(), {
        capacity: DEFAULT_POOL_CAPACITY,
        maxBudgetBytes: DEFAULT_L2_CACHE_BYTES,
      });
    }
    return loaded;
  })();
  const resolveCreatureKindByHash = (archHash: number): string | undefined => {
    const target = archHash >>> 0;
    for (const kind of Object.keys(game.rules.creatures.creatures)) {
      if ((fnv1a32(kind) >>> 0) === target) return kind;
    }
    return undefined;
  };
  const livingSim = new LivingSimSystem({
    dayClock: dayClock ?? undefined,
    waterSurfaceAt: water ? (x: number, z: number) => surfaceAt(water, seaLevelMeta === null ? undefined : Number(seaLevelMeta), x, z) : undefined,
    groundHeightAt: (x: number, z: number) => characterOf().groundHeight(x, z),
  });
  const creaturesConfig = {
    rules: game.rules,
    botCount,
    botHome: botHome && botHome.length === 2 ? { x: botHome[0], z: botHome[1] } : { x: spawn.x + 6, z: spawn.z + 10 },
    botRadius: process.env.MMO_BOTS_RADIUS ? Number(process.env.MMO_BOTS_RADIUS) : worldSettings.settings.bots.radiusM,
    characterCatalog,
    groundHeightAt: (x: number, z: number) => characterOf().groundHeight(x, z),
    playerAbilities,
    // hasCrowd/crowdBackend now come from ctx.shared.navBackend (physics module)
    // Wildlife (docs/WILDLIFE.md): the day clock, the warning cones, who hurt a creature, the water, the animal models, the towns raiders go for.
    timeOfDay: dayClock ? (tick: number) => timeOfDayAt(dayClock, tick, 30) : undefined,
    warn: (e: number, x: number, z: number, yaw: number, range: number, ms: number, tick: number) => {
      const tg = services.optional("telegraphs");
      tg?.cast(sim, { source: e, shape: { kind: "cone", x, z, yaw, range, halfAngle: 0.7 }, warnMs: ms, amount: 0 }, tick);
    },
    cancelWarn: (e: number, tick: number) => { services.optional("telegraphs")?.cancelFrom(e, tick); },
    attackerOf: (e: number) => services.optional("combat")?.lastAttacker(e),
    waterSurfaceAt: water ? (x: number, z: number) => surfaceAt(water, seaLevelMeta === null ? undefined : Number(seaLevelMeta), x, z) : undefined,
    waterDepthAt: water ? (x: number, z: number) => { const s = surfaceAt(water, seaLevelMeta === null ? undefined : Number(seaLevelMeta), x, z); return s === null ? 0 : Math.max(0, s - characterOf().groundHeight(x, z)); } : undefined,
    // Wildlife models first, then the enemies' (EM1); a kind in neither spawns on its stand-in block.
    modelOf: (kind: string) => wildlifeModelOf(kind) ?? enemyModelOf(kind),
    settlements: () => wildlifeSettlements,
    respawnPool,
    kindResolver: resolveCreatureKindByHash,
    dayClock: dayClock ?? undefined,
    livingSim,
  };
  // The biomes' wild packs follow loaded chunks (MMO_WILD_CREATURES=1).
  let startWild: (() => void) | null = null;
  if (process.env.MMO_WILD_CREATURES === "1") {
    if (!biomeAt) {
      console.warn("[biomes] MMO_WILD_CREATURES=1 but this world has no biome map: no wild packs");
    } else {
      const wild = new WildCreatures({
        registry: biomes,
        // Debug seam (MMO_WILDLIFE_LOG=1): ring records at DEBUG instead of stdout.
        log: process.env.MMO_WILDLIFE_LOG === "1" ? (l) => logWildlifeDebugLog(worldLog, l) : undefined,
        extraPlan: wildlifeTable
          ? (cx, cz) => planWildlifeChunk(wildlifeTable, {
              seed: ecologySeed32(worldSeed), cx, cz, chunkWorldSize: CHUNK_SIZE, biomeAt,
              centres: [{ x: spawn.x, z: spawn.z, kind: "spawn" }, ...wildlifeSettlements.map((s) => ({ x: s.x, z: s.z, kind: "settlement" as const }))],
              depthAt: water ? (x, z) => { const w = surfaceAt(water, seaLevelMeta === null ? undefined : Number(seaLevelMeta), x, z); return w === null ? null : w - characterOf().groundHeight(x, z); } : undefined,
              spawnable: (k) => creaturesOf().has(k),
            })
          : undefined,
        // A species the overlay edits sets its pack size where the biome table doesn't.
        spawner: {
          has: (k) => creaturesOf().has(k),
          isCreature: (e) => creaturesOf().isCreature(e),
          spawnPack: (sim, k, x, z, size, spread) => creaturesOf().spawnPack(sim, k, x, z, size ?? editedPack(speciesRoster, k), spread),
        },
        packSizeOf: (k) => editedPack(speciesRoster, k),
        seed: ecologySeed32(worldSeed),
        chunkWorldSize: CHUNK_SIZE,
        biomeAt,
        // No packs in the water, nor on ground at or below the sea (the lake lookup finds no water near a low dry basin).
        blocked: water
          ? (x, z, aquatic) => {
              const ground = characterOf().groundHeight(x, z);
              const surface = surfaceAt(water, seaLevelMeta === null ? undefined : Number(seaLevelMeta), x, z);
              // Aquatic packs need deep enough water to swim in; land packs need dry ground.
              return aquatic ? surface === null || surface - ground < 1 : !landDry(ground, surface, 0);
            }
          : (_x, _z, aquatic) => aquatic,
      });
      // The chunks already loaded spawn their packs on attach, which needs the creature system: that is
      // assembled below, so the hook goes on once it is (startWild).
      startWild = () => {
        // With the presence service, the packs are its records: a chunk's packs sleep until a player comes near (PR1).
        if (presence?.kindById("creature")) wild.usePresence(presence);
        streamer.attachContents(sim, wild);
        const kinds = new Set(Object.values(biomes.biomes).flatMap((b) => b.creatures.table.map((c) => c.kind)));
        const waiting = [...kinds].filter((k) => !(k in game.rules.creatures.creatures));
        const st = wild.stats();
        console.log(
          `[biomes] wild packs on: ${st.packs} pack(s), ${st.creatures} creature(s)${presence?.kindById("creature") ? `, ${st.spawned} pack(s) recorded` : ""} round the spawn area` +
            (waiting.length > 0 ? `; no creature rules yet for ${waiting.join(", ")}` : ""),
        );
      };
    }
  }
  // Stamina gating (slice 5): the combat module builds it; see combatConfig below.
  // (needs now comes from the creatures module; see creaturesConfig above)
  // (mastery now comes from the character module; see characterConfig above)
  // Economy (EC1): the economy module builds the wallet, trade, vendor and
  // auction systems during assembly (see modules/economy/server.js). The
  // wallet holder is filled post-assembly for pre-assembly configs that
  // need it (quests grantGold); the items module reads ctx.stores.wallet
  // directly since economy is its dependency.
  const walletHolder: { current: WalletPort | null } = { current: null };
  // Gathering (EG1, ES5k): resource nodes from the boot scene (tree stands,
  // ore veins, fishing spots) and the materials pouch. The gathering module
  // builds both during assembly (see modules/gathering/server.js); the host
  // only states what it asks of them, and goes without when that module is
  // off — the nodes a scene names are not registered, and the pouch is empty
  // and takes nothing, so a building cannot be mended and a gathered reward
  // does not land. Reach, pace, pouch size, training and regrow pace come
  // from content/rules/gathering.json (hot-reloaded, EG11, through setRules).
  const gatheringHolder: { current: GatheringService | null } = { current: null };
  const pouch: GatheringService = {
    countOf: (h, m) => gatheringHolder.current?.countOf(h, m) ?? 0,
    take: (h, m, q) => gatheringHolder.current?.take(h, m, q) ?? false,
    grant: (h, m, q) => gatheringHolder.current?.grant(h, m, q) ?? false,
    hasRoom: (h, m, q) => gatheringHolder.current?.hasRoom(h, m, q) ?? false,
    spend: (h, m, q) => gatheringHolder.current?.spend(h, m, q) ?? false,
    register: (e, k, spec) => void gatheringHolder.current?.register(e, k, spec),
    setRules: (r) => void gatheringHolder.current?.setRules(r),
    forgetPouch: (h) => void gatheringHolder.current?.forgetPouch(h),
  };
  // A gather trains the node's skill (woodcutting, mining, fishing) on the
  // gatherer's sheet, which is the host's mastery rather than the module's.
  const gatheringConfig = {
    dataDir: DATA_DIR,
    rules: game.rules.gathering,
    pool: respawnPool,
    recalledNodes: () => recalledNodes,
    train: (avatar: number, skill: string, difficulty: number, key: number) => {
      masteryOf().train(avatar, skill, difficulty, key, Date.now());
    },
  };
  // Items (roadmap M3a, slice 2): the items module builds the service from
  // this config during assembly. No inline construction — see
  // modules/items/server.js.
  // Atomic operations A2: with a world client, the grant path's commit
  // executor delegates to the atomic-ops coordinator; the coordinator
  // itself is built after assembly (it fences through the character
  // sync), so the executor resolves it lazily through this ref. In
  // standalone mode the executor is absent and grants stay local.
  const atomicOpsRef: { ops: WorldAtomicOps | null } = { ops: null };
  const itemsConfig = {
    dataDir: DATA_DIR,
    rules: game.rules,
    tickHz: 30,
    groundHeightAt: (x: number, z: number) => characterRef ? characterOf().groundHeight(x, z) : 0 /* items restore before the character module exists; ground drops are short-lived */,
    rankOrder: DEFAULT_LADDER.ranks.map((r) => r.id),
    ledger: itemLedger,
    kindOf: (e: number) => creaturesOf().kindOf(e),
    ...(worldClient
      ? {
          atomicGrant: {
            loot: async (character: number, sourceId: string, instanceId: string, def: number) => {
              const ops = atomicOpsRef.ops;
              if (!ops) throw new Error("atomic ops not wired");
              const r = await ops.loot({ character, sourceId, instanceId, def });
              return r.ok
                ? { ok: true as const }
                : { ok: false as const, message: `grant refused by the world (${r.rejection}: ${r.message})` };
            },
          },
        }
      : {}),
  };
  // Crafting (gateway execution): the "craft" GatewayExtension validates
  // incoming craft/recipe messages with Zod at the boundary and executes
  // through the @mmo-engine/crafting rules — recipe derivation, mastery
  // check, material consumption, item grant. The service owns no storage:
  // a skill's level is one question to the mastery service, the crafted
  // item resolves to a loot-pool def by (base, rank), and raw materials come from the
  // gathering pouch — the one pouch gathering fills, persisted in
  // gathering.db and shipped to the world record by PL3b.
  const craftingService = new CraftingService({
    rules: crafting ?? EMPTY_CRAFTING_RULES,
    masteryOf: (entity, skill) => masteryOf().levelOf(entity, skill),
    countMaterial: (character, material) => pouch.countOf(character, material),
    takeMaterial: (character, material, qty) => pouch.take(character, material, qty),
    hasBagRoom: (character) => itemsOf().store.hasRoom(character),
    grantItem: (character, item, rank) => {
      const d = itemsOf().defs;
      const def = d.ofBase(item).find((i) => d.ranks[i] === rank) ?? -1;
      return def >= 0 && itemsOf().give(character, def).ok;
    },
    grantItemWithId: (character, item, rank) => {
      const d = itemsOf().defs;
      const def = d.ofBase(item).find((i) => d.ranks[i] === rank) ?? -1;
      if (def < 0) return null;
      const res = itemsOf().give(character, def);
      return res.ok ? (res.itemId ?? null) : null;
    },
    onCrafted: (character, itemId, _item, _rank, avatarEid, characterName) => {
      if (itemId !== null) {
        civicRef?.bindCraftedItemProvenance(character, characterName, itemId, avatarEid);
      }
    },
    // Fleet mode (atomic ops A2): with a world client, the craft's
    // commit routes through the coordinator's craftExecute and the
    // produced item is materialised by the settled outcome instead of
    // a local grant — same lazy-ref pattern as the grant path above.
    // Standalone: no executor, crafts stay local.
    ...(worldClient
      ? {
          atomicCraft: {
            craft: async (
              character: number,
              consumes: Array<{ instanceId: string; count: number }>,
              goldFee: number,
              outputs: Array<{ instanceId: string; def: number }>,
            ) => {
              const ops = atomicOpsRef.ops;
              if (!ops) throw new Error("atomic ops not wired");
              const r = await ops.craft({ character, consumes, goldFee, outputs });
              return r.ok
                ? { ok: true as const }
                : { ok: false as const, message: `craft refused by the world (${r.rejection}: ${r.message})` };
            },
          },
          defOfItem: (item: string, rank: string) => {
            const d = itemsOf().defs;
            return d.ofBase(item).find((i) => d.ranks[i] === rank) ?? -1;
          },
          allocateItem: (def: number) => itemsOf().store.create(def, itemsOf().defs.durability[def]),
          discardItem: (item: number) => itemsOf().store.destroy(item),
          itemInBag: (character: number, item: number) => itemsOf().store.inBagOf(character, item),
        }
      : {}),
  });
  // What a blow gets through: worn armour per the rules' armourHalf;
  // bots and props wear nothing. armourFactor lives in @mmo-engine/rules
  // beside the formula it feeds. Dungeon runs ask through the same
  // function, by character id.
  const wornFactor = (id: number, kind?: "cut" | "blunt" | "thrust"): number =>
    armourFactor(game.rules, itemsOf().armourTotal(id), kind ? { kind } : undefined);
  // What a character swings: the item in the main hand, by the character's
  // id on its avatar. Bots and props hold nothing (fists).
  // Slice 2: items/itemDefs come from the items module during assembly.
  // Closures defined before assembly resolve them lazily via these refs.
  let itemsRef: import("./items/index.js").ItemService | null = null;
  const itemsOf = (): import("./items/index.js").ItemService => {
    if (!itemsRef) throw new Error("items: this path needs the items module, which is not enabled");
    return itemsRef;
  };
  const weaponOf = (e: number): Weapon | null => {
    if (!hasComponent(sim.ecs, CharacterRef, e)) return creaturesOf().weaponOf(e);
    return itemsOf().weaponForCharacter(CharacterRef.idHi[e] * 4294967296 + CharacterRef.idLo[e]);
  };
  // Creature drops (L2): the items module builds the dropper during assembly.
  // It receives the wallet via ctx.stores (published by the economy module) so creature kills can drop gold (EC1).
  // Rules hot reload (ED1): combat and death hold the delegate, and a
  // reload (validated off the tick, applied first thing in one) swaps the
  // hooks behind it and pushes the new tables into the systems.
  const hooks = new HooksDelegate(game.hooks);
  const reloader = new RulesReloader(game.dir, (g) => {
    game = g;
    hooks.current = g.hooks;
    if (wildlifeKinds) g.rules.creatures.creatures = withWildlife(g.rules.creatures.creatures, wildlifeKinds);
    creaturesOf().setRules(g.rules.creatures.creatures, g.rules.items.bases);
    creaturesOf().setAi(g.rules.creatures.ai);
    dropperRef?.setCreatures(g.rules.creatures.creatures);
    dropperRef?.setTables(g.rules.loot.tables ?? {});
    itemsOf().setLoot(g.rules.loot);
    itemsOf().defs.applyRules(g.rules);
    bodyRef?.setRules(sim, g.rules.body, g.rules.appearance);
    // Movement (EG5): systems read sim.movement each step; creatures follow a changed walk.
    sim.movement = g.rules.movement;
    masteryOf().setDisciplines(g.rules.disciplines.disciplines);
    masteryOf().setPacing(g.rules.skills.pacing);
    pouch.setRules(g.rules.gathering);
    // Social limits (EG9): the reloader only watches after the gateway exists.
    gw.setSocial(g.rules.social);
    magicRef?.setRules(g.rules.spells);
    logRulesReloaded(worldLog, g.summary);
  }, { source: rulesSource });
  // Quests and dialog (P1): the gateway's "quest" extension and a system
  // checking places and bags; kills come through the death hook below.
  const rankOrder = DEFAULT_LADDER.ranks.map((r) => r.id);
  // World chests (IX1): scene Structures with a Chest component; opened chests drop their loot table at the chest.
  let chestSeed = 20261024;
  const dropTable = (s: SimWorld, table: string, x: number, z: number, owner: number): number => {
    const items = itemsOf();
    const defs = rollTable(game.rules.loot.tables ?? {}, table, items.defs, rankOrder, () => (chestSeed = (Math.imul(chestSeed, 1664525) + 1013904223) >>> 0) / 4294967296);
    defs.forEach((def, i) => items.spawnDrop(s, def, x + Math.cos(i * 2.4) * 0.8, z + Math.sin(i * 2.4) * 0.8, owner));
    return defs.length;
  };
  // What players changed in the world that the snapshot does not keep: broken props, opened chests and doors (IX5).
  const placesStore = new SqlitePlacesStore(path.join(DATA_DIR, "places.db"));
  // The props module builds the chests and the breakables (ES5l); the host
  // states what it asks of them and goes without when that module is off,
  // which means a scene's chests and breakables are simply not registered,
  // so nothing opens and nothing breaks.
  const chestHolder: { current: ChestService | null } = { current: null };
  const breakHolder: { current: BreakService | null } = { current: null };
  const chestsOf: ChestService = {
    register: (eid, key, spec, s) => void chestHolder.current?.register(eid, key, spec, s),
  };
  // The three absent answers are the ones the system itself gives when
  // nothing is registered: anyone may strike, a blow counts once, no stages.
  const breaksOf: BreakService = {
    register: (s, eid, key, def) => void breakHolder.current?.register(s, eid, key, def),
    canHit: (s, attacker, target) => breakHolder.current?.canHit(s, attacker, target) ?? true,
    kindScale: (target, kind) => breakHolder.current?.kindScale(target, kind) ?? 1,
    damageStages: () => breakHolder.current?.damageStages(),
  };
  // Props that break (IX4, IX5): a scene node with a Breakable component. The last attacker owns the loot.
  // Shops placed in scenes (IX8): content/vendors.json templates, defined on the economy's vendor system the first time a node names one.
  const { templates: vendorTemplates, byArchetype: shopByArchetype } = loadVendors(GAME.paths.vendorsFile);
  /** Bind a content template to an entity, defining it on the economy's vendor system the first time. Null on success, else why not. */
  const attachVendor = (eid: number, template: string): string | null => {
    const vs = services.optional("vendor");
    if (!vs) return "this server has no economy";
    const t = vendorTemplates.get(template);
    if (!t) return `no vendor template "${template}"`;
    if (!vs.templateIds().includes(template)) {
      vs.define({
        id: template,
        name: t.name,
        buybackRate: t.buybackRate,
        stock: t.stock.flatMap((l) => {
          const def = lineDef(itemsOf().defs, { base: l.base, rank: l.rank }, rankOrder);
          return def < 0 ? [] : [{ def, price: l.price, quantity: l.quantity }];
        }),
      });
    }
    return vs.attach(eid, template) ? null : "could not attach";
  };
  const structureKinds = loadStructureBreakables(GAME.paths.structuresFile);
  // Buildings that fall when their parts break (DE4): parts stay static until one breaks.
  const collapse = new CollapseSystem({ store: placesStore });
  // What the props module needs from the host: where a break and an opened
  // chest are kept, the pool everything respawning shares, the items a
  // chest costs and a table rolls, the pouch a repair spends, who struck
  // last, and what a break means to a building — `CollapseSystem` is the
  // host's own, so toppling stays here.
  const propsConfig = {
    placesStore,
    pool: respawnPool,
    has: (holder: number, base: string) => itemsOf().countBase(holder, base) > 0,
    take: (holder: number, base: string) => itemsOf().takeBase(holder, base),
    drop: dropTable,
    materials: { count: (holder: number, material: string) => pouch.countOf(holder, material), spend: (holder: number, material: string, n: number) => pouch.spend(holder, material, n) },
    killerOf: (e: number): number | undefined => services.optional("combat")?.lastAttacker(e),
    onBreak: (s: SimWorld, ev: { eid: number; x: number; z: number; loot?: string; killer?: number }) => {
      collapse.partBroken(s, ev.eid);
      if (ev.loot === undefined) return;
      const killer = ev.killer;
      const owner = killer !== undefined && hasComponent(s.ecs, CharacterRef, killer) ? CharacterRef.idHi[killer] * 4294967296 + CharacterRef.idLo[killer] : 0;
      dropTable(s, ev.loot, ev.x, ev.z, owner);
    },
  };
  // Quests and dialog (P1, slice 4): the quests module builds the service
  // from this config during assembly. See modules/quests/server.js.
  const questsConfig = {
    questDir: GAME.paths.questsDir,
    dataDir: DATA_DIR,
    getSpeciesNear: () => Object.entries(game.rules.creatures.creatures).map(([id, c]) => ({ id, name: c.name })),
    getItemBases: () => Object.keys(game.rules.items.bases).filter((b) => itemsOf().defs.ofBase(b).length > 0),
    countInBag: (character: number, base: string) => itemsOf().countBase(character, base),
    grantItem: (character: number, base: string) => {
      const def = itemsOf().resolveBase(base);
      return def >= 0 && itemsOf().grantItem(character, def);
    },
    grantGold: (character: number, amount: number) => {
      walletHolder.current?.grant(character, amount, sim.currentTick);
    },
  };
  // A scene's nodes spawn through the creature, prop, item and quest paths (EA6, data-driven entities).
  // After items and quests exist, so item and quest nodes have somewhere to go: this runs once the systems are assembled.
  const spawnBootScene = (): void => {
  if (process.env.MMO_SCENE) {
    const scenes = bootScenes();
    const prefabs = loadPrefabs(GAME.paths.prefabsDir);
    const r = spawnSceneOnBoot(
      scenes,
      {
        sim,
        creatures: creaturesOf(),
        presence: presence?.kindById("creature") ? { addPack: (key, kind, x, z, size) => addCreaturePack(presence, key, kind, x, z, { size }) } : undefined,
        table: () => loadScatterContent().table,
        scale,
        bounds: fs.existsSync(ART_CATALOG) ? catalogBounds(ART_CATALOG) : undefined,
        groundHeightAt: (x, z) => characterOf().groundHeight(x, z),
        // Buildings and land props refuse to stand in the water (habitat.ts).
        seaLevel: seaLevelMeta === null ? undefined : Number(seaLevelMeta),
        waterAt: water ?? undefined,
        riverAt: tiles.getMap("river") ? riverAtFromMap(tiles.getMap("river")!) : undefined,
        prefabs,
        species: (id) => speciesRoster.roster[id],
        items: {
          place: (base, rank, x, z) => {
            const def = lineDef(itemsOf().defs, { base, rank }, rankOrder);
            return def < 0 ? null : itemsOf().placeFixture(sim, def, x, z);
          },
          discard: (ids) => ids.forEach((i) => itemsOf().discardGround(sim, i)),
        },
        resources: { register: (eid, key, spec) => pouch.register(eid, key, spec) },
        chests: { register: (eid, key, spec) => chestsOf.register(eid, key, spec, sim) },
        // A region shard spawns only what stands in its chunks (the migration.ts convention: x0 <= cx < x1).
        inRange: fleetChunkRange
          ? (x, z) => {
              const r = fleetChunkRange!, cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
              return cx >= r.x0 && cx < r.x1 && cz >= r.z0 && cz < r.z1;
            }
          : undefined,
        breakables: { register: (eid, key, def) => breaksOf.register(sim, eid, key, def) },
        collapse: { registerBuilding: (s, key, parts, o) => collapse.registerBuilding(s, key, parts, o) },
        structureBreakable: (kind) => structureKinds.get(kind),
        vendors: { attach: attachVendor },
        // `ES5o`: which quests have a giver, and what an NPC record looks
        // like, is the quest service's business and not this file's.
        quests: { place: (quest, x, z) => questsRef?.place(quest, x, z) ?? "quests not yet assembled" },
      },
      store,
    );
    // The presence summary rides on the scene line: it is what the scene's camps became (no stdio line of its own).
    const st = presence?.stats();
    console.log(
      `[scene] ${scenes.map((s) => s.name).join(", ")}: ${r.spawned.length} node(s) spawned (${r.spawned.map((s) => `${s.id}=${s.what}`).join(", ")})` +
        (r.skipped.length > 0 ? `; skipped ${r.skipped.map((s) => `${s.id} (${s.reason})`).join(", ")}` : "") +
        (st ? `; presence: ${st.records} record(s) dormant until a player comes near (budget ${st.budgetUnits} units)` : ""),
    );
  }
  };
  // Dungeon instances (D4): the gateway's "dungeon" extension starts a
  // sandbox gateway per run from the prebaked pool and commits its result.
  // Slice 3: the dungeons module builds the pool, the InstanceManager, and
  // the instance-result store from this config during assembly. See
  // modules/dungeons/server.js. The character and instance-result stores
  // now live on moduleCtx.stores (built by the character/dungeons modules);
  // train reads the character store lazily — it only runs during live runs.
  const dungeonsConfig = {
    dungeonDir: GAME.paths.dungeonsDir,
    dataDir: DATA_DIR,
    instanceHost: process.env.MMO_INSTANCE_HOST || "localhost",
    scale,
    getGame: () => game,
    credentialStore,
    getGateway: () => gw,
    getWeaponOf: (character: number) => {
      const def = itemsOf().mainHandDef(character);
      if (def < 0) return null;
      const d = itemsOf().defs;
      return { technique: d.technique[def], item: { mass: d.mass[def], edge: d.edge[def], point: d.point[def], hardness: d.hardness[def] }, reach: d.length[def], family: d.bases[def] };
    },
    getArmourOf: (character: number, kind?: "cut" | "blunt" | "thrust") => wornFactor(character, kind),
    getLootPool: () => itemsOf().defs.ofSource("mob"),
    getChestPool: () => itemsOf().defs.ofSource("chest"),
    grantItem: (character: number, def: number) => itemsOf().grantItem(character, def),
    train: (character: number, skill: string, difficulty: number, key: number) => {
      // Nobody is here to train: an offline gather credited to whoever owns
      // the node. The host used to build a scratch sheet from the index,
      // load the saved rows into it, train and save — four reaches into a
      // game's progression for one act (`ES5q`). Rows in, rows out now.
      const rows = masteryOf().trainSaved(characterStore?.loadSkills?.(character), skill, difficulty, key, Date.now());
      if (rows !== null) characterStore?.saveSkills?.(character, rows);
    },
  };
  const combatSkills: CombatSkills = {
    get: (e, id) => masteryOf().levelOf(e, id),
    train: (e, id, difficulty, key) => masteryOf().train(e, id, difficulty, key, Date.now()),
    techniqueSkill: (t) => game.rules.combat.techniques[t]?.skill,
    familiarity: (e, family) => masteryOf().familiarity(e, family),
    useFamily: (e, family) => masteryOf().useFamily(e, family, Date.now()),
    knows: (e, technique) => masteryOf().knows(e, technique),
  };
  // Combat domain (M2/M5, slice 5): the combat module builds the full cluster
  // from this config during assembly. See modules/combat/server.js.
  const combatConfig = {
    // A building holds out against a blow from anyone below its minStrength (IX6).
    canBreak: (attacker: number, target: number): boolean => breaksOf.canHit(sim, attacker, target),
    kindScale: (target: number, kind: string): number => breaksOf.kindScale(target, kind),
    // A building part is hit at its middle, not at the pivot it is placed by (DE4c).
    hitBody: (target: number) => collapse.hitBody(sim, target),
    rules: game.rules,
    hooks,
    combatSkills,
    getWeaponOf: weaponOf,
    getWornFactor: wornFactor,
    getCreaturesPlace: (s: unknown, e: number) => creaturesOf().place(sim, e),
    getGateway: () => gw,
    // A fallen resident lies where it fell (ResidentSystem removes it and brings someone new later); creatures rise on their own timers.
    getRespawnSeconds: (e: number) => (services.optional("residents")?.isResident(e) ? Number.POSITIVE_INFINITY : creaturesOf().respawnSeconds(e)),
    getDropper: () => dropperRef,
    getQuests: () => questsRef,
    getKindOf: (e: number) => creaturesOf().kindOf(e),
    getPoolSlotOf: (e: number) => creaturesOf().poolSlotOf(e),
    respawnPool,
    // Blow resolution (EG6): read each strike, so a rules reload applies at once.
    getCombatTuning: () => ({ resolution: game.rules.combat.resolution, unarmed: game.rules.items.unarmed }),
  };
  // What a blow gets through: worn armour per the rules' armourHalf;
  // (armourOf and combatDamage now live in the combat module; see combatConfig above)
  // Players come back at the spawn point (placement lives in the gateway,
  // which owns the spawn grid); bots rise where they fell.
  // The dropper comes from the items module (slice 2); the death callback
  // resolves it lazily via the mutable ref assigned after assembly.
  let dropperRef: LootDropper | null = null;
  // Slice 4: quests comes from the quests module; lazy ref for the death callback.
  let questsRef: QuestService | null = null;
  let civicRef: CivicService | null = null;
  let civicWorldBridgeRef: CivicBridge | null = null;
  const civicConfig = {
    dataDir: DATA_DIR,
    // `ES6d`: the path, not the parsed rules. The host used to call
    // `loadCivicRules` here, which meant the engine read a game's foundries,
    // escrow terms and bridge stages to hand them straight back to the module
    // that owns them — and meant a game whose civic rules come from somewhere
    // other than a file on this disk could not have any. Every other module
    // gets a path (`questDir`, `dungeonDir`, `lessonsFile`) and reads it
    // itself; this one now does too, and `modules/civic/server.js` has taken
    // `config.rules ?? loadCivicRules(config.rulesFile)` since `ES6a`.
    rulesFile: GAME.paths.civicRulesFile,
    dayOf: () => (gameDayOf ? gameDayOf(sim.currentTick) : Math.floor(Date.now() / 86_400_000)),
    countMaterial: (charId: number, material: string) => pouch.countOf(charId, material),
    takeMaterial: (charId: number, material: string, qty: number) => pouch.take(charId, material, qty),
    grantMaterial: (charId: number, material: string, qty: number) => pouch.grant(charId, material, qty),
    hasMaterialRoom: (charId: number, material: string, qty: number) => pouch.hasRoom(charId, material, qty),
    hasBagRoom: (charId: number) => itemsOf().store.hasRoom(charId),
    craftAndGrantItem: (charId: number, item: string, rank: string) => {
      const d = itemsOf().defs;
      const def = d.ofBase(item).find((i) => d.ranks[i] === rank) ?? -1;
      if (def < 0) return null;
      const res = itemsOf().give(charId, def);
      return res.ok ? (res.itemId ?? null) : null;
    },
    ownsItem: (charId: number, itemId: number) => itemsOf().store.inBagOf(charId, itemId),
    onSiteStateChange: (siteId: string, stage: number, damaged: boolean) => {
      civicWorldBridgeRef?.syncSite(siteId, stage, damaged);
    },
    onEscortAmbush: (_siteId: string, x: number, z: number) => {
      const kind = ["bandit", "raider", "goblin", "wolf"].find((k) => creaturesOf().has(k));
      if (kind) creaturesOf().spawnPack(sim, kind, x, z, [1, 2]);
    },
    recalled: () => recalledCivic,
    respawnPool,
  };
  // The tick's systems (roadmap EA9): the core module's instances in the order
  // modules/core/module.json fixes, plus whatever the enabled set adds. A bad
  // set (unknown id, cycle) stops the boot with every problem listed.
  // The module context outlives the assembly call: modules publish domain
  // stores on ctx.stores during createSystems (character, social, dungeons,
  // economy), and server.ts reads them back post-assembly below.
  // The towns' people (SG3b): the boot scene's structure positions by node id (a structure's node id is its structure id), and the baked manifests.
  const residentsConfig = {
    structurePositions: (): Map<string, { x: number; z: number }> | null => {
      if (!process.env.MMO_SCENE) return null;
      const prefabs = loadPrefabs(GAME.paths.prefabsDir);
      return new Map(bootScenes().flatMap((s) => worldNodes(expandPrefabs(s, prefabs).doc)).map((w) => [w.node.id, { x: w.position[0], z: w.position[2] }]));
    },
    manifestsDir: GAME.paths.settlementsDir,
    catalog: characterCatalog,
    timeOfDay: dayClock ? (tick: number) => timeOfDayAt(dayClock, tick, 30) : undefined,
    groundHeightAt: (x: number, z: number) => characterOf().groundHeight(x, z),
    // Unset leaves the key out, so game.json's `modules.residents` can set it
    // and the system's own default (800 / 300) applies when neither does.
    maxEntities: envNumber("MMO_RESIDENTS_MAX"),
    maxFull: envNumber("MMO_RESIDENTS_FULL"),
    // Deaths are kept (places.db); someone new moves in three game days after.
    raided: () => creaturesOf().raids(),
    store: placesStore,
    // A resident who keeps a shop sells from the template for that kind of shop (content/vendors.json byArchetype).
    attachShop: (eid: number, archetype: string) => {
      const template = shopByArchetype[archetype] ?? shopByArchetype["*"];
      if (template) attachVendor(eid, template);
    },
    detachShop: (eid: number) => void services.optional("vendor")?.detach(eid),
    replaceMs: dayClock ? 3 * dayClock.seconds * 1000 : 3 * 3_600_000,
    livingSim,
    // No calendar, no day: the schedule keeps ordinary days (the bark still takes day 0).
    dayOf: gameDayOf,
    // The teaching this game offers (ES5m). The file is a game's content and
    // the curve that prices a lesson is its own, so the module reads both and
    // hands back the `LessonTerms` the gateway asks for.
    lessonsFile: GAME.paths.lessonsFile,
  };
  const moduleCtx: ServerModuleContext = {
    sim,
    log: (m) => logServerModuleLog(worldLog, m),
    // Slices 2-6: modules read their bootstrap config from here.
    // Slices 2-6: the host's own wiring, with game.json's `modules` block
    // layered under it (ES4) — a key the host sets wins, one it leaves unset
    // comes from the manifest, one neither sets is the module's default. A
    // module the host wires nothing for still reads its manifest settings,
    // which is how a game's own module is configured without touching this.
    config: mergeModuleConfig(
      { items: itemsConfig, dungeons: dungeonsConfig, quests: questsConfig, combat: combatConfig, creatures: creaturesConfig, character: characterConfig, physics: physicsConfig, economy: { dataDir: DATA_DIR, itemsOf }, gathering: gatheringConfig, props: propsConfig, social: { dataDir: DATA_DIR }, residents: residentsConfig, civic: civicConfig },
      GAME.moduleConfig,
    ),
  };
  /**
   * What a game's gathering has saved, as the world record needs it
   * (`ES5k`). Absent module: no pouch rides a character's record and the
   * snapshot carries no node stocks.
   */
  const gatheringRecords = (): GatheringRecords | null => (moduleCtx.stores?.gatheringRecords as GatheringRecords | undefined) ?? null;
  /**
   * What this game's teaching is worth (`ES5m`), from whatever module offers
   * it. The gateway asks a `LessonTerms` and takes whatever answers, so the
   * curve, the floors and the price stay with the game. Absent module: there
   * is nothing to teach, which is what `lessons.json` being absent has always
   * meant.
   */
  const lessonTermsOf = (): LessonTerms | null => (moduleCtx.stores?.lessonTerms as LessonTerms | undefined) ?? null;
  // The presence service (PR1): objects nobody can see sleep. MMO_PRESENCE=0 turns it off (scene packs spawn at boot as before).
  const presenceOn = process.env.MMO_PRESENCE !== "0";
  let gwRef: Gateway | null = null;
  const presence = presenceOn
    ? new PresenceSystem({
        rules: game.rules.presence,
        interest: game.rules.interest,
        observers: () => presenceObservers(gwRef?.playerEids() ?? [], creaturesRef?.bots?.entities ?? [], game.rules.presence.botsObserve),
        tickHz: 30,
        meta: store,
        // Nothing wakes over a chunk that is not loaded (its terrain colliders are in once it is).
        groundReady: (x, z) => streamer.isLoaded(Math.floor(x / CHUNK_SIZE), Math.floor(z / CHUNK_SIZE)),
      })
    : null;
  const assembled = await assembleServerSystems({
    modulesDir: GAME.paths.modulesDir,
    setFile: GAME.paths.modulesSetFile,
    provided: {
      core: {
        reloader,
        streamer,
        presence: presence ?? { name: "presence", step: () => {} },
        collapse,
      },
    },
    ctx: moduleCtx,
  }).catch((err: Error) => {
    console.error(`[server] ${err.message}`);
    process.exit(1);
  });
  // Slices 2-5: items, dropper, dungeons, quests, and the combat cluster
  // come from their modules.
  services = openEngineServices(assembled);
  // Everything a game may do without (ES5): the module is off, the feature
  // is absent, and the lazy accessors above say which module to enable if a
  // path that needs one is ever reached.
  itemsRef = services.optional("items") ?? null;
  // The economy module owns the wallet; pre-assembly configs use it lazily.
  walletHolder.current = services.optional("wallet") ?? null;
  // The gathering module owns the nodes and the pouch, the same way (ES5k).
  gatheringHolder.current = services.optional("gathering") ?? null;
  // And the props module owns the chests and the breakables (ES5l).
  chestHolder.current = services.optional("chests") ?? null;
  breakHolder.current = services.optional("breaks") ?? null;
  dropperRef = services.optional("dropper") ?? null;
  const dungeons = services.optional("dungeons") ?? null;
  questsRef = services.optional("quests") ?? null;
  const quests = questsRef;
  const civic = services.optional("civic") ?? null;
  civicRef = civic;
  itemsRef?.setProvenanceLookup((id) => civic?.provenanceOf(id));
  // `ES6d`: the traits come from whatever module published them, not from
  // rules the host parsed. What a trait *does* to an item is the engine's
  // (`items/trait-modifiers.ts`, `VeinTraitDef`): "this was made of that
  // material and is a little better for it" is item vocabulary. Which traits
  // exist is the game's. No module, no traits, and an item is just itself.
  const itemTraits = moduleCtx.stores!.itemTraits as readonly VeinTraitDef[] | undefined;
  if (itemTraits) itemsRef?.setTraitDefs(itemTraits);
  // Combat cluster (slice 5): assign bodyRef for the physics fall callback,
  // magicRef for the rules reloader.
  bodyRef = services.optional("body") ?? null;
  magicRef = services.optional("magic") ?? null;
  // Creatures domain (slice 6).
  const creatureSystem = services.optional("creatures");
  creaturesRef = creatureSystem
    ? {
        creatures: creatureSystem,
        bots: services.optional("bots") ?? null,
        crowd: services.optional("crowd") ?? null,
      }
    : null;
  if (presence && creatureSystem) {
    presence.registerKind(createCreatureKind({
      creatures: creatureSystem,
      rules: game.rules.creatures.creatures,
      settlements: () => wildlifeSettlements,
      timeOfDay: (tick) => (dayClock ? timeOfDayAt(dayClock, tick, 30) : null),
      tickHz: 30,
      legSeconds: game.rules.presence.creatureLegSeconds,
      raidRescanSeconds: game.rules.creatures.ai.raidRescanSeconds,
      wakeRadiusM: (far) => presence.defaultWakeRadiusM(far),
    }));
    presence.clearPrevious(sim);
  }
  (startWild as (() => void) | null)?.();
  // Physics domain (slice 8): the streamer holds a chunk back until its
  // terrain colliders are in, so this one the server cannot do without.
  physicsRef = services.get("physics");
  // Character domain (slice 7).
  characterRef = {
    character: services.get("character"),
    mastery: services.get("mastery"),
  };
  // `ES6a`: the host used to build the bridge itself, which meant naming
  // `CivicWorldBridge` and reaching through `civic.store` for the site list.
  // The module publishes the factory; the host supplies the sim and the
  // ground, which are the only parts it has.
  const civicBridges = moduleCtx.stores!.civicBridges as CivicBridges | undefined;
  if (civicBridges) {
    civicWorldBridgeRef = civicBridges.open({
      sim,
      groundHeightAt: (x, z) => characterOf().groundHeight(x, z),
    });
    civicWorldBridgeRef.syncAll();
  }
  // Domain stores, built by their modules during assembly and published on
  // moduleCtx.stores: the gateway consumes them below. Undefined when the
  // owning module is disabled — the gateway falls back to its in-memory
  // defaults, and the dungeon reporter skips when the dungeons module is off.
  const characterStore = moduleCtx.stores!.characterStore as import("./characters/index.js").SqliteCharacterStore | undefined;
  // Persistence P4: the world character sync needs one concrete store.
  // When the character module is disabled, share a single in-memory
  // store between the gateway and the sync (the gateway's own fallback
  // would be a second, divergent instance).
  const effectiveCharacterStore = characterStore ?? new MemoryCharacterStore();
  // `ES5v`: the interfaces, not the SQLite classes. Those are a kit's now,
  // and the host has no business knowing which one a module published.
  const guildStore = moduleCtx.stores!.guildStore as import("./guild.js").GuildStore | undefined;
  const socialStore = moduleCtx.stores!.socialStore as import("./social-store.js").SocialStore | undefined;
  const partyStore = moduleCtx.stores!.partyStore as import("./party.js").PartyStore | undefined;
  /** What this game's civic tables have saved, for the shard snapshot (`ES6a`). */
  const civicRecords = moduleCtx.stores!.civicRecords as CivicRecords | undefined;
  /** How this game's guilds, parties and friend lists are built (`ES5u`). */
  const books = moduleCtx.stores!.socialBooks as SocialBooks | undefined;
  /**
   * A finished run's rows, from whatever module offers them (`ES5s`). The
   * host carries them to the world server and reads nothing inside them.
   * Absent module: no run happens, so there is nothing to carry.
   */
  const instanceResults = moduleCtx.stores!.instanceResults as InstanceResults | undefined;
  /**
   * What this game's quests have saved, as the world record needs it
   * (`ES5o`), from whatever module offers it. Absent module: no log rides a
   * character's record, which is what a server with no quests has always
   * done.
   */
  const questRecords = (): QuestRecords | null => (moduleCtx.stores?.questRecords as QuestRecords | undefined) ?? null;
  // PL3c: guilds, parties, friends and blocks are world records; the local stores are seeded from them
  // here, before the gateway's books read them, and written through the sync's tracked stores after.
  const socialSync =
    worldClient?.registered && guildStore && partyStore && socialStore
      ? new SocialWorldSync({
          client: worldClient,
          guilds: guildStore,
          parties: partyStore,
          social: socialStore,
          reload: (kind) => gw.reloadSocial(kind),
          log: (line) => logSocialSyncLog(worldLog, `[server] ${line}`),
        })
      : null;
  await socialSync?.boot();
  /**
   * The guilds, parties and friend lists, opened over whichever stores this
   * boot settled on (`ES5u`). No social module means no books: the gateway
   * refuses each op with a reason rather than keeping a set in memory that
   * looks like it works and persists nothing.
   */
  const socialBooks =
    books && guildStore && partyStore && socialStore
      ? books.open({
          guilds: socialSync?.guildStore ?? guildStore,
          parties: socialSync?.partyStore ?? partyStore,
          social: socialSync?.socialStore ?? socialStore,
          clock: () => Date.now(),
        })
      : {};
  spawnBootScene();
  if (respawnPool.activeCount > 0) {
    const poolCreatures = creaturesOf().instantiateFromPool(
      sim,
      respawnPool,
      resolveCreatureKindByHash,
    );
    logServerModuleLog(
      worldLog,
      `[pools] loaded ${respawnPool.activeCount} active slot(s) (${poolCreatures.length} creature(s) instantiated) from ${respawnPoolPath}`,
    );
  }
  // Streamer warm/adopt (deferred from before assembly): loading pinned
  // chunks registers terrain colliders, which need physicsRef (assigned
  // above). Contents attached earlier (attachContents) still reach these
  // chunks — ChunkStreamer.load() calls contents.load per chunk.
  const adopted = streamer.adopt(sim);
  const warmed = streamer.warm(sim);
  console.log(
    `[stream] ${adopted} chunk(s) restored, ${warmed} loaded for the spawn area; ` +
      `radius ${STREAM_RADIUS} around players, world chunks ${bounds.minCx}..${bounds.maxCx} x ${bounds.minCz}..${bounds.maxCz} ` +
      `(scatter plan ${populator.planHash.slice(0, 12)}…)`,
  );
  console.log(`[modules] ${assembled.modules.join(", ")} | tick order: ${assembled.order.map((s) => s.name).join(" ")}`);
  // Which of the table's services this boot has, and which are off (ES4).
  console.log(`[modules] ${services.summary}`);
  // Session tokens survive a restart (E3): the edge's resync finds them.
  const sessionStore = new SqliteSessionStore(path.join(DATA_DIR, "region.db"));
  // Cross-region presence (S2): the gateway reports online names and asks
  // where friends play; without a world client both are inert. `worldClient`
  // was assigned during the fleet boot block when WORLD_URL is set; these closures
  // only run once players are around, long after.
  // Persistence P4: global characters at the world tier. Only in
  // fleet mode and only when this boot's registration landed (the
  // sync rides the same single WorldClient as recall, the shipper
  // and the migration coordinator; its character ops need the lease).
  // Standalone mode passes nothing and is byte-identical.
  // Atomic operations A2: with a registered client, the character
  // sync also carries the economy projection (wallet + bags) so the
  // world record holds gold + inventory, and the atomic-ops
  // coordinator routes trade/vendor/auction/grant commits through
  // the world ops, fenced by the sync's session locks. Standalone
  // mode constructs neither (byte-identical).
  const economyView = worldClient?.registered
    ? new LocalEconomyView({
        wallet: walletHolder.current as WalletPort,
        store: itemsOf().store,
        durabilityOf: (def) => itemsOf().defs.durability[def] ?? 100,
      })
    : null;
  const worldCharacters =
    worldClient?.registered
      ? new WorldCharacterSync({
          client: worldClient,
          store: effectiveCharacterStore,
          economy: economyView ?? undefined,
          // PL3b: the character's quest log and pouch ride its world record, so they follow it to any region.
          extras: {
            extrasOf: (id) => ({ ...(questRecords() ? { quests: questRecords()!.loadQuests(id) } : {}), pouch: gatheringRecords()?.loadPouch(id) ?? {} }),
            seed: (id, extras) => {
              if (extras.quests !== undefined) questRecords()?.replaceQuests(id, extras.quests);
              if (extras.pouch !== undefined) {
                gatheringRecords()?.replacePouch(id, extras.pouch);
                pouch.forgetPouch(id);
              }
            },
          },
          log: (line) => logCharacterSyncLog(worldLog, `[server] ${line}`),
        })
      : null;
  const atomicOps = worldCharacters && worldClient?.registered
    ? new WorldAtomicOps({ client: worldClient, fences: worldCharacters })
    : null;
  if (atomicOps) atomicOpsRef.ops = atomicOps;
  // PR #430 / Phase 2: MMO_DATA_PLANE flag switches production boot to 3-thread data plane topology.
  const DATA_PLANE_MODE = process.env.MMO_DATA_PLANE === "1" || process.env.MMO_DATA_PLANE === "true";
  let dataPlaneServer: HybridDataPlaneServer | null = null;
  if (DATA_PLANE_MODE) {
    dataPlaneServer = new HybridDataPlaneServer({
      entityCapacity: DATA_PLANE_ENTITY_CAPACITY,
      spawnWorkers: true,
      spawnPersistWorker: true,
      simAutoStart: true,
      simMode: "fused-intents",
      decodeMovementIntents: true,
      // The sim worker shares this process's log ring (SAB + exact capacity);
      // its budget overruns become records instead of stdio formatting.
      logRingSab: logRing.sab,
      logRingCapacity: logRing.capacity,
      // Default: the SurrealMX server (`npm run db`, ws://127.0.0.1:8000, fsync per commit).
      // MMO_DATA_PLANE_STORE=rocksdb restores the RocksDB ledger under <MMO_DATA_DIR>/data-plane;
      // MMO_DATA_PLANE_DB overrides both (mem:// = volatile).
      dbUrl: resolveDataPlaneDbUrl(process.env.MMO_DATA_PLANE_DB, DATA_DIR, process.env.MMO_DATA_PLANE_STORE),
      dbUser: resolveDataPlaneCredentials(process.env).user,
      dbPass: resolveDataPlaneCredentials(process.env).pass,
    });
    await dataPlaneServer.startWorkers();
    console.log(
      `[server] 3-thread data-plane topology ENABLED (MMO_DATA_PLANE=1): Gateway -> SPSC Queue -> 30Hz SimWorker -> PersistWorker`,
    );
  } else {
    console.log(`[server] in-process simulation loop active (rollback path; MMO_DATA_PLANE=0)`);
  }

  // E3b: with MMO_EDGE=1 the players' sockets are the edge's, relayed over the core channel (started below).
  const toEdge: { push: EdgePush } = { push: () => {} };
  const edgeRelay = EDGE_MODE ? new ChannelTransport((type, payload) => toEdge.push(type, payload), coreChannelPort()) : null;
  // The play debugger's presence panel (PR1): `presence` in the console answers the threshold report.
  const presenceConsole: AdminExtension | null = presence
    ? {
        kind: "presence",
        onMessage: () => {},
        adminCommand: "presence",
        runAdminCommand: () => ({
          ok: true,
          message: JSON.stringify(presenceReport({
            stats: presence.stats(),
            timings: gwRef?.getTickTimings().systems ?? [],
            kinds: presence.registeredKinds(),
            thresholdMs: game.rules.presence.reportThresholdMs,
            entitiesOf: (sys) => (sys === "creatures" && creaturesRef ? creaturesRef.creatures.count() : undefined),
          })),
        }),
      }
    : null;
  const gw: Gateway = new Gateway({
    authRateLimit: {
      maxFailures: Number(process.env.MMO_AUTH_RATE_LIMIT_MAX ?? 100),
      windowMs: Number(process.env.MMO_AUTH_RATE_LIMIT_WINDOW_MS ?? 60_000),
      exemptIps: process.env.NODE_ENV === "production" ? [] : ["127.0.0.1", "::1", "::ffff:127.0.0.1", "localhost"],
    },
    ...(dataPlaneServer ? { dataPlaneQueue: dataPlaneServer.gatewayInputQueue } : {}),
    port: PORT,
    ...(edgeRelay ? { transport: edgeRelay } : {}),
    scale,
    sessionStore,
    worldCharacters: worldCharacters ?? undefined,
    atomicOps: atomicOps ?? undefined,
    damageStages: () => breaksOf.damageStages(),
    // Chat rules from the chat module (slice 1: the gateway no longer imports
    // chat rules directly). Falls back to built-ins if the module is absent.
    chatRules: await loadChatRules(),
    // Party, guild, chat and slot limits (EG9); a rules reload swaps them.
    social: game.rules.social,
    needs: game.rules.needs,
    // What a lesson is worth, from whatever module offers teaching (ES5m). No
    // module, no terms, and the gateway answers a lesson request unsupported.
    lessons: lessonTermsOf(),
    // A pupil takes one lesson a game day (a real day with no calendar).
    gameDay: gameDayOf,
    // GET /health (EA19), plus a module's own gauges at the path it names
    // (C7a, `ES6a`); PCG's handler composes with it.
    http: makeHealthHttpHandler({ metrics: moduleCtx.stores!.gameMetrics as { path: string; render(): string } | undefined }),
    presence: {
      report: (names) => void worldClient?.reportPresence(names),
      query: (names) => {
        if (!worldClient) return Promise.reject(new Error("no world client"));
        return worldClient.queryPresence(names);
      },
    },
    ...(bodyRef ? { body: bodyRef } : {}),
    ...(magicRef ? { magic: magicRef } : {}),
    // Per-session intent/pickup budgets and the frame cap (roadmap T1).
    ingress: game.rules.ingress,
    // Interest management: on unless MMO_INTEREST=0 (dungeon instances run their own gateway, which sees everything).
    ...(process.env.MMO_INTEREST === "0" ? {} : { interest: game.rules.interest }),
    world: sim,
    // The streamer runs first: chunks it loads this tick are in this
    // tick's delta, and physics picks up their bodies in the same tick.
    systems: assembled.systems,
    // Each one is here only while its module is: an absent extension is a
    // feature the gateway answers "unsupported" for, not a null to guard.
    extensions: [quests, dungeons, craftingService, civic, presenceConsole].filter((x): x is NonNullable<typeof x> => x !== null),
    ...(itemsRef ? { items: itemsRef } : {}),
    // Players spawn standing on the terrain (a baked world's ground is
    // anywhere from a swamp floor below 0 to mountain tops).
    groundHeightAt: (x, z) => characterOf().groundHeight(x, z),
    creatures: {
      // Without the creatures module there are no creature entities, so the
      // rules still name the kinds and the three live reads answer empty.
      has: (k) => creaturesRef !== null && k in game.rules.creatures.creatures,
      // The admin spawnlist names creature kinds from the rules (A3); without this only props show.
      kinds: () => (creaturesRef === null ? [] : Object.keys(game.rules.creatures.creatures).sort()),
      spawnPack: (w, k, x, z) => creaturesRef?.creatures.spawnPack(w, k, x, z) ?? [],
      nameOf: (e) => creaturesRef?.creatures.nameOf(e),
      entities: () => creaturesRef?.creatures.entities() ?? [],
    },
    spawnPoint: spawn,
    // Where a character who logged out inside a run comes back (`ES5s`):
    // the service answers, because which doors exist is a game's content.
    respawnAnchors: dungeons?.respawnAnchors() ?? [],
    // "Start from": characters enter at the chosen point, not where they were saved.
    spawnOverridden: spawnOverride !== null,
    // Baked worlds: extent + coarse map for the client's far horizon.
    worldInfo: worldInfoFor(store, tiles, CHUNK_SIZE) ?? undefined,
    credentialStore,
    characterStore: effectiveCharacterStore,
    // `ES5u`: the gateway is handed the three books rather than three stores
    // to build them from. Which store each is built over is the host's call
    // and nobody else's — in fleet mode the world sync's tracked stores
    // stand in front of the module's — so the module publishes the factory
    // and this is where it is called.
    ...socialBooks,
    socialStore: socialSync?.socialStore ?? socialStore,
    characterCatalog,
    creationRules: creation.rules,
    playerAbilities,
    dayClock: dayClock ?? undefined,
    startTick: freshBoot ? 1 : restoredTick! + 1,
    // Terrain-height channel (slice 4.1): the gateway attaches authoritative
    // 16x16 heights to chunk rows on network snapshots/deltas. The
    // persistence path never sees them (SnapshotStore collects separately).
    chunkSource: procgen,
    // On-demand chunk tiles (0x22/0x23) are generated from this seed.
    worldSeed,
    // Editor-only debug (protocol v3, 0x0a): read-only answers composed
    // from the live sim. The gateway only validates/authenticates and
    // encodes — all sim knowledge lives behind this interface.
    // The overlay draws what pathfinding can use: the tiles loaded now.
    debugSource: makeDebugSource({
      world: sim,
      navigation: services.optional("navigation") ?? null,
      loadedTileBounds: () => chunkNavmeshRef!.bounds(),
    }),
  });
  gwRef = gw;

  // ---- periodic persistence (every SAVE_EVERY_TICKS server ticks) --------
  let nextSaveTick =
    (Math.floor(gw.serverTick / SAVE_EVERY_TICKS) + 1) * SAVE_EVERY_TICKS;

  // ---- world server: migration + presence (region) ----------------------
  // Registration + P3 recall already happened above, before the world
  // was restored (see the fleet boot block); the client created there
  // is reused here, still carrying this boot's epoch. Everything here
  // runs off the tick loop: heartbeat timer -> snapshot reports ->
  // migration/presence timers. A slow or dead world server must never
  // stall the sim.
  let migrationTimer: NodeJS.Timeout | null = null;
  let presenceTimer: NodeJS.Timeout | null = null;
  if (WORLD_URL && worldClient) {
    // The range migration treats as ours: the explicit range, or the
    // world-assigned range (P5); the long-standing default when an
    // assigned shard's registration failed and no range was granted.
    const chunkRange = fleetChunkRange ?? { x0: 0, x1: 4096, z0: 0, z1: 4096 };
    // Border hand-offs (WORLD-SERVER-SPEC §6): players walking into another
    // live region's chunks are handed to it; off the tick, 4 times a second.
    const migration = new MigrationCoordinator({
      world: worldClient,
      host: gw.migrationHost(),
      chunkRange,
      chunkSize: CHUNK_SIZE,
      logProducer: worldLog,
    });
    migrationCoordinator = migration;
    const coordinator = migration;
    coordinator.onEvent((e) => logWorldMigrationEvent(worldLog, String(e.kind), String(e.entityId)));
    gw.setMigrationAcceptor((id, verify) => coordinator.accept(id, false, verify));
    if (worldClient.registered) {
      await coordinator.refreshRegistry().catch(() => {});
      // Cross-region view (IM8): neighbours from the registry, tickets signed with the fleet key.
      const toRect = (r: { x0: number; x1: number; z0: number; z1: number }) => ({ x0: r.x0 * CHUNK_SIZE, x1: r.x1 * CHUNK_SIZE, z0: r.z0 * CHUNK_SIZE, z1: r.z1 * CHUNK_SIZE });
      const borderKey = process.env.WORLD_API_KEY ?? "";
      migrationTimer = setInterval(() => {
        void coordinator.observe(gw.migrationPositions()).catch((err: unknown) =>
          logWorldMigrationObserveError(worldLog, (err as Error).message));
        if (borderKey) {
          gw.setBorders(
            { regionId: worldClient!.regionId, key: borderKey, rect: toRect(chunkRange) },
            coordinator.knownRegions.filter((r) => r.live).map((r) => ({ regionId: r.regionId, endpoint: r.endpoint, rect: toRect(r.chunkRange) })),
          );
        }
      }, 250);
      migrationTimer.unref();
      // Cross-region presence (S2): refresh friends lists from the world
      // directory on a slow timer, off the tick loop like everything here.
      presenceTimer = setInterval(() => {
        if (worldClient?.registered) {
          void gw.syncPresence().catch((err: unknown) =>
            logWorldPresenceSyncError(worldLog, (err as Error).message));
        }
      }, 30_000);
      presenceTimer.unref();
    }
  }

  // Persistence P2: write-through to the world store (ledger streaming +
  // snapshot upload), riding the save timer below. Exists only with a
  // world client; standalone mode has no shipper and is unchanged. The
  // shipper reads the client's epoch per write, and recall has already
  // completed, so its writes carry the post-boot (registration) epoch.
  const stateShipper = worldClient
    ? new ShardStateShipper({
        client: worldClient,
        ledger: itemLedger,
        snapshotIntervalTicks: SNAPSHOT_UPLOAD_EVERY_TICKS,
        log: (line) => logShardShipperLog(worldLog, `[server] ${line}`),
        // The range's place state outside the ECS rides each snapshot (PL3a, B4); recall seeds it back.
        places: () => ({
          resource_nodes: gatheringRecords()?.allNodes() ?? [],
          place_records: placesStore.all(),
          // `ES6a`: ten tables of a game's own schema, exported by whatever
          // wrote them. The host carries the blob and never reads inside.
          ...(civicRecords ? { civic: civicRecords.export() } : {}),
        }),
      })
    : null;

  // A slow or dead world server must never stall the region: dungeon
  // reports never overlap (no pile-up of in-flight POSTs) and never
  // touch the tick loop (this timer only).
  let dungeonFlushInFlight = false;
  const saveTimer = setInterval(() => {
    itemLedger.flush();
    gw.saveCharacters();
    if (gw.serverTick >= nextSaveTick) {
      const result = store.saveWorld(gw.serverTick, sim);
      // The snapshot holds exactly what is live now: the presence list shrinks to match (PR1).
      presence?.onSaved(sim);
      try {
        saveSpawnPoolToDisk(respawnPoolPath, respawnPool);
      } catch (err) {
        logServerModuleLog(worldLog, `[pools] checkpoint save failed: ${(err as Error).message}`);
      }
      const st = streamer.stats;
      console.log(
        `[server] saved tick ${result.tick} (${result.entityCount} entities, ${result.bytes} B, ${result.ms.toFixed(1)} ms) | ` +
          `chunks ${st.loaded} loaded, ${st.queued} queued, ${st.loads} loads / ${st.unloads} unloads, navmesh ${chunkNavmeshRef!.size} tile(s)`,
      );
      if (worldClient?.registered) {
        const digest = crypto
          .createHash("sha256")
          .update(`${gw.serverTick}:${sim.liveEntityCount}`)
          .digest("hex");
        void worldClient.reportSnapshot(
          gw.serverTick,
          sim.liveEntityCount,
          digest,
        );
        // Persistence P2 (Tier 2): offer the checkpoint just saved to
        // the shipper, with the same digest and the exact bytes
        // saveWorld persisted. The shipper uploads it at this range's
        // phase offset inside the checkpoint interval — not now — and
        // skips it entirely if the content is unchanged.
        stateShipper?.offerSnapshot(result.tick, digest, result.snapshotBytes);
        // Dungeon runs (D4): fold the committed batch into the next world
        // report. Rows stay unreported until the world confirms them
        // ingested, so a failed flush retries on the next save. Skipped
        // while one is in flight: a hung world must not stack up POSTs.
        // instanceResults is absent when the dungeons module is disabled.
        if (!dungeonFlushInFlight && instanceResults) {
          dungeonFlushInFlight = true;
          void instanceResults.flush((results) => worldClient.reportDungeonResults(results)).then(
            ({ reported }) => {
              dungeonFlushInFlight = false;
              if (reported > 0) logWorldDungeonReported(worldLog, reported);
            },
            (err: unknown) => {
              dungeonFlushInFlight = false;
              logWorldDungeonReportError(worldLog, (err as Error).message);
            },
          );
        }
      }
      nextSaveTick += SAVE_EVERY_TICKS;
    }
    // Persistence P2 (Tier 1 + due Tier 2): after the local flush above,
    // ship the ledger outbox uphill and any snapshot whose phase slot
    // has arrived. Fire-and-forget like the dungeon report: the shipper
    // coalesces overlapping pumps and never throws, so a dead world
    // costs durability lag, never simulation time.
    if (stateShipper && worldClient?.registered) {
      void stateShipper.pump(gw.serverTick);
    }
    // PL3c: changed guilds, parties, friends and blocks go uphill on the same cycle.
    void socialSync?.push();
  }, 1000);
  saveTimer.unref();
  if (socialSync) {
    gw.socialIds("guild", () => socialSync.takeId("guild"));
    gw.socialIds("party", () => socialSync.takeId("party"));
    // Other regions' changes arrive within a minute.
    setInterval(() => void socialSync.refresh(), 60_000).unref();
  }

  installShutdownHook(store, () => ({ tick: gw.serverTick, sim }), {
    onSaved: (result, signal) => {
      logServerShutdownSave(worldLog, signal, result.tick);
      presence?.onSaved(sim);
      try {
        saveSpawnPoolToDisk(respawnPoolPath, respawnPool);
      } catch {
        /* best-effort pool flush: never block shutdown */
      }
      // Runs still going report now, so their loot is in the ledger flush below.
      dungeons?.endAll();
      gw.saveCharacters();
      itemLedger.flush();
      itemLedger.close();
      sessionStore.close();
      void coreChannel?.close();
      if (dataPlaneServer) void dataPlaneServer.close();
      // Best-effort deregister; the world's stale-region reaper is the
      // backstop if this doesn't land before exit.
      if (migrationTimer) clearInterval(migrationTimer);
      if (presenceTimer) clearInterval(presenceTimer);
      void worldClient?.stop();
      reloader.close();
    },
  });

  // PCG assets: the Pcg webrpc service on the game port (pcg.ridl).
  const pcg = startPcgService(gw, process.env.MMO_PCG_ASSETS || undefined);
  // The edge's channel (E3), up before the gateway listens. With MMO_EDGE=1 the
  // players come through it, so it must bind; otherwise it serves the edge
  // beside the player port, and a core that cannot bind it still serves players.
  const channelPort = coreChannelPort();
  const coreChannel = await startCoreChannel(gw, channelPort, {}, undefined, edgeRelay ?? undefined, () => logSupervisor.metrics.renderLogMetrics()).catch((err: Error) => {
    if (edgeRelay) throw new Error(`MMO_EDGE=1 needs the core channel on 127.0.0.1:${channelPort}: ${err.message}`);
    console.warn(`[server] core channel not serving on 127.0.0.1:${channelPort}: ${err.message}`);
    return null;
  });
  if (coreChannel) {
    toEdge.push = (type, payload) => coreChannel.server.pushToAll(type, payload);
    console.log(`[server] core channel on 127.0.0.1:${channelPort} (edge/core split)`);
  }
  if (magicRef) {
    magicRef.setHooks({
      areAllies: (a, b) => gw.areAllies(a, b),
      creatureInfo: (e) => ({
        kind: creaturesRef?.creatures?.kindOf(e),
        biome: biomeAt ? (biomeAt(Transform.px[e] ?? 0, Transform.pz[e] ?? 0) ?? undefined) : undefined,
      }),
    });
  }
  const port = await gw.listen();
  gw.startTicking();
  reloader.watch();
  // "A server owns this world" marker: offline tools (terrain save) refuse
  // to edit region.db under a running server, whose next periodic save
  // would silently overwrite the edit. Removed on exit; a stale file from
  // a crash is ignored because its pid is no longer alive.
  const pidFile = path.join(DATA_DIR, SERVER_PID_FILE);
  fs.writeFileSync(pidFile, String(process.pid));
  process.on("exit", () => {
    try {
      if (fs.readFileSync(pidFile, "utf8") === String(process.pid)) fs.unlinkSync(pidFile);
    } catch {
      /* already gone */
    }
  });
  if (edgeRelay) console.log(`[server] listening on the edge: players connect to the edge's game port, relayed over the core channel :${port}; no player port here`);
  else console.log(`[server] listening on ws://0.0.0.0:${port} via ${gw.transportName === "uws" ? "uWebSockets.js" : "ws"}, fan-out ${gw.fanoutStatus.path} (${gw.fanoutStatus.reason})${pcg ? ` (+ webrpc http://0.0.0.0:${port}/rpc/Pcg)` : ""}`);
  console.log(`[server] ${pcg ? pcg.summary : "no PCG asset library (MMO_PCG_ASSETS)"}`);
  console.log(
    `[server] ${freshBoot ? "fresh boot" : `restored at tick ${restoredTick}`} | ` +
      `seed ${worldSeed} | chunk ${CHUNK_SIZE}u | ` +
      `terrain ${storedTiles > 0 ? `${storedTiles} stored tile(s)` : `amp ${terrain.amplitude} freq ${terrain.frequency} (v${terrainVersion})`} | ` +
      `spawn (${spawn.x}, ${spawn.z}) | navmesh ${chunkNavmeshRef!.size} tile(s) | ` +
      `water ${water ? "from the bake" : "none"} | players can ${abilityNames(playerAbilities)} | ${dayClock ? `a day lasts ${dayClock.seconds} s` : "no day cycle"} | data ${DATA_DIR}`,
  );
  console.log(
    `[server] no users yet? create one in the client ("Create account" tab), or: MMO_DEV_PASSWORD=<8-128 chars> npm run seed:user --workspace=@mmo-engine/engine-core -- <name>`,
  );
}

main().catch((err) => {
  console.error("[server] fatal:", err);
  process.exit(1);
});
