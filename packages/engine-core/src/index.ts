/**
 * @mmo-engine/engine-core — authoritative server core.
 *
 * Slice 1.2: fixed-timestep tick loop, bitECS world with SoA components,
 * narrow replaceable systems, and FlatBuffers snapshot/delta codecs.
 * The WebSocket gateway (1.3) and SQLite persistence (1.4) build on
 * these without changing the contract pieces below.
 */

export const VERSION = "0.1.0";

export { makeWireEntityId, parseWireEntityId } from "./entity-id.js";
export { MAX_QUEUED_DELTAS } from "./session.js";
export type { ClientSession } from "./session.js";

export { STEP_MS, MAX_STEPS_PER_FRAME, MAX_FRAME_DELTA_MS, TickLoop } from "./tick-loop.js";
export type { TickLoopStats } from "./tick-loop.js";

export {
  Transform,
  Velocity,
  PlayerIntent,
  Chunk,
  Health,
  BodyConfig,
  ShapeKind,
  MotionType,
  COMPONENT_IDS,
  splitU64,
  joinU64,
  PathRequest,
  PathState,
  PathRequestStatus,
  NavAgent,
  NavAgentState,
  MAX_PATH_WAYPOINTS,
  AssetRef,
  Locomotion,
  Appearance,
  Action,
  WorldItem,
  BLEEDING_BIT,
  Body,
  Injury,
  Mana,
  NO_JUMP,
  PART_STATES,
  Wound,
  // A game reaches these the same way the engine does (ES6a): a kit outside
  // the engine cannot ask for a component the engine keeps to itself.
  Animation,
  AudioEmitter,
  Breakable,
  CharacterRef,
  FarVisible,
  FlowRef,
  God,
  Needs,
  Noclip,
  Stamina,
  VfxEmitter,
} from "./components.js";
export * from "./items/index.js";

export { SimWorld, SimEventEmitter } from "./world.js";
export type { QueuedIntent, SimEventName, SimEventPayload, SimEventHandler, SimWorldOptions } from "./world.js";
export { StatBook, type ModifierSpec, type StatLine } from "./stats/stat-book.js";
export { StatsSystem } from "./stats/stats-system.js";
// `ES5r`: what a skill is and how it grows is `@mmo-engine/kit-progress`'s,
// reached through the `mastery` port rather than named here. `StatBook` and
// `StatsSystem` stayed: a stat book is a field of `SimWorld`, and the stats
// system only copies what the engine already keeps into components.

export {
  NativeIntegrateSystem,
  NativeIntentSystem,
  FastSpatialGrid,
  loadNativeIntegrateAddon,
  type NativeIntegrateBinding,
} from "./native-systems.js";

export {
  IntentSystem,
  IntegrateSystem,
  ColliderSystem,
  attachDefaultCollider,
  CHARACTER_CAPSULE,
  moveSpeedFactor,
  CharacterSystem,
  PhysicsSystem,
  createJoltBackend,
  terrainHeightAt,
  PLAYER_SPEED,
  JUMP_SPEED,
  GRAVITY,
  SWIM_SPEED,
  FLY_SPEED,
  SWIM_VERTICAL_SPEED,
  FLY_VERTICAL_SPEED,
  SWIM_DEPTH,
  FLOAT_DEPTH,
  HEAD_HEIGHT,
  BREATH_SECONDS,
  DROWN_DAMAGE_PER_SECOND,
  MAX_FLIGHT_HEIGHT,
} from "./systems.js";
export type { SimSystem, PhysicsBackend, PhysicsAddBatch, WaterSurface } from "./systems.js";
export type { AccessRef, SystemAccess } from "./system-access.js";
// The host's own record of what a scene placed and what has happened to it
// (`places.db`): an opened chest, a broken part, a resident who moved in. A
// kit's systems take it as a type, so it is exported here rather than
// reachable only through the `interact` barrel (`ES5n`).
export type { PlaceKind, PlaceRecord, PlacesStore } from "./interact/places-store.js";
export { waterSurfaceFromMaps } from "./terrain/water-surface.js";

