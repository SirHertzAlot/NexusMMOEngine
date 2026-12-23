# Presence service: objects nobody can see leave the world

Date: 2026-12-23. Status: approved 2026-12-23 (with the wild-pack change: packs are picked up, never dropped).

## Why

Every spawned object on the server costs time every tick, whether or not a player is anywhere near it.
Creatures run their brain, the living-needs system, the crowd and the character physics; their
changes are diffed and sent. Measured on 2026-12-21 with 100 idle players: about 75 character
updates still go out every tick, and with 100 bots about 60 % of what is sent moved less than 1 mm.
Cost grows with every object added to the world, and most of it buys nothing a player sees.

Proven practice in open-world games (Bethesda's off-screen Radiant AI, open-world population
systems, Unreal's net dormancy, physics engines' body sleeping) is to take what nobody can see out
of the simulation and keep only a cheap account of where it should be. When a player comes near,
the object is put back exactly where that account says, so the world looks lived in without the
cost of keeping it all spawned.

## What it is

An engine-wide **presence service** in `engine-core`. Any kind of 3D object that costs the server
real time can opt in. For each opted-in object the service decides, every so often, whether it is
**awake** (an ordinary entity in the world) or **dormant** (a small record, no entity). A dormant
object costs nothing per tick: no systems, no physics, no network.

When an object wakes, its kind's **formula** says where it is and what it is doing at that moment,
from its record and the clock, and the kind spawns it there. The formula is evaluated on demand,
not stepped, so a dormant object costs nothing between visits.

## Goals

1. A dormant object costs no per-tick work in any system, and is absent from the network.
2. A player never sees an object pop in or out: objects wake before they are visible and sleep only
   after they cannot be seen.
3. Where an object appears is plausible for its kind and the time of day, the same for every player
   (deterministic from the record and the clock), and not always the same spot.
4. A **global awake budget** keeps a crowded area from blowing the tick: when over it, the least
   relevant awake objects sleep first.
5. Kinds opt in; the service has no knowledge of any particular kind.
6. **Creatures are the first kind** (wildlife, monsters, megafauna, all through `CreatureSystem`).

## Non-goals (this piece)

- **Consequences while dormant** (wolves thinning deer, raids, a pantry filling). That is piece 3,
  a worker-thread simulation that reads and updates the same records. This design leaves room for
  it (records are plain data, owned by the service) but builds none of it.
- **Network update rate by distance and the noise floor.** That is piece 1, a separate design and
  PR. It may later share the service's nearest-player lookup.
- **Moving residents onto the service.** Residents keep their own tier system (RS3), which already
  does this for towns. They can move later.
- **Bots** (the `MMO_BOTS` load stand-ins for players) are never managed: they stand for players.
- **Player characters** are never managed.

## Anti-goals (a failure even if it works)

- **Escaping or resetting by stepping out of range.** A creature chasing, fleeing or hurt must not
  vanish when its target steps out of range, and a wounded boss must not heal by being left.
- **Visible pop-in** inside the distance at which an object can be seen.
- **Flicker**: an object at the edge of range waking and sleeping repeatedly.
- **A behaviour change under load that tests cannot reproduce.** Budget decisions must be
  deterministic given the same inputs (positions, clock, order).
- **Per-tick cost that grows with dormant objects.** The service's own sweep must be cheap and
  not visit every dormant record every tick.

## Decisions made in conversation

- **Approach: the mix, formula first.** Off-screen life is a formula evaluated on wake. Step-by-step
  simulation (in a worker) is kept for later, and only for results that must persist.
- **A global presence service** (not inside `CreatureSystem`, not an extension of the residents'
  tiers), applicable to any 3D object type.
- **Opt-in per kind, plus a global awake budget** as the "threshold". A report flags any object
  type over a time threshold that has no dormancy.

## How it behaves

### Records and states

Each managed object has a record owned by the service: its kind, a stable id, its seed, its home
(position the formula works from), and whatever kind-specific plain data the kind keeps (for a
creature: its rules kind, pack/group index, health, the respawn state). States:

