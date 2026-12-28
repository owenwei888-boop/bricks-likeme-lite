// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
export type {
  BricksJSON,
  BricksElement,
  BricksElementSettings,
  ValidationResult,
} from './schema/types.js';
export { ELEMENT_NAMES } from './schema/element-names.js';
export { validate } from './schema/validate.js';
export { loadSample } from './schema/samples.js';

export { convert } from './converter/index.js';
export type { ConvertOptions, ConvertResult } from './converter/index.js';

export {
  generate,
  coerceCommonMistakes,
  getSystemPrompt,
  extractBlueprintCatalog,
  selectBlueprintsForPrompt,
  isSingleSectionPrompt,
  buildSlotFillPrompt,
  parseBlueprintFillPlan,
  hydrateBlueprints,
} from './generator/index.js';
export type {
  GenerateOptions,
  GenerateEvent,
  BricksDocument,
  BlueprintSlotKind,
  BlueprintSlot,
  BlueprintTemplateInput,
  BlueprintEntry,
  ThemeTokens,
  BlueprintSectionFill,
  BlueprintFillPlan,
  SelectBlueprintsOptions,
} from './generator/index.js';

// Deterministic id normalization for single-shot output (the single-shot
// sibling of batch's rewriteSectionIds — see normalize-ids.ts).
export { normalizeIds } from './generator/normalize-ids.js';

// Per-run class-name salt (1.0.28, pitfall 131): pasted globalClasses match
// the SITE-WIDE Bricks class store by NAME — a reused name doesn't register
// and live emits zero CSS for it. This suffixes payload class names per run.
export { nonceGlobalClassNames } from './generator/nonce-classes.js';

// CJK-aware prompt minimum (1.0.29): a 7-character Chinese prompt is a
// complete instruction, not a "too short" one — Generate used to block it
// with feedback easy to miss. Consumed by every submit guard (panel,
// desktop, batch planner).
export { effectivePromptLength, minPromptLength, isPromptTooShort } from './generator/prompt-length.js';

// Paste-time overflow gate (1.0.30): render the finished payload with a
// Bricks-semantics renderer, measure at a phone viewport, name what sticks
// past it, apply conservative fixes and re-measure. The first LAYOUT check
// in a pipeline that until now only validated shape.
export { renderBricksDocument, AUDIT_PROBE_WIDTH } from './overflow/render.js';
export { applyOverflowFixes } from './overflow/fix.js';
export { auditMobileOverflow, describeFinding } from './overflow/audit.js';
export type { MeasureFn, AuditOptions } from './overflow/audit.js';
export type { RenderInput, OverflowFinding, OverflowAuditReport } from './overflow/types.js';

// Deterministic responsive repair (2.0.5.15): merges ":desktop" overrides
// into base, drops unknown suffixes, injects missing tablet/mobile collapse
// keys, hardens bare 1fr tracks. Batch runs it internally; single-shot
// callers (useGenerate) run it in their post-processing chain.
export { repairResponsive, responsiveRepairNote } from './generator/responsive.js';
export type { ResponsiveRepairReport } from './generator/responsive.js';

// Batch generation: split a page brief into sections, generate each, merge.
// Used by ui-react (proxy path) and desktop (IPC path) so prompts and
// ID-rewrite logic stay in sync.
export {
  parseStructuredSections,
  rewriteSectionIds,
  dedupGlobalClassesByName,
  parsePlannerOutput,
  parsePlannerPlan,
  parseSectionOutput,
  generateBatch,
  generateBatchWith,
  buildPageContextWrapper,
  hasCJK,
  PLANNER_SYSTEM_PROMPT,
  SECTION_SYSTEM_PROMPT,
  SECTION_NO_ACSS_SUFFIX,
} from './generator/batch.js';
export type {
  BatchSection,
  PlannerDesignTokens,
  PlannerPlanResult,
  BatchGenerateRequest,
  BatchGenerateItemResult,
  GenerateBatchFn,
  BatchProgress,
  BatchMerged,
  BatchResult,
  GenerateBatchOptions,
  GenerateBatchWithDriver,
} from './generator/batch.js';

// JSON extraction/repair helpers used by both the generator pipeline and
// the React panel's proxy-mode post-processing. Exported so ui-react can
// drop its inlined duplicates and stay in sync with core's implementation.
export { extractJSON } from './generator/extract-json.js';
export { repairJSON, applyMergedObjectSplit } from './generator/repair.js';

export { getProvider } from './generator/providers/index.js';
export type { LLMProvider, ProviderName, TokenUsage } from './generator/providers/index.js';

export { resizeToBase64 } from './image/resize.js';
export type { ResizedImage } from './image/resize.js';

export { estimateCost, listPricedModels } from './cost/pricing.js';
