/**
 * Civic logistics, dynamic surveying, settlement foundry specialization,
 * escrow contracts and item provenance: the schema, the cross-reference
 * checks, the loader and the deterministic evaluators.
 *
 * This was `packages/rules/src/civic.ts` until `ES6e`. The code that
 * implements these rules left the engine in `ES6c`, and for two steps the
 * schema stayed behind because the engine's pool solver took a `CivicRules`
 * to read one array out of it; `ES6d` gave the solver the six fields it
 * actually reads, which is what let this follow its code.
 *
 * `VeinTraitDef` stayed in `@mmo-engine/rules` on purpose — see
 * `rules/src/traits.ts`. The rules themselves are the game pack's
 * (`content/rules/civic.json`, `ES6b`); what is here is the shape of that
 * file and what can be computed from it without a world.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod";
import { VeinTraitDefSchema, type VeinTraitDef } from "@mmo-engine/rules";
import type { SurveyBand, SurveyDirection } from "@mmo-engine/protocol";

const slugId = z.string().regex(/^[a-z][a-z0-9-]*$/, "lowercase id (a-z, 0-9, -)").max(64);
const positiveInt = z.number().int().positive();
const nonNegInt = z.number().int().min(0);

export type { VeinTraitDef };

export const CivicStageDefSchema = z.strictObject({
  stage: nonNegInt,
  label: z.string().min(1).max(48),
  requirements: z.record(slugId, positiveInt).default({}),
  goldCost: nonNegInt.default(0),
});
export type CivicStageDef = z.infer<typeof CivicStageDefSchema>;

export const CivicSiteDefSchema = z.strictObject({
  id: slugId,
  name: z.string().min(1).max(64),
  kind: z.enum(["bridge", "crossing", "monument"]),
  x: z.number().finite(),
  z: z.number().finite(),
  interactRadiusM: z.number().positive().max(100).default(8),
  crossingHalfWidthM: z.number().positive().max(100).default(6),
  crossingCooldownMs: positiveInt.default(15_000),
  wearMax: positiveInt.default(1000),
  wearPerCrossing: nonNegInt.default(10),
  wearPerHeavyHaul: nonNegInt.default(35),
  damageThreshold: nonNegInt.default(300),
  repairCostPer100Wear: z.record(slugId, positiveInt).default({}),
  repairGoldPer100Wear: nonNegInt.default(0),
  heavyHaulMinStage: nonNegInt.default(2),
  bypassDetourMultiplier: z.number().min(1).max(20).default(4),
  antiWhaleDailyContribCap: positiveInt.default(200),
  stages: z.array(CivicStageDefSchema).min(1),
});
export type CivicSiteDef = z.infer<typeof CivicSiteDefSchema>;

export const CivicVeinTemplateSchema = z.strictObject({
  id: slugId,
  material: slugId,
  stock: positiveInt.default(60),
  isBaseline: z.boolean().default(false),
  respawnDelayMs: nonNegInt.default(30_000),
  traitPool: z.array(slugId).min(1),
  spawnAnchors: z.array(z.strictObject({ x: z.number().finite(), z: z.number().finite() })).min(1),
});
export type CivicVeinTemplate = z.infer<typeof CivicVeinTemplateSchema>;

export const CivicFoundryDefSchema = z.strictObject({
  id: slugId,
  name: z.string().min(1).max(64),
  x: z.number().finite(),
  z: z.number().finite(),
  interactRadiusM: z.number().positive().max(100).default(12),
  activationOreThreshold: positiveInt.default(40),
  batchesPerSpecialization: positiveInt.default(20),
  specializationTtlMs: positiveInt.default(72 * 3_600_000),
  antiMonopolyDailyWeightCap: positiveInt.default(80),
  depletedPermilleStep: nonNegInt.default(25),
  maxDepletedPermille: nonNegInt.max(900).default(650),
  requiresBridgeId: slugId.optional(),
  maturityThresholdPermille: nonNegInt.max(1000).default(500),
  reforgeGoldCost: nonNegInt.default(25),
  repairKitCost: z.record(slugId, positiveInt).default({ iron: 2, wood: 2 }),
});
export type CivicFoundryDef = z.infer<typeof CivicFoundryDefSchema>;

export const CivicSurveyingRulesSchema = z.strictObject({
  scanRangeM: z.number().positive().default(180),
  pinpointRadiusM: z.number().positive().default(14),
  extractReachM: z.number().positive().default(16),
  cooldownMs: nonNegInt.default(2500),
  minActivePerRegion: positiveInt.default(2),
  maxExtractQtyPerCall: positiveInt.default(5),
});

export const CivicContractsRulesSchema = z.strictObject({
  maxOpenPerCharacter: positiveInt.default(10),
  maxDurationHours: positiveInt.max(168).default(48),
  defaultDurationHours: positiveInt.default(24),
  maxLotSize: positiveInt.default(10_000),
  maxRewardPerUnit: positiveInt.default(1_000_000),
  escrowFeeRate: z.number().min(0).max(0.25).default(0.02),
});

export const CivicRulesSchema = z.strictObject({
  surveying: CivicSurveyingRulesSchema.prefault({}),
  contracts: CivicContractsRulesSchema.prefault({}),
  traits: z.array(VeinTraitDefSchema).min(1),
  /**
   * Which trait means "nothing special" (`ES6f`).
   *
   * An unspecialised foundry stamps it, a vein with an empty `traitPool`
   * yields it, and a reforge away from a specialty returns to it. Until
   * `ES6f` the id `"bog-standard"` was written into ten places in this
   * kit's code, one of them a SQL `DEFAULT`, so a game that renamed its
   * neutral trait got a foundry stamping an id its own rules did not have.
   *
   * Left out, it is the first trait in the list, which makes the ordering of
   * `traits` meaningful and is why `traits` has a `min(1)`.
   */
  baselineTraitId: slugId.optional(),
  /**
   * Which trait a mature foundry can reforge *up* to, if a game has one
   * (`ES6f`).
   *
   * Left out, there is no such tier and `resolveReforgeTargetTrait` offers
   * only a foundry's own specialty. `MASTERWORK_TRAIT_ID = "masterwork"` was
   * a constant in `foundry-pivot.ts`, which meant the kit invented a tier
   * for a game whose traits had no masterwork in them.
   */
  masterworkTraitId: slugId.optional(),
  sites: z.array(CivicSiteDefSchema).default([]),
  veins: z.array(CivicVeinTemplateSchema).default([]),
  foundries: z.array(CivicFoundryDefSchema).default([]),
});
export type CivicRules = z.infer<typeof CivicRulesSchema>;

