// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import { openaiProvider } from './openai.js';
import { anthropicProvider } from './anthropic.js';
import { openrouterProvider } from './openrouter.js';
import { deepseekProvider } from './deepseek.js';
import { glmProvider } from './glm.js';
import { minimaxProvider, minimaxIntlProvider } from './minimax.js';
import { qwenProvider } from './qwen.js';
import { geminiProvider } from './gemini.js';
// Plain OpenAI-compatible providers (openaiCompat.ts).
import { groqProvider } from './groq.js';
import { xaiProvider } from './xai.js';
import { mistralProvider } from './mistral.js';
import { moonshotaiProvider } from './moonshotai.js';
import { moonshotaiCnProvider } from './moonshotai-cn.js';
import { togetherProvider } from './together.js';
import { nvidiaProvider } from './nvidia.js';
import { fireworksProvider } from './fireworks.js';
import { cerebrasProvider } from './cerebras.js';
import { huggingfaceProvider } from './huggingface.js';
import { zaiProvider } from './zai.js';
import { zaiCodingCnProvider } from './zai-coding-cn.js';
import { antLingProvider } from './ant-ling.js';
import { qwenTokenPlanProvider } from './qwen-token-plan.js';
import { qwenTokenPlanCnProvider } from './qwen-token-plan-cn.js';
import { xiaomiProvider } from './xiaomi.js';
import { xiaomiTokenPlanAmsProvider } from './xiaomi-token-plan-ams.js';
import { xiaomiTokenPlanSgpProvider } from './xiaomi-token-plan-sgp.js';
import { xiaomiTokenPlanCnProvider } from './xiaomi-token-plan-cn.js';
// Anthropic-protocol providers (anthropicCompat.ts).
import { kimiCodingProvider } from './kimi-coding.js';
import { minimaxCodingProvider } from './minimax-coding.js';
import { minimaxCodingIntlProvider } from './minimax-coding-intl.js';
import { vercelAiGatewayProvider } from './vercel-ai-gateway.js';
import type { LLMProvider, ProviderName } from './types.js';

// 2.0.5 dsh alignment (30 providers since 2.0.5.6: MiniMax CN + intl). The table (endpoints, defaults,
// catalogs) lives in providers.json — keep this registry in sync with it.
const REGISTRY: Record<ProviderName, LLMProvider> = {
  openai: openaiProvider,
  anthropic: anthropicProvider,
  openrouter: openrouterProvider,
  deepseek: deepseekProvider,
  glm: glmProvider,
  minimax: minimaxProvider,
  'minimax-intl': minimaxIntlProvider,
  qwen: qwenProvider,
  gemini: geminiProvider,
  groq: groqProvider,
  xai: xaiProvider,
  mistral: mistralProvider,
  moonshotai: moonshotaiProvider,
  'moonshotai-cn': moonshotaiCnProvider,
  together: togetherProvider,
  nvidia: nvidiaProvider,
  fireworks: fireworksProvider,
  cerebras: cerebrasProvider,
  huggingface: huggingfaceProvider,
  zai: zaiProvider,
  'zai-coding-cn': zaiCodingCnProvider,
  'kimi-coding': kimiCodingProvider,
  'minimax-coding': minimaxCodingProvider,
  'minimax-coding-intl': minimaxCodingIntlProvider,
  'vercel-ai-gateway': vercelAiGatewayProvider,
  'ant-ling': antLingProvider,
  'qwen-token-plan': qwenTokenPlanProvider,
  'qwen-token-plan-cn': qwenTokenPlanCnProvider,
  xiaomi: xiaomiProvider,
  'xiaomi-token-plan-ams': xiaomiTokenPlanAmsProvider,
  'xiaomi-token-plan-sgp': xiaomiTokenPlanSgpProvider,
  'xiaomi-token-plan-cn': xiaomiTokenPlanCnProvider,
};

// Retired provider ids → canonical ids. getProvider() self-heals on read so
// saved auth (desktop keyring, localStorage) from an older build keeps
// working instead of throwing "Unknown provider".
const LEGACY_IDS: Record<string, ProviderName> = {
  moonshot: 'moonshotai-cn', // 2.0.5: renamed to match the dsh catalog
};

export function getProvider(name: ProviderName): LLMProvider {
  const key = LEGACY_IDS[name as string] ?? name;
  const p = REGISTRY[key];
  if (!p) throw new Error(`Unknown provider: ${name}`);
  return p;
}

export type { LLMProvider, ProviderName, StreamChunk, ChatMessage, TokenUsage } from './types.js';
