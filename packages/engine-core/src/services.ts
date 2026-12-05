/**
 * What the server reads back from the enabled modules (roadmap ES4).
 *
 * Module assembly returns two bags keyed by name: the tick systems and the
 * gateway extensions. Before this table, `server.ts` reached into them by
 * string with a cast per read — 22 of them — which cost two things. A
 * renamed or dropped system was an `undefined` that surfaced as a
 * `TypeError` in the first tick that touched it, and the cast let every
 * read claim a type nothing checked.
 *
 * The table below is the engine's own list of what its entry point reads:
 * the key, the module that provides it, whether it is a tick system or a
 * gateway extension, and whether the server can run without it. It is not
 * a list of what a module may provide — a module declares that in its own
 * `module.json`. It is the honest statement of what *our* server couples
 * to, which is what the engine/game split has to shrink: a game that drops
 * our combat module can read this table and see every row to change, and a
 * game with its own entry point writes its own table and uses none of it.
 *
 * `required: false` means the server boots without it and the features it
 * carries are simply absent. `required: true` means the boot cannot get as
 * far as listening without it.
 *
 * Shrinking the required list is the measure of the split (ES5–ES8): a
 * game that wants none of our combat, items, quests or dungeons should not
 * have to enable the modules that provide them. Booting with `core` alone
 * prints the list, which is why the error names every missing service at
 * once instead of the first. What is left is `physics` (the streamer holds
 * a chunk back until its terrain colliders are in) and `character` with
 * `mastery` (players need ground height, bounds and a sheet), both of
 * which are the engine's own rather than a game's design.
 */

import { openServiceRegistry, type ServiceDecl, type ServiceRegistry } from "@mmo-engine/sdk";
import type { BodyPort, MagicPort, ResidentPort, VendorPort, WalletPort } from "./net/ports.js";
import type { Breakable } from "@mmo-engine/scatter";
import type { ItemProvenanceView } from "@mmo-engine/protocol";
import type { Discipline, GatheringRules, SkillsRules } from "@mmo-engine/rules";
import type { ChestSpec, ResourceNodeSpec } from "./vocabulary.js";
import type { SimWorld } from "./world.js";
import type { TelegraphSpec } from "./vocabulary.js";
import type { PhysicsSystem } from "./systems.js";
import type { CreatureSystem } from "./creatures.js";
import type { BotSystem } from "./bots.js";
import type { CrowdSystem } from "./navigation/crowd-system.js";
import type { NavigationSystem } from "./navigation/system.js";
import type { CharacterSystem } from "./index.js";
import type { ItemService } from "./items/index.js";
import type { LootDropper } from "./items/loot-dropper.js";
import type { GatewayExtension } from "./net/extension.js";
import type { DungeonAnchor, InstanceResult, LifeEvent } from "./vocabulary.js";
import type { FriendBookApi, GuildBookApi, PartyBookApi } from "./net/social.js";
import type { GuildStore } from "./guild.js";
import type { PartyStore } from "./party.js";
import type { SocialStore } from "./social-store.js";

/**
 * What the host itself calls on a game's combat and telegraphs (`ES5f`).
 *
 * These are not the gateway's ports. The gateway drains hits and events;
 * `server.ts` asks who struck last — for a fall's credit, for a broken
 * prop's loot — and asks for a warning cone to be cast or cancelled. Two
 * readers, two demands, both written out rather than naming the systems that
 * answer them: the registry was the last place in the engine's own
 * wiring that did. `body` is the gateway's `BodyPort`, because the host
 * resolves it here and passes that same object down.
 */
export interface CombatService {
  /** The last entity to damage `e`, if known. */
  lastAttacker(e: number): number | undefined;
}

export interface TelegraphService {
  /** Warn of an attack that lands later; returns its id. */
  cast(sim: SimWorld, spec: TelegraphSpec, tick: number): number;
  /** Drop every telegraph `source` raised; returns how many. */
  cancelFrom(source: number, tick: number): number;
}

/**
 * What the host asks of a game's gathering (`ES5k`).
 *
 * Not the gateway's `GatheringPort`, which is about a player reaching a node
 * — views, a gather, a cast bar, a pouch message. These are the host's own
 * nine: the pouch is where mending a building spends its materials, where a
 * quest's reward lands, and what the world record carries, and the host
 * registers a scene's nodes as it spawns them and re-reads the rules when
 * they reload.
 */