- **awake**: the record has a live entity.
- **dormant**: no entity.
- **dead** is the kind's business (a creature waiting on its respawn timer stays in the spawn pool's
  cooldown, as today); the service treats it as dormant that cannot wake until the kind says so.

### When an object wakes

- A player comes within the object's **wake radius**. The radius is the distance at which the
  object can be seen plus a margin: by default the interest system's leave radius (128 m,
  `content/rules/interest.json`) plus a margin, and for far-visible objects (`FarVisible`, seen to
  `farM`, 400 m) the far radius plus a margin. A kind may give its own.
- On wake the service calls the kind's formula for "where and doing what, now" and the kind's spawn.

### When an object goes dormant

All of these must hold:

- No player has been within its **sleep radius** for a **stillness delay** (a few seconds). The
  sleep radius is the wake radius plus hysteresis (the residents use 25 m), so an object at the edge
  does not flicker.
- The kind says it is **idle**. For a creature: not chasing, not fleeing, not engaged, at full
  health, and at or walking home. A creature mid-fight stays until it is resolved and it is home.
- On sleep the kind writes back what must persist (for a creature: health, if anything below full
  can persist; respawn state) and the entity is removed. Removal is an ordinary despawn: clients see
  an entity leave view, as when a player walks away.

### The global awake budget

- Each kind declares a **cost in units** per awake object (a crude weight: a megafauna giant costs
  more than a rabbit). The service has a budget in units (per region server), set in rules.
- When awake objects exceed the budget, the service puts to sleep the **least relevant** idle
  objects first: furthest from any player, then idle longest, then by id (so the order is
  deterministic). Objects within a hard **never-evict radius** of a player (close enough to matter
  in play) and non-idle objects are never evicted.
- When over budget, wakes also wait: nearest first, as budget frees. The residents' system already
  works this way (`maxEntities` 800, nearest town first); the precedent for budget units is the
  ragdoll budget (240 units).
- The budget is in units, not milliseconds, so behaviour is deterministic and testable. Time is
  used only for the report below.

### The threshold report

From the existing tick timings (the admin `timings` query), the editor's play debugger shows each
system's time per tick and flags any object type above a threshold (default 0.5 ms/tick) that has
no dormancy. It is a developer tool, so it lives in the editor, not the client (repo rule).

### Creatures, the first kind

- **Records** are created from what spawns creatures today (scene spawn nodes and packs through
  `spawnPack`, and the spawn pool). At boot a creature starts dormant unless a player is in range.
- **The formula** (deterministic from home, seed, kind rules and the game clock):
  - outside its activity hours (`isAwake`), asleep at or near home;
  - otherwise somewhere in its home range on a seeded route: a few legs of a few game minutes each
    between seeded points around home, so it is found mid-walk and not always at home;
  - water creatures stay on water cells, at their depth (as `habitat: water` does today);
  - hunger and fatigue for the living-needs system derived from the same clock, so a creature does
    not wake starving or asleep at noon;
  - health back to full (anti-goal: a fight cannot be escaped, because a hurt creature never sleeps).
- **Raids** are instantiated only when all of a raid's conditions are met (decided): the creature has
  the `raid` temperament, its hunger timer has run out, and a settlement with enough structures is
  within its range (`pickRaid` today). Every condition can be read from the record and the clock, so
  the service checks them for dormant raiders as well (cheaply: a raider's next hungry time is known
  in advance, so it is checked when that time comes, not every tick). When they are met, the raid is
  instantiated: the raiders wake at their lair already in raid mode. A raiding creature is not idle,
  so it stays awake until sated and home, then sleeps. Raids therefore happen when they would today,
  with or without a player near, and cost only while one runs.
- **Packs** wake and sleep together: the pack's members share the wake decision, and the formula
  places them around the pack's position as `spawnPack` scatters them.
- **Spawn and despawn** reuse `CreatureSystem.spawn` / `place` and the existing despawn path, so
  everything a spawned creature has today (looks, collider, NavAgent, living state) comes from one
  place.

