// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
// Model-aware request tuning shared by every openai-protocol provider
// module. Mirrors BricksLikeme_REST_Proxy::request_cfg on the PHP side —
// providers.json is the single source of truth (坑61).
//
// Providers inherit extraBody/maxTokens provider-wide; a modelOverrides
// entry replaces them per model, and an explicit null strips the field.
// The per-model layer is not gold-plating: a flat provider-level extraBody
// is the wrong granularity for 2026 hybrid catalogs — kimi-k2.6 wants
// {"thinking":{"type":"disabled"}} but kimi-k2.7-code 400s on it and
// kimi-k3 has no off switch, and the token-plan entries carry third-party
// models that must not receive Qwen's enable_thinking.
import providerConfig from '../../providers.json';

export interface RequestCfg {
  maxTokens?: number;
  extraBody?: Record<string, unknown>;
}

export function resolveRequestCfg(provider: string, model: string): RequestCfg {
  const entry = (providerConfig as Record<string, any>)[provider] ?? {};
  const ov = entry.modelOverrides?.[model] ?? {};
  const maxTokens = 'maxTokens' in ov ? ov.maxTokens : entry.maxTokens;
  const extraBody = 'extraBody' in ov ? ov.extraBody : entry.extraBody;
  return {
    ...(Number.isInteger(maxTokens) && maxTokens > 0 ? { maxTokens } : {}),
    ...(extraBody && typeof extraBody === 'object' ? { extraBody } : {}),
  };
}
