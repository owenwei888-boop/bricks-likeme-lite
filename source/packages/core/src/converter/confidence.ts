// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
export interface ConfidenceInput {
  cssUsesVar: boolean;
  cssUsesNthChild: boolean;
  hasForm: boolean;
  hasIframe: boolean;
  hasCanvas: boolean;
  orphanCheckFailed: boolean;
  unknownSettingsKeys: number;
  /** Optional count of declarations routed to `_cssCustom` (informational, mild penalty only). */
  customCssRuleCount?: number;
}

export interface ConfidenceResult {
  score: number;
  reasons: string[];
}

export function scoreConfidence(input: ConfidenceInput): ConfidenceResult {
  let score = 1.0;
  const reasons: string[] = [];

  if (input.cssUsesVar) { score -= 0.35; reasons.push('CSS uses unresolved var() — may need theme variables'); }
  if (input.cssUsesNthChild) { score -= 0.2; reasons.push('CSS uses :nth-child or sibling selectors — partially supported'); }
  if (input.hasForm) { score -= 0.35; reasons.push('<form> elements are not auto-converted'); }
  if (input.hasIframe) { score -= 0.3; reasons.push('<iframe> needs manual handling'); }
  if (input.hasCanvas) { score -= 0.3; reasons.push('<canvas> not supported by Bricks'); }
  if (input.orphanCheckFailed) { score -= 0.55; reasons.push('Orphan check failed — likely structural mismatch'); }

  if (input.unknownSettingsKeys > 0) {
    const penalty = Math.min(0.4, input.unknownSettingsKeys * 0.08);
    score -= penalty;
    reasons.push(`${input.unknownSettingsKeys} unknown settings keys dropped`);
  }

  score = Math.max(0, score);
  return { score, reasons };
}
