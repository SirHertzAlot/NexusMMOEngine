/**
 * Track C6 — Mature-Town Foundry Pivot & Masterwork Repair/Reforge helpers.
 *
 * Pure deterministic rules evaluators for:
 * - Foundry maturity (`depletedPermille >= maturityThresholdPermille`)
 * - Reforging an owned item's existing provenance trait using the foundry's
 *   active specialization or the masterwork trait
 * - Repair-kit crafting cost validation and repair-kit efficiency bonus math on
 *   damaged civic infrastructure contributions (with strict overshoot clamping)
 */

import type { VeinTraitDef } from "@mmo-engine/rules";
import type { CivicFoundryDef } from "./civic-rules.js";
import type { StoredFoundry } from "./civic-store.js";

export const REPAIR_KIT_MATERIAL_ID = "repair-kit";
/**
 * The id this kit used to invent a top tier under (`ES6f`).
 *
 * It is a fallback now, not a constant: `resolveReforgeTargetTrait` takes the
 * ids from the rules, and a game that declares no `masterworkTraitId` and has
 * no trait called `masterwork` simply has no tier above a foundry's own
 * specialty. Kept exported because it is what the sample pack calls it.
 */
export const MASTERWORK_TRAIT_ID = "masterwork";
export const REPAIR_KIT_EFFICIENCY_MULTIPLIER = 2;

/** True once local ore extraction has pushed the foundry to or past its maturity threshold. */
export function isFoundryMature(
  foundry: Pick<StoredFoundry, "depletedPermille">,
  def: Pick<CivicFoundryDef, "maturityThresholdPermille">,
): boolean {
  return foundry.depletedPermille >= def.maturityThresholdPermille;
}

export type ReforgeTraitResolution =
  | { ok: true; traitId: string; usedActiveSpecialty: boolean }
  | { ok: false; code: string; message: string };

/** Which trait means "nothing special", and which is the top tier (`ES6f`). */
export interface ReforgeTraitRoles {
  /** The neutral trait, from `baselineTraitIdOf(rules)`. */
  readonly baselineTraitId: string;
  /** The tier above a foundry's own specialty, if this game has one. */
  readonly masterworkTraitId?: string | undefined;
}

/**
 * Resolve the target trait when reforging an item at a mature, specialized foundry.
 * - Prefers the foundry's active non-baseline specialization if the item does not already carry it.
 * - Falls back to promoting to the game's masterwork trait when the item already matches the
 *   active specialty (or when the foundry was activated on baseline ore), provided that trait is
 *   declared and present in `traits`.
 *
 * `ES6f`: the two ids come from the rules, and `roles` is required rather
 * than defaulted. This function read `"masterwork"` and `"bog-standard"` out
 * of its own source before, which meant a game whose traits had neither got
 * a tier invented for it and a baseline it had never named. A default here
 * would put those two ids straight back, one indirection further away.
 */
export function resolveReforgeTargetTrait(
  existingTraitId: string,
  activeTraitId: string,
  traits: readonly VeinTraitDef[],
  roles: ReforgeTraitRoles,
): ReforgeTraitResolution {
  const masterworkId = roles.masterworkTraitId;
  if (masterworkId !== undefined && existingTraitId === masterworkId) {
    return {
      ok: false,
      code: "already_upgraded",
      message: "item already carries the highest available temper for this foundry",
    };
  }
  const hasMasterwork = masterworkId !== undefined && traits.some((t) => t.id === masterworkId);
  if (activeTraitId !== roles.baselineTraitId && existingTraitId !== activeTraitId) {
    if (traits.some((t) => t.id === activeTraitId)) {
      return { ok: true, traitId: activeTraitId, usedActiveSpecialty: true };
    }
  }
  if (hasMasterwork) {
    return { ok: true, traitId: masterworkId, usedActiveSpecialty: false };
  }
  return {
    ok: false,
    code: "already_upgraded",
    message: "item already carries the highest available temper for this foundry",
  };
}

export interface RepairContributionPlan {
  /** Exact clamped quantities debited from the contributor's pouch (includes `"repair-kit"` if used). */
  acceptedMaterials: Record<string, number>;
  /** Exact progress deltas applied to `site.repairProgress` (material keys from `repairNeed.materials`). */
  repairProgressDelta: Record<string, number>;
  /** Number of `"repair-kit"` units accepted and converted into bonus repair progress. */
  repairKitsUsed: number;
}

/**
 * Compute repair contribution deltas with `"repair-kit"` efficiency bonuses and
 * strict overshoot clamping across both repair kits and raw materials.
 */
export function planRepairContributionWithKits(
  offerMats: Readonly<Record<string, number>>,
  repairNeedMaterials: Readonly<Record<string, number>>,
  repairKitCost: Readonly<Record<string, number>> = { iron: 2, wood: 2 },
): RepairContributionPlan {
  const remaining: Record<string, number> = {};
  let totalMaterialNeed = 0;
  for (const [mat, need] of Object.entries(repairNeedMaterials)) {
    if (need > 0) {
      remaining[mat] = need;
      totalMaterialNeed += need;
    }
  }

  const acceptedMaterials: Record<string, number> = {};
  const repairProgressDelta: Record<string, number> = {};
  let repairKitsUsed = 0;

  const offeredKits = Math.max(0, Math.trunc(offerMats[REPAIR_KIT_MATERIAL_ID] ?? 0));
  if (offeredKits > 0 && totalMaterialNeed > 0) {
    const kitBaseUnits = Object.values(repairKitCost).reduce((a, b) => a + Math.max(0, b), 0);
    const kitEfficiencyUnits = Math.max(4, kitBaseUnits * REPAIR_KIT_EFFICIENCY_MULTIPLIER);
    const maxUsefulKits = Math.ceil(totalMaterialNeed / kitEfficiencyUnits);
    repairKitsUsed = Math.min(offeredKits, maxUsefulKits);

    if (repairKitsUsed > 0) {
      acceptedMaterials[REPAIR_KIT_MATERIAL_ID] = repairKitsUsed;
      let creditLeft = repairKitsUsed * kitEfficiencyUnits;

      // Distribute repair-kit progress deterministically: repairKitCost keys first, then sorted remaining keys.
      const preferredKeys = Object.keys(repairKitCost);
      const otherKeys = Object.keys(remaining)
        .filter((k) => !(k in repairKitCost))
        .sort();
      const orderedKeys = [...preferredKeys, ...otherKeys];

      for (const mat of orderedKeys) {
        if (creditLeft <= 0) break;
        const need = remaining[mat] ?? 0;
        if (need <= 0) continue;
        const apply = Math.min(need, creditLeft);
        repairProgressDelta[mat] = (repairProgressDelta[mat] ?? 0) + apply;
        remaining[mat] = need - apply;
        creditLeft -= apply;
      }
    }
  }

  // Clamp all normal repair materials against whatever material deficit remains after repair kits.
  for (const [mat, rawQty] of Object.entries(offerMats)) {
    if (mat === REPAIR_KIT_MATERIAL_ID) continue;
    const qty = Math.trunc(rawQty);
    const need = remaining[mat] ?? 0;
    if (need > 0 && qty > 0) {
      const take = Math.min(qty, need);
      acceptedMaterials[mat] = take;
      repairProgressDelta[mat] = (repairProgressDelta[mat] ?? 0) + take;
      remaining[mat] = need - take;
    }
  }

  return {
    acceptedMaterials,
    repairProgressDelta,
    repairKitsUsed,
  };
}
