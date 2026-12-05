# `@mmo-engine/kit-dungeons`

A prebaked layout, run as its own small server. It is a kit, not a part of the
engine: nothing in `@mmo-engine/engine-core` imports it, and a game whose idea
of going underground is different does not have to work around this one.

## What is in it

A run, and the pieces it is built from:

| Export | What it does |
| --- | --- |
| `DungeonInstance` | One run: its own `SimWorld`, its own `Gateway` on its own port, its own tick order, the layout's walls as its collider |
| `InstanceManager` | The gateway extension that starts runs, lets a member back into one, and ends them — on a clear, a timer, or an empty room |
| `DungeonPool` | The baked layouts a door may draw from, by rank and theme (`npm run dungeon:bake` writes them) |
| `loadDungeonContent` | The content a game authors: the instance rules, the doors, the prop table and how a run looks |
| `DungeonWallSystem` | The layout's walkable cells as the run's collision |
| `placeChestsAndTraps` | Where a run's chests and traps stand, by clearance and spacing |
| `interiorSpawns` | What a layout's interior rooms spawn |
| `propMesh` | A placeholder mesh per prop kind, so a run's dressing draws before its art exists |
| `SqliteInstanceResultStore` | What a finished run commits to, with `MemoryInstanceResultStore` for a harness, and `flushInstanceResults` to drain it |

## How a host finds it

Not by port, and not quite like the other kits. A port is a system the
gateway ticks and asks; this is a **host** of its own, so `InstanceManager`
registers as the `"dungeon"` extension — a player asks it at a door — and the
server's entry point asks the service registry for an `InstanceService`,
which is two calls: `respawnAnchors`, for where to stand a character who
logged out underground, and `endAll`, for shutdown.

`modules/dungeons/server.js` is the only thing in the repo that builds from
this package. It also publishes the run log as an `InstanceResults` facade —
one `flush` and one `close` — so the host carries a finished run's rows to the
world server without naming the store's class.

An absent module is a feature a server lacks, not an error. Drop
`modules/dungeons` and no run can start, the gateway gets an empty door list,
and the rest of the world runs. That is what a server with no baked layouts
has always been.

## What the engine keeps, and why

**The two slots a run fills from its game.** A run cannot ask for its fighting
or its props by port, because it was the one building them, so it declares
`DungeonCombatContext` and `DungeonWorldContext` — each takes everything the
run can say about itself and gives back the systems to tick plus the few
things the run has to ask afterwards. Those two declarations are in
`engine-core/src/dungeons/`, which is the only thing in that directory and the
only reason it still exists. They could not come here with the run:
`kit-combat`'s `defaultDungeonCombat` and `kit-economy`'s
`defaultDungeonWorld` are what implement them, and no kit may import another,
so the declaration belongs to the one package all three depend on. Fill
neither and a run boots and ticks with no fighting and no props, which is the
rule the ports follow.

**A finished run's rows.** `InstanceResult` and `InstanceOutcome` are
vocabulary (`ES5s`), not this kit's, because the engine's world client and its
save loop both name them and neither should have to import a dungeon to
forward a row to the durable store. This kit re-exports both, so a test or a
game that had them from the run still reads.

What this kit asks of the engine in return is pinned by name in
`test/kit-boundary.test.ts`. Four of those names exist on the engine's public
entry *because* of this kit (`ES5t`): `buildSpawn`, `TransportKind`,
`PcgAssetLibrary` and `mountPcgService`. A kit that only ticks never needs to
put a spawn down, choose a transport, or hand a client the asset library and
RPC mount for a generated layout — and any kit that hosts a world of its own,
a raid or an arena or a match, needs all four.

## Changing it

In rising order of cost, which is the engine's usual framing — the cheapest
layer that expresses what you want:

1. **Data.** The instance rules (party size, time limit, re-entry, empty
   teardown), the doors and what they draw from, the prop table and the
   lighting are all content: `content/dungeons/` (`instances.json`,
   `entrances.json`, `props.json`, `looks.json`). The layouts themselves are
   baked, not written: `npm run dungeon:bake`.
2. **The slots.** Pass your own `DungeonCombatFactory` or
   `DungeonWorldFactory` through `ctx.config.dungeons` and a run fights and
   dresses itself your way with nothing here changed.
3. **A file.** Replace one of the files above and keep the rest; each builds
   without the others, so dropping one costs that feature and nothing else.
4. **The kit.** Fork it, or write your own and have `modules/dungeons/` build
   from that instead. Nothing in the engine knows this package's name.
