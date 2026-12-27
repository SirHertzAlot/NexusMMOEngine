# Presence Service Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Objects nobody can see leave the world: opted-in kinds go dormant (no entity, no tick cost, no network) and wake where their kind's formula says, with creatures as the first kind.

**Architecture:** A core `PresenceSystem` (engine-core, tick system `presence`) owns a SharedArrayBuffer record store, a grid of records by cell, the wake/sleep decisions, the awake budget and a due-check heap. Kinds plug in through a `PresenceKind` interface; the creature kind lives beside `CreatureSystem` and supplies a pure placement formula, the idle check, spawn and despawn, and the raid due-check. Scene packs and wild packs create records instead of entities.

**Tech Stack:** TypeScript, bitecs, node:test, zod rules (`@mmo-engine/rules`), valgrind callgrind gate.

**Spec:** `docs/superpowers/specs/2026-12-23-presence-service-design.md`

## Global Constraints

- One thread, inside the tick; the service's per-tick work is allocation-free in the hot path (AGENTS.md §6) and never visits every dormant record.
- Same inputs, same results: the formula is a pure function of the record and the clock; every budget and wake order breaks ties by record id.
- Players and bots are never managed. Observers are player avatars, and bots unless `botsObserve` is false.
- Only idle objects sleep. For a creature: `mode === "idle"` and `Health.current >= Health.max`.
- Managed creatures: scene nodes, packs, wild packs. Admin/editor spawns, escort ambushes and dungeon-room packs stay awake.
- Packs never vanish: chunk unload drops no record; a chunk holding an awake managed object waits to unload.
- Developer tools go in the editor (play debugger), never the game client.
- Every number goes in `content/rules/presence.json` with a comment saying why.
- Roadmap rows before work starts; `npm test` at the root before pushing; `npm run valgrind:perf` for this tick change, with the new workload added to the baseline (`-- --update presence-step`) in the same PR.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. An observer appearing inside a dormant pack's range (login, teleport, respawn) — the pack wakes within one check (`everyTicks`), no later. Test in Task 2.
2. A creature that died and waits on its respawn when the players leave — stays awake (not idle), sleeps only after it is placed back home at full health. Test in Task 4.
3. Budget pressure next to a player — nothing within `neverEvictM` and nothing non-idle is evicted, even far over budget. Test in Task 3.
4. Two runs with the same observers and records — identical wake and sleep sequences. Test in Task 3.
5. A chunk reloading after its pack slept — the pack is not duplicated; the existing record is reused. Test in Task 6.

---

### Task 0: Roadmap rows

**Files:** Modify `docs/ROADMAP.md`

- [ ] **Step 1:** Add row `PR1` (presence service, creatures first) after the `PF` rows with status 🚧 and the spec path; add the update-log line "`PR1` started (🚧, `feat/presence-service`)". Also list `PR2` (network LOD rings and noise floor, ⬜) and `PR3` (worker simulation of dormant consequences, ⬜) so the three pieces are on the list.
- [ ] **Step 2:** Run `python3 scripts/docs-audit.py`. Expected: exit 0.
- [ ] **Step 3:** Commit `docs(roadmap): presence service rows (PR1-PR3)`.

### Task 1: Record store and kind registry

**Files:**
- Create: `packages/engine-core/src/presence/store.ts`, `packages/engine-core/src/presence/kind.ts`
- Test: `packages/engine-core/test/presence-store.test.ts`