export {
  collectFullState,
  collectDeltaState,
  collectEntitiesState,
  attachChunkHeights,
  encodeSnapshot,
  encodeDelta,
  encodeSnapshotFromSim,
  encodeDeltaFromSim,
  encodeFastDeltaFromSim,
  encodeSnapshotSoA,
  encodeDeltaSoA,
  decodeSnapshot,
  decodeDelta,
  decodeFastDelta,
  DeltaTracker,
} from "./snapshot.js";
export type {
  TransformRow,
  VelocityRow,
  IntentRow,
  ChunkRow,
  HealthRow,
  BodyConfigRow,
  AssetRefRow,
  LocomotionRow,
  AppearanceRow,
  ActionRow,
  CollectedState,
  CollectedStateSoA,
  DiffResult,
} from "./snapshot.js";

export { stateFromCollected, applyDelta, compareStates } from "./delta-apply.js";
export type { EntityState, WorldState, StateComparison } from "./delta-apply.js";

export { Gateway, despawnSessionlessAvatars } from "./net/gateway.js";
export type { GatewayOptions } from "./net/gateway.js";
export { makeDebugSource } from "./net/debug-source.js";
export type { DebugSource, DebugSourceDeps } from "./net/debug-source.js";
export { encodeIntentMessage, decodeIntentMessage, sanitizeIntent } from "./net/intent.js";
export { InteractActionSchema, type InteractAction } from "./net/requests.js";
export type { DecodedIntentMessage } from "./net/intent.js";

export {
  CsvCredentialStore,
  WorldCredentialStore,
  DEFAULT_USERS_CSV_PATH,
  USERNAME_RE,
  hashPassword,
  verifyPassword,
  DUMMY_HASH,
  HelloCredentialsSchema,
  HelloTokenSchema,
  HelloMigrationSchema,
  parseHello,
  SessionManager,
  AuthRateLimiter,
} from "./auth/index.js";
export type {
  CredentialRecord,
  CredentialStore,
  HelloCredentials,
  HelloToken,
  HelloMigration,
  AuthSession,
  SessionManagerOptions,
  RateLimitOptions,
} from "./auth/index.js";

export {
  makeProcgenChunkSource,
  makeTileChunkSource,
  heightsFingerprint,
  createCachedChunkSource,
  terrainOptionsFromEnv,
  DEFAULT_TERRAIN_AMPLITUDE,
  spawnChunk,
  chunkIdFor,
  chunkCoordsFor,
} from "./procgen/chunk-source.js";
export type {
  ChunkDataSource,
  ProcgenChunkSource,
  TerrainOptions,
} from "./procgen/chunk-source.js";

export {
  makeScatterBinding,
  loadScatterContent,
  scatterChunkToECS,
  scatterSeedU32,
  spawnScatterEntity,
  makeScatterPopulator,
} from "./procgen/scatter-spawn.js";
export type { ScatterBinding, ScatterContent, ScatterChunkOptions } from "./procgen/scatter-spawn.js";

export {
  SnapshotStore,
  DEFAULT_DB_PATH,
  DEFAULT_KEEP_SNAPSHOTS,
  DEFAULT_SAVE_EVERY_TICKS,
  SCHEMA_VERSION,
  installShutdownHook,
  TerrainTileStore,
  SERVER_PID_FILE,
  runningServerPid,
} from "./persist/index.js";
export type {
  SnapshotStoreOptions,
  SaveResult,
  LoadedSnapshot,
  ShutdownStateReader,
  ShutdownHookOptions,
} from "./persist/index.js";

export {
  createNavigationBackend,
  NAV_PATH_STATUS,
} from "./navigation/backend.js";
export type {
  NavigationBackend,
  NavServiceOptions,
  NavAgentProfile,
  BakeTileConfig,
  BakeTileStats,
  BakeTileResult,
  FindPathsInput,
  FindPathsOutput,
  CrowdBackend,
  CrowdAddInput,
  TileCacheBackend,
  TileCacheOptions,
  ObstacleInput,
} from "./navigation/backend.js";