/**
 * What a server with no civic rules file has (`ES6b`).
 *
 * Until `ES6b` this constant was `DEFAULT_CIVIC_RULES`, and it was the
 * Redwater Crossing vertical slice written out in full: the Redwater Gorge
 * Bridge at (42, -18) with its three restoration stages, the Oakhaven and
 * East Gorge veins, the Millhaven foundry. One game's town, 160 lines of
 * it, inside the engine's rules package — and the seam to load it from the
 * game pack (`content/rules/civic.json`, `MMO_CIVIC_RULES`) had existed
 * since the slice was written, with nothing on the other end of it. Every
 * boot fell through to this.
 *
 * It is `content/rules/civic.json` now, in the sample game pack, where a
 * fork edits or deletes it. What is left here is a server with no sites to
 * restore, no veins to survey and no foundry to specialise: the engine's
 * answer to "civic rules, absent", the same answer an absent module gets.
 *
 * The one trait is not a design. `CivicRulesSchema` requires at least one
 * (a vein's `traitPool` has to name something), so this is the neutral
 * element: no bonus to anything. A game's traits come with its rules file.
 *
 * Its id was `"bog-standard"` until `ES6f`, and not by choice: ten places
 * treated that exact id as "no trait" — two of them in the *engine*, in
 * `applyTraitToItemViewStats` and `applyTraitToWeapon`, and one a SQL
 * `DEFAULT` — so a neutral trait called anything else was numerically
 * identical and would have missed every one of those paths. That is why
 * this constant was the only place in the repo that had to keep the sample
 * game's spelling.
 *
 * `ES6f` made the role a declaration (`baselineTraitId`, and
 * `masterworkTraitId` beside it), deleted the engine's two id checks as
 * redundant — four zero percentages already do nothing — and dropped the
 * SQL default. So the id here is now just an id, which is the whole point
 * of the step and is why it says `"plain"`.
 */