/**
 * What the host asks of a game's progression (`ES5q`).
 *
 * Not the gateway's `MasteryPort`, and the difference is the same one
 * gathering drew at `ES5k`: that port is about a *player* — the skills
 * message, a lesson, the admin console. This is what the entry point needs
 * while it wires everything else up, which is three different things.
 *
 * Reading a level, for the crafting rules and a weapon's familiarity, and
 * training from an act that is not a player's own request (a gather, a blow
 * landed, a craft finished).
 *
 * Training a character who is *not here*: an offline gather credited to
 * whoever owns the node. The host used to do that by building a scratch
 * `SkillSheet` from the index, loading the saved rows into it, training and
 * saving — four reaches into a game's progression for one act. `trainSaved`
 * takes the rows and gives back the rows, and the host only persists them.
 *
 * And re-reading the rules after a hot reload, which is the one call that is
 * about the game's whole table rather than one character.
 */
export interface MasteryService {
  /** What one skill is at for an entity here (0 when there is no such skill). */
  levelOf(eid: number, skill: string): number;
  /** Training from one act, at a difficulty, against a target. */
  train(eid: number, skill: string, difficulty: number, targetKey: number, nowMs: number): void;
  /** The same for rows belonging to nobody present: new rows, or null if the skill is unknown. */
  trainSaved(rows: unknown, skill: string, difficulty: number, targetKey: number, nowMs: number): unknown | null;
  /** How used to an item family an entity is, 0..1. */
  familiarity(eid: number, family: string): number;
  /** Note one use of an item family, which is what moves familiarity. */
  useFamily(eid: number, family: string, nowMs: number): void;
  /** Whether an entity has earned a discipline that unlocks `technique`. */
  knows(eid: number, technique: string): boolean;
  /** Re-read the disciplines after a hot reload. */
  setDisciplines(disciplines: readonly Discipline[]): void;
  /** Re-read what one use of effort is worth after a hot reload. */
  setPacing(pacing: Readonly<SkillsRules["pacing"]>): void;
}

export interface GatheringService {
  /** How much of `material` `holder` is carrying. */
  countOf(holder: number, material: string): number;
  /** Take `qty` of `material` out of the pouch; false if it isn't there. */
  take(holder: number, material: string, qty: number): boolean;
  /** Put `qty` of `material` in; false if the pouch has no room. */
  grant(holder: number, material: string, qty: number): boolean;
  /** Whether `qty` more of `material` would fit. Changes nothing. */
  hasRoom(holder: number, material: string, qty: number): boolean;
  /** Spend `qty` of `material` on something; false if it isn't there. */
  spend(holder: number, material: string, qty: number): boolean;
  /** Make entity `eid` the node `key` (a scene's tree stand, ore vein, fishing spot). */
  register(eid: number, key: string, spec: ResourceNodeSpec): void;
  /** Re-read the gathering rules after a hot reload (EG11). */
  setRules(rules: GatheringRules): void;
  /** Drop a character's cached pouch, so the next read loads it again. */
  forgetPouch(holder: number): void;
}

/**
 * What the host asks of a game's chests and doors (`ES5l`).
 *
 * Not the gateway's `ChestPort`, which is a player opening one. This is the
 * one call the host makes: a scene's nodes become chests as it spawns them.
 */
export interface ChestService {
  /** Make entity `eid` the chest or door `key`. */
  register(eid: number, key: string, spec: ChestSpec, sim?: SimWorld): void;
}

/**
 * What the host asks of a game's breakable props (`ES5l`).
 *
 * Not the gateway's `BreakPort` either. The host registers a scene's
 * breakables, and the combat path asks three questions of them: whether a
 * blow may land on this target at all, how much a damage kind counts for
 * against it, and what the client should be told about damage stages.
 */
export interface BreakService {
  /** Make entity `eid` the breakable `key`, as its archetype describes it. */
  register(sim: SimWorld, eid: number, key: string, def: Breakable): void;
  /** Whether `attacker` may strike `target`; a building refuses the weak. */
  canHit(sim: SimWorld, attacker: number, target: number): boolean;
  /** How much a blow of `kind` counts for against `target`. */
  kindScale(target: number, kind: string): number;
  /** The damage stages the client draws, by archetype; undefined: none. */
  damageStages(): Record<string, number[]> | undefined;
}

