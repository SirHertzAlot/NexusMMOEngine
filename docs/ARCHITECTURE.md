# Architecture

How the engine is put together, one tick at a time. If you want to run it
first, read [Getting started](GETTING-STARTED.md). Where a choice here is not
obvious, the reasoning is given beside it. This document describes what
exists now.

## The shape of the thing

One Node.js process is the authority. It simulates the world at a fixed rate,
persists it, and streams it to clients. Clients are mirrors: they render what
the server sends and send back what the player pressed. **No game logic runs
in the browser** — that is the load-bearing rule of the whole design.

```
                        ┌──────────────────────────────────────────┐
   browser              │            Node.js process               │
 ┌──────────┐           │                                          │
 │  client  │  intents  │  Gateway ──► intent queue                │
 │ (mirror) │ ────────► │      │                                   │
 │ three.js │           │      │        TickLoop @ 30 Hz          │
 │ + React  │ ◄──────── │      │   ┌──────────────────────────┐   │
 └──────────┘ snapshots │      └──►│ systems (see below)      │   │
              + deltas  │          │  └─ SimWorld (bitECS)    │   │
                        │          └──────────────────────────┘   │
                        │                    │                     │
                        │        ┌───────────┼───────────┐         │
                        │        ▼           ▼           ▼         │
                        │   snapshot/    persistence  native addons│
                        │   delta codec  (SQLite +    (Jolt, Recast,│
                        │                 SurrealDB)   FastNoise2,  │
                        │                              PICG, scatter)│
                        └──────────────────────────────────────────┘
                                          │
                                          ▼  (optional)
                              world server (record store)
```

Heavy or numerics-bound work lives in C++ N-API addons compiled into the same
process — no IPC, no serialisation at the boundary beyond plain typed arrays:

| Addon | Does |
|---|---|
| `addon-physics` | Jolt: rigid bodies, terrain height fields |
| `addon-navigation` | Recast/Detour: navmesh baking and pathfinding |
| `addon-procgen` | FastNoise2: deterministic terrain heightfields |
| `addon-picg` | PCG: cooks `.pcg` node graphs into procedural meshes |
| `addon-scatter` | the scatter lattice (bit-identical to the JS reference) |
| `addon-integrate` | benchmark kernel (particle integration), and the native movement kernel of the data plane |
| `addon-geometry` | mesh and polygon Booleans (manifold, Clipper2) for bakes such as dungeon shells |
| `addon-terrain-kernel` | grid-level terrain math: tectonics and erosion on the heightfield |
| `addon-fanout` | per-tick fan-out: assembles every session's delta envelope and picks the names each session still needs ([Performance and constraints](PERFORMANCE.md)) |
| `addon-template` | the addon skeleton, and a toolchain smoke test |

## How it runs today