export { NavigationSystem, WaypointStore } from "./navigation/system.js";
export { CrowdSystem } from "./navigation/crowd-system.js";
// SPECIES_NATURAL_SCALE is the engine's own answer to "how big is a wolf",
// so the editor's viewport draws from it rather than keeping a second copy
// (apps/editor/src/scene-visuals-host.ts).
export { CreatureSystem, SPECIES_NATURAL_SCALE, type CreatureOptions } from "./creatures.js";
export {
  calculateWorldCycle,
  DEFAULT_SEASON_CLOCK,
  type Season,
  type SeasonClock,
  type WorldCycleState,
} from "./sim/world-cycle.js";
export {
  getSpeciesBioProfile,
  type Chronotype,
  type DietType,
  type MatingSeasonKind,
  type SpeciesBioProfile,
} from "./sim/species-metabolism.js";
export {
  LivingSimSystem,
  type LivingAction,
  type LivingSimOptions,
  type LivingSimState,
} from "./sim/living-sim-system.js";
export { NavObstacleSystem } from "./navigation/obstacle-system.js";
export type { NavObstacleOptions } from "./navigation/obstacle-system.js";
export { loadScale, scaleResolver, type ScaleResolver } from "./scale.js";
/**
 * Where a game's content is (`ES7a`), for a kit that reads a game's own
 * files. `kit-dungeons` loads a run's rules, spawns and looks from there,
 * and it used to reach `../content-root.js` while the code still lived in
 * this package; the move into the kit (`ES5t`) left that import pointing at
 * nothing. One answer to the question, asked through the entry point.
 */
export { gameContentPath } from "./content-root.js";
export { clearOfStatics, PropCollisionSystem } from "./prop-collision.js";
export { CharacterBridgeSystem, TELEPORT_DISTANCE, type CharacterBackend } from "./character-bridge.js";
export type { NavigationSystemOptions } from "./navigation/system.js";

export {
  bakeChunkTile,
  buildChunkMesh,
  bakeConfigHash,
  canonicalBakeConfig,
  DEFAULT_BAKE_CONFIG,
  bakeChunkLayers,
  buildNeighbourhoodMesh,
  TILE_CACHE_SETTINGS,
  LAYERS_FORMAT,
} from "./navigation/chunk-baker.js";
export type {
  ChunkBakeOptions,
  ChunkBakeResult,
} from "./navigation/chunk-baker.js";

export { NavmeshTileRegistry, tileContentHash } from "./persist/navmesh.js";
export type {
  NavmeshTileKey,
  NavmeshTileRecord,
  NavmeshTileRegistryOptions,
} from "./persist/navmesh.js";