/**
 * Where a game's gathering keeps what it has saved, as the world record
 * needs it (`ES5k`).
 *
 * The host carries these rows between the region and the world server and
 * never reads inside them, so they are `unknown` going each way: validating a
 * recalled pouch or a node stock is the business of whatever wrote it, which
 * is also the only thing that knows what a valid one looks like.
 */
export interface GatheringRecords {
  /** A character's pouch, for the world record's `extras.pouch`. */
  loadPouch(charId: number): Record<string, number>;
  /** Put a recalled pouch back, dropping whatever it does not recognise. */
  replacePouch(charId: number, pouch: unknown): void;
  /** Every node's stock, for the range snapshot (PL3a: the stocks are the range's, held by the world). */
  allNodes(): readonly unknown[];
}

/**
 * The guilds, parties and friend lists, built by whoever owns them (`ES5u`).
 *
 * A factory rather than three objects, because only the host knows which
 * store each book should be built over: in fleet mode `server.ts` wraps the
 * module's SQLite stores in the world sync's own, and that choice is made
 * after every module has run. So the module publishes the knowing-how and
 * the host supplies the what — the same division `InstanceResults` makes.
 *
 * Absent module: the gateway has no guilds, no parties and no friend lists,
 * and refuses each op with a reason (`NO_GUILDS` and the two beside it).
 * Before `ES5u` the gateway built all three itself over in-memory stores
 * when none were passed, so a server without the social module had guilds
 * that worked and quietly did not persist.
 */
export interface SocialBooks {
  open(stores: { guilds: GuildStore; parties: PartyStore; social: SocialStore; clock: () => number }): {
    guilds: GuildBookApi;
    parties: PartyBookApi;
    friends: FriendBookApi;
  };
}

/**
 * What the host itself calls on a game's dungeon runs (`ES5s`).
 *
 * Like the quests (`ES5o`), the instance service is a gateway extension
 * first: the gateway hands it a player's messages by its `kind`, and the
 * host's own demand beyond that is small. It used to take that demand by
 * naming the manager class.
 *
 * `respawnAnchors` is the one worth reading. A character who logs out inside
 * a run comes back at the door they went in by, so the host needs the list
 * of doors — and it had been getting it by calling the dungeon content
 * loader itself and casting each entrance to `any`:
 *
 *     respawnAnchors: Object.values(loadDungeonContent(dir).entrances)
 *       .map((e: any) => ({ name: e.name, x: e.x, z: e.z }))
 *
 * That is a game's content shape in the engine's entry point twice over —
 * the file layout and the record shape — and a game whose runs are not
 * entered through named entrances in a flat record could not answer it at
 * all. The service answers now, from whatever it loaded.
 *
 * Absent service: no run can be entered, and a returning character is placed
 * at the world's own spawn, which is what a server with no dungeons has
 * always done.
 */
export interface InstanceService extends GatewayExtension {
  /** Every door into a run, for placing a character who logged out inside one. */
  respawnAnchors(): readonly DungeonAnchor[];
  /** End every live run (shutdown), crediting nothing. */
  endAll(): void;
}

/**
 * A finished run's rows, on their way to the world server (`ES5k`'s shape).
 *
 * The world server is the durable store, so a run's kills, deaths and loot
 * have to leave the region, and the host's save loop is what carries them.
 * It used to reach for the module's store by its class — `moduleCtx.stores
 * .instanceResults as SqliteInstanceResultStore` — and call a free function
 * out of the dungeon code to drain it. Now the module publishes this, and
 * the host asks for one flush per save.
 *
 * `report` answers with the ids the world confirmed it ingested: whatever
 * holds the rows marks exactly those, so a failed or partial flush retries
 * the rest on the next save rather than losing them.
 */
export interface InstanceResults {
  flush(report: (results: InstanceResult[]) => Promise<readonly string[]>): Promise<{ reported: number }>;
}