### Answers from the design review (the builder's questions, settled)

- **The open-world wild packs** (`procgen/wild-creatures.ts`, `MMO_WILD_CREATURES=1`) are a second,
  chunk-keyed dormancy today: a pack is removed when its chunk unloads, wherever it is, mid-fight
  included, which breaks the anti-goals. **Packs never just vanish (decided): the presence service
  picks them up for re-instantiation.** Chunk load creates a pack's records only if the service does
  not already hold them, keyed by the pack's identity from `planChunkPacks` (pure: the same chunk
  always plans the same packs). Chunk unload drops nothing: a dormant pack keeps its record and is
  re-instantiated by the ordinary wake rule when a player comes in range. An awake pack in a chunk
  about to unload would lose the ground under it, so the chunk's unload waits until its awake
  managed objects have gone dormant (the streamer already holds chunks back for terrain colliders).
- **Who wakes objects (observers):** players, and bots by default, because bots stand in for players
  in load tests and measurements must mean something; a rules flag turns bots off as observers.
  Residents, livestock and caravans are not observers.
- **Identity:** a woken object gets a fresh eid; clients see an ordinary enter. Safe because only
  idle objects sleep, so no fight, target lock or telegraph holds them. The service keeps the record
  ↔ live-eid link (the spawn pool's `liveEid` stays updated through `place`/`spawn`), and
  `scene-spawn`'s node list (used by the editor) resolves through it.
- **What is managed:** creatures from scene nodes, packs and wild packs. Admin and editor spawns
  (`gateway.ts` spawn command), escort-ambush packs and dungeon-room packs stay awake (transient or
  hand-made). The budget is **per SimWorld**, so each dungeon instance has its own.
- **The threshold report:** each kind declares which systems it costs; the report splits those
  systems' time by the kind's share of awake entities. An estimate, with no new code in the tick.
- **Where records live:** a store owned by the service, structure-of-arrays on a SharedArrayBuffer
  (like `SpawnPoolSoA`), so piece 3's worker can read and update records without a migration.
  Respawn timers stay in the spawn pool, as today.

## Constraints

- Server systems run on one JS thread inside the tick; the service's per-tick work must be small and
  allocation-free in the hot path (AGENTS.md §6).
- Same inputs, same results: the formula is a pure function of the record and the clock; budget
  choices are deterministic.
- Developer tools live in the editor, not the game client.
- Measured, not assumed: the PR carries a real-server measurement (tick time with many creatures and
  no player near them, before and after), `valgrind:perf` (a workload for the service; a deliberate
  cost updates the baseline), and tests.
- One PR per feature; the roadmap gets its rows before work starts.

## Approaches considered

| Approach | Trade-off | Chosen? |
|---|---|---|
| Dormancy inside `CreatureSystem` | Fastest, one place; serves only creatures, so piece 3 and other kinds would copy it | No |
| **A global presence service; creatures first** | Somewhat more work; the shared base for pieces 1 and 3 and any future kind; kind specifics stay with the kind | **Yes** |
| Extend the residents' tier system to creatures | Reuses tested code, but it is built around towns (tiers by town edge, crowd slots) | No |

For the threshold: opt-in alone (simple, but a costly new type goes unnoticed), automatic by
measured time (behaviour changes with load; a type still needs a formula to go dormant), and a
global budget. Chosen: **opt-in plus the global budget**, with the report.

## Left to the builder

- The exact interface a kind implements (names and shapes), and how modules reach the service
  (it is the engine's own, so a core system exposed through the module context is expected).
- How the service finds players near records cheaply (a grid of records by sector, checked when a
  player crosses a sector, or a sweep spread over ticks), within the "no per-tick cost growing with
  dormant records" anti-goal.
- Default numbers: margins, stillness delay, hysteresis, the budget, per-kind costs, the never-evict
  radius, leg lengths in the formula. Each goes in rules with a comment saying why.
- Whether dormant records are persisted across restarts (today creatures respawn from the scene at
  boot; keeping that is acceptable).