export {
  WorldClient,
  WorldTransportError,
} from "./world/client.js";
export type {
  WorldTransport,
  WorldClientOptions,
  TradeCommitRequest,
  VendorTransactRequest,
  AuctionSettleRequest,
  CraftExecuteRequest,
  LootGrantRequest,
  InventoryMutateRequest,
} from "./world/client.js";
export {
  WorldAtomicOps,
  LocalEconomyView,
  itemInstanceId,
  parseItemInstanceId,
} from "./world/atomic-ops.js";
export type {
  AtomicWorldClient,
  AtomicFenceSource,
  WorldAtomicOpsOptions,
  LocalEconomyViewOptions,
} from "./world/atomic-ops.js";
export { CraftingService } from "./crafting/crafting-service.js";
export type {
  AtomicCraftExecutor,
  CraftingServiceOptions,
} from "./crafting/crafting-service.js";
export { WebrpcWorldTransport } from "./world/webrpc-transport.js";
export {
  planFleetBoot,
  parseChunkRangeEnv,
  DEFAULT_CHUNK_RANGE,
} from "./world/fleet-boot.js";
export type { FleetBootPlan, FleetBootEnv } from "./world/fleet-boot.js";
export {
  ShardStateShipper,
  LEDGER_BATCH_MAX_EVENTS,
  LEDGER_BATCH_MAX_BYTES,
} from "./world/state-shipper.js";
export type {
  StatePlaneClient,
  ShardStateShipperOptions,
} from "./world/state-shipper.js";
export {
  WorldCharacterSync,
  parseWorldCharacterState,
  seedLocalCharacter,
  worldCharacterPayload,
  economyOfState,
  CHARACTER_LOCK_TTL_MS,
} from "./world/character-sync.js";
export type {
  CharacterWorldClient,
  CharacterLoginResult,
  WorldCharacterState,
  WorldCharacterSyncOptions,
  CharacterEconomyView,
  CharacterExtrasView,
} from "./world/character-sync.js";
export {
  recallShardState,
  unwrapShardSnapshotPayload,
} from "./world/state-recall.js";
export type {
  StateRecallClient,
  ShardRecallOutcome,
  ShardStateRecallOptions,
} from "./world/state-recall.js";
export { MigrationCoordinator } from "./world/migration.js";
export type {
  EntityPosition,
  MigrationCoordinatorOptions,
  MigrationEvent,
  MigrationHost,
  MigrationWorldApi,
} from "./world/migration.js";

export { ChunkEntityStore } from "./persist/chunk-entities.js";
export type { ChunkEntitiesRow } from "./persist/chunk-entities.js";
export { FormationTileStore, encodeFormationPoints, decodeFormationPoints } from "./persist/formation-tiles.js";
export { ChunkNavmesh } from "./navigation/chunk-navmesh.js";
export type { ChunkNavmeshOptions, ChunkNavmeshLoad } from "./navigation/chunk-navmesh.js";
export { ChunkStreamer, packChunk, unpackChunk } from "./streaming/chunk-streamer.js";
export type {
  ChunkBounds,
  ChunkPopulator,
  ChunkNavmeshHook,
  ChunkColliderHook,
  ChunkStreamerOptions,
  ChunkStreamerStats,
} from "./streaming/chunk-streamer.js";

export {
  CharacterRefusedError,
  CHARACTER_NAME_RE,
  checkNewLook,
  DEFAULT_LOOK_JSON,
  DEFAULT_MAX_CHARACTERS,
  listCharacters,
  loadCharacterCatalog,
  loadCreationRules,
  MemoryCharacterStore,
  readCharacterView,
  SqliteCharacterStore,
  summarizeLook,
} from "./characters/index.js";
export type {
  CharacterItemView,
  CharacterItemWhere,
  CharacterListEntry,
  CharacterRecord,
  CharacterStore,
  CharacterView,
  DeathView,
  ItemDefNames,
  LookSummary,
  ReadCharacterViewOptions,
  SavedStateView,
} from "./characters/index.js";

/**
 * The social vocabulary (`ES5v`). Guilds, parties and friends lists are
 * `@mmo-engine/kit-social` now; what the engine keeps is the wire schema it
 * parses a client's op with, the result it replies, the record its world
 * store syncs between regions, and the storage interface a book writes
 * through. The three book interfaces below are what the gateway calls, and
 * the three absent forms are what it uses when no social module ran.
 *
 * `SocialStore` is the exception that stays implemented here: the chat
 * rules' block lists are kept in the same file, and blocking is the
 * gateway's own rather than a game's.
 */