/**
 * What the host itself calls on a game's quests (`ES5o`).
 *
 * The quest service is a gateway extension first — the gateway hands it a
 * player's messages by its `kind` — and what the *host* asks of it beyond
 * that is two things, both of which it used to take by naming the class.
 *
 * `place` is the interesting one. A scene may say where a quest's giver
 * stands, and `server.ts` carried that out by reaching through the service
 * into its `content` with a cast, looking up the quest's giver and writing
 * the NPC's coordinates. That is a game's content shape in the engine's
 * entry point: a game whose quests are not keyed by giver, or whose NPCs are
 * not a flat record, could not be placed at all. The service answers now,
 * and the engine only passes on what it refused.
 *
 * Absent service: a scene's quest-giver nodes are refused with a reason, the
 * same as any other node the run cannot place, and a death credits no quest.
 */
export interface QuestService extends GatewayExtension {
  /**
   * Stand the giver of `quest` at `x, z`. `null` means placed; a string is
   * the reason it was not, which the scene loader reports as the node's
   * skip reason.
   */
  place(quest: string, x: number, z: number): string | null;
  /** A death, for the steps that count kills. `kindOf` names a creature. */
  onDeath(sim: SimWorld, ev: LifeEvent, kindOf: (e: number) => string | undefined): void;
}

/**
 * Where a game's quests keep what they have saved, as the world record
 * needs it (`ES5o`) — the same shape `GatheringRecords` has, for the same
 * reason.
 *
 * A character's quest log rides its world record between regions (PL3b), and
 * the host carries the rows without reading inside them: validating a
 * recalled log is the business of whatever wrote it. So `unknown` each way.
 */
export interface QuestRecords {
  /** A character's log, for the world record's `extras.quests`. */
  loadQuests(charId: number): readonly unknown[];
  /** Put a recalled log back, dropping whatever it does not recognise. */
  replaceQuests(charId: number, rows: unknown): void;
}

/**
 * What the host asks of whatever offers the `civic` service (`ES6a`).
 *
 * Two questions, and both are about an item. `services.ts` used to import
 * `CivicService` — the class, 1,900 lines of bridge wear, escrow contracts,
 * vein rotation and foundry maturity — to type a field the host calls twice.
 * Everything else the host did with it, it did by reaching: `civic.store`
 * for the site list, `exportCivicSnapshot(civicStore)` for the snapshot,
 * `new CivicWorldBridge(...)` to draw the sites. Those are `CivicRecords`
 * and `CivicBridges` below, and this is what is left.
 *
 * Provenance is the pair because it is the one place a game's civic state
 * reaches into the engine's items: a crafted item remembers who made it and
 * where, and the item service asks for that by callback
 * (`setProvenanceLookup`). `ItemProvenanceView` is the protocol's, so the
 * two sides share the shape without sharing the code.
 *
 * Absent module: no item has provenance, which is what a server without it
 * has always shown.
 */
export interface CivicService extends GatewayExtension {
  /** What this item remembers of its making, if anything. */
  provenanceOf(itemId: number): ItemProvenanceView | undefined;
  /** This character just crafted this item here: remember it. */
  bindCraftedItemProvenance(
    charId: number,
    charName: string,
    itemId: number,
    avatarEid: number,
  ): ItemProvenanceView | null;
}

/**
 * Where a game's civic state keeps what it has saved, for the shard
 * snapshot (`ES6a`) — the same shape `QuestRecords` and `GatheringRecords`
 * have, for the same reason.
 *
 * A region's civic tables ride its snapshot to the world server (PL3a) and
 * come back on recall, and the host carries that blob without reading
 * inside it: ten tables of a game's own schema, whose codec belongs to
 * whatever wrote them. So `unknown`, both ways. `server.ts` used to call
 * `exportCivicSnapshot` and build an `SqliteCivicStore` of its own to
 * import into, before any module had run.
 */
export interface CivicRecords {
  /** The civic tables as the snapshot carries them. */
  export(): unknown;
}

/**
 * How a game's civic sites are drawn in the world (`ES6a`).
 *
 * A factory, not a ready-made bridge, for the reason `SocialBooks` is one:
 * only the host has the `SimWorld` and the ground height, and only the
 * module has the rules and the site list. So the module publishes the
 * knowing-how and the host supplies the what.
 *
 * Absent: nothing is drawn, and a site's stage change goes nowhere.
 */
export interface CivicBridges {
  open(opts: { sim: SimWorld; groundHeightAt(x: number, z: number): number }): CivicBridge;
}