export const EMPTY_CIVIC_RULES: CivicRules = CivicRulesSchema.parse({
  traits: [
    {
      id: "plain",
      name: "Standard",
      craftTag: "standard",
      powerBonusPct: 0,
      durabilityBonusPct: 0,
      staminaReductionPct: 0,
      armourPenetrationPct: 0,
    },
  ],
  sites: [],
  veins: [],
  foundries: [],
});

/**
 * Which trait means "nothing special" in these rules (`ES6f`).
 *
 * The declared `baselineTraitId`, or the first trait in the list. Every place
 * that used to write `"bog-standard"` calls this, so a game that renames its
 * neutral trait is renaming one id in one file instead of discovering ten
 * literals in this kit's code.
 */
export function baselineTraitIdOf(rules: Pick<CivicRules, "baselineTraitId" | "traits">): string {
  return rules.baselineTraitId ?? rules.traits[0]!.id;
}

/** Parse civic rules with strict cross-reference checks (traitPool refs, stage monotonic order). */
export function parseCivicRules(raw: unknown): CivicRules {
  const parsed = CivicRulesSchema.parse(raw);
  const traitIds = new Set(parsed.traits.map((t) => t.id));
  const siteIds = new Set(parsed.sites.map((s) => s.id));

  // `ES6f`: both trait roles must name a trait this game has, and the
  // baseline falls back to the first in the list rather than to an id this
  // code happens to know.
  for (const [field, id] of [
    ["baselineTraitId", parsed.baselineTraitId],
    ["masterworkTraitId", parsed.masterworkTraitId],
  ] as const) {
    if (id !== undefined && !traitIds.has(id)) {
      throw new Error(`civic rules: ${field} references unknown trait "${id}"`);
    }
  }

  for (const v of parsed.veins) {
    for (const tid of v.traitPool) {
      if (!traitIds.has(tid)) {
        throw new Error(`civic rules: vein "${v.id}" references unknown trait "${tid}"`);
      }
    }
  }
  for (const s of parsed.sites) {
    for (let i = 0; i < s.stages.length; i++) {
      if (s.stages[i]!.stage !== i) {
        throw new Error(`civic rules: site "${s.id}" stages must be sequentially indexed (expected ${i}, got ${s.stages[i]!.stage})`);
      }
    }
    if (s.damageThreshold > s.wearMax) {
      throw new Error(`civic rules: site "${s.id}" damageThreshold (${s.damageThreshold}) cannot exceed wearMax (${s.wearMax})`);
    }
  }
  for (const f of parsed.foundries) {
    if (f.requiresBridgeId && !siteIds.has(f.requiresBridgeId)) {
      throw new Error(`civic rules: foundry "${f.id}" references unknown requiresBridgeId "${f.requiresBridgeId}"`);
    }
  }
  return parsed;
}

/**
 * Load `content/rules/civic.json` when present; a server without one has
 * `EMPTY_CIVIC_RULES` — no sites, no veins, no foundries.
 *
 * Before `ES6b` the fallback was the Redwater Crossing slice, so a fork
 * that deleted the file got our town anyway and a fork that never wrote
 * one never found out the seam existed.
 */
export function loadCivicRules(filePath?: string): CivicRules {
  if (!filePath || !fs.existsSync(filePath)) {
    // A copy, like `engineDefaults()`: the constant is a module singleton and
    // a caller that edits what it is handed would edit every later boot's.
    return structuredClone(EMPTY_CIVIC_RULES);
  }
  const raw = JSON.parse(fs.readFileSync(path.resolve(filePath), "utf8"));
  return parseCivicRules(raw);
}