export {
  GUILD_MOTD_WIRE_MAX,
  GUILD_RANK_WIRE_MAX,
  type GuildLogEntry,
  type GuildMemberInfo,
  GuildOpSchema,
  type GuildRank,
  type GuildRecord,
  type GuildResult,
  type GuildStore,
} from "./guild.js";
export {
  type PartyMember,
  PartyOpSchema,
  type PartyRecord,
  type PartyResult,
  type PartyStore,
} from "./party.js";
export { type FriendResult, FriendSchema } from "./friends.js";
export {
  type FriendBookApi,
  type GuildBookApi,
  NO_FRIENDS,
  NO_GUILDS,
  NO_PARTIES,
  type PartyBookApi,
} from "./net/social.js";
export { type BlockRow, type FriendRow, memorySocialStore, SqliteSocialStore, type SocialStore } from "./social-store.js";
/** The gateway's reply when a named character is not online to be invited or befriended. */
export { NOT_ONLINE } from "./chat.js";
/**
 * A region's guilds, parties and friends are a hot cache of the world
 * server's copy, and this keeps them in step. The engine keeps it (it is
 * infrastructure, not a game's rules) and `server.ts` builds it; it is public
 * because a host written outside this repo builds its own boot sequence.
 */
export { SocialWorldSync, type SocialWorldClient, type SocialWorldSyncOptions } from "./world/social-sync.js";

/**
 * The fighting is not here. `CombatSystem`, `DeathSystem`, `BodySystem`,
 * `MagicSystem`, `AbilitySystem`, `TelegraphSystem`, `StatusSystem`,
 * `DuelSystem` and `StaminaSystem` are `@mmo-engine/kit-combat` now: a host
 * asks for the `combat`, `life`, `abilities`, `telegraphs`, `statuses` and
 * `duels` ports and takes whatever offers them, so the engine no longer names
 * the systems that answer. What a game's fighting *says* — `HitEvent`,
 * `LifeEvent`, `BlowResult` and the rest — is still here, in the vocabulary
 * below, because the engine's own protocol and persistence speak it.
 */

/**
 * The contract a kit is written against (ES6a).
 *
 * A game that supplies its own fighting — or its own economy, or one system
 * of either — declares the port the host asks for, registers the services the
 * rest of the engine reads, and loads the rules it tunes from. All three were
 * reachable only from inside the engine while the systems lived here; they are
 * public now because the systems do not.
 */
export { GATEWAY_PORTS } from "./net/ports.js";
export type {
  AbilityPort,
  AuctionPort,
  BodyPort,
  BreakPort,
  ChestPort,
  CombatPort,
  DuelPort,
  GatewayPorts,
  GatheringPort,
  LifePort,
  MagicPort,
  MasteryPort,
  ResidentPort,
  StatusPort,
  TelegraphPort,
  TradePort,
  VendorPort,
  WalletPort,
} from "./net/ports.js";
/**
 * What a gateway extension is, for a kit that writes one.
 *
 * A port is a system the gateway ticks and asks (`net/ports.ts`); an
 * extension is a system that speaks to a player directly — it is handed the
 * player on join and leave and its own messages while they are online. The
 * quests kit's service is one, and `QuestExtension` is the three questions
 * the gateway asks of whatever registers under `"quest"`, declared here so
 * that a kit can satisfy it by name rather than by guessing (`ES5o`).
 */
export type { AdminCommandContext, AdminCommandResult, AdminExtension, ExtensionPlayer, GatewayExtension, QuestExtension } from "./net/extension.js";
/**
 * The engine's deterministic integer mixer: the one every procgen layer
 * derives its seed from. A kit that generates anything — a quest for a day,
 * a creature for a region — takes this rather than its own, because two runs
 * of the same world have to agree.
 */
export { hash } from "./procgen/ecology.js";
/**
 * What it takes to be a host rather than a system (`ES5t`).
 *
 * A dungeon run is a server of its own: its own `SimWorld`, its own
 * `Gateway` on its own port, its own tick order. So `@mmo-engine/kit-dungeons`
 * needs four things a kit that only ticks never asks for — where a spawn
 * goes (`buildSpawn`), which transport its gateway opens (`TransportKind`),
 * and the asset library and RPC mount a client needs to draw a generated
 * layout (`PcgAssetLibrary`, `mountPcgService`). Any kit that hosts a world
 * of its own — a raid, an arena, a match — asks for the same four, which is
 * why they are here rather than reachable only from inside the engine.
 */