**Interfaces:**
- Produces:
  - `type RecordId = number` (dense index; `-1` none).
  - `const PresenceState = { Dormant: 0, Awake: 1, Gone: 2 } as const`.
  - `class PresenceStore` on one SharedArrayBuffer, columns: `kind: Uint16Array`, `state: Uint8Array`, `homeX, homeZ: Float64Array`, `seed: Uint32Array`, `members: Uint8Array` (object count), `lastSeenTick: Float64Array`, `data0..data3: Float64Array` (kind-defined). Methods: `constructor(capacity: number)`, `add(key: string, kind: number, homeX: number, homeZ: number, seed: number, members: number): RecordId` (returns the existing id if `key` is known — idempotent), `find(key: string): RecordId`, `get count(): number`, `get buffer(): SharedArrayBuffer`. Full store throws `RangeError("presence store full (capacity N)")`.
  - `interface PresenceKind { readonly id: string; readonly costUnits: number; readonly systems: readonly string[]; wakeRadiusM(store: PresenceStore, r: RecordId): number; isIdle(sim: SimWorld, eid: number): boolean; wake(sim: SimWorld, store: PresenceStore, r: RecordId, tick: number, reason: "observer" | "due"): number[]; sleep(sim: SimWorld, store: PresenceStore, r: RecordId, eids: readonly number[]): void; due?(store: PresenceStore, r: RecordId, tick: number): "wake" | number | null; }` — `due` returns `"wake"`, the next tick to ask again, or `null` (never).

- [ ] **Step 1: Failing tests** in `presence-store.test.ts`:
  - `add is idempotent by key`: `add("a",0,1,2,7,3)` twice returns the same id; `count === 1`.
  - `columns hold what was added`: `homeX[id] === 1`, `homeZ[id] === 2`, `seed[id] === 7`, `members[id] === 3`, `state[id] === PresenceState.Dormant`.
  - `the store lives on one SharedArrayBuffer`: `store.buffer instanceof SharedArrayBuffer`; a second view on `store.buffer` reads the same `homeX`.
  - `a full store throws`: capacity 2, third `add` throws `RangeError` matching `/presence store full/`.
- [ ] **Step 2:** `cd packages/engine-core && npx tsc -b && node --test dist/test/presence-store.test.js` — Expected: FAIL (module not found).
- [ ] **Step 3:** Implement `store.ts` and `kind.ts` (types only). The key → id map is a plain `Map<string, number>` (boot and chunk-load time only, not the tick).
- [ ] **Step 4:** Same command — Expected: 4 pass.
- [ ] **Step 5:** Commit `feat(presence): record store and kind interface (PR1)`.

### Task 2: Rules and the wake/sleep decision