/**
 * Compute server-side hot/cold survey bearing toward a deposit without leaking
 * raw exact coordinates prior to pinpoint discovery.
 */
export function computeSurveyBearing(
  px: number,
  pz: number,
  vx: number,
  vz: number,
  scanRangeM: number,
  pinpointRadiusM: number,
): { band: SurveyBand; direction: SurveyDirection; distanceBucketM: number; exactDistanceM: number } {
  const dx = vx - px;
  const dz = vz - pz;
  const dist = Math.hypot(dx, dz);

  if (!Number.isFinite(dist) || dist > scanRangeM) {
    return { band: "none", direction: "here", distanceBucketM: -1, exactDistanceM: Infinity };
  }
  if (dist <= pinpointRadiusM) {
    return { band: "pinpoint", direction: "here", distanceBucketM: 0, exactDistanceM: dist };
  }

  let band: SurveyBand;
  if (dist <= pinpointRadiusM * 2.5) band = "hot";
  else if (dist <= scanRangeM * 0.6) band = "warm";
  else band = "faint";

  // Bucket distances to 10 m steps to avoid sub-metre client triangulation spoofing.
  const distanceBucketM = Math.max(10, Math.round(dist / 10) * 10);

  // World convention: +Z = South, -Z = North, +X = East, -X = West.
  const angle = Math.atan2(dx, -dz); // 0 = N, +pi/2 = E
  const idx = Math.round(angle / (Math.PI / 4));
  const dirs: SurveyDirection[] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const direction = dirs[((idx % 8) + 8) % 8]!;

  return { band, direction, distanceBucketM, exactDistanceM: dist };
}

/**
 * Diminishing marginal prestige/specialization weight past `dailyCap` so wealthy
 * players still finish physical builds without erasing smaller contributors' plaques.
 */
export function effectiveContributionWeight(priorTodayWeight: number, rawDelta: number, dailyCap: number): number {
  if (!Number.isFinite(rawDelta) || rawDelta <= 0) return 0;
  const prior = Math.max(0, priorTodayWeight);
  const cap = Math.max(1, dailyCap);
  let remaining = rawDelta;
  let pos = prior;
  let gained = 0;

  // Tier 1: [0, cap) at 1.0x
  if (pos < cap) {
    const take = Math.min(remaining, cap - pos);
    gained += take * 1.0;
    remaining -= take;
    pos += take;
  }
  // Tier 2: [cap, 2 * cap) at 0.5x
  if (remaining > 0 && pos < 2 * cap) {
    const take = Math.min(remaining, 2 * cap - pos);
    gained += take * 0.5;
    remaining -= take;
    pos += take;
  }
  // Tier 3: >= 2 * cap at 0.2x
  if (remaining > 0) {
    gained += remaining * 0.2;
  }
  return Math.round(gained * 100) / 100;
}

/**
 * Safe integer escrow math for work-order posting: prevents Number overflow and
 * fractional-copper arbitrage exploits.
 */
export function computeContractTotals(
  qty: number,
  rewardPerUnit: number,
  feeRate: number,
): { ok: true; subtotal: number; fee: number; totalLock: number } | { ok: false; error: string } {
  if (!Number.isInteger(qty) || qty <= 0) {
    return { ok: false, error: "quantity must be a positive integer" };
  }
  if (!Number.isInteger(rewardPerUnit) || rewardPerUnit <= 0) {
    return { ok: false, error: "reward per unit must be a positive integer" };
  }
  if (!Number.isFinite(feeRate) || feeRate < 0 || feeRate > 0.5) {
    return { ok: false, error: "invalid escrow fee rate" };
  }
  const subtotal = qty * rewardPerUnit;
  if (!Number.isSafeInteger(subtotal)) {
    return { ok: false, error: "contract reward exceeds safe integer bounds" };
  }
  const fee = Math.floor(subtotal * feeRate);
  const totalLock = subtotal + fee;
  if (!Number.isSafeInteger(totalLock)) {
    return { ok: false, error: "total locked gold exceeds safe integer bounds" };
  }
  return { ok: true, subtotal, fee, totalLock };
}