export { buildSpawn } from "./admin/spawn.js";
export { PcgAssetLibrary } from "./pcg/asset-library.js";
export { mountPcgService } from "./pcg/boot.js";
export type { TransportKind } from "./net/transport.js";
export { openEngineServices, SERVICE_TABLE } from "./services.js";
export type { BreakService, ChestService, CivicBridge, CivicBridges, CivicRecords, CivicService, CombatService, EngineServiceRegistry, EngineServices, GatheringRecords, GatheringService, InstanceResults, InstanceService, MasteryService, QuestRecords, QuestService, TelegraphService } from "./services.js";
export { DEFAULT_RULES_DIR, loadGameRules, openGameRules } from "./rules/boot.js";
export type { GameRules, GameRulesSource } from "./rules/boot.js";
export type {
  AbilityEvent,
  AbilityState,
  AuctionEvent,
  AuctionEventState,
  BlowResult,
  BodyView,
  ChestCheck,
  ChestResult,
  ChestSpec,
  CombatSkills,
  DuelEndReason,
  DuelEvent,
  DungeonAnchor,
  GatherResult,
  HitEvent,
  InstanceOutcome,
  InstanceResult,
  LifeEvent,
  LessonOffer,
  LessonTerms,
  Listing,
  ListingView,
  MagicCreatureInfo,
  MagicSystemHooks,
  PartView,
  RepairCheck,
  RepairResult,
  ResidentInfo,
  ResidentTier,
  ResourceNodeSpec,
  SpellEvent,
  StatusChange,
  TelegraphEvent,
  TelegraphShape,
  TelegraphSpec,
  Trade,
  TradeEvent,
  TradeState,
  TreatmentEvent,
  TriggerResult,
  VendorDef,
  VendorStock,
  VendorView,
  WalletChange,
  Weapon,
} from "./vocabulary.js";
export { restoreBody } from "./components.js";
export { BotSystem } from "./bots.js";
export { AnimationSystem, ensureAnimation } from "./animation.js";
export { loadStrings, t, pseudoLocalize, type Strings } from "./strings.js";
export { loadAudioEvent, loadAudioBank, AudioBus, AudioBank, BusSettings, type AudioEvent } from "./audio.js";

// Edge/core split E3: the core's end of the internal channel.
export {
  startCoreChannel,
  createCoreChannelHandler,
  pushTick,
  coreChannelPort,
  createCoreMetrics,
  CORE_METRIC_NAMES,
} from "./channel-server.js";
export type { CoreChannel, CoreChannelHost, CoreMetrics, IntentPayload, MythicHooks } from "./channel-server.js";
export type { GatewayTick } from "./net/gateway.js";
export { backupWorld, discardBackup, hasBackup, restoreWorld, snapshotPath } from "./world-snapshot.js";
export { REGION_DB_FILE, LEGACY_REGION_DB_FILE, migrateLegacyRegionDb } from "./persist/region-db.js";
export * from "./server-settings.js";

// Zero-Copy Hybrid Engine Data Plane (ENGINE_IMPLEMENTATION_SPEC.md)
export {
  SAB_ENTITY_CAPACITY,
  DATA_PLANE_ENTITY_CAPACITY,
  BYTES_PER_FLOAT,
  BYTES_PER_INT,
  CACHE_LINE_BYTES,
  SOA_LAYOUT,
  INTENT_FLAGS,
  OFFSETS,
  TELEMETRY_SLOTS,
  alignCacheLine,
  computeArenaOffsets,
  createSharedMemoryPlane,
  attachSharedMemoryPlane,
  syncMatrixToPlanar,
  syncPlanarToMatrix,
  sabBackComponent,
  defineSABComponent,
} from "./sab-store.js";
export type {
  MemoryArenaOffsets,
  PlanarSoAViews,
  SharedMemoryPlaneViews,
} from "./sab-store.js";

