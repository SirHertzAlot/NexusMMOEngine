# Engine core / game IP split

Where the line between **the engine** (what any team can build a game
with) and **our game** (our world, lore, content and design) runs today,
where it should run for alpha, and how to get from one to the other
without a stop-the-world refactor.

> **Status: design, for review.** Nothing in this document has been
> implemented. It is the analysis and the plan; each stage below becomes
> its own PR and its own roadmap row. Every claim about the code is cited
> by file and line against `main` at `d9fe367` (2026-11-21), and says
> whether it was verified by reading the code or by running it.

## 0. The short version

The engine is in better shape than the question implies. A content-pack
split already landed (see [§1](#1-what-already-landed)): `content/` is
documented as the sample game pack, 13+ `MMO_*` seams point the engine at
another pack, and the package graph is cleanly layered — 43 workspaces,
and **nothing depends on `engine-core` except `bench` and `playtest`**.
Procgen, physics, navigation, WFC, synthesis, settlement, dungeon,
placement and the perf work are all general-purpose and stay put.

Four things are missing, and they are what stops a second team shipping a
game without editing our source:

1. **No code seam, only a data seam.** A game can swap *content*. It
   cannot add *code* without reaching into engine internals: every module
   today imports engine internals by deep relative path into `dist/`
   (`modules/combat/server.js:17` →
   `../../packages/engine-core/dist/src/combat.js`), and `server.ts`
   hand-wires 19 modules back out by hardcoded name.
2. **No project manifest.** A "game" is currently 30-odd environment
   variables plus a repo layout. There is no single file that says "this
   is a game, here is its content, its modules, its rules".
3. **Design baked into the core.** The engine hard-requires seven named
   skill and technique ids, and one engine schema names our bestiary in a
   `strictObject`, so a game without goblins cannot author a valid
   wildlife table.
4. **Nothing is publishable.** No package has an `exports` map, and five
   are missing `private: true` so they would publish by accident. There
   is also no `LICENSE` file, which is **deliberately on hold** — see
   [§5](#5-the-licence-is-deferred-on-purpose).

The proposal is three tiers — **core / kits / game** — reached in nine
stages, the first four of which are additive and break nothing. Per the
decision on this PR, the engine keeps a playable starting point, but as a
**set of swappable starter kits** a developer forks and edits, not one
blessed template: the brief is the fastest *and* most flexible route to
someone else's game, including a game that replaces our kits entirely.

## 1. What already landed

`docs/engine-game-split/README.md` records an earlier pass (branch
`arlo/engine-game-split`, merged). Verified still true on `main`:

| Claim | Verified |
|---|---|
| `content/` is documented as the sample game pack with an `MMO_*` seam table | `content/README.md:6,25-36` — 13 seams tabled |
| A skill contract fails the boot by name instead of degrading | `packages/engine-core/src/rules/skill-contract.ts` — `ENGINE_REQUIRED_SKILLS`, called at `server.ts:367` |
| The engine boots content-free | Claimed in that README, **not re-verified here** (needs a full install and native build; see [§5](#5-what-is-not-verified)) |

So this document is a *second* pass, and a deeper one: the first moved
**data** out of engine code, this one moves **code** out of the engine's
hand-wiring and gives the result a publishable shape.

## 2. Part 1 — Inventory, classified

Three classes:

- **Core** — general-purpose, no game design in it. Ships in the engine.
- **SDK** — the surface a game is *meant* to touch: schemas, loaders,
  hooks, registries, manifests, tools.
- **Kit** — opinionated but swappable gameplay design: our combat model,
  our quest shape, our rank ladder. Engine-authored, game-replaceable.
- **IP** — our world: named places, lore, our bestiary, our HUD.

LOC counts are non-test source, counted 2026-11-21.

### 2.1 Core — general purpose, stays in the engine

| Package | LOC | Why it is core |
|---|---|---|
| `addons/physics` (Jolt) | 4,246 | Rigid bodies, characters, ragdolls. No game design |
| `addons/navigation` (Recast) | 1,899 | Navmesh bake + bulk SoA pathfinding |
| `addons/procgen`, `addons/terrain-kernel` | 1,413 | FastNoise2 chunks; tectonics + erosion |
| `addons/geometry` (manifold, Clipper2) | 659 | Mesh and polygon Booleans |
| `addons/scatter`, `addons/picg`, `addons/fanout`, `addons/codec` | 2,806 | Cooked scatter, PCG meshing, per-tick fan-out, delta codec |
| `addons/perf-probe`, `addons/template`, `addons/integrate` | 1,184 | Callgrind marks, toolchain probes, benchmark harness |
| `wfc` | 2,497 | WFC over any graph. Explicitly generic |
| `placement` | 1,669 | SDFs, raymarcher, Poisson-disc, surface placement |
| `scatter` | 1,728 | `.pcg.json` authoring + cooker |
| `synthesis` | 14,653 | Continuous model synthesis, inverse procedural modelling |
| `settlement` | 11,239 | Demographics → districts → parcels → WFC structures |
| `dungeon` | 7,016 | Dungeon Forge port (MIT). Themes are data (`themes.ts:9`) |
| `fortify` | 2,064 | Threat → counter loop over a baked settlement |
| `picg` | 1,242 | PCG graph host library |
| `logging` | 2,686 | Lockless SAB rings + log worker |
| `nethealth` | 347 | Counters, gauges, Prometheus exposition |
| `channel` | 1,031 | Edge↔core framed TCP |
| `protocol` | 6,602 | Wire envelope + message catalog |
| `schema` | — | `mmo_engine.fbs`, generated bindings gitignored |
| `mirror` | 3,085 | Shared browser/Node protocol driver |
| `graphify` | 3,666 | ECS graph harvester |
| `build`, `playtest`, `bench` | 1,706 | Build profiles, headless playtests, tick benchmarks |
| `render-fx` | 700 | VFX schema + GLSL primitives, framework-free |
| `animal-rig` | 1,977 | Procedural skeletons and gaits from a mesh |
| `world-server` | 11,365 | Region registry, leases, migration, SurrealDB system of record |

**Core inside `engine-core`** (69,965 LOC total in `src/`), all
general-purpose: `net/` (9,743), `terrain/` (5,822), `world/` (4,125),
`pools/` (3,323), `procgen/` (3,054), `persist/` (2,979), `navigation/`
(1,452), `streaming/` (452), `auth/` (811), `characters/` (611), plus the
tick loop, ECS world, SAB store and lockless ring.

### 2.2 SDK — the surface a game is meant to touch

| Surface | Where | State |
|---|---|---|
| Module manifests | `packages/modules/src/index.ts` | **Good.** Validates `editor`/`server`/`native`/`sidecar`/`edge`/`tools`/`db` contributions, resolves tick order from `after`/`before`, refuses unknown keys |
| Rule hooks | `packages/rules/src/hooks.ts:150-163` | **Good shape, unreachable.** 8 hooks, each handed the default so a game can wrap it — but see [§2.5](#25-where-a-dev-must-edit-engine-internals-today) |
| Rules as data | `packages/rules` (3,503) | **Good.** Zod schemas + a loader with field-precise errors for 18 files in `content/rules/` |
| Scene documents | `packages/scene` (2,371) | **Good.** Versioned schema, node/component registry, pure edit ops with undo |
| Species as data | `packages/species` (1,344) | **Good.** Schema only; "no species ids appear in this file" is an asserted invariant (`needs.ts`) |
| Composition / ranks | `packages/compose` (1,453) | **Mixed** — see kit, below |
| Art pipeline | `packages/art` (16,316) | **Core + SDK.** Manifest schema, pack scanning, placeholder fallback |
| Content-pack seams | `content/README.md`, 30 `MMO_*` paths | **Works, wrong shape** — see [§3.2](#32-the-game-project-manifest) |
| Editor panels | `packages/modules` `editor.entry` + `apps/editor/src/modules-client.ts` | **Partly wired** — see [§2.5](#25-where-a-dev-must-edit-engine-internals-today) |

### 2.3 Kit — our design, engine-authored, should be game-replaceable

These are not our *world*, they are our *rules of play*. They belong to
whoever makes the call in the decision attached to this PR; the plan
below assumes they become `@mmo-engine/kit-*`.

| Cluster | LOC | The design decision inside it |
|---|---|---|
| Combat cluster (`combat`, `abilities`, `magic`, `duel`, `body`, `death`, `status`, `telegraph`, `stats/`) | 3,669 | Body-part damage with harmed/maimed/dismembered states, mastery-by-use, disciplines, telegraphs, consensual duels. `docs/MASTERY-AND-COMBAT.md` |
| Quest content pipeline | 1,477 | A fixed six-stage shape: hook → travel → obstacle → twist → confrontation → reward (`quests/content.ts:5-6`) |
| Dungeon instance rules | 1,998 | Party size, time limit, re-entry, crash behaviour as "proposed defaults" (`dungeons/content.ts:4`) |
| Economy + items + gathering + interact + crafting | 5,590 | Auction house with escrow-free listings, vendor archetypes, loot tables, rank-coloured drops |
| Rank ladder + component catalog | 1,453 (`compose`) | The rank names, loot shares and budgets |
| Crafting balance | 692 (`crafting`) | Recipes balanced backwards from top gear |
| Residents | 624 | Town schedules, shop attachment, 3-game-day replacement |

### 2.4 IP — our world. Moves to the game project

| Item | Where | Evidence |
|---|---|---|
| **Civic / Redwater Crossing** | `engine-core/src/civic/` (4,432) + `world/civic-sync.ts` (921) + `logging/civic-metrics.ts` = **5,566 LOC** | `packages/rules/src/civic.ts:184` `name: "Redwater Gorge Bridge"`, `:201` `"Ruined Crossing"`. Reaches `net/gateway.ts`, `net/health.ts`, `items/item-service.ts`, `pools/*`, `server.ts:1328-1357` |
| **Our bestiary, in an engine schema** | `engine-core/src/procgen/wildlife-table.ts:110` | `yardsticks: z.strictObject({ goblin, orc, troll, golem })` — a `strictObject`, so a game with no goblins **cannot author a valid wildlife table** |
| **Hardcoded ambushers** | `engine-core/src/server.ts:1352` | `["bandit","raider","goblin","wolf"].find(k => creaturesOf().has(k))` — soft (falls through if absent), but a game's names never appear |
| **Named world content** | `content/settlements` (4.5 MB), `content/quests`, `content/dungeons`, `content/strings`, `content/wildlife`, `content/species` | Baked towns, authored quests, NPCs, dialog, name pools |
| **The player's HUD** | `apps/client/src/ui` (6,269) | `civic-panel.tsx`, `duel-panel.tsx`, `disciplines.tsx`, `body-doll.tsx`, `vendor-panel.tsx`, `quests.tsx` — one game's interface |
| **Licensed art bindings** | `apps/client/src/render/synty-props.ts` (305) | Named art-pack loader; the art itself is correctly out of the repo |
| **Dungeon theme names** | `packages/dungeon/src/themes.ts` | Five built-in themes are Dungeon Forge's (MIT, attributed in `packages/dungeon/THIRD_PARTY_NOTICES.md`) — engine sample content, not our IP, and already replaceable via `loadThemes` |

### 2.5 Where a dev must edit engine internals today

Each of these is a specific file and line, and each is a blocker for
"build a game without heavy engine customization".

1. **Hooks are unreachable.** `loadGameRules(dir, overrides)` takes
   `HookOverrides` (`rules/boot.ts:23`), but the only call in the server
   is `server.ts:354`: `loadGameRules(process.env.MMO_RULES || undefined)`
   — **no second argument**. To replace `computeDamage`, a game must edit
   `packages/engine-core/src/server.ts`.
2. **Modules import engine internals from `dist/`.**
   `modules/combat/server.js:17-27` imports nine systems and four
   components by `../../packages/engine-core/dist/src/*.js`. A game's
   module would do the same: no package boundary, no version contract,
   and it breaks if the build layout changes.
3. **`server.ts` hand-wires modules by name.** 18 `assembled.byName[...]`
   reads over 15 names and 4 `assembled.extensions[...]` reads
   (`server.ts:1416-1449`), each cast to a concrete engine class. A game
   module that wants to take part in those seams must be added here.
4. **Per-module config is hand-built.** `server.ts:1394` constructs
   `config` for 11 named modules. A new module needing boot config needs
   a line here.
5. **Paths are resolved relative to the engine's own `dist/`.** 40
   references across 19 files, e.g. `rules/boot.ts:12`
   `"../../../../../content/rules"`, plus `REPO_ROOT` at `server.ts:183`
   used 9 times (`modules/`, `content/modules.json`,
   `content/vendors.json`, `content/structures.json`,
   `content/settlements`, …). The engine assumes it sits inside the
   monorepo next to one `content/` folder.
6. **The engine requires our skill names.**
   `rules/skill-contract.ts:21` — `athletics`, `blocking`, `evading`,
   `medicine`, `parrying`, `swimming`, and the `disarm` technique. A
   pack that declares any skills must declare all seven. A sci-fi
   shooter must ship a skill called `parrying`.
7. **Editor panels only load from the engine repo.**
   `apps/editor/src/ui/modules-panel.tsx:32` builds the panel registry
   from a Vite glob,
   `import.meta.glob("../../../../modules/*/editor/index.{ts,tsx}")`. A
   module must physically live at `<engine>/modules/<name>/` and be
   compiled into the engine's editor bundle. A game project in its own
   folder cannot contribute an editor panel. The workspace tab list
   itself is also a hardcoded array (`App.tsx:88`) — a game can add a
   view inside an existing workspace, not a new workspace.
8. **Nothing is packaged for consumption.** No package sets `exports`,
   so there is no import surface to promise. Five are missing
   `private: true` and so are publishable by accident:
   `packages/mirror` (which declares `UNLICENSED`), `addons/geometry`,
   `addons/navigation`, `addons/perf-probe`, `addons/physics`. That last
   one is a safety fix independent of the licence question, and it is
   `ES1a` below.

### 2.6 Boundary problems worth fixing in the same pass

- **Dev tools in the player client.** `CLAUDE.md` says developer tools
  belong in the editor. `apps/client/src/ui/` holds `dev-panels.tsx`,
  `perf-hud.tsx`, `debug.ts`, `admin-console.tsx` and `dev-layout.ts`.
  The split is the moment to move them behind the editor's play mode.
- **`engine-core` → `world-server` import.** Nine imports, all
  `import type` (`net/gateway.ts:221`, `world/*`), so there is no
  runtime coupling — but the shared record types belong in their own
  contract package rather than making the simulator depend on the
  coordinator.
- **`rogue-packages/`, `paperclip_snippets/`, `sources/`, `tmp_perf/`,
  14 `isolate-*.log` files and `lighthouse-report.json`** sit in the repo
  root. Noise for anyone cloning the engine; worth a tidy.
- **`packages/addons/codec` is not a workspace** and no `package.json`
  depends on `@mmo-engine/addon-codec`. It builds nothing and ships
  nowhere — either wire it in or retire it before alpha.
- **No root third-party notices.** Vendored third-party code sits in
  seven `third_party/` folders plus `packages/dungeon` and `apps/client`,
  each with its own `THIRD_PARTY_NOTICES.md`. There is no aggregated root
  notices file. It is needed whenever the licence lands, and is parked
  with it.

## 3. Part 2 — The proposed alpha skeleton

### 3.1 Three tiers

```
┌─ @mmo-engine/core ──────────────────────────────────────────┐
│  tick, ECS, SAB, net, persistence, streaming, terrain,      │
│  procgen, navigation, physics, pools, world/region          │
│  → no game design, no named content, no content/ path       │
└──────────────────────────┬──────────────────────────────────┘
                           │ depends on
┌─ @mmo-engine/sdk ───────────────────────────────────────────┐
│  THE ONLY IMPORT A GAME NEEDS                               │
│  defineGame() · defineModule() · defineSystem()             │
│  rule hooks · component registry · schemas · loaders        │
│  semver-stable, documented, the thing we promise            │
└──────────────────────────┬──────────────────────────────────┘
          ┌────────────────┴───────────────┐
┌─ @mmo-engine/kit-* ─────────┐   ┌─ games/<name>/ ───────────┐
│  kit-combat   kit-progress  │   │  game.json                │
│  kit-economy  kit-quests    │   │  content/   modules/      │
│  kit-dungeons kit-social    │   │  client/    editor/       │
│  forkable starter packs     │   │  → imports @mmo-engine/sdk│
└─────────────────────────────┘   └───────────────────────────┘
```

Our game becomes `games/nexus/` — the first consumer of its own engine,
which is the only way the seams stay honest.

### 3.2 The game project manifest

One file replaces 30 environment variables. `game.json`, validated by a
Zod schema in the SDK, every path relative to the file. **Shipped in
`ES2`/`ES4`; this is the schema as built, which differs from the sketch
this section first carried:**

```jsonc
{
  "name": "nexus",
  "content": "content",                  // the root; every content seam hangs off it
  "assets": "assets",
  "paths": {                             // one seam at a time, when a game's layout differs
    "rulesDir": "rules",                 // was MMO_RULES
    "combatFile": "combat/moves.json",   // was MMO_COMBAT
    "biomesFile": "world/biomes.json"    // engine-bundled by default; point it at your own
  },
  "hooks": "rules/hooks.mjs",            // the gap that was at server.ts:354
  "modules": {                           // per-module settings, by module name
    "residents": { "maxEntities": 1200 }
  }
}
```

Two differences from the sketch, both deliberate. `content` is a *root*
with a `paths` map beside it rather than one object of 15 paths: the
common case is a game whose layout matches ours, which then writes one
line instead of fifteen, and the full list of 34 seams lives in
`packages/sdk/src/seams.ts` where it can carry each seam's `MMO_*`
aliases and its default. And `modules` holds per-module *settings*, not
the module dirs and the enabled set: the set already has a seam
(`paths.modulesSetFile`, i.e. `content/modules.json`) and so does the
module folder (`paths.modulesDir`). What is still missing for `ES5` is
*several* module folders, so a kit can ship its own — that wants a
`modulesDirs` array when the first kit needs it, not a reshuffle of
`modules`.

`MMO_*` variables stay as per-run overrides — they are genuinely useful
for tests and benchmarks — but they stop being the *definition* of a
game. One `GameProject` object, resolved once at boot, replaces
`REPO_ROOT` and every `../../../../content` path.

### 3.3 The code seam: `defineModule`

What a game module looks like when it imports a package instead of
reaching into `dist/`:

```ts
import { defineModule, type SystemContext } from "@mmo-engine/sdk";
import { CombatSystem } from "@mmo-engine/kit-combat";

export default defineModule({
  name: "raiding",
  version: "0.1.0",
  dependsOn: ["combat", "items"],
  systems: [{ name: "raiding", after: "combat" }],
  create(ctx: SystemContext) {
    // ctx.components, ctx.sim, ctx.stores, ctx.config, ctx.hooks
    return { raiding: new RaidingSystem(ctx) };
  },
});
```

Four changes make that possible:

1. **`@mmo-engine/sdk` with a real `exports` map**, so a module imports
   `@mmo-engine/sdk` and `@mmo-engine/kit-combat`, never
   `../../packages/engine-core/dist/src/...`.
2. **A typed service registry replaces `assembled.byName[...]`.**
   *Done (ES4, 2026-11-22.)* `packages/engine-core/src/services.ts` holds
   one row per service the engine's entry point reads — the module behind
   it, system or gateway extension, and whether the server runs without
   it — and `server.ts` resolves by a typed key instead of casting. Boot
   fails loud when a required service is missing, naming the module to
   enable, the same fail-closed style as the skill contract. The
   mechanism is in `@mmo-engine/sdk`, so a game with its own entry point
   writes its own table.
3. **Config comes from `game.json`**, resolved per module by name.
   *Done (ES4), with one correction to this plan:* the 11 objects at
   `server.ts:1394` do **not** move. They are host wiring — callbacks
   into the host and live engine objects (`craftAndGrantItem`,
   `groundHeightAt`, the spawn pool, the chunk source) — which no JSON
   file can hold, and a manifest that could replace them would be a way
   to break a boot rather than a way to configure one. What moved is the
   data keys: `game.json`'s `modules` block layers *under* what the host
   passes each module, so a `MMO_*` variable still wins for one run, a
   key the host leaves unset comes from the file, and a key neither sets
   is the module's own default. A module the host wires nothing for still
   reads its settings, which is the part that matters for a game's own
   modules.

4. **The gateway reads its systems by port, not by class.**
   *Done (ES4c, 2026-11-22.)* `net/gateway.ts` found six systems with
   `instanceof` — `CombatSystem`, `DeathSystem`, `AbilitySystem`,
   `StatusSystem`, `TelegraphSystem`, `DuelSystem` — which meant a value
   import of each: the one import a system cannot have if it is to live
   in a kit, because a class you look for by identity has to be in your
   own build. `net/ports.ts` now declares what the gateway asks of each
   (`combat`, `life`, `abilities`, `telegraphs`, `statuses`, `duels`,
   with the methods it calls), a system offers a port by name through
   `@mmo-engine/sdk`'s `PORTS` symbol, and `openPorts` resolves them at
   boot. A game's own combat system is found the same way ours is. The
   eight economy and world systems the gateway still scans for are
   `ES4d`, the same change over a second set.

5. **Nothing the gateway asks for names a system.**
   *Done (ES4d, ES5a, ES5b, ES5c, ES5d, 2026-11-22 to 2026-11-26.)* A port
   that still had to *name* the shape it returns was a port that still
   imported the system the shape lived in. So the shared nouns (`Weapon`,
   `LifeEvent`), what a combat system announces (hits, abilities,
   telegraphs, statuses, duels) and what the economy and world systems
   announce and hand out (trades, balances, listings, vendor stock, gathers,
   chests, ruins, residents) all moved to `vocabulary.ts`, which depends on
   the rules package and nothing of the engine's — 29 types. The components
   those systems write (`Body`, `Injury`, `Mana`, and `Wound`,
   `BLEEDING_BIT`, `NO_JUMP`, `PART_STATES` with them) moved to
   `components.ts`, because the engine's own tick reads them to decide
   whether a bad leg slows you down. `net/ports.ts` now imports four
   things: the vocabulary, the engine's `SimWorld`, the protocol's wire
   views and the sdk.

6. **A dungeon run takes its fighting from its game.**
   *Done (ES5e, 2026-11-26.)* The last hold. `dungeons/instance.ts` is a
   host in its own right and it *constructed* `CombatSystem`,
   `DeathSystem` and `StaminaSystem`, which no port can fix: asking for a
   system by port and deciding how it is built are different things. It
   declares a slot now (`dungeons/combat-slot.ts`) — the run states what it
   can tell a game about itself and what it needs back — and
   `dungeons/default-combat.ts` holds the engine's own wiring of it,
   passed in by `modules/dungeons/server.js`. That file is what moves into
   `@mmo-engine/kit-combat`; the dungeon code stays where it is.

7. **The first kit exists.**
   *Done (ES5h, 2026-11-26.)* `@mmo-engine/kit-combat`: nine systems and
   the dungeon factory, 3,383 lines of source and the 6,777 lines of test
   that construct them, out of `engine-core/src` and into a package that
   nothing in the engine imports. The engine's index stopped exporting the
   nine and started exporting what a kit is written against instead — the
   ports table, the service registry, `loadGameRules`, and eleven
   components it had kept to itself, which a kit written outside this
   repository could not have reached.

   Every one of the 28 test files that moved constructs a kit system, and
   that is why all of them had to: `engine-core` cannot depend on a kit, so
   a test that builds one of its systems cannot stay there. Three
   couplings went first, because without them the kit would have been one
   block rather than nine parts — `death.ts` typed its duel against
   `Pick<DuelSystem, …>`, `combat.ts` against `BodySystem` and
   `StaminaSystem`, and `blowRng` sat in `body.ts` though combat draws on
   it for defence. Written out as `DeathDuels`, `CombatBody` and
   `CombatStamina`, and moved to `blow-rng.ts`. Delete any one of the nine
   now and the other eight still build, which is what lets a game keep
   part of the kit.

8. **Nothing names an economy system either.**
   *Done (ES5i, 2026-11-26.)* The same pass for the eight economy and
   world systems. The registry asked for `WalletSystem`,
   `VendorSystem` and `ResidentSystem` by class; loot drops and the world
   sync each named `WalletSystem` for one and two methods;
   `scene-spawn.ts` imported the gathering module only to name
   `ResourceNodeSpec`; and the gateway imported `residents/lessons.ts` to
   work out what a lesson gives and costs. All four are written out or
   shared now, and teaching became a seam: the gateway keeps whose session
   asked, one lesson a game day, the wallet and the message, and asks a
   `LessonTerms` what the lesson *is*.

9. **And a dungeon run takes its props from its game.**
   *Done (ES5j, 2026-11-27.)* Item 6 again, for the three systems that
   dress a run rather than fight in it. `dungeons/instance.ts` built its
   own `ChestSystem`, `BreakSystem` and `GatheringSystem` for the same
   reason it had built the fighting, and the fix is the same shape: a slot
   in `dungeons/world-slot.ts`, with `dungeons/default-world.ts` holding
   the engine's own wiring off the boot path, passed in by
   `modules/dungeons/server.js` beside the fighting. The one thing the run
   keeps deciding is its own dressing: a world that says it does not
   gather makes the run spawn no vein entities, because an ore seam
   nothing can mine is worse than no seam.

10. **And the entry point stops building the economy.**
    *Done (ES5k, 2026-11-27.)* `server.ts` had handed the gateway a
    `GatheringSystem` and a store it built itself, through
    `provided.core`, and called nine of its methods from nine places.
    `modules/gathering/` builds both now and the host states its own
    demand — a `GatheringService` of those nine, which is not the
    gateway's `GatheringPort`, and a `GatheringRecords` of three for
    what rides a character's world record and the range snapshot, both
    directions `unknown` because only the writer knows which rows are
    valid. First use of the `after`/`before` edges for real: a module
    slots its system back into an order it does not own.

11. **And nothing in the engine builds an economy system at all.**
    *Done (ES5l, 2026-11-27.)* The last two were the `ChestSystem` and
    the `BreakSystem`, and `modules/props/` builds them. The split is
    along what each side owns rather than what is convenient: the host
    keeps `places.db`, because a break and an opened chest ride the range
    snapshot and recall seeds them back, which is its business with the
    world server and not a game's; it keeps the respawn pool everything
    respawning shares, the loot a table rolls, the pouch a repair spends,
    who struck last, and `onBreak`, because a broken part is what topples
    a building and `CollapseSystem` is `core`'s own. What it asks for is
    a `ChestService` of one call and a `BreakService` of four. With that
    `core` is down to `reloader`, `streamer` and `collapse`: what no
    module owns.

    The ordering lesson from `ES5k` paid for itself here. Both new
    modules have to tick in the middle of a list they no longer belong
    to, and the obvious edge — gathering `before: chests` — couples the
    two modules' enablement, because an edge naming a system no enabled
    module declares stops the boot. So both anchor on `collapse`
    instead, which is always there, and the full resolved order comes
    out byte-identical to before either module existed.

12. **And it imports nothing of theirs either.**
    *Done (ES5m, 2026-11-27.)* The last import was the lessons file.
    `server.ts` read `lessons.json`, ran it through `lessonTerms` and
    handed the gateway the result — the half of the seam `ES5i` opened
    and did not close. `modules/residents/` reads it and publishes the
    terms on `ctx.stores.lessonTerms`, which is where it belongs: the
    curve that prices a lesson is this game's answer, and the gateway
    only ever asks a `LessonTerms`.

    The one judgement was where in the module to publish. It returns
    early in four places — residents off, no boot scene, no manifests,
    no town matched — and the terms go above all four, because a town
    that did not spawn does not change what a lesson costs: a trainer
    can teach in a world with no baked towns. Absent module and absent
    file are the same feature, nothing to teach, which is the answer
    the gateway has always given when the file is not there.

13. **And then the files move, and it is dull.**
    *Done (ES5n, 2026-11-27.)* `@mmo-engine/kit-economy`: eleven modules
    and the run's own wiring, about 3,150 lines, out of
    `engine-core/src`, with the 31 test files that construct them. It was
    a rewrite of import paths and nothing else, and that is the result
    the twelve items above were bought for — by the time the code moved,
    nothing in the engine named one of these classes, built one, or
    imported one, so there was nothing left to design.

    What did not move is the part worth reading. `places.db`, because a
    break and an opened chest ride the range snapshot and recall seeds
    them back. The respawn pool everything respawning shares. The loot a
    table rolls. `CollapseSystem`, because a broken part is what topples
    a building and toppling is the world's business. Each of those a kit
    system takes as an argument.

    It also found one thing that had been in the wrong place since it was
    written. `InteractActionSchema`, the wire shape the gateway validates
    request `0x27` against, was declared in `interact/chests.ts` — but an
    interact request reaches a chest, a quest giver or a dungeon
    entrance, and only the first is the economy's. Had it moved with the
    chests, a game that replaced the chest system would have replaced the
    engine's request validation along with it. It stayed behind, in a new
    `net/requests.ts` whose doc block says why that file exists. Worth
    expecting one of these per kit: a file move is also the first time
    anyone asks what each line in a file is actually for.

   What is left of this stage is the other four kits. The boundary test
   is no longer a list of files, because the list is empty; it holds the
   line itself, and `ES5o` onward can reuse it as it stands.

14. **And the run-up gets shorter each time.**
    *Done (ES5s, 2026-12-03.)* The dungeons, fourth time through the
    same recipe, and by now it is a recipe: the host stops naming the
    thing, and only then do the files move. Four holds came off and one
    of them is the kind this stage exists to find. `server.ts` imported
    the dungeon content loader and read a game's `entrances.json`
    through an `(e: any)` to put a character who logged out underground
    back at a door — so a game whose doors are not that file in that
    shape could not place anybody, and the engine's entry point was
    parsing game content to find out where to stand them. The manager
    answers `respawnAnchors()` now, and answers with less than the file
    holds: a name and two coordinates, not the radius, the rank or the
    themes, because standing a character at a door has no business
    knowing which layouts that door draws from. The other three were
    the familiar kinds — a service row typed by importing a class
    (`InstanceManager`), a store reached by its class to be drained
    (`flushInstanceResults` called from the entry point on a cast
    `ctx.stores` row, so reporting a dungeon imported a dungeon), and
    two row types declared inside the dungeon code that the world
    client and the gateway only forward, now vocabulary. Each one is a
    coupling the first three kits also had, in a different costume.

15. **And a kit can be a host.**
    *Done (ES5t, 2026-12-03.)* The nine dungeon files are
    `@mmo-engine/kit-dungeons`, and this is the first kit whose subject is
    not a system. A run is a server: its own `SimWorld`, its own `Gateway`
    on its own port, its own tick order, the layout's walls as its
    collider. So it needs four things from the engine that a ticking kit
    never asks for — `buildSpawn` to put a spawn down, `TransportKind` to
    choose what its gateway opens, and `PcgAssetLibrary` with
    `mountPcgService` so a client can draw a generated layout. Those are
    on the public entry now, and the next kit that hosts a world of its
    own — a raid, an arena, a match — needs the same four rather than its
    own copy.

    Two files stayed, and `engine-core/src/dungeons/` survives holding
    only them. `combat-slot.ts` and `world-slot.ts` are what a run fills
    from its game; `kit-combat` and `kit-economy` are what implement them;
    no kit may import another. So the declaration belongs to the one
    package all three depend on, and that is pinned from both sides —
    the engine asserts the directory holds exactly those two files, the
    kit asserts it declares neither — so a tidy-up that "finishes the
    move" fails with the reason instead of quietly coupling two kits.

    One more trap of the kind `ES5p` paid for: the editor loaded the
    dungeon schemas from `engine-core/dist/src/dungeons/content.js` by
    **string**, which tsc cannot see. Found by grep rather than by a red
    build, repointed at the kit, and given a named helper so the next one
    is a parameter rather than a path.

16. **And the gateway stops building the social books.**
    *Done (ES5u, 2026-12-03.)* The one every earlier step put off, and a
    harder knot than naming: the gateway did not merely *name*
    `GuildBook`, `PartyBook` and `FriendBook`, it **constructed** all
    three. A thing you build is a thing whose shape you have already
    decided, so no amount of asking politely afterwards makes it
    replaceable. Thirty-six members across the three, reached through
    three private fields, are three interfaces in `net/social.ts` now,
    written out as a contract rather than inferred from the classes.

    A **factory**, not three ready-made books, and that is the part
    worth reading. Only the host knows which store each should be built
    over: in fleet mode `SocialWorldSync`'s tracked stores stand in
    front of the module's SQLite ones, and that is settled after every
    module has run. So `modules/social/` publishes the knowing-how and
    `server.ts` supplies the what — the division `ES5k`'s facades make,
    one layer up.

    One behaviour change, stated rather than hidden. A gateway with no
    social module used to get books over in-memory stores: guilds
    worked, and quietly persisted nothing. Every op is refused with a
    reason now, which is the rule the ports and the dungeon slots
    already follow. `FriendResult` gained an `"off"` case to carry it,
    because that union is what the reply switches on and a pretend
    `"full"` would have been a lie to the player.

15. **And the social code follows it out.**
    *Done (ES5v, 2026-12-04.)* `@mmo-engine/kit-social`, the sixth and
    last kit. `ES5u` left this a rewrite of import paths, and it mostly
    was — except that three of the six files **split** rather than
    moved, and the split is the finding of this stage.

    The engine keeps `world/social-sync.ts`: a region's guilds are a hot
    cache of the world server's copy, and keeping the two in step is
    infrastructure rather than a game's rules. That file names a guild
    *record* and a guild *store*. So `guild.ts`, `party.ts` and
    `friends.ts` stayed where they are and became vocabulary — the wire
    schema, the result shape, the record, the storage interface — while
    the rules, the limits and the three classes went to the kit. It is
    the `ES5s` shape again, where `src/dungeons/` survived holding only
    the two slots two kits implement: **a declaration with an
    implementor on each side of a line stays on the line.** Expect it
    wherever the engine keeps a job over the same nouns a kit owns, and
    pin it from both sides, so that a later "finish the move" tidy-up
    fails loudly instead of quietly coupling the engine to a kit.

    `SocialStore` is the single store that stayed implemented in the
    engine, for a reason worth repeating because it is not symmetry: a
    friends list and a *block* list share the file, and blocking is the
    gateway's own rather than a game's. The store stays where the block
    list is, and the kit's `FriendBook` writes through to the engine's
    rather than bringing one of its own.

    One limit this stage could not resolve, named rather than papered
    over. `GUILD_RANKS` and `GUILD_MOTD_MAX` stay in the engine because
    `GuildOpSchema` is built from them, so those four rank names are the
    *protocol's* limits and a kit that wants a fifth rank is a protocol
    change, not a swap. Widening the wire shape so that a book declares
    its own ranks is `ES8`'s work; pretending it was done here would
    have been worse than writing it down. It is the clearest case so far
    of a kit boundary that stops at the protocol.

    Two things fell out of the move that were worth having on their own.
    `server.ts` had been casting the stores a module publishes to the
    *SQLite classes* — `import("./guild-store.js").SqliteGuildStore` —
    and casts to the interfaces now; a host has no business knowing
    which implementation a module published. And the engine's public
    entry gained the social vocabulary, `NOT_ONLINE` and
    `SocialWorldSync`, while losing the three SQLite stores: the fifth
    kit in a row to widen the entry on its way out, which is the cost
    the `ES5a` vocabulary work was meant to bound and mostly does.

    The last lesson is about tests, and it generalises past this kit.
    Ten test files moved and two split, because a test that builds a
    `GuildBook` cannot live in a package the kit depends on. That left
    the engine's own suite with nothing covering a file the engine
    keeps, and **"the kit's tests cover it" is the answer that quietly
    makes a kit mandatory.** So `engine-core/test/world/social-sync.test.ts`
    drives the sync through the store interfaces alone — no book, no
    SQLite, no kit, one fake world, five cases — and if the engine ever
    comes to need more than a record and a store to keep social state in
    step, that file stops compiling. Every kit from here should leave
    one of these behind.

16. **And the host stops naming the civic slice.**
    *Done (ES6a, 2026-12-04.)* The run-up before the last big move, and
    the one that produced a catalogue rather than a lesson: four holds,
    each a different *kind* of hold, which is the useful thing to carry
    into `ES7`.

    - **A console branch.** `net/gateway.ts` imported
      `runCivicAdminCommand`, cast whatever had registered under
      `"civic"` to `CivicService` so it could pass it, and had `civic`
      written into its own `help` text. One game's recovery commands
      were part of the engine's GM console. An extension declares its
      own word now (`AdminExtension`), `help` is built from the engine's
      list plus theirs, and the lookup skips the fixed list — a game
      that could shadow `pause` or `help` is a game that can lock an
      operator out.
    - **A class used as a type.** `services.ts` imported `CivicService`
      — 1,900 lines of bridge wear, escrow contracts and vein rotation —
      to type a field the host calls twice. This is the cheapest hold to
      miss, because nothing is constructed and nothing is read: the
      import alone makes the engine unbuildable without the game.
    - **A snapshot codec.** `server.ts` called `exportCivicSnapshot`,
      and at recall opened an `SqliteCivicStore` of its own to import
      ten tables of a game's schema into — *before any module had run*,
      which is why it could not simply ask. It keeps the blob now, the
      way `resource_nodes` is kept, and the module seeds itself. The
      pre-assembly case is the one to look for in `ES7`: anything the
      host must do before modules exist cannot be asked for, only
      deferred.
    - **A constructor.** `new CivicWorldBridge(...)`, with a reach
      through `civic.store` for the site list. The `ES5u` answer: a
      factory the module publishes, the host supplying only the
      `SimWorld` and the ground height it actually has, so `syncAll()`
      takes no argument at all.

    A fifth was not in the host but in the net layer: `/metrics/civic`
    was written into `net/health.ts`, so the engine's HTTP surface
    carried one game's word. The path comes from whoever publishes the
    gauges.

    Left for `ES6b` on purpose: `logging/civic-metrics.ts`, the civic
    schema in `@mmo-engine/rules`, and `world/civic-sync.ts`. The line
    this step draws is the host's, not the package's, and saying which
    is which keeps the gate honest.

17. **And the game's names go out to the game's pack.**
    *Done (ES6b, 2026-12-04.)* This was meant to be the clerical step —
    lift a 160-line literal out of `@mmo-engine/rules` into the game
    pack — and it is the one worth reading, because of *why* it had
    never been done.

    The seam existed. `civicRulesFile` has been in `seams.ts` since the
    slice was written, with `MMO_CIVIC_RULES` over it, resolving to
    `content/rules/civic.json`. Nothing had ever written that file.
    Every boot fell through to `DEFAULT_CIVIC_RULES`: one town's bridge
    at (42, −18) with its three restoration stages, the Oakhaven and
    East Gorge veins, the Millhaven foundry.

    **A seam with nothing on the other end is not a seam, and the
    fallback is what hides it.** `loadRules` treats an unknown
    `<name>.json` in the rules folder as a *misspelt rules file* and
    refuses to start — the right call for `skils.json`, and it meant the
    seam pointed at a path the loader would have rejected. The seam was
    not unused; it was unusable, and nobody could find that out while a
    default stood in for the file. `FOREIGN_FILES` names the files
    another loader owns, and the misspelling guard still catches
    `civc.json`.

    That is the thing to look for in `ES7`: for every seam the skeleton
    advertises, **does anything come down it today?** A configuration
    path nobody has exercised is a claim, not a capability, and the test
    is to put a file at the end of it and boot.

    Three smaller leaks came out with the names, each a different shape:

    - **A default that is a design.** `ItemService` set its trait
      definitions to one game's trait table when given none. The empty
      answer is no traits.
    - **A string a player reads.** The foundry haul check sent
      `crossing_blocked` as `"route across Redwater Gorge Bridge is
      impassable"` — on a server whose rules name no such bridge, with
      the site's own `name` in scope two lines down, where the sibling
      branch already used it. A hard-coded name in a *message* outlives
      every type check there is.
    - **A description.** Nine file headers and `modules/civic/module.json`
      described the engine as that town's vertical slice. Comments are
      not behaviour, and that is exactly why they survive a split: the
      first thing a fork reads is the header.

    What is left is named rather than papered over. The civic code
    treats the trait id `"bog-standard"` as "no trait" in ten places,
    down to a SQL `DEFAULT`, so `EMPTY_CIVIC_RULES` gives its one
    neutral trait *that id* — a neutral trait called anything else would
    be numerically identical and would silently miss those paths.
    `isBaseline` is already in the schema; making the baseline a
    declaration travels with the code in `ES6c`.

    The gate derives its forbidden words **from the pack**, not from a
    list in the test, so a fork that replaces `content/rules/civic.json`
    gets the gate for its own names. Its allowlist holds one file — this
    package's own doc comment, recording what `EMPTY_CIVIC_RULES`
    replaced — and a second case makes every allowlisted file keep
    earning its reason.

18. **And then the civic code follows, and it is dull.**
    *Done (ES6c, 2026-12-04.)* The biggest move in the split — 5,587
    lines, more than the six gameplay kits before it put together — and
    the engine's own `src` compiled with `src/civic/` deleted and
    **nothing else changed**. That is the result, not an aside: the two
    run-ups (`ES6a` took the host off it, `ES6b` took the game's names
    out) are what made the move clerical. **A move that is hard is a
    move whose run-up has not been done.** Go the other way round and
    the file move is where you discover the console branch, the class
    used as a type and the pre-assembly recall, all at once, in a diff
    nobody can review.

    Two of the three holdouts were reachable from the engine's own
    barrels — `index.ts` re-exported `civic/index.js`, `logging/index.ts`
    the metrics — so someone reading the engine's public surface would
    not have seen a game's code there at all. Worth a habit: when
    looking for what a package should not hold, read its barrels, not
    its directories.

    ### `world/civic-sync.ts` moved, where `world/social-sync.ts` stayed

    These two files look alike and went opposite ways, and the rule
    decided it rather than taste. The engine's world server keeps a
    region's guilds as a hot cache, so the engine *does* name a guild
    record and `social-sync.ts` stays. Nothing in the engine ever read a
    civic snapshot — only `modules/civic/` did — so `civic-sync.ts` went.
    The test is not "is this file infrastructure?", which both answer
    yes to. It is **"does anything on the engine's side of the line call
    it?"**

    ### A gate over source text passes on a name nobody can import

    `ES6a` is the step that wrote the host's demands down as interfaces,
    which was right, and it exported **none of them**:
    `AdminCommandContext` and `AdminCommandResult` in `net/extension.ts`,
    `CivicService`, `CivicRecords`, `CivicBridges` and `CivicBridge` in
    `services.ts`. Six names, every one of them the contract that step is
    about, and for two steps nothing outside `engine-core` could name
    one — so no game could show that it satisfies them, which is the
    only thing the declarations were for.

    `ES6a`'s gate passed, because it read the gateway's source and found
    the branch gone. That was true and not sufficient. `ES5u` found the
    mirror image: a text gate passes happily on an interface nobody
    implements. **A gate over source text can only see what was
    removed.** Pair it with something that uses the thing from where a
    game would use it — and the kit's `engine-contracts.test.ts` answers
    each of the six twice: `Conforms<T, U>` at compile time, because a
    structural mismatch is not a runtime fact, then the call made
    through the engine's own type, because an interface is also
    satisfied by a class whose methods all throw.

    ### Two runtime paths, both invisible to `tsc`

    The suites that moved compute the repository root by counting
    `../`, and the count changed. `ES6b`'s new empty fallback then
    turned a wrong count into a `TypeError` deep inside a case rather
    than a missing file, which is the cost of a good default: it absorbs
    the mistake that would have named itself. Each fixture now throws if
    it loaded nothing. And `fleet-telemetry.test.ts` reads its own
    subject's **source file** by path, to check it allocates nothing.
    `grep -rn 'src", "' packages/*/test` finds that kind; a compiler
    never will.

    ### A test that imports a kit usually needs only the shape it calls

    `kit-combat` looked like it needed this kit twice. One was
    `as CivicService` on a gateway extension, to call one method —
    declared inline now. The other built an `SqliteCivicStore` to be a
    provenance lookup, in a case about `ItemService` keeping a trait
    across a move and an equip; a `Map` does that, and it also matches
    what a game with no civic module looks like. Neither was a real
    dependency. The one test that genuinely drives `CivicService` is the
    four-systems-on-one-pool integration, and it moved **to** this kit,
    because the kit that depends on the others is where a cross-kit test
    belongs.

    Left over, and pinned from the kit's side so that fixing it fails a
    test and forces the rest: `pools/spawn-pool-solver.ts` takes a
    `CivicRules` to read one array out of it, so the civic schema is
    still in `@mmo-engine/rules`. That is an `ES6a`-shaped hold, and it
    is `ES6d`.

19. **A gate over names sees names, and that is how two holds survived
    three steps.**
    *Done (ES6d, 2026-12-04.)* `ES6a` wrote a gate: the four host files
    import nothing civic and name none of eight classes. `ES6c` widened
    it to the whole package and added that no engine source may import
    any kit. Both gates were honest, both passed, and while they passed
    `server.ts:1409` read:

    ```ts
    rules: loadCivicRules(GAME.paths.civicRulesFile),
    ```

    The host was parsing a game's rules file — foundries, escrow terms,
    bridge restoration stages — in order to hand the result straight
    back to the module that owns it. The gate did not see it because the
    specifier is `@mmo-engine/rules`, the engine's own package, and
    `loadCivicRules` was not one of the eight names. Nothing about the
    line is a civic *word*.

    `pools/spawn-pool-solver.ts` was the same shape at a different
    altitude: `civicRules?: CivicRules`, to read `civicRules.veins` and
    then six properties off each element. One array, and the whole
    schema was pinned in the engine's rules package by it.

    **So ask what the code does, not what it names.** The replacement
    gate lists every file in `src` that loads or names these rules and
    asserts the list is exactly `["pools/bake-pools.ts"]` — a name, not
    a count, so a new one is read in review — and it strips comments
    first, because the solver's doc comment should go on saying what its
    option used to be. This is the third time the same mistake has
    appeared in a different costume (`ES5u`: an interface nobody
    implements; `ES6c`: a declaration nobody can import), which is
    enough to call it the rule rather than the exception.

    ### Declare the fields, not the type

    `FiniteNodeInput` is the six fields the solver reads: an id, a
    material, a stock, a respawn delay, a baseline flag, some anchors. A
    game's `CivicVeinTemplate` satisfies it structurally, so **nothing
    on the other side of the seam changed** — the only visible effect is
    that the call sites got shorter, one of them from spreading an
    entire rules object to change one array down to the six-field
    literal it had always meant. What changed is that placing an ore
    vein no longer requires the engine to know what a foundry is.

    ### The host's last need, and which side of the line it is on

    One thing the host genuinely still wants from a game here: the trait
    list, to give `ItemService`. That stays, and the reason is `ES5v`'s
    rule — what a trait *does* to an item is the engine's, because
    `VeinTraitDef` and `items/trait-modifiers.ts` are item vocabulary
    and "made of that material, and a little better for it" is not a
    civic idea. *Which* traits exist is the game's. So the module
    publishes them on `ctx.stores.itemTraits`, the way
    `modules/residents/` publishes `lessonTerms` (`ES5m`), and the gate
    holds **both** ends — a published key with nothing writing it would
    be `ES5u` a fourth time.

    Two smaller things worth recording. The host is simply more
    consistent now: every other module is handed a path (`questDir`,
    `dungeonDir`, `lessonsFile`) and reads it itself, and
    `modules/civic/server.js` has accepted
    `config.rules ?? loadCivicRules(config.rulesFile)` since `ES6a` —
    the capability sat there, unexercised, for three steps, which is
    finding 17 again in a smaller size. And one file in the engine still
    names these rules: `pools/bake-pools.ts`, a build-time CLI reading
    `civic.json` to fill `finiteNodes` in. It is a build step rather
    than a server, it is pinned by name from both sides, and it goes
    with the schema in `ES6e`.

20. **And the schema follows the code, which is where the last of the
    coupling turned out to be hiding.**
    *Done (ES6e, 2026-12-04.)* 314 lines split: 34 stayed in
    `@mmo-engine/rules` as `traits.ts`, 280 became
    `kit-logistics/src/civic-rules.ts`. The line is finding 3 and
    `ES5v`'s rule, not taste — `items/trait-modifiers.ts` reads a
    trait's four percentages and `ItemService` carries a trait across a
    move, an equip and a blow, so `VeinTraitDef` has an implementor on
    the engine's side. A game with no mines, no foundries and no
    surveying can still have a bronze sword and an iron one. Everything
    about how a trait is *earned* went with the code.

    ### Three pins in a row, each failing when the next step lands

    Worth reading as a sequence, because it is the pattern to copy:

    | step | the pin |
    |------|---------|
    | `ES6c` | the solver still names `CivicRules`, and here is why |
    | `ES6d` | exactly one file does, and it is `pools/bake-pools.ts` |
    | `ES6e` | **no** file does |

    Each version of the case fails loudly when the next step lands,
    which is what makes it a reminder rather than a comment. The `ES6e`
    version asks for an empty list rather than a count, so a new one is
    named in a review.

    ### A build step is not a server, and does not need the schema

    The baker was the one hold that needed an answer rather than a move.
    It is a CLI, it only ever wanted `veins`, and it had been reading a
    whole game's civic rules to find it. It reads `{ veins: [...] }`
    through a **loose** six-field schema of its own now and ignores
    every other key in the file, because the module that owns the file
    validates it properly on boot — one reader, one reason, one shape.
    The flag is `--nodes`; `--civic` still works as the old name.

    ### Where the coupling actually was: three tests

    This is the part I would not have predicted, and it is the reason
    `ES7` should start with a sweep of the tests rather than the source.
    **Three tests were reading a game's pack through the engine's rules
    package**, which is exactly how that dependency stayed invisible to
    two gates that both walk `src`:

    - `engine-core`'s own `spawn-pool-solver.test.ts` called
      `loadCivicRules(content/rules/civic.json)`. It has a three-node
      fixture of its own now, carrying the pack's numbers so that every
      count it asserts is unchanged.
    - `kit-combat`'s `trait-combat.test.ts` loaded whole civic rules to
      reach `.traits`. It reads that array and validates it with
      `VeinTraitDefSchema`, which the engine still owns — the test is
      about what a trait does to an item, which is the engine's side.
    - `kit-combat`'s `pool-runtime-wiring.test.ts` handed the civic
      module `config.rules`. It **writes** a civic rules file into a
      temp directory and hands over `rulesFile`, so a combat kit's
      integration test drives `ES6d`'s seam end to end while knowing
      nothing about what is inside the file. The honest version is also
      the better test.

    The test split told the same story from the other side: the schema,
    evaluator and name-gate cases went to the kit, and what stayed in
    the rules package is `foreign-rules-files.test.ts` — about
    `loadRules`, importing nothing of the kit's, because a kit depends
    on this package and not the other way round. Writing it turned up a
    case that passed for the wrong reason: a "misspelt `civic.jsonn`"
    assertion that could never have thrown, because the loader only
    looks at `.json` files at all.

    ### Found while finishing, booked rather than fixed

    `packages/protocol/src/civic.ts`: 249 lines of a game's wire schema
    — nine view types, both message unions, `SurveyBand`,
    `SurveyDirection` — in the engine's protocol package, with **no
    reader in `engine-core/src`**. The only readers are the kit and the
    game's own client. That is `ES5v`'s question a second time, and this
    time the rule says it moves. Where to is worth deciding before
    starting, because a kit's messages still have to be on a wire the
    engine's codec understands, and every kit that talks to a client
    will ask the same thing. `ES6g`.

21. **A hardcoded id is not untidiness. It was a bug.**
    *Done (ES6f, 2026-12-04.)* Four gates had passed over this one, and
    it was in the engine:

    ```ts
    if (!trait || trait.id === "bog-standard") {
    ```

    `items/trait-modifiers.ts`, twice. One game's trait id, as a string
    literal, in the engine's item maths — nothing for a gate over
    imports or over a list of class names to catch. That is the fourth
    costume of finding 19's problem, and the reason the habit matters:
    **the leak takes the shape the gate cannot see.**

    The interesting part is what the branch did. It was *redundant*:
    every assignment in both functions is already guarded on its own
    percentage being nonzero, so a trait of four zeroes returned exactly
    the same object either way. Its only real effect was on a trait that
    **was** called `bog-standard` and **did** something — the engine
    threw that away in silence. A game's name hardcoded in the engine is
    not a tidiness problem waiting for a refactor; it is a bug nobody
    has hit yet because nobody has had the nerve to reuse the name. Both
    checks are deleted, and the claim is a test rather than a sentence
    in a commit message: a zero trait is `deepEqual` to no trait through
    both functions, and a trait called `bog-standard` with a 50% power
    bonus applies it.

    ### The pool's third kind

    `RespawnKind.CivicVein` was the other engine half: one game's word
    for its ore seams, in the engine's binary format, one step after
    `ES6d` had made the solver's *input* generic. It is `FiniteNode`,
    with `byKind.finiteNode` and the key prefix `node:`. The **value
    stays `3`**, because it is written into every baked `"MMOS"` file,
    and the enum now says so where someone renumbering would read it. A
    finite node is any node with a stock that runs out and comes back: a
    vein, a salvage wreck, a mana well. A second kit wanting one would
    have had to reuse a civic name or add a seventh kind.

    ### Two roles, declared, with honest absences

    In the kit the ten literals became two rules fields, and the
    defaults are the point:

    - `baselineTraitId` — left out, the first trait in the list. Which
      is what `traits: z.array(...).min(1)` has always been for, and
      makes the order of `traits` meaningful instead of incidental.
    - `masterworkTraitId` — left out, **no masterwork tier at all**. A
      game that declares none stops having one invented for it; a case
      holds that the same reforge is refused rather than promoted.

    `resolveReforgeTargetTrait` takes them as a **required** argument. A
    defaulted one was written first and then taken out: a default puts
    one game's two ids straight back, one indirection further away,
    where the next gate will not see them either.

    The SQL `DEFAULT 'bog-standard'` turned out to be dead — the insert
    in `seedDefaults` names that column — so it is gone from new
    databases, old ones keep their own DDL harmlessly, and the insert
    passes the game's baseline.

    ### One line of evidence

    `EMPTY_CIVIC_RULES`' single neutral trait is called `"plain"` now.
    `ES6b` had been forced to spell it `"bog-standard"` and to write a
    paragraph explaining that a neutral trait called anything else would
    be numerically identical but would miss ten code paths. There are no
    such paths, so the id is just an id. **When a step is really done,
    some piece of prose explaining a workaround gets shorter.**

    Also, for whoever meets it next: a SQL comment inside a template
    literal cannot contain a backtick. It ends the literal, and the
    parser reports four errors forty lines away.

### 3.4 Hooks, reachable

`game.json`'s `hooks` entry is loaded at boot and passed to
`loadGameRules(dir, overrides)` — closing the gap at `server.ts:354`
with a one-line change and a loader:

```ts
// games/nexus/hooks.js
export default {
  computeDamage: (input, base) =>
    input.part === "head" ? { ...base(input), amount: base(input).amount * 1.5 } : base(input),
};
```

The eight hooks already defined (`computeDamage`, `resolveLanding`,
`resolveDefence`, `resolveTreatment`, `skillGain`, `onInjury`, `onDeath`,
`onRespawn`) are a good set and need no change. Two more are worth
adding for alpha, because they are the two most common things a game
wants to change and both currently require engine edits: `onSpawn`
(what a creature kind spawns as) and `onLoot` (the roll at a corpse).

### 3.5 The skill contract, inverted

Today the engine declares seven ids and demands the content supply them.
Instead, a **kit** declares the ids *it* needs, and the engine declares
only *roles*:

```ts
// @mmo-engine/kit-combat
export const REQUIRED_SKILLS = ["athletics","blocking","evading","medicine","parrying","swimming"];
export const SKILL_ROLES = { dodge: "evading", block: "blocking", treat: "medicine" };
```

A game using `kit-combat` gets the same loud boot failure it gets today.
A game not using it is free of our vocabulary. Mechanically this is a
move of `rules/skill-contract.ts` plus a per-kit registration call — the
check itself stays as it is, because it is good.

### 3.6 `create-mmo-game`: several starting points, not one

The decision on this PR asks for the fastest *and* the most flexible
route to someone else's game: a simple starting point for a dev who
wants to be playing today, and a set of starting points for a dev who
wants to tear ours apart. So the starter is a template picker, not a
single scaffold:

```
npx create-mmo-game my-game --template <name>

  bare       core + SDK only. No kits. A world you can walk, nothing to fight.
             The honest floor: proves what the engine gives you with no design in it.
  survival   kit-combat + kit-progress. Creatures, damage, skills by use, death.
  sandbox    kit-economy + kit-social. Gathering, crafting, vendors, parties. No combat.
  full       every kit. What our own game is built on, minus our content.
```

Each template is the same shape, and every file in it belongs to the
developer:

```
my-game/
  game.json                 the manifest above; lists which kits are on
  package.json              deps: @mmo-engine/sdk, the template's kits
  hooks.js                  one hook, commented, showing base() wrapping
  content/
    rules/                  the engine's neutral defaults, copied in to edit
    world.spec.json         a 4 km island, one seed
    scenes/start.scene.json one spawn point, flat ground, one prop
    species/species.json    two creatures, data only
  modules/
    my-first-system/        module.json + index.ts, a system that logs
  client/
    main.tsx                the engine client shell + one HUD panel
  editor/                   empty; panels drop in here
  README.md                 what to edit for the ten most common changes
```

Two targets, and both should be CI jobs rather than claims:

1. **Fast:** `npx create-mmo-game my-game && npm start` gives a walkable
   world with one creature in under five minutes, with **zero files from
   the engine edited**.
2. **Flexible:** the `bare` template boots and runs with **no kit
   installed at all**. If that fails, design has leaked back into the
   core and the split has regressed — which makes it the single most
   valuable test in this whole plan.

### 3.7 The editor as an engine tool

The next phase (a proper Unreal/Unity-style editor) lands on the right
side of this line if it is built to these two rules, both of which fix
the gap at `modules-panel.tsx:32`:

- **The editor reads `game.json`**, not `REPO_ROOT`. It opens a game
  project the way an IDE opens a folder, and a game project is not
  required to live inside the engine repo.
- **Panels load at runtime, not at build time.** The Vite glob becomes a
  manifest-driven dynamic import against the open project's
  `modules/*/editor/`, and the hardcoded `WORKSPACES` array
  (`App.tsx:88`) becomes a registry a module can add a workspace to.

Everything the editor authors — gameplay tables, quests, story, dungeon
rules, town rules, crafting, scenes, VFX, strings — is *game* data. The
editor itself is *engine*. That is already the shape; it just needs the
project to be a parameter.

## 4. Part 3 — Staged migration

Stages 1–4 are additive: nothing moves, nothing breaks, each is
independently shippable and useful on its own. Stages 5–9 move code.

| # | Stage | Scope | Risk | Gate before merging |
|---|---|---|---|---|
| 1a | **Stop the accidental publishes** | `private: true` on the five packages that lack it. Nothing about licensing | **Low.** One field in five `package.json` files, reversible | `npm publish --dry-run` in each ends in "Skipping workspace …, marked as private" (note `npm pack` still packs a private package, so it is not the check); `npm test` unaffected |
| 1b | **Package hygiene** (parked with the licence) | `exports` maps on the packages that go public, `license` fields, root `LICENSE` and an aggregated third-party notices file | **Low.** Metadata only | Blocked on the licence choice — see [§5](#5-the-licence-is-deferred-on-purpose) |
| 2 | **`GameProject` resolver** | `@mmo-engine/sdk` with `game.json` schema + resolver. Engine reads paths from it, defaulting to today's `content/` so current behaviour is byte-identical | **Low–medium.** 40 path sites in 19 files. Mitigated: default resolver returns exactly today's paths; a test asserts every resolved path equals the old constant | A test per seam asserting old path == new resolved path; boot smoke unchanged |
| 3 | **Reach the hooks** | Load `game.json.hooks`, pass to `loadGameRules`. One line at `server.ts:354` plus a loader | **Low.** Absent hooks = today's behaviour | A test game pack that overrides `computeDamage` and changes a measured damage number |
| 4 | **Service registry** ✅ | Typed resolve replacing the 18 `assembled.byName[...]` and 4 `extensions[...]` reads, plus `game.json`'s `modules` block. Delivered as a typed view over the same two bags, which is why nothing had to live side by side | **Medium**, as judged. What it actually caught: `navigation` was cast to a non-null type at `server.ts:1687` although its consumer takes `NavigationSystem \| null`, and three refs were carrying hand-written structural types because a cast stood in the way of the real ones | Engine-core's 1,991 tests green; booted three ways (defaults, a manifest setting a module's value, a required module disabled); no workload imports `server.ts`, `modules.ts` or `services.ts`, so the tick cannot move |
| 4b | **The engine without a game** ✅ | Shrink the registry's required list: everything a game may want none of becomes optional, and the wiring that assumed it treats it as absent | **Low**, and it is the cheap half of what stages 5–8 were for: no code moves, so the risk is a path that assumed a system and now meets `null` | `core` alone reports 3 missing instead of 11; `core`, `physics`, `character` reaches `listening`, ticks 70 s and saves clean; a test pins the required list to those three |
| 4c | **Ports, not classes** ✅ | The gateway names the systems it reaches instead of finding them by class, so a kit can own them | **Low**: a lookup change, no behaviour and no moved code | No `instanceof` of a system class left in `net/gateway.ts`; 271 net tests unchanged; a system offering a port it cannot answer ends the boot |
| 4d | **Nothing names a system** ✅ | The vocabulary (29 types) and the components a kit's systems write move to where neither owns the other, so every port is written in shared terms; then the dungeon run stops constructing combat at all and takes it from its game | **Low**: type moves and one construction seam, no runtime change | `net/ports.ts` imports four neutral specifiers; `instance.ts` and `manager.ts` build none of the three; a live run ticks the systems its game returned |
| 5 | **Kits** | `@mmo-engine/kit-combat`, `-progress`, `-economy`, `-quests`, `-dungeons`, `-social`. Code moves out of `engine-core/src` into kit packages; modules import the kit, not `dist/`. Each kit is written to be **forked and edited**, not just configured: small files, no cross-kit imports, and a `README` that says which hook or system to change for the common edits | **High.** ~13,000 LOC moving. Mitigated: one kit per PR, pure file moves with import rewrites and **no behaviour change in the same commit**; the roadmap row records the before/after test counts | Per kit: that kit's tests plus the full root suite; a measured duel and a measured loot roll identical before and after. Plus: the kit still builds with one system deleted, proving a game can drop part of it |
| 5a | **`kit-combat`** ✅ | The first of the six: the nine fighting systems and the dungeon factory into `@mmo-engine/kit-combat`, the 28 tests that construct them with it, and the engine's index trading the nine for the kit contract (ports, services, rules loader, eleven components) | **Medium as it turned out**, not high: the files moved unchanged and the compiler found every import. What took the work was the three couplings that would have made the kit one block — see 3.3(7) | Kit 203 tests 0 fail; engine-core 1,856 tests 0 fail; the ECS graph identical in every count (422 nodes, 1,079 edges, declared=33/33) with only source paths moved; each of the nine deletable on its own; a boundary test both ways |
| 5b | **The economy stops being named** ✅ | The `ES5f` pass for the eight economy and world systems: three ports in the registry, two written-out wallet demands, `ResourceNodeSpec` and `LessonTerms` into the vocabulary, and the gateway asking a game what a lesson is worth | **Low**: type moves and one small seam, no runtime change | Engine-core 0 failures; a test naming the three construction sites that remain, which fails both when a fourth appears and when one of the three stops building |
| 5c | **The run's world slot** ✅ | Item 6 for chests, breakables and veins: `dungeons/world-slot.ts` plus `dungeons/default-world.ts`, so the last dungeon file that builds an economy system is the one that moves into the kit. `ChestSpec` joins the vocabulary | **Low**: the `ES5e` shape, second time | A live run ticks what its game returned and is told about each chest and vein by the keys its own state reports; a propless run still boots; the construction list down to the `interact` barrel and `server.ts` |
| 5d | **Gathering is a module** ✅ | `modules/gathering/` builds the system and its store; the host asks for a `GatheringService` (nine) and a `GatheringRecords` (three, `unknown` both ways). Recall's node stocks wait in the host and the module seeds them | **Medium**: nine call sites across crafting, civic, repair, the reloader, scene spawn and the world record, each needing an absent path | The resolved tick order pinned at exactly the old six (`after: streamer`, `before: chests`); the records' three calls and their validation tested through a real assembly |
| 5e | **Chests and breakables are a module** ✅ | `modules/props/` builds the `ChestSystem` and the `BreakSystem`, the last two the engine's own wiring built; the host asks for a `ChestService` (one call) and a `BreakService` (four), and keeps `places.db`, the respawn pool, loot, the pouch, who struck last, and `onBreak` because toppling a building is `core`'s | **Low**: two systems, five call sites, and the ordering trap already found and pinned in `5d` | The resolved tick order byte-identical to before either module existed, pinned over the repo's real set by `TICK_ORDER` (38 systems); the module naming what the host must pass at boot; core alone leaving nothing to open and nothing to break |
| 5f | **The lessons move with the residents** ✅ | `modules/residents/` reads `lessons.json` and publishes the `LessonTerms` the gateway asks for; `server.ts` imports nothing from `residents/` and names neither the loader nor the curve | **Low**: one import and one config key — but the publish has to sit above the module's four early returns, since residents off must not stop a trainer teaching | The terms published with no scene and no manifests (shown failing with the publish moved below the early returns); absent module and absent file both leaving nothing to teach; this game's own `lessons.json` pricing a lesson exactly as it did |
| 5g | **`kit-economy`** ✅ | The second kit: eleven modules and the run's world wiring out of `engine-core/src`, plus the 31 test files that construct them. Five modules take them from the package by name | **Low as it turned out**, which was the point of 5b–5f: the files moved unchanged and the compiler found every import. 208 type errors at the first pass, all from two causes — missing engine exports and a mixed barrel import — and none from the moved code itself | Kit 239 tests 0 fail; engine-core green with no economy in it; the boundary test rewritten for the new shape and each of its four clauses shown failing; the ECS graph unchanged in every count |
| 5h | **The quests stop being named** ✅ | The same pass for the quests, which needed less than the economy did because nothing in the engine *constructed* one: `services.ts` declares the `QuestService` interface rather than importing the class, `net/extension.ts` declares the `QuestExtension` shape the gateway had inline at four call sites, and `server.ts` gives up the quest store for a `QuestRecords` facade a module publishes. The find was `place`: a scene saying where a quest's giver stands was carried out by casting the service to its content shape from the entry point, which only works for a game whose quests are keyed by giver. The service answers it now | **Low**: no system moved and no file did — three type declarations, four de-casted call sites and one facade. The one piece of real design was `place`, and it was a bug as much as a coupling | Nothing outside `src/quests/` imports that directory or names one of its fifteen exports, dynamic `import()` types counted; the engine's own declarations matched at end of line rather than as substrings; four clauses, each shown failing. Leaves the move itself a rewrite of import paths |
| 5i | **`kit-quests`** ✅ | The third kit: the seven files of `engine-core/src/quests/` (1,505 lines) and the four test files that construct them into `@mmo-engine/kit-quests`. `modules/quests/` takes the service, the loader, the store and the row validator from the package by name | **Low**, as `5h` was meant to make it: the files moved unchanged and the compiler found every import. Four names had to join the engine's public entry (`ExtensionPlayer`, `GatewayExtension`, `QuestExtension`, `hash`) because this is the first kit whose system the *gateway* talks to directly, and one engine test had to stop importing a constant that left (`DEFAULT_QUEST_DIR`, now read from the kit's text the way the settlement CLIs' resolver already is) | Kit 28 tests 0 fail; engine-core green with no quests in it; `src/quests` gone rather than empty; the kit's demand on the engine pinned by name, not by count, and each clause of both boundary tests shown failing; the ECS graph unchanged in every count |
| 5j | **The progression stops being named** ✅ | The `ES5f` pass for the mastery system, and the deepest one yet: the gateway held the system and wrote its skill sheet's typed arrays (`sheet.value[i] = v` from the `skill` console command, a loop over `sheet.value.length` from god mode, both wire messages built out of the arrays and the rules' skill list), `server.ts` built a scratch sheet from its index for an offline gather, and `characters/store.ts` and `world/character-sync.ts` knew what a saved row looks like | **Medium**: thirteen port members, eight service members and about thirty call sites. Two of the port's members are the wire messages themselves, which is the only way a game that keeps skills some other way can answer them | 17 tests: compile-time conformance to both interfaces plus the two generic port gates; the console, god mode and the 0x1b/0x0f messages unchanged over a real gateway; the rows kept and dropped one at a time; three clauses shown failing. One behaviour deliberately changed and tested: a world record with an unreadable row is kept rather than refused whole |
| 5k | **`kit-progress`** ✅ | The fourth kit: `stats/mastery.ts`, `stats/mastery-system.ts` and `stats/needs-system.ts` (645 lines) into `@mmo-engine/kit-progress`, with the seven test files whose subject they are — two of them lifted out of other packages' files, because a `describe` and an `it` elsewhere were the only things there that needed a real `MasterySystem`. `modules/character/` and `modules/creatures/` take the two systems by package name | **Low**: `ES5j` left it a rewrite of import paths. The cost was two names on the engine's public entry — `MasteryPort` and `MasteryService`, the engine's own words for what it asks — and a test that the kit's `src` names neither, because a system answers a port rather than importing one to be one | Nothing in `engine-core/src` imports a kit or names one of the ten exports that moved, comments excepted; `stat-book.ts`, `stats-system.ts` and `telemetry.ts` asserted still present, with the reason each stayed; the kit's demand on the engine pinned as a list of nine names rather than a count; root build and the graph |
| 6 | **Civic → game** | 5,566 LOC. The *mechanisms* (bridge wear, escrow contracts, item provenance, foundry specialization, vein surveying) are general: they become `kit-logistics`. The *names and the Redwater rules* become `games/nexus/content`. The `gateway`/`health`/`items`/`pools` touchpoints become SDK extension points, which is what they should have been | **High.** Deepest coupling in the repo. Mitigated: it is already a gateway extension (`modules/civic/module.json` declares `extensions: ["civic"]`), so the seam exists — the work is widening it | `civic.test.ts`, `civic-e2e.test.ts`, `civic-world-tracks.test.ts`, `fleet-telemetry.test.ts` all green; a live run showing a bridge restoring |
| 7 | **Our game into `games/nexus/`** | `content/` → `games/nexus/content/`; our HUD panels → `games/nexus/client/`; dev panels out of the client into the editor | **Medium.** Mostly moves, but `content/settlements` is 4.5 MB of baked data and every bake script path changes | `npm run bake:all` produces byte-identical output; the 6-seed town/route/place counts from the geology guard test unchanged |
| 8 | **`create-mmo-game` + de-IP the schemas** | The template picker (`bare`, `survival`, `sandbox`, `full`); the `wildlife-table.ts:110` `strictObject` becomes an open map; `server.ts:1352` ambushers come from rules; `apps/client` splits into `client-runtime` + game client | **Medium.** The `strictObject` change is a content-schema change: existing wildlife tables must keep validating | Both CI jobs from §3.6: the five-minute walkable world, **and** `bare` booting with no kit installed. Existing `content/wildlife` still validates |
| 9 | **Editor as an engine tool** | The panel registry loads from the open project at runtime instead of the build-time Vite glob (`modules-panel.tsx:32`); `WORKSPACES` (`App.tsx:88`) becomes a registry a module can add to | **Medium.** Touches editor boot, and the glob is how every panel loads today | The editor opens a generated `my-game` outside the engine repo and shows its module's panel. Folds into the planned editor rebuild rather than being done twice |

Sequencing note: `1a`, `2` and `3` can run in parallel with each other
and with the perf and editor work already in flight; `1b` waits on the
licence. Stage 4 must land before 5.
Stage 6 should wait for 5, because `kit-logistics` is easier to carve
once the kit pattern exists.

### 4.1 Risks worth naming explicitly

- **Fleet pack consistency.** Already recorded in
  `docs/engine-game-split/README.md`: every region must be pointed at the
  same pack. A `game.json` makes this *better* (one file to hash) and the
  boot should log and register that hash so a mismatched region is
  visible immediately.
- **Perf regressions from indirection.** A service registry and a
  resolved-path object are both boot-time. Nothing proposed here touches
  the tick. Still: stage 4 and stage 5 each run `npm run valgrind:perf`
  and report what moved, per `CLAUDE.md`. The current baseline must not
  be refreshed while the residents-tick question is open.
- **Moving code loses history.** Use `git mv` and keep moves separate
  from edits, so `git log --follow` and `git blame` survive. A PR that
  both moves and changes a file is the one that costs us later.
- **Half-split is worse than either end.** If stages 5–7 stall halfway,
  we have two import conventions and two config paths at once. Mitigation:
  stages 1–4 are designed to be a stable resting point — they deliver the
  SDK, the manifest and reachable hooks without moving a line of gameplay
  code. If the effort stops there, the engine is still meaningfully more
  reusable than it is today.
- **Several starting points cost more than one.** Each kit a developer
  can fork is a kit we keep working, test and document. Three or four
  well-separated kits is the useful number; a dozen is a maintenance
  burden that makes none of them trustworthy. The gate in stage 5 (the
  kit still builds with one system deleted) is what keeps them genuinely
  separable rather than one template in six folders.
  Two kits in, that gate needed a second half. A kit's `src` importing
  another kit is the obvious failure and is now asserted over every
  `packages/kit-*/src` the repo has, found rather than named. The quieter
  one is a *test* that needs two kits, because its real subject belongs to
  neither — the engine's spawn pool, or the world record carrying both a
  quest log and a gathering pouch — and only a host assembles several kits.
  Those live in the later kit, which declares the other as a dev
  dependency; `kit-combat` keeps none, because it is the kit the others are
  copied from. Stage 7's `games/nexus/` is where they belong once it
  exists, since it is the first thing in the repo that assembles kits.
- **The licence is deferred, so the audience is still internal.** Until
  it lands, "another team builds a game on this" is a capability we are
  building, not one anyone may exercise. That is a deliberate choice, not
  an oversight — see [§5](#5-the-licence-is-deferred-on-purpose) — but it
  does mean the five-minute starter test in stage 8 proves the seams
  work, not that the engine is adoptable yet.

## 5. The licence is deferred on purpose

**Decided 2026-11-22: no licence is chosen yet**, pending the call on
whether this becomes a monetized venture. Nothing in this plan picks one,
and no `LICENSE` file is added.

What that does and does not block:

| | Status |
|---|---|
| `private: true` on the five packages that would publish by accident | **Goes ahead** (`ES1a`). A safety fix in either direction: unlicensed code publishing by accident is the bad outcome whichever licence is later chosen |
| `exports` maps, `license` fields, root `LICENSE`, aggregated third-party notices | **Parked** (`ES1b`). Each of these is a statement about how others may consume the code, so each waits for the decision |
| Everything else, `ES2` through `ES9` | **Unaffected.** The SDK, the manifest, reachable hooks, the kits and the templates are all internal engineering. They are worth doing for our own game regardless |

The honest consequence: until a licence lands, the repo is public but
all rights reserved, so "another team builds a game on this" stays a
capability we are building rather than one anyone may use. That does not
weaken the case for the split — our own game is the first consumer of
these seams, and it is the only thing that keeps them honest — but it
does mean the adoption story is on hold, not the engineering.

One thing worth knowing before the monetization call, because it
constrains it: the engine already vendors third-party code under its own
terms — Jolt, Recast/Detour, FastNoise2, manifold, Clipper2, Dungeon
Forge (MIT) and others, across seven `third_party/` folders. Those
licences will shape what the engine itself can be released as, so the
aggregated notices file in `ES1b` is worth producing as *input* to the
decision rather than as a consequence of it.

## 6. What is not verified

Honest limits of this document:

- Every code claim was verified by **reading the code** at `d9fe367`.
  Nothing was verified by **running** it: this container has no
  `node_modules` and no built native addons, and a full install plus
  Jolt/Recast/FastNoise2 build was out of scope for a design pass.
- The earlier split's claim that the engine **boots content-free** is
  therefore repeated, not re-tested. It should be a CI job, and stage 8's
  starter test is the natural place for it.
- LOC counts are `wc -l` over non-test source, including comments, which
  are unusually thorough in this codebase. They indicate scale, not
  effort.
- No screenshots: this PR changes one Markdown file and adds no visible
  or measurable behaviour. Stages 2 onward will carry captures.
