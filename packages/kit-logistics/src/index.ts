/**
 * The rules this kit reads (`ES6e`): the shape of `content/rules/civic.json`,
 * its loader and what can be computed from it without a world. This was
 * `@mmo-engine/rules`' `civic.ts` until the engine stopped naming it.
 */
export {
  CivicContractsRulesSchema,
  CivicFoundryDefSchema,
  CivicRulesSchema,
  CivicSiteDefSchema,
  CivicStageDefSchema,
  CivicSurveyingRulesSchema,
  CivicVeinTemplateSchema,
  EMPTY_CIVIC_RULES,
  baselineTraitIdOf,
  computeContractTotals,
  computeSurveyBearing,
  effectiveContributionWeight,
  loadCivicRules,
  parseCivicRules,
  type CivicFoundryDef,
  type CivicRules,
  type CivicSiteDef,
  type CivicStageDef,
  type CivicVeinTemplate,
} from "./civic-rules.js";

export {
  SqliteCivicStore,
  CIVIC_SCHEMA_VERSION,
  computeRepairCost,
  formatTraitBonusSummary,
  toSiteView,
  toVeinView,
  toFoundryView,
  toContractView,
  type CivicHistoryEventType,
  type StoredContractStatus,
  type StoredSite,
  type StoredVein,
  type StoredFoundry,
  type StoredContract,
  type StoredContributor,
  type ProvenanceMintInput,
} from "./civic-store.js";
export {
  CivicService,
  CivicClientMessageSchema,
  type CivicServiceOptions,
} from "./civic-service.js";
export {
  CivicAdminArgsSchema,
  runCivicAdminCommand,
  type CivicAdminArgs,
} from "./civic-admin.js";
export {
  CivicWorldBridge,
  type CivicBridgeSiteState,
  type CivicSiteEntityPair,
  type CivicWorldBridgeOptions,
} from "./civic-world-bridge.js";
export {
  MASTERWORK_TRAIT_ID,
  REPAIR_KIT_EFFICIENCY_MULTIPLIER,
  REPAIR_KIT_MATERIAL_ID,
  isFoundryMature,
  planRepairContributionWithKits,
  resolveReforgeTargetTrait,
  type ReforgeTraitResolution,
  type RepairContributionPlan,
} from "./foundry-pivot.js";
export {
  CaravanEscortCoordinator,
  DEFAULT_AMBUSH_WINDOW_MS,
  DEFAULT_BASE_ESCORT_BONUS_GOLD,
  DEFAULT_ESCORT_COOLDOWN_MS,
  DEFAULT_ESCORT_RADIUS_M,
  DEFAULT_MAX_AMBUSHES_PER_WINDOW,
  DEFAULT_MAX_ESCORT_BONUS_GOLD,
  DEFAULT_MAX_ESCORT_HELPERS,
  DEFAULT_PER_EXTRA_ESCORT_GOLD,
  HEAVY_HAUL_THRESHOLD,
  countNearbyEscorts,
  type CaravanEscortOptions,
  type EscortEvaluationInput,
  type EscortEvaluationResult,
  type EscortParticipant,
} from "./caravan-escort.js";
export {
  CIVIC_SNAPSHOT_VERSION,
  CivicWorldSnapshotSchema,
  MAX_CIVIC_SNAPSHOT_BYTES,
  exportCivicSnapshot,
  importCivicSnapshot,
  type CivicSnapshotImportResult,
  type CivicWorldSnapshot,
  type ImportCivicSnapshotOptions,
} from "./civic-sync.js";
export {
  CIVIC_METRICS_BYTES,
  CIVIC_METRICS_MAGIC,
  CivicTelemetryMetrics,
  type CivicTelemetrySnapshot,
} from "./civic-metrics.js";