export {
  SPSC_CACHE_LINE_BYTES,
  SPSC_HEADER_BYTES,
  packCommandToken,
  unpackCommandToken,
  AtomicSPSCQueue,
  PERSIST_TX_KIND,
  AtomicSPSCTransactionQueue,
} from "./lockless-ring.js";
export type { PersistTxKind, PersistTransaction, DataPlaneCommandQueue } from "./lockless-ring.js";

export {
  TICK_RATE_HZ,
  FRAME_BUDGET_MS,
  DT,
  DEFAULT_INPUT_RING_CAPACITY,
  DEFAULT_PERSIST_RING_CAPACITY,
  DEFAULT_BASE_SPEED,
  loadNativeKernel,
  SimWorkerRuntime,
} from "./sim-worker.js";
export type {
  NativeEngineKernel,
  SimExecutionMode,
  SimWorkerConfig,
  SimTickMetrics,
} from "./sim-worker.js";

export {
  PERSIST_SCHEMA_SURREALQL,
  loadPersistSchemaSurrealQL,
  PersistenceWorkerRuntime,
} from "./persist-worker.js";
export type {
  PersistWorkerConfig,
  EntityPersistRecord,
  InventorySlotRecord,
} from "./persist-worker.js";

export {
  DEFAULT_DATA_PLANE_PORT,
  WS_SIM_ROUTE,
  encodeBinaryCommandFrame,
  encodeBinaryCommandBatch,
  HybridDataPlaneServer,
} from "./data-plane-server.js";
export type { HybridDataPlaneOptions } from "./data-plane-server.js";


// PATCH-02, PATCH-03, PATCH-04, PATCH-05 Exports
export {
  MortonSpatialIndex,
  encodeMorton2D,
  decodeMorton2D,
  part1By1,
  compact1By1,
  GenerationalSlabAllocator,
  packEntityHandle,
  unpackEntityHandle,
  writeEntityStateToSAB,
  readEntityStateFromSAB,
  setEntityAliveBit,
  type EntitySnapshot,
} from "./sab-store.js";

export {
  AtomicMPSCQueue,
  DEFAULT_RING_CAPACITY,
  COMMAND_SLOT_UINT32_STRIDE,
} from "./lockless-ring.js";

// SAB Logging Layer Exports (docs/internals/SAB-LOGGING-LAYER-SPEC.md)
export * from "./logging/index.js";

// Admin Inspector & Graphify H4 Selection-Scoped Live Overlay
export {
  InspectArgsSchema,
  inspectEntity,
  projectEntityComponents,
  type InspectArgs,
  type ProjectedComponent,
  type ProjectedField,
} from "./admin/inspect.js";
export {
  EntityFieldTracker,
  MAX_WATCHED_ENTITIES,
  WATCH_TTL_TICKS,
  projectEntityOverlay,
  resolveBuildCommit,
  type LiveEntityOverlay,
  type LiveOverlayComponent,
  type LiveOverlayField,
  type LiveWriterRecord,
} from "./admin/live-overlay.js";

export * from "./pools/index.js";

// What a kit needs of the engine beyond the components and the world
// (roadmap ES5g). The movement rules a combat system reads, the respawn
// pool a death system binds to, and the dungeon slot a combat kit fills:
// internal paths until now, because only engine-core's own files reached
// them. A kit is a package, so it reaches them through the index like any
// other consumer.
export { DEFAULT_MOVEMENT, type MovementRules } from "./movement.js";
export {
  INVALID_POOL_HANDLE,
  RespawnKind,
  SlotState,
  SpawnPoolSoA,
  type SpawnPoolOptions,
} from "./pools/spawn-pool-soa.js";
export {
  NO_DUNGEON_COMBAT,
  type ArmourKind,
  type DungeonCombat,
  type DungeonCombatContext,
  type DungeonCombatFactory,
} from "./dungeons/combat-slot.js";
export {
  NO_DUNGEON_WORLD,
  type DungeonVein,
  type DungeonWorld,
  type DungeonWorldContext,
  type DungeonWorldFactory,
} from "./dungeons/world-slot.js";
