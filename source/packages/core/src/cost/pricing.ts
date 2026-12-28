// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import type { ProviderName } from '../generator/providers/types.js';

interface PriceEntry {
  inputPer1M: number;
  outputPer1M: number;
}

const PRICES: Record<string, PriceEntry> = {
  'gpt-4o': { inputPer1M: 2.5, outputPer1M: 10 },
  'gpt-4o-mini': { inputPer1M: 0.15, outputPer1M: 0.6 },
  'gpt-4o-2024-11-20': { inputPer1M: 2.5, outputPer1M: 10 },
  'claude-sonnet-4-6': { inputPer1M: 3.0, outputPer1M: 15 },
  'claude-opus-4-7': { inputPer1M: 15, outputPer1M: 75 },
  'claude-haiku-4-5-20251001': { inputPer1M: 1.0, outputPer1M: 5 },
  // OpenRouter-prefixed aliases (OpenRouter forwards model names as `provider/model`).
  'openai/gpt-4o': { inputPer1M: 2.5, outputPer1M: 10 },
  'openai/gpt-4o-mini': { inputPer1M: 0.15, outputPer1M: 0.6 },
  'anthropic/claude-sonnet-4-6': { inputPer1M: 3.0, outputPer1M: 15 },
  // DeepSeek (very affordable — ~10x cheaper than GPT-4o)
  'deepseek-chat': { inputPer1M: 0.27, outputPer1M: 1.10 },
  'deepseek-reasoner': { inputPer1M: 0.55, outputPer1M: 2.19 },
  'deepseek-v4-flash': { inputPer1M: 0.27, outputPer1M: 1.10 },
  'deepseek-v3': { inputPer1M: 0.27, outputPer1M: 1.10 },
  // Zhipu GLM
  'glm-4.7': { inputPer1M: 1.10, outputPer1M: 4.15 },
  'glm-4.7-flash': { inputPer1M: 0.14, outputPer1M: 0.55 },
  'glm-4.6': { inputPer1M: 1.10, outputPer1M: 4.15 },
  'glm-4.5-air': { inputPer1M: 0.28, outputPer1M: 1.10 },
  // MiniMax
  'minimax-m2': { inputPer1M: 0.30, outputPer1M: 1.20 },
  // Qwen (DashScope)
  'qwen3-max': { inputPer1M: 1.20, outputPer1M: 6.00 },
  'qwen3-plus': { inputPer1M: 0.80, outputPer1M: 2.00 },
  'qwen3-flash': { inputPer1M: 0.30, outputPer1M: 1.20 },
  'qwen3-vl-plus': { inputPer1M: 1.30, outputPer1M: 5.00 },
  // Google Gemini
  'gemini-3-pro-preview': { inputPer1M: 2.00, outputPer1M: 12.00 },
  'gemini-3-flash': { inputPer1M: 0.30, outputPer1M: 2.50 },
  'gemini-2.5-pro': { inputPer1M: 1.25, outputPer1M: 10.00 },
  'gemini-2.5-flash': { inputPer1M: 0.30, outputPer1M: 2.50 },
};

// Subscription (Token Plan / coding plan) realms: the key's monthly fee is
// already sunk, so the per-token cost to the user is ZERO. These providers
// short-circuit estimateCost — without this they fall through to the
// $5/$15 unknown-model fallback below, which misreported a subscription
// call as a $0.30-$15 API spend (1.0.35 review point 7). Other coding-plan
// providers (kimi-coding, zai-coding-cn, the qwen/xiaomi token plans) can
// join this set once their billing is confirmed subscription-only.
const SUBSCRIPTION_PROVIDERS: ReadonlySet<string> = new Set([
  'minimax-coding',
  'minimax-coding-intl',
]);

export function estimateCost(
  provider: ProviderName,
  model: string,
  promptTokens: number,
  completionTokens: number,
): number {
  if (SUBSCRIPTION_PROVIDERS.has(provider)) return 0;
  const key = model.toLowerCase();
  const entry =
    PRICES[key] ??
    PRICES[model] ??
    PRICES[key.split('/').pop() ?? ''] ?? // strip openrouter prefix
    { inputPer1M: 5, outputPer1M: 15 };
  const cost = (promptTokens * entry.inputPer1M + completionTokens * entry.outputPer1M) / 1_000_000;
  return Math.round(cost * 1000000) / 1000000;
}

export function listPricedModels(): string[] {
  return Object.keys(PRICES);
}