/** One game's civic sites, in the world. */
export interface CivicBridge {
  /** Draw every site this game has, at whatever stage it is at. */
  syncAll(): void;
  /** This site's stage or damage changed. */
  syncSite(siteId: string, stage: number, damaged: boolean): void;
}

/** Every service the server reads, and what it is. */
export interface EngineServices {
  items: ItemService;
  wallet: WalletPort;
  vendor: VendorPort;
  body: BodyPort;
  magic: MagicPort;
  telegraphs: TelegraphService;
  combat: CombatService;
  creatures: CreatureSystem;
  bots: BotSystem;
  crowd: CrowdSystem;
  physics: PhysicsSystem;
  navigation: NavigationSystem;
  character: CharacterSystem;
  mastery: MasteryService;
  residents: ResidentPort;
  gathering: GatheringService;
  chests: ChestService;
  breaks: BreakService;
  dropper: LootDropper;
  dungeons: InstanceService;
  quests: QuestService;
  civic: CivicService;
}

export const SERVICE_TABLE: readonly ServiceDecl[] = [
  // Items and money.
  { key: "items", module: "items", kind: "system", required: false, what: "bags, item definitions, provenance" },
  { key: "dropper", module: "items", kind: "extension", required: false, what: "what a kill leaves on the ground" },
  { key: "wallet", module: "economy", kind: "system", required: false, what: "coin, which the gateway and the vendors read" },
  { key: "vendor", module: "economy", kind: "system", required: false, what: "shops, attached to a resident who keeps one" },

  // The combat cluster.
  { key: "body", module: "combat", kind: "system", required: false, what: "body parts and wounds, for the physics fall callback" },
  { key: "magic", module: "combat", kind: "system", required: false, what: "spells, re-read by the rules reloader" },
  { key: "telegraphs", module: "combat", kind: "system", required: false, what: "the warning cones a creature casts before it strikes" },
  { key: "combat", module: "combat", kind: "system", required: false, what: "who struck whom last, for kill credit" },

  // Creatures and their movement.
  { key: "creatures", module: "creatures", kind: "system", required: false, what: "wild creatures, raids, respawns" },
  { key: "bots", module: "creatures", kind: "system", required: false, what: "the practice bots (MMO_BOTS=0 leaves them out)" },
  { key: "crowd", module: "creatures", kind: "system", required: false, what: "steered movement, when a navigation backend is up" },

  // The world itself.
  { key: "physics", module: "physics", kind: "system", required: true, what: "the Jolt world, and the terrain collider hook the streamer needs" },
  { key: "navigation", module: "physics", kind: "system", required: false, what: "pathfinding; the debugger answers \"unknown\" without it" },
  { key: "character", module: "character", kind: "system", required: true, what: "players: ground height, bounds, movement" },
  { key: "mastery", module: "character", kind: "system", required: true, what: "what a character has got better at" },
  { key: "residents", module: "residents", kind: "system", required: false, what: "the towns' people (off without a scene and a baked manifest)" },
  { key: "gathering", module: "gathering", kind: "system", required: false, what: "resource nodes and the materials pouch (no module, no pouch: a building cannot be mended)" },
  { key: "chests", module: "props", kind: "system", required: false, what: "the world's chests and the doors that open with them" },
  { key: "breaks", module: "props", kind: "system", required: false, what: "props that break: barrels, crates, urns, and a building's parts" },

  // Gateway extensions: consumed directly, never ticked.
  { key: "dungeons", module: "dungeons", kind: "extension", required: false, what: "dungeon instances" },
  { key: "quests", module: "quests", kind: "extension", required: false, what: "quests and dialog" },
  { key: "civic", module: "civic", kind: "extension", required: false, what: "contracts, bridge wear, provenance" },
];

export type EngineServiceRegistry = ServiceRegistry<EngineServices>;

/** Read the assembled modules through {@link SERVICE_TABLE}. */
export function openEngineServices(assembled: {
  byName: Readonly<Record<string, unknown>>;
  extensions: Readonly<Record<string, unknown>>;
  modules: readonly string[];
}): EngineServiceRegistry {
  return openServiceRegistry<EngineServices>(SERVICE_TABLE, {
    systems: assembled.byName,
    extensions: assembled.extensions,
    modules: assembled.modules,
  });
}