The diagram above is the engine at its simplest: one process does everything. That is a core started alone (`npm run server`, the tests, the editor's play mode). **`npm start` runs it as an edge plus a core**, and the same code can run in two more shapes opted into with a flag. Every shape keeps the same rule: the browser mirrors, the server decides.

| Shape | Turn it on | What changes |
|---|---|---|
| **Core alone** | `npm run server` | One process: gateway, tick loop, persistence. Simulation and sockets share the main thread, and the core's own gateway fans state out to players. |
| **Edge and core** (what `npm start` runs) | `MMO_EDGE=1`, set by `npm start`, which also starts the edge on port 7777 | A separate edge process (`apps/edge`) holds the players' WebSockets and HTTP (with the `ws` library) and relays them to the core, routes packets by type, and assembles each player's delta from the sectors the core encoded once. Authentication, rate limits and validation stay in the core's gateway. The core drops its player listener and talks to the edge over a framed channel (`packages/channel`). In the edge drills (E5), a crash, restart or freeze on either side left no request hung. |
| **Data plane** | `MMO_DATA_PLANE=1` | Three threads over one `SharedArrayBuffer`: the gateway pushes packed intents onto a lock-free ring, a 30 Hz sim worker drains them and steps native kernels, and a persistence worker drains a second ring into a durable ledger. If the sim worker dies, client sockets stay open. |
| **Many regions** | `npm start -- --world`, plus a world server | Each region is its own process owning a range of chunks. A world server (`packages/world-server`) keeps the registry and leases and coordinates hand-offs when a player crosses a border. Player traffic never passes through it, and it never simulates. |

Which of these you want depends on the player counts you plan for. [Performance and constraints](PERFORMANCE.md) has the measured cost and limits of each.

### Interest management

A client should not be told about the whole region. The world is cut into **64 m sectors**. Each tick the core encodes **one delta per sector that changed**, once, and a client's message (`DeltaSet`, message `0x25`) is the concatenation of the sectors near it. The cost per client is copying bytes, not encoding them.

| Rule | Value | Meaning |
|---|---|---|
| `enterM` | 96 m | A client's interest set is every sector within this distance of its avatar |
| `leaveM` | 128 m | A sector stays in the set until it is past this, so walking along a border does not flicker |
| `outerEvery` | 3 | Sectors kept only by that margin send a delta every third tick |
| `farM` | 400 m | How far an entity marked far-visible (something large, such as a landmark) is seen |

Entities with no position live in a **global sector** (`g`) that every client receives. A terrain chunk lives in the sector its ground lies in, so only players near it receive it; beyond that the client draws the ground from the welcome's coarse map, and it fetches the tiles near its camera itself (PF11). Interest management is **on by default**; `MMO_INTEREST=0` turns it off, so every client gets the whole region's delta, and dungeon instances always see everything. The values are `content/rules/interest.json`. What it saves, and what crowds still cost, is in [Performance and constraints](PERFORMANCE.md#network).

## Locked decisions

These are load-bearing and not open for casual revision. Each one carries the
measurement or constraint that settled it:

- **JS world (bitECS) with C++ systems** for physics, collision, pathfinding
  and procgen. The benchmark ran the same C++ kernel over a bitECS world and
  a pure C++ world: even at 10k entities, bitECS is faster at 100k, both under
  1% of the tick. See [World building](WORLD-BUILDING.md).
- **SQLite embedded in the region process** (`region.db`, a hot cache) for region state, with the
  **world server as the source of truth** for world-level records when `WORLD_URL` is set. The
  world store is embedded SurrealDB (SurrealKV by default); the recommended durable shape is the
  SurrealMX server, which is also where the data plane's ledger goes. A region's SQLite file is a
  cache, so losing it costs a resync and not the game's record — see
  [The world server](WORLD-SERVER.md).
- **FlatBuffers** is the C++ ↔ JS contract, owned by
  `packages/schema/mmo_engine.fbs`.
- **30 Hz fixed sim tick.**
- **Multiplayer from the start** — nothing assumes a single player.

## Packages and layering

Dependencies point downward; nothing here imports a browser app.

```
packages/schema      mmo_engine.fbs — the single source of truth for the wire
                     contract. Generates C++ and TypeScript (gitignored).
packages/protocol    WS envelope + message catalog (TypeScript).
packages/mirror      the mirror client: connect, fold snapshots/deltas,
                     interpolate. Shared by the game client and the editor.
packages/rules       game rules as data: loader, schemas, hook registry.
packages/art         the art contract: manifest, scanner, GLB conversion,
                     character catalogs, retargeting.
packages/scatter     the scatter plan language and its JS reference impl.
packages/picg        PCG graph handling: linked subgraphs, parameters, mesh
                     decode, the asset library index.
packages/wfc         Wave Function Collapse over an arbitrary graph.
packages/placement   formation placement (WFC decides what, this decides where).
packages/dungeon     procedural dungeon layout and bake, plus baked geometry.
packages/species     species ecology and spawn tables.
packages/compose     ranks, prefabs, loot pools at bake time.
packages/crafting    materials, recipes, tradability.
packages/engine-core the authoritative server: tick loop, world, net, persist.
packages/world-server the region registry (world-level service).
packages/channel     the edge↔core internal channel (framed TCP).
packages/nethealth   network metrics helpers shared by edge and core.
packages/logging     the SAB logging layer: lock-free rings, a code dictionary with generated
                     producers, and the log worker every server process hosts (leaf package).
packages/build       build and deploy: profiles, the input-hash stage cache, package manifest.
packages/playtest    automated playtests: scenario documents, headless runner, replays.
packages/animal-rig  procedural skeletons and gaits for static animal meshes (presentation only,
                     shared by the client and the editor's rig view).
packages/fortify     bake-time threat-driven fortification of settlements (deterministic per seed).
packages/synthesis   bake-time model synthesis: inverse procedural modeling and seeded growth.
packages/bench       the tick-budget benchmark harness.
packages/addons/*    the C++ N-API addons.
apps/client          the player-facing browser game client (React 19 + React
                     Three Fiber).
apps/editor          the standalone editor companion.
apps/edge            the edge process: client WebSocket + packet router
                     (edge/core split).
```

`engine-core`'s build script spells this order out rather than relying on the
workspace graph: `schema → protocol → art → world-server → scatter → picg →
rules → wfc`, then `tsc`. The game client and the editor depend on
`@mmo-engine/mirror` and `protocol` — **never on `engine-core`**.

## Game rules are data

Skills, disciplines, combat, body parts, death and appearance are not code.
They live in `content/rules/*.json`, validated at boot by `@mmo-engine/rules`
(Zod schemas, engine defaults, a loader, and a hook registry). A missing file
means "use the engine defaults"; a malformed one **stops the server before the
world loads**, naming every problem by file and field:

```
[server] invalid rules:
  content/rules/body.json: parts.3.share: expected number, received string
```

Every object is a strict schema, so a misspelt key is an error rather than a
silently ignored setting. `loadGameRules` cross-checks the files against each
other (a discipline requiring a skill that does not exist, a body tree with
two roots, shares that do not sum to 1, an appearance slot naming a missing
part) and reports all of them at once.

`packages/rules` also exports the *hook registry* — `computeDamage`,
`resolveLanding`, `skillGain`, `onInjury`, `onDeath`, `onRespawn` — where each
hook has a default implementation derived from the rules and a game may
override it as `(input, base) => …`. The simulation drives them: `CombatSystem` and the telegraph
system call `computeDamage` (and `resolveLanding`), `BodySystem` calls `onInjury` and
`resolveTreatment`, and `DeathSystem` calls `onDeath` and `onRespawn`. [MASTERY-AND-COMBAT.md](MASTERY-AND-COMBAT.md) is the
design; [content/rules/README.md](../content/rules/README.md) documents the
files.

## The tick

`TickLoop` (packages/engine-core/src/tick-loop.ts) is a fixed-timestep
accumulator. It converts variable real-time frame deltas into a whole number
of fixed steps, so a given tick count always produces the same simulation
regardless of wall-clock jitter.

```ts
export const STEP_MS = 1000 / 30;      // 33.333... ms per tick
export const MAX_STEPS_PER_FRAME = 5;  // spiral-of-death guard
export const MAX_FRAME_DELTA_MS = 250; // clamp pathological frame gaps
```

A frame delta is clamped, and at most five catch-up steps run per frame. Any
backlog past that is **dropped and counted** (`spiralEvents`, `droppedMs`)
rather than freezing the process in unbounded catch-up. Ticks are therefore
sequential and never skipped silently.

### System order

Systems sit behind one narrow interface — `name` plus
`step(world, dt)` — and never call each other. They communicate through
component data and the world's intent queue. The order is not a list in one file now: **each module declares where its systems go with `after` and `before`, and the server resolves one order at boot** ([MODULES.md](MODULES.md)). The eight systems below are the original core of it, in their original order, and are still the spine:

```ts
systems: [
  streamer,                    // 1. load/unload chunks around players
  ...bots,                     // 2. bot intent (same systems as players)
  new IntentSystem(),          // 3. wish-move -> Velocity
  new CombatSystem(),          // 4. attack/guard/dodge phases
  new IntegrateSystem(),       // 5. semi-implicit Euler
  character,                   // 6. gravity, jump, grounding, swim, fly
  physics,                     // 7. Jolt: sync -> step -> copy results
  navigation,                  // 8. Recast/Detour pathfinding
]
```

Around them, other modules add `stamina`, `body`, `magic`, `abilities`, `status`, `telegraphs`, the creature, residents, settlement, gathering, chest and interaction systems, and more (34 modules ship). `modules/core/module.json` fixes only its own five (`reloader`, `streamer`, `gathering`, `chests`, `breaks`).

Order is load-bearing:

- **The streamer runs first** so chunks it loads this tick appear in this
  tick's delta, and physics picks up their colliders in the same tick.
- **`CharacterSystem` runs after integration** so the kinematic character
  correction (gravity, grounding) lands in the same tick, before state is
  collected for the snapshot.
- **`IntegrateSystem` skips entities carrying `BodyConfig`.** Those belong to
  `PhysicsSystem`; double-stepping them would be a bug, so the split is
  explicit.

Bots are not a special case: a `BotSystem` produces intents and the bot
entities then flow through `IntentSystem`, `IntegrateSystem` and the rest
exactly as players do.

## Components

bitECS 0.3.40 stores components as struct-of-arrays: every field is a typed
array indexed by entity id, and systems walk flat arrays. There is no
per-entity allocation on the hot path.

| Id | Component | Holds |
|---|---|---|
| 0 | `Transform` | position (`px/py/pz`), rotation quaternion (`qx..qw`), scale (`sx..sz`) |
| 1 | `Velocity` | linear (`lx/ly/lz`), angular (`ax/ay/az`) |
| 2 | `PlayerIntent` | wish-move (`mx/my/mz`), look yaw/pitch, jump, buttons |
| 3 | `Chunk` | u64 `chunk_id` and seed split into hi/lo u32 pairs, `lod` |
| 4 | `Health` | current / max |
| 5 | `BodyConfig` | rigid-body description for Jolt: shape, mass, motion type, layer, friction, restitution |
| 6 | `PathRequest` | a pathfinding request |
| 7 | `PathState` | flat status + slice descriptor |
| 8 | `AssetRef` | `assetHash` (u32) + `variant` (u16) |
| 9 | `Locomotion` | swim/fly/walk state |
| 10 | `Appearance` | character look |
| 11 | `Action` | the current combat action/phase |

The table is the first twelve. The registry in `components.ts` (`COMPONENT_IDS`) goes on: `Stamina` 12, `CharacterRef` 13, `Needs` 14, `God` 15, `Noclip` 16, `Animation` 17, `FlowRef` 18, `VfxEmitter` 19, `AudioEmitter` 20 and `Breakable` 23. Body, injury and many more (items, creatures, residents) are defined by their systems; `components.ts` and the system files are the source.

Field names mirror the FlatBuffers schema so the mapping between SoA rows and
wire tables is mechanical. Two details worth knowing:

- **`Chunk`'s u64 is split into hi/lo u32.** bitECS has no u64 store, and f64
  would lose precision above 2⁵³.
- **`COMPONENT_IDS` is currently documentation, not wire format.** The
  snapshot and delta framing carries one block per component, so ids are not
  on the wire yet.

## Entity identity

Wire ids are u64 and server-issued; a client never mints one.

```
wire id = (generation << 32) | slot
```

The bitECS eid doubles as the slot index. **The generation bumps every time a
slot is reused**, so a client cannot confuse a new entity with a despawned one
— the ABA guard. `SimWorld` sets bitECS's recycle threshold to `0` for eager
slot reuse, because a long-lived authority wants a bounded eid space. That is
process-global bitECS configuration and is safe only because one process runs
exactly one world.

Per-tick change lists (spawned and despawned wire ids) accumulate between
delta builds; `endTick()` is called after the delta is built and the tracker
committed.

## Replication

FlatBuffers framing in `packages/schema/mmo_engine.fbs`, codecs in
`snapshot.ts`.

**Snapshot** (0x03): `tick` plus one entity-ID-aligned block per component.
Each block is parallel `entity_ids[]` and `entries[]` arrays. This is the
full state, sent on join and on resync.

**Delta** (0x04): `tick`, `base_tick`, `spawned[]`, `despawned[]`, plus the
same blocks carrying **only changed or spawned entities**. `DeltaTracker`
keeps a Float64 copy of every tracked field, diffs against it each tick, and
commits the new baseline after the delta is built.

The invariant the design is built around, and which the test suite asserts
directly: **applying the delta chain to a snapshot reproduces the next state
exactly.** The headless `npm run sim` proves it from disk by replaying 300
deltas onto snapshot 0 and comparing to snapshot 300 field by field.

Entities spawned this tick are always included in full — their baseline is
empty by construction.

Terrain heights ride a separate channel: the gateway attaches authoritative
16×16 heights to chunk rows on network snapshots and deltas. The persistence
path never sees them, because `SnapshotStore` collects separately.

## Networking and sessions

`packages/protocol` defines the envelope and the message catalog:

| Id | Message | Direction |
|---|---|---|
| `0x01` | Hello | client → server |
| `0x02` | Welcome | server → client |
| `0x03` | Snapshot | server → client |
| `0x04` | Delta | server → client |
| `0x05` | Intent | client → server |
| `0x06` / `0x07` | Ping / Pong | both |
| `0x08` | Error | server → client |
| `0x09` | Bye | both |
| `0x0a` | Debug | client → server (editor tooling) |
| `0x0b` | Register | client → server |
| `0x0c` | Account | server → client |
| `0x0d` | CreateCharacter | client → server |
| `0x0e` | EnterWorld | client → server |

These are the first fourteen. The protocol is at version 29 and goes on to `0x27` (chat, combat, inventory, interaction, tile requests, the interest-managed `DeltaSet` and more); [MESSAGE-CATALOG.md](MESSAGE-CATALOG.md) has them all and the payloads; the envelope and precise fields are in
the `.fbs`.

Session lifecycle:

1. The client connects and sends `hello` — either credentials (username and
   password) or a session token for a reconnect.
2. The gateway validates and answers `welcome`, which carries the tick, the
   spawn point, the world map for the far horizon, the day clock, and a
   session token.
3. The gateway sends a full `snapshot`, then one `delta` per tick.
4. `ping`/`pong` keep the connection honest; a client that misses enough
   heartbeats is dropped and swept.
5. On a token reconnect inside the grace period the same player entity is
   re-attached; after it expires, a fresh entity is spawned.

A full snapshot is also broadcast to **everyone** every 300 ticks
(`snapshotEveryTicks`), and to a single session on demand. A session whose
outbound queue grows past `MAX_QUEUED_DELTAS` (300 deltas, 10 s at 30 Hz)
drops the backlog and sets `needsResync`, so the next tick sends it a full
snapshot instead of replaying deltas. **There is no client-to-server delta
acknowledgement and no `base_tick` validation** — `lastAckedTick` is set on
send and delivery is implicitly acked by the next delta. That is a
simplification worth knowing before building on the delta stream.

The gateway is deliberately thin — a pure event translator. Inbound `intent`
messages become sim events drained at tick start, and the sim's state changes
are batched into per-tick deltas the gateway fans out. No game logic lives in
the gateway. It also owns an HTTP surface on the same port for the PCG asset
service (`/rpc/Pcg`), authenticated by the same session tokens.

**Interest management is built and on by default.** The early design broadcast one delta stream to every client; now each client is sent a `DeltaSet` (`0x25`) holding only the sectors it is near (see [Interest management](#interest-management)). `MMO_INTEREST=0` turns it off, and every client then sees everything, as in Phase 1.

## Persistence

Everything a server writes lives in its `MMO_DATA_DIR` (default `./data`,
which resolves inside `packages/engine-core` when run through the npm
scripts). All of it is gitignored.

| Path | Holds |
|---|---|
| `region.db` | SQLite, embedded in the region process: a hot cache. With `WORLD_URL` the world server (SurrealDB) is the source of truth and the region recalls from it at boot. Holds world snapshots, terrain tiles, the climate/biome survey maps, unloaded chunk contents, world metadata. Earlier builds called it `world.db`; it is renamed on first open. |
| `navmesh/` | the navmesh tile cache: content-addressed blobs (`sha256` names) and `navmesh.db` |
| `characters.db` | SQLite: each account's characters (name and look) |
| `users.csv` | accounts: username and argon2id hash, written mode `0600` |
| `surreal/` | the embedded SurrealDB chunk catalog (region, biome, height range, river) |

The table lists the files this chapter covers. The full set (economy, social, parties, guilds, quests, gathering, places, instances and the admin log) is in [OPERATIONS.md](OPERATIONS.md#where-state-lives).

Snapshots are written every 300 ticks and on shutdown, keeping the newest 6,
and the heavy work runs off the tick thread through a checkpoint worker so
SQLite can rewind the WAL without stalling the sim. `events` exists in the
schema but is never written. Several `store.ts` comments claim persistence
reuses the broadcast snapshot bytes; on `main` it does not — the gateway and
`SnapshotStore` encode independently.

**Sessions are in memory only.** A restart logs everyone out; accounts,
characters and the world survive. On boot the server restores the latest
snapshot and resumes ticking from `restoredTick + 1`.

## Streaming

`ChunkStreamer` is the first system of every tick. Chunks within
`MMO_STREAM_RADIUS` (8, so a 17×17 ring) of any player load nearest-first
inside a per-tick time budget; chunks beyond the unload radius unload. The
3×3 spawn area is pinned and always loaded.

- **Scatter is placed once and then persisted.** When a chunk unloads, its
  entities are written to their row in `region.db` before any despawn (an
  emptied chunk gets an empty row), and come back from it. Only a chunk that
  has never unloaded is scattered. After a restart, chunks in the snapshot are
  adopted and their stale rows ignored — this is what stops duplication.
- **Navmesh tiles follow chunks**, baked on a worker thread on first visit
  and cached in the registry afterwards. Cliff chunks with no walkable surface
  have no tile.
- **Physics colliders follow chunks**: a static Jolt height field per loaded
  chunk, so bodies rest on the surface characters walk on and clients render.
- **An entity budget** stops loading at 90,000 live entities (bitECS holds
  100,000) and warns, rather than failing mid-tick. The physics body pool
  (131,072 bodies) holds those entities and each loaded chunk's ground; a
  chunk whose ground has no room waits, with a warning.

## Presence: objects nobody can see sleep

`PresenceSystem` (`packages/engine-core/src/presence/`, tick system `presence`, right after the streamer)
takes kinds of objects out of the world while nobody is near them. A kind opts in through a small
`PresenceKind` interface (`kind.ts`); creatures are the first (`creature-kind.ts`). Spec:
`docs/superpowers/specs/2026-12-23-presence-service-design.md`.

- **A record, not an entity.** A dormant object is one row of a `SharedArrayBuffer` store
  (`store.ts`): home, seed, kind, members, four kind-owned numbers. No entity, no tick cost, nothing on
  the wire. Scene creature nodes (`scene:<node id>`) and the open world's wild packs (`wild:<cx>,<cz>:<i>`)
  are records from the start; admin and editor spawns, escort ambushes and dungeon rooms are not managed.
- **Woken where its formula says.** On waking, the kind places its members from a pure function of the
  record and the clock (creatures: asleep at home outside their activity hours, otherwise found mid-walk
  on seeded legs round their home range), so an object seems to have lived on while nobody watched.
  A fresh entity is spawned each wake.
- **Who wakes things.** Observers are player avatars, and bots unless `botsObserve` is false. A record
  wakes when an observer comes inside what can be seen (interest `leaveM`, or `farM` for far-visible
  kinds) plus `wakeMarginM` plus the kind's own spread. It sleeps only after every observer is
  `hysteresisM` further out, `stillnessSeconds` have passed, and the kind says it is idle (creatures:
  not chasing, fleeing, warning, raiding or walking home, and alive), so a fight cannot be escaped by
  stepping away. A creature hurt in a fight that is over may sleep and wakes healed; a corpse waiting on
  its respawn keeps its pack awake. A record also waits to wake until its home chunk is loaded
  (`groundReady`), so nothing is spawned over missing terrain.
- **A budget, and checks that never visit everything.** Records sit in a grid of `cellM` cells, and a
  check (every `everyTicks`) looks only at cells near observers and at awake records. Over
  `budgetUnits`, idle records outside `neverEvictM` are put back to sleep furthest first; waiting wakes go
  nearest first, and with the budget full a waiting record displaces an idle one further from every
  observer than it is (the least relevant sleeps). Ties break by record id, so the same inputs give the same sequence.
- **Due checks.** A kind may ask to wake with nobody near (creatures: a hungry raider with a settlement
  in range); a min-heap of due ticks keeps that from scanning.
- **Nothing vanishes.** A chunk unload drops no record, and a chunk an awake managed creature stands on
  waits to unload (`ChunkContentsHook.holds`). Every creature woken since the last world save is listed
  in the store's meta table (the list shrinks to what is live at each save), so the next boot removes
  whichever of them the snapshot restored, even after a crash, and the records wake them fresh.
- **Off switch and report.** `MMO_PRESENCE=0` turns it off (scene packs spawn at boot as before). The
  `presence` console command returns the threshold report: awake and dormant per kind, budget, each
  kind's estimated tick cost, and the systems over `reportThresholdMs` that no kind covers yet.
  Every number lives in `content/rules/presence.json`.

## Determinism

Determinism is a design property, not an accident, and the test suite pins it:

- **Terrain is a pure function of the global sample.** Chunk seams are exact
  by construction, and tests assert that *every* chunk meets its neighbours
  and that adjacent chunks share border samples bit-for-bit — in JS and in
  the native addon.
- **The scatter lattice has golden vectors** that lock the cross-language
  contract between the JS reference and the C++ addon.
- **The physics and navigation addons are fingerprinted** across three fresh
  processes.
- **Codegen is reproducible**: CI regenerates the FlatBuffers bindings twice
  and diffs them.
- **The replication invariant** (delta chain reproduces state exactly) is
  asserted every run.

Within one machine, the same seed and the same spec produce the same bytes.
The world bake only needs to be reproducible on one platform, not identical
across platforms; cross-machine floating-point bit-identity is not currently
claimed.

## Time of day

The server owns a world clock: `MMO_DAY_SECONDS` real seconds per game day
and `MMO_DAY_OFFSET` for the starting time. The clock rides the `welcome`, so
every client shares it, and the client derives sun position, sky, water
reflections and weather from it.

## The optional world server

`packages/world-server` is a separate service and the world's durable record
store, reached over webrpc. It holds region leases and fencing epochs, shard
snapshots, character state and the item ledger, and runs the atomic
operations (trade, auction, loot, inventory, craft) and region migrations. A
game server becomes a *region* of a larger world when `WORLD_URL` is set: it
registers, and the state shipper sends it state. **All of that runs off the
tick loop**, because a slow or absent world server must never stall the
simulation. Without `WORLD_URL` the game server runs standalone on its local
SQLite stores, which is the normal development setup. See
[World server](WORLD-SERVER.md).

## Where to look next

| I want to understand… | Read |
|---|---|
| the wire protocol in detail | [MESSAGE-CATALOG.md](MESSAGE-CATALOG.md), `packages/schema/mmo_engine.fbs` |
| movement, combat, bots | [GAMEPLAY.md](GAMEPLAY.md) |
| terrain, biomes, scenery | [WORLD-BUILDING.md](WORLD-BUILDING.md) |
| the art packs and conversion | [ART-PIPELINE.md](ART-PIPELINE.md) |
| the areas and dungeons | [Procedural generation](PROCEDURAL-GENERATION.md), [DUNGEONS-AND-LOOT.md](DUNGEONS-AND-LOOT.md) |
| what is planned | [World building](WORLD-BUILDING.md), [MASTERY-AND-COMBAT.md](MASTERY-AND-COMBAT.md), [CHARACTERS-AND-SOCIAL.md](CHARACTERS-AND-SOCIAL.md) |
