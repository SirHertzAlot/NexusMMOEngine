/**
 * What a material makes an item (`ES6e`).
 *
 * This is the whole of what the engine keeps from what used to be
 * `packages/rules/src/civic.ts`, and the reason it keeps it is the rule
 * `ES5v` settled: **a declaration with an implementor on each side of the
 * line stays on the line.** "This item was made of that material, and is a
 * little better for it" is item vocabulary, not a civic idea — the engine's
 * `items/trait-modifiers.ts` reads these four percentages and
 * `ItemService` carries a trait across a move, an equip and a blow. A game
 * that has no mines, no foundries and no surveying can still have a bronze
 * sword and an iron one.
 *
 * *Which* traits exist is the game's, and comes from whatever module
 * publishes them (`ctx.stores.itemTraits`, `ES6d`). Everything that decides
 * how a trait is *earned* — veins, foundries, escrow contracts, surveying —
 * moved to `@mmo-engine/kit-logistics` with the code that implements it.
 */

import { z } from "zod";

const slugId = z.string().regex(/^[a-z][a-z0-9-]*$/, "lowercase id (a-z, 0-9, -)").max(64);

/**
 * One material's effect on what is made of it.
 *
 * `craftTag` is what the item's name is built from; the four percentages are
 * read in `items/trait-modifiers.ts` and nowhere else in the engine.
 */
export const VeinTraitDefSchema = z.strictObject({
  id: slugId,
  name: z.string().min(1).max(64),
  craftTag: z.string().min(1).max(32),
  powerBonusPct: z.number().min(-50).max(200).default(0),
  durabilityBonusPct: z.number().min(-50).max(200).default(0),
  staminaReductionPct: z.number().min(0).max(50).default(0),
  armourPenetrationPct: z.number().min(0).max(100).default(0),
});
export type VeinTraitDef = z.infer<typeof VeinTraitDefSchema>;
