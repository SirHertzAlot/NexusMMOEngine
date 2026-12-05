/**
 * `@mmo-engine/kit-dungeons`: the dungeon runs this engine ships (`ES5t`).
 *
 * A run is not a system — it is a *server*. A prebaked layout becomes its
 * own `SimWorld` with its own `Gateway` on its own port, its own tick order
 * and its own walls as the collider; players arrive with a token the region
 * asked it to admit, and nothing the run earns exists anywhere else until it
 * hands one result batch back. That is why this kit asks the engine for four
 * names no other kit needs (`buildSpawn`, `TransportKind`,
 * `PcgAssetLibrary`, `mountPcgService`): a kit that hosts a world has to be
 * able to be a host.
 *
 * What stayed in the engine is the pair of slots a run fills from its game —
 * `DungeonCombatContext` and `DungeonWorldContext`, in
 * `engine-core/src/dungeons/`. They could not come along. Two *other* kits
 * implement them (`kit-combat`'s `defaultDungeonCombat`,
 * `kit-economy`'s `defaultDungeonWorld`) and no kit may import another, so
 * the declaration belongs to the one package all three already depend on.
 * The directory that is left holds exactly those two files, and the engine
 * has no dungeon in it.
 *
 * Delete this kit and the rest still compiles: `modules/dungeons/` is the
 * only thing that builds from it, and a module set without `dungeons` is a
 * server where no run can start — which is what a server with no baked
 * layouts has always been.
 */

export {
  DEFAULT_DUNGEON_CONTENT,
  DEFAULT_INSTANCE_RULES,
  DungeonLooksSchema,
  DungeonPropsSchema,
  EMPTY_DUNGEON_CONTENT,
  EntrancesSchema,
  InstanceRulesSchema,
  PropArtSchema,
  loadDungeonContent,
  parseDungeonContent,
} from "./content.js";
export type { DungeonContent, DungeonLooks, DungeonProps, Entrance, InstanceRules } from "./content.js";

export { DungeonInstance } from "./instance.js";
export type { DungeonInstanceOptions, InstanceChest, InstanceMember, InstanceOutcome, InstanceResult, InstanceTrap } from "./instance.js";

export { InstanceManager } from "./manager.js";
export type { InstanceManagerOptions } from "./manager.js";

export { CELL_M, DungeonPool, cellCentre, readLayout, walkableAt } from "./pool.js";
export type { InstanceLayout, LayoutInterior, LayoutPlacement, LayoutProp, LayoutSpawn, LayoutVein, PoolEntry } from "./pool.js";

export { CHEST_KINDS, CLEARANCE_M, SPACING_M, footprint, placeChestsAndTraps } from "./placement.js";
export type { Placed } from "./placement.js";

export { interiorSpawns } from "./interiors.js";
export type { InteriorSpawn } from "./interiors.js";

export { PROP_KINDS, PROP_SLOTS, propMesh } from "./prop-mesh.js";
export type { PropSlot } from "./prop-mesh.js";

export { MemoryInstanceResultStore, SqliteInstanceResultStore, flushInstanceResults } from "./results.js";
export type { InstanceResultStore } from "./results.js";

export { DungeonWallSystem } from "./walls.js";
export type { WallOptions } from "./walls.js";
