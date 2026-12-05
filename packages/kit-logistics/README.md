# `@mmo-engine/kit-logistics`

Where a region's materials come from, what they cost to move, and what the
item you made out of them remembers. It is a kit, not a part of the engine:
nothing in `@mmo-engine/engine-core` imports it, and the engine builds and
boots with no civic anything in it.

It is the biggest thing to come out of the engine — 5,587 lines, more than the
six gameplay kits that came before it put together — and it was the last,
because it had the deepest hold. Two steps had to come first: `ES6a`, where
the **host** stopped naming it (a GM console branch, a class used as a type, a
snapshot codec, a constructor), and `ES6b`, where the **game's names** went out
to `content/rules/civic.json`. By the time the files moved there was almost
nothing left to untangle, which is the point: a move that is hard is a move
whose run-up has not been done.

## What is in it

| Export | What it does |
| --- | --- |
| `CivicService` | The slice, as one `SimSystem` and one gateway extension on `kind` `"civic"`: surveying, extraction, contribution, repair, haulage, foundry batches, escrow contracts and provenance minting |
| `SqliteCivicStore` | Ten tables, WAL, write-through: sites, contributors, plaques, veins, foundries, per-character weights, contracts, pending credits and two provenance tables |
| `CivicWorldBridge` | Puts a site's current stage in the world as a body a player can collide with, and takes it out again when the stage changes |
| `CaravanEscortCoordinator` | Who was near a heavy haul when it was ambushed, and what the escort is paid |
| `exportCivicSnapshot`, `importCivicSnapshot` | The ten tables as one versioned blob, for a region handing over to another |
| `CivicTelemetryMetrics` | The Prometheus gauges, and the path they answer on (`/metrics/civic` is this kit's word, not the engine's) |
| `runCivicAdminCommand` | The `civic` GM console word, reached through the engine's `AdminExtension` seam |
| `isFoundryMature`, `resolveReforgeTargetTrait`, `planRepairContributionWithKits` | The pure evaluators, so a game can reuse the arithmetic without the service |

## What is *not* in it

The sites, veins, foundries and traits. Those are the game's, in
`content/rules/civic.json` (`ES6b`), and a server with no such file has nothing
to survey and nothing to restore. Delete the file and the kit still loads; it
just has no town.

The item side stays in the engine on purpose: `ItemService` holds the trait
definitions a game gives it and `items/trait-modifiers.ts` applies them,
because "this item was made from that material and is a little better for it"
is item vocabulary rather than one game's economy. The engine ships no trait
table of its own.

## How a host finds it

Through `modules/civic/server.js`, which publishes four things on
`ctx.stores` — the store, a snapshot codec (`civicRecords`), a world-bridge
**factory** (`civicBridges`, because only the host has the `SimWorld` and the
ground height) and the metrics with their path (`gameMetrics`). The host names
none of them by class:

```js
ctx.stores.civicRecords = { export: () => exportCivicSnapshot(store) };
ctx.stores.civicBridges = {
  open: ({ sim, groundHeightAt }) => { /* … */ },
};
ctx.stores.gameMetrics = { path: "/metrics/civic", render: () => metrics.renderPrometheusMetrics() };
```

Disable the module and the engine starts, the console answers `unknown admin
command "civic"`, `/metrics/civic` is not served, and nothing else notices.

## What it costs to change

| You want | Change this |
| --- | --- |
| A different bridge, vein or foundry | `content/rules/civic.json`. No code. |
| Different wear, stage costs or escrow fees | The same file: every number in the slice is a field in it. |
| A different idea of provenance | This kit's `civic-store.ts` and `civic-service.ts`. The engine's `ItemProvenanceView` is the wire shape, so the client keeps working. |
| No civic logistics at all | Turn the module off. |
| Your own logistics kit | Fork this one, or write a `SimSystem` plus a `GatewayExtension` and publish the same four `ctx.stores` keys. |

## What is still shared, and why

`@mmo-engine/rules` still holds the civic *schema* (`CivicRulesSchema`,
`parseCivicRules`, `loadCivicRules`) and the engine's pool solver still takes a
`CivicRules` to read one array out of it (`civicRules.veins`, for the respawn
pool). That is a hold of the `ES6a` kind rather than a dependency this kit
wants, and it is booked as `ES6d`: the solver declares the shape it needs, and
the schema follows the code in here. It is written down rather than worked
around, because a kit that quietly reached into `pools/` would be worse.
