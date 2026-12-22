export * from './types.ts';
export * from './aliases.ts';
export { hash, indexResume, rebuildResume, cloneCore } from './core.ts';
export { matchRequirement, matchAll, dedupeRequirements } from './match.ts';
export { CREDIT, weightOf, scoreEvidence, scoreResume, summarizeChange } from './score.ts';
export type { ChangeSummary } from './score.ts';
export { applySuggestions, diffWords } from './apply.ts';
export { checkSuggestionFacts } from './guard.ts';
export type { GuardInput, GuardResult, GuardReason } from './guard.ts';
export {
  checkResumeTruth,
  checkTailoringTruth,
  termsProvenInItem,
  parseRange,
} from './truth.ts';
export type { TruthFlag, TruthSeverity, TruthCode, TruthOptions, MonthRange } from './truth.ts';
export { areaOf, groupGaps, suggestPlacements, gapBulletOptions, validateBrainDump, USE_KINDS } from './gaps.ts';
export type { Area, GapGroup, Placement, UseKind, BrainDumpClaim, BrainDumpCheck } from './gaps.ts';
export { bulletIdFor } from './core.ts';
export { checkTitleTruth } from './truth.ts';
export { CONCEPTS, conceptFor } from './concepts.ts';
export { collectTexts, makeChecker, alternativesOf } from './match.ts';
export type { TextRef, TextMatch } from './match.ts';
export { planTailoring, triageSuggestions, describeFit } from './plan.ts';
export type { PlanOptions, TailoringPlan, TriageEntry, Verdict, FitBand, FitSummary } from './plan.ts';