**Files:**
- Create: `packages/engine-core/src/presence/presence-system.ts`, `content/rules/presence.json`
- Modify: `packages/rules/src/schemas.ts` (add `PresenceRulesSchema`), `packages/rules/src/load.ts` (load `presence.json` like `interest.json`)
- Test: `packages/engine-core/test/presence-system.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `PresenceRules = { everyTicks: number; wakeMarginM: number; hysteresisM: number; stillnessSeconds: number; budgetUnits: number; neverEvictM: number; botsObserve: boolean; cellM: number; reportThresholdMs: number }`. Defaults in `presence.json`: `everyTicks 15` (twice a second: a player at a sprint covers under 4 m between checks), `wakeMarginM 24`, `hysteresisM 25` (as the residents), `stillnessSeconds 5`, `budgetUnits 2000`, `neverEvictM 48`, `botsObserve true`, `cellM 64` (the interest sector size), `reportThresholdMs 0.5`.
  - `class PresenceSystem implements SimSystem` (`name = "presence"`): `constructor(opts: { rules: PresenceRules; interest: InterestRadii; observers: () => readonly number[]; tickHz: number; capacity?: number })`; `registerKind(kind: PresenceKind): number`; `add(kindId: string, key: string, homeX: number, homeZ: number, seed: number, members: number, data?: readonly number[]): RecordId`; `defaultWakeRadiusM(farVisible: boolean): number` (= `interest.leaveM + wakeMarginM`, or `interest.farM + wakeMarginM`); `liveEids(r: RecordId): readonly number[]`; `recordOf(eid: number): RecordId`; `holdsChunk(cx: number, cz: number, chunkWorldSize: number): boolean`; `stats(): { records: number; awake: number; dormant: number; awakeUnits: number; byKind: Record<string, { awake: number; dormant: number }> }`; `step(sim, dt)`.
- Behaviour per check (every `everyTicks` ticks, else return at once):
  - Wake: for each observer, the grid cells within the largest wake radius; each dormant record in them with distance ≤ its `wakeRadiusM` wakes (`kind.wake(..., "observer")`), nearest first, ties by id.
  - Sleep: for each awake record, `lastSeenTick` updates when any observer is within `wakeRadiusM + hysteresisM`; it sleeps when `tick - lastSeenTick ≥ stillnessSeconds * tickHz` and every live member `isIdle`. Members that no longer exist (killed and removed by another system) are dropped from `liveEids`; a record with none left goes `Dormant`.

- [ ] **Step 1: Failing tests** with a fake kind (spawns one bare entity with `Transform` at home; idle unless the test flips a flag):
  - `a record wakes when an observer comes within its radius`: observer at distance `leaveM + wakeMarginM - 1` → after one check `stats().awake === 1`; at `+ 1` beyond → stays dormant.
  - `an observer appearing inside range wakes it within one check` (Review Focus 1): observer placed at home at tick 0; after `everyTicks` steps the record is awake.
  - `it sleeps only after the stillness delay`: observer leaves to `radius + hysteresisM + 1`; awake at `stillnessSeconds * tickHz - 1` ticks later, dormant after the next check past it; the entity no longer exists.
  - `hysteresis stops flicker`: observer oscillating between `radius - 1` and `radius + hysteresisM - 1` for 600 ticks → exactly one wake, zero sleeps.
  - `a busy object does not sleep`: flag non-idle, observer gone 20 s → still awake.
  - `far-visible radius`: `defaultWakeRadiusM(true) === farM + wakeMarginM`.
- [ ] **Step 2:** Run `node --test dist/test/presence-system.test.js` — Expected: FAIL.
- [ ] **Step 3:** Implement. Grid: `Map<number, number[]>` keyed by packed cell, filled at `add`; scans per check go through observer cells only.
- [ ] **Step 4:** Run — Expected: all pass. Run the rules package tests: `npm test -w @mmo-engine/rules` — Expected: pass.
- [ ] **Step 5:** Commit `feat(presence): wake and sleep by observers (PR1)`.

### Task 3: Budget, due checks, determinism

**Files:** Modify `presence-system.ts`; Test: `packages/engine-core/test/presence-budget.test.ts`

**Interfaces:**
- Produces: `PresenceSystem.scheduleDue(r: RecordId, tick: number): void` (min-heap by tick, then id); at each check, every record whose due tick has passed calls `kind.due`; `"wake"` wakes it with reason `"due"`, a number reschedules, `null` drops it.
- Budget: awake units = Σ `costUnits × live members`. Over `budgetUnits`: evict idle awake records beyond `neverEvictM` of every observer, furthest first, then longest unseen, then id, until within budget. Wakes over budget wait, nearest first; a `"due"` wake (a raid) is never refused by the budget.

- [ ] **Step 1: Failing tests:**
  - `over budget the furthest idle sleep first`: budget 3 units, 5 one-unit records awake at distances 10, 60, 70, 80, 90 m, `neverEvictM 48` → the 80 and 90 m records sleep.
  - `nothing near or busy is evicted` (Review Focus 3): budget 1, records at 10 and 20 m (inside `neverEvictM`) and one busy at 200 m → none evicted.
  - `wakes wait for budget, nearest first`: budget 2, three dormant in range at 30, 10, 20 m → the 10 and 20 m ones wake.
  - `a due wake ignores the budget`: budget 0, a record with `due` returning `"wake"` at tick 90 → awake after the check at or past tick 90.
  - `same inputs, same sequence` (Review Focus 4): a scripted run of 3,000 ticks (moving observers, 200 records) twice → identical arrays of `[tick, recordId, "wake"|"sleep"]` events.
- [ ] **Step 2:** Run `node --test dist/test/presence-budget.test.js` — Expected: FAIL.
- [ ] **Step 3:** Implement (heap in two typed arrays grown by doubling; event log only in tests via an optional `onEvent` callback in the options).
- [ ] **Step 4:** Run — Expected: pass; Task 2's tests still pass.
- [ ] **Step 5:** Commit `feat(presence): awake budget and due checks (PR1)`.

### Task 4: The creature kind

**Files:**
- Create: `packages/engine-core/src/presence/creature-kind.ts`
- Modify: `packages/engine-core/src/creatures.ts` (add `newGroup(): number`, `makeHungry(e: number): void` — sets the brain's `hungryAt` to the current tick, `isIdleCreature(e: number): boolean`)
- Test: `packages/engine-core/test/presence-creature.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3; `CreatureSystem.spawn(sim, kind, x, z, index, group, isScout)`, `isAwake(activity, t)`, the kind's rules (`behavior.wanderM`, `behavior.activity`, `behavior.raid`, `habitat`).
- Produces:
  - `creaturePlacement(p: { homeX: number; homeZ: number; seed: number; member: number; members: number; grazing: boolean; wanderM: number; activity: string; tick: number; tickHz: number; timeOfDay: number | null; legSeconds: number }): { x: number; z: number; asleep: boolean }` — pure. Asleep (`!isAwake`): home plus the member's seeded pack offset. Awake: leg `k = floor(tick / (legSeconds × tickHz))`; points `P_k` seeded by `(seed, k)` uniformly in the disc of radius `wanderM` around home; position = `P_k + (P_{k+1} − P_k) × frac` plus the member's offset. Member offsets as `spawnPack` scatters (grazing radius `clamp(3.5√n, 5, 22)`, scouts at index 0 and `floor(n/2)` for n ≥ 6, anchored 1.5–3 m), from `fnv1a32(seed, member)` instead of `this.rand()`. `legSeconds` default 180 in `presence.json` (`creatureLegSeconds`).
  - `createCreatureKind(deps: { creatures: CreatureSystem; rules: CreaturesRules["creatures"]; settlements: () => readonly RaidSettlement[]; timeOfDay: (tick: number) => number | null; standable: (x: number, z: number, aquatic: boolean) => boolean; tickHz: number; legSeconds: number }): PresenceKind` with `id "creature"`, `costUnits` 1 (4 for kinds with `farVisible`/megafauna tier 5), `systems: ["creatures", "crowd", "needs", "character-bridge"]`. Record data: `data0` = creature-kind index, `data1` = 1 grazing / 0 anchored, `data2` = next hungry tick (raiders), `data3` = 1 far-visible.
  - `wake`: one `newGroup()`, each member spawned at `creaturePlacement` (if `!standable`, the leg's start point; if that is not standable, home); reason `"due"` also calls `makeHungry` on each member so the brain enters raid mode on its first step. `sleep`: `sim.despawn(e)` per member (the brain map clears itself, `creatures.ts` step); raiders schedule their next due at `tick + hungerSeconds × tickHz`.
  - `due` (raiders only): a settlement with `size ≥ minStructures` within `rangeM` of home → `"wake"`; otherwise `tick + raidRescanSeconds × tickHz`.

- [ ] **Step 1: Failing tests:**
  - `placement is deterministic`: same input twice → equal; `seed + 1` → different.
  - `asleep outside activity hours`: `activity "diurnal"`, `timeOfDay 0.1` → `asleep === true`, within the member offset of home.
  - `found mid-walk, within the home range`: over 50 ticks spread across legs, every awake position is within `wanderM + 22` m of home, and not all equal to home.
  - `a woken pack stands where the formula says`: real `CreatureSystem`, record for a 3-member deer pack, observer arrives → 3 creatures exist at `creaturePlacement` positions (to 1e-6 m) with full health.
  - `a fight cannot be escaped`: hurt one member (`Health.current = max − 1`), observer leaves for 20 s → still awake.
  - `death then respawn` (Review Focus 2): kill one member, observer leaves; record stays awake until the respawn places it home at full health and it is idle, then sleeps after the delay.
  - `raid wakes a dormant raider`: raider record, a settlement in range, no observer anywhere; at its due tick the raider exists and `creatures.modeOf(e) === "raid"` after one creature step.
  - `woken creatures are not starving or asleep at noon`: diurnal kind woken at `timeOfDay 0.5` → living-sim action is not `"sleeping"` and hunger below the forage threshold (read through `LivingSimSystem`'s state accessor).
- [ ] **Step 2:** Run `node --test dist/test/presence-creature.test.js` — Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run — Expected: pass. Run the existing creature tests: `node --test dist/test/creatures*.test.js` — Expected: pass unchanged.
- [ ] **Step 5:** Commit `feat(presence): creatures as the first kind (PR1)`.

### Task 5: Wiring into the server

**Files:**
- Modify: `modules/core/module.json` (add system `presence` after `streamer`), `packages/engine-core/src/server.ts` (build `PresenceSystem`, register the creature kind, pass observers), `packages/engine-core/src/net/gateway.ts` (add `playerEids(): number[]` — each session's `playerEntity` as an eid via the helper in `entity-id.ts`), `packages/engine-core/src/scene-spawn.ts` (creature and species nodes call `presence.add(...)` with key `scene:<nodeId>` instead of `spawnPack`; the node's entry lists the record and resolves live eids through `presence.liveEids`), `packages/engine-core/src/services.ts` (expose `presence` as an optional service to modules)
- Test: `packages/engine-core/test/presence-server.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4.
- Observers: `() => [...gateway.playerEids(), ...(rules.botsObserve ? bots?.entities ?? [] : [])]`.
- `MMO_PRESENCE=0` turns the service off (scene packs spawn as today) — the A/B switch for measurement and a safety valve.

- [ ] **Step 1: Failing tests:**
  - `scene creature nodes become records`: boot the scene spawner with a test scene holding one creature node → no creature entity, `presence.stats().dormant === 1`; the node's spawn report names the record.
  - `MMO_PRESENCE=0 keeps today's spawn`: same scene → the pack exists at boot.
  - `the editor node list resolves to live creatures`: after an observer wakes the node's record, the node resolves to the woken eids.
  - `bots are observers unless botsObserve is false`.
- [ ] **Step 2:** Run `node --test dist/test/presence-server.test.js` — Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run — Expected: pass. Run `node --test dist/test/scene-spawn*.test.js dist/test/gateway*.test.js` — Expected: pass (update any test that asserted boot-time creatures to set `MMO_PRESENCE=0` or bring an observer, and say so in the commit).
- [ ] **Step 5:** Run the server once: `MMO_DEV_SERVER=1 node dist/src/server.js`, log in with the headless client at the spawn, and check the `presence` admin stats show creatures waking near the player. Expected: awake count > 0 near spawn, dormant elsewhere.
- [ ] **Step 6:** Commit `feat(presence): run it in the server; scene packs become records (PR1)`.

### Task 6: Wild packs are picked up, never dropped

**Files:**
- Modify: `packages/engine-core/src/procgen/wild-creatures.ts`, `packages/engine-core/src/streaming/chunk-streamer.ts` (`ChunkContentsHook` gains optional `holds?(cx: number, cz: number): boolean`; the expiry loop leaves a held chunk loaded and keeps its `outOfRangeSince`; the shutdown unload ignores holds)
- Test: `packages/engine-core/test/presence-wild.test.ts`, extend `packages/engine-core/test/chunk-streamer*.test.ts`

**Interfaces:**
- `WildCreatures` takes an optional `presence` (with `MMO_PRESENCE=0`, behaviour unchanged). With it: `load` adds one record per planned pack, key `wild:<cx>,<cz>:<i>` (plan order is stable: `planChunkPacks` is pure), members = the pack's count from a seeded draw on that key; `unload` does nothing; `holds(cx, cz)` = `presence.holdsChunk(cx, cz, chunkWorldSize)`.

- [ ] **Step 1: Failing tests:**
  - `chunk load creates records, not creatures`.
  - `reloading a chunk reuses its records` (Review Focus 5): load, unload, load → record count unchanged, no duplicate creatures after an observer wakes them.
  - `unload drops nothing`: a dormant pack's record survives its chunk's unload and wakes when an observer returns.
  - `a chunk with an awake pack waits to unload`: streamer test with a hook whose `holds` returns true → chunk stays loaded past `unloadDelayTicks`; flipping it false → unloads at the next plan.
  - `shutdown unloads held chunks anyway`.
- [ ] **Step 2:** Run the new and streamer tests — Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run — Expected: pass; existing `wild-creatures` tests pass (with `presence` absent).
- [ ] **Step 5:** Commit `feat(presence): wild packs are picked up, never dropped (PR1)`.

### Task 7: The threshold report in the editor

**Files:**
- Modify: the admin debug sources (`packages/engine-core/src/net/debug-source.ts`: query `presence` returns `stats()` plus, per kind, `estimatedMs` = Σ over `kind.systems` of that system's `avg` from `TickTimings` × the kind's share of the system's entities, and `flags`: system names over `reportThresholdMs` with no kind covering them)
- Modify: the editor play debugger, following the `residents` panel's pattern (closed until opened): a `presence` panel with awake / dormant / units / budget per kind and the flagged systems in red.
- Test: `packages/engine-core/test/presence-report.test.ts`

- [ ] **Step 1: Failing test:** fake timings (`creatures` 1.2 ms, `crowd` 0.3 ms, `living-x` 0.9 ms) and a creature kind declaring `creatures`, `crowd` → `flags` equals `["living-x"]`; `byKind.creature.estimatedMs` equals `(1.2 + 0.3) × share`.
- [ ] **Step 2:** Run — Expected: FAIL.
- [ ] **Step 3:** Implement the query, then the panel.
- [ ] **Step 4:** Run the test — Expected: pass. Open the editor's play mode against a running server and check the panel opens and fills. Capture a PNG for the PR (out of the repo).
- [ ] **Step 5:** Commit `feat(presence): threshold report in the play debugger (PR1)`.

### Task 8: Measure, gate, document

**Files:**
- Modify: `scripts/valgrind/workloads.mjs` (workload `presence-step`: 5,000 dormant records over a 2 km square, 20 observers walking, one check per op), `perf/callgrind-baseline.json` (via `--update presence-step`), `docs/PERFORMANCE.md`, `docs/WILDLIFE.md` (dormancy and the formula), `docs/ARCHITECTURE.md` (the service), `docs/ROADMAP.md` (PR1 ✅ with results, log line), `content/graph/ecs-graph.json` (regenerate: `node packages/graphify/dist/src/cli.js build`)

- [ ] **Step 1:** Real-server A/B (`/workspaces/perf-out/harness/probe.sh`, two rounds alternating `MMO_PRESENCE=0` and `1`, `MMO_WILD_CREATURES=1 MMO_WILDLIFE=1`, 20 idle players at spawn, 100 bots): record tick avg / p50 / p99, the `creatures`, `crowd`, `needs`, `character-bridge` system times, and transforms per delta. Expected: creature-system time falls in proportion to the dormant share; no wake visible inside 128 m (check with the headless client: no creature enters view closer than `leaveM`).
- [ ] **Step 2:** `npm run valgrind:perf -- --update presence-step` then `npm run valgrind:perf -- --check` on a quiet machine. Expected: `presence-step` recorded; others within threshold (note any move in the PR).
- [ ] **Step 3:** Root `npm test`. Expected: 0 failures.
- [ ] **Step 4:** Docs and roadmap as listed; regenerate the ECS graph; `node packages/graphify/dist/src/cli.js build --check` exits 0.
- [ ] **Step 5:** Commit `docs(presence): results, architecture and wildlife notes (PR1)`; push; open the PR with the A/B chart, the play-debugger PNG and a GIF of a pack appearing as a player walks up (out of the repo, described in the PR).
