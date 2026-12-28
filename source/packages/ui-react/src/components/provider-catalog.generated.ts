// GENERATED FILE — DO NOT EDIT BY HAND.
// Source of truth: packages/core/src/providers.json
// Regenerate with: pnpm gen:providers (scripts/gen-provider-config.mjs).
// Aligned with the dsh (@earendil-works/pi-ai) provider catalog.

import type { ProviderName } from '@bricks-likeme/core';

export interface CatalogEntry {
  id: ProviderName;
  label: string;
  defaultModel: string;
  models: string[];
  /** Live /models URL for browser-direct mode; "" = catalog only. */
  directModelsUrl: string;
  /** Wire protocol — anthropic direct calls carry x-api-key + Bearer + anthropic-version. */
  protocol: 'openai' | 'anthropic' | 'gemini';
}

export const PROVIDER_CATALOG: CatalogEntry[] = [
  {
    id: 'openai',
    label: "OpenAI",
    defaultModel: "gpt-4o-2024-11-20",
    models: ["gpt-4", "gpt-4-turbo", "gpt-4.1", "gpt-4.1-mini", "gpt-4.1-nano", "gpt-4o", "gpt-4o-2024-05-13", "gpt-4o-2024-08-06", "gpt-4o-2024-11-20", "gpt-4o-mini", "gpt-5", "gpt-5-chat-latest", "gpt-5-mini", "gpt-5-nano", "gpt-5-pro", "gpt-5.1", "gpt-5.2", "gpt-5.2-chat-latest", "gpt-5.2-pro", "gpt-5.3-chat-latest", "gpt-5.3-codex", "gpt-5.3-codex-spark", "gpt-5.4", "gpt-5.4-mini", "gpt-5.4-nano", "gpt-5.4-pro", "gpt-5.5", "gpt-5.5-pro", "gpt-5.6-luna", "gpt-5.6-sol", "gpt-5.6-terra", "o1", "o1-pro", "o3", "o3-mini", "o3-pro", "o4-mini"],
    directModelsUrl: "https://api.openai.com/v1/models",
    protocol: 'openai',
  },
  {
    id: 'anthropic',
    label: "Anthropic",
    defaultModel: "claude-sonnet-4-6",
    models: ["claude-fable-5", "claude-haiku-4-5", "claude-haiku-4-5-20251001", "claude-opus-4-5", "claude-opus-4-5-20251101", "claude-opus-4-6", "claude-opus-4-7", "claude-opus-4-8", "claude-opus-5", "claude-sonnet-4-5", "claude-sonnet-4-5-20250929", "claude-sonnet-4-6", "claude-sonnet-5"],
    directModelsUrl: "https://api.anthropic.com/v1/models",
    protocol: 'anthropic',
  },
  {
    id: 'openrouter',
    label: "OpenRouter",
    defaultModel: "openai/gpt-4o",
    models: ["openai/gpt-4o", "openai/gpt-4o-mini", "anthropic/claude-sonnet-4-6", "google/gemini-2.5-pro", "deepseek/deepseek-chat", "qwen/qwen3-max"],
    directModelsUrl: "https://openrouter.ai/api/v1/models",
    protocol: 'openai',
  },
  {
    id: 'deepseek',
    label: "DeepSeek",
    defaultModel: "deepseek-chat",
    models: ["deepseek-chat", "deepseek-reasoner", "DeepSeek-V4-Pro", "DeepSeek-V4-Flash"],
    directModelsUrl: "https://api.deepseek.com/v1/models",
    protocol: 'openai',
  },
  {
    id: 'glm',
    label: "GLM (Zhipu)",
    defaultModel: "glm-4.7",
    models: ["glm-5.3", "glm-5.2", "glm-5.2-highspeed", "glm-5-turbo", "glm-4.7", "glm-4.6", "glm-4.5", "glm-4.5-air", "glm-4.5-flash"],
    directModelsUrl: "https://open.bigmodel.cn/api/paas/v4/models",
    protocol: 'openai',
  },
  {
    id: 'minimax',
    label: "MiniMax (CN)",
    defaultModel: "MiniMax-M3",
    models: ["MiniMax-M3", "MiniMax-M3[1m]", "MiniMax-M2.7", "MiniMax-M2.7-highspeed", "MiniMax-M2"],
    directModelsUrl: "https://api.minimax.chat/v1/models",
    protocol: 'openai',
  },
  {
    id: 'minimax-intl',
    label: "MiniMax (International)",
    defaultModel: "MiniMax-M3",
    models: ["MiniMax-M3", "MiniMax-M3[1m]", "MiniMax-M2.7", "MiniMax-M2.7-highspeed", "MiniMax-M2"],
    directModelsUrl: "https://api.minimax.io/v1/models",
    protocol: 'openai',
  },
  {
    id: 'qwen',
    label: "Qwen (DashScope)",
    defaultModel: "qwen3-max",
    models: ["qwen3-max", "qwen3-plus", "qwen3-turbo", "qwen3-coder-plus", "qwen-max", "qwen-plus"],
    directModelsUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1/models",
    protocol: 'openai',
  },
  {
    id: 'gemini',
    label: "Gemini (Google)",
    defaultModel: "gemini-3-pro-preview",
    models: ["gemini-3-pro-preview", "gemini-3-flash-preview", "gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.0-flash"],
    directModelsUrl: "https://generativelanguage.googleapis.com/v1beta/models",
    protocol: 'gemini',
  },
  {
    id: 'groq',
    label: "Groq",
    defaultModel: "llama-3.3-70b-versatile",
    models: ["llama-3.1-8b-instant", "llama-3.3-70b-versatile", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "openai/gpt-oss-safeguard-20b", "qwen/qwen3.6-27b"],
    directModelsUrl: "https://api.groq.com/openai/v1/models",
    protocol: 'openai',
  },
  {
    id: 'xai',
    label: "xAI (Grok)",
    defaultModel: "grok-4.6",
    models: ["grok-4.6", "grok-4.3", "grok-4", "grok-4-fast-reasoning", "grok-4-fast-non-reasoning", "grok-build-0.1"],
    directModelsUrl: "https://api.x.ai/v1/models",
    protocol: 'openai',
  },
  {
    id: 'mistral',
    label: "Mistral",
    defaultModel: "mistral-large-latest",
    models: ["codestral-latest", "devstral-2512", "devstral-latest", "devstral-medium-2507", "devstral-medium-latest", "devstral-small-2505", "devstral-small-2507", "labs-devstral-small-2512", "magistral-medium-latest", "magistral-small", "ministral-3b-latest", "ministral-8b-latest", "mistral-large-2411", "mistral-large-2512", "mistral-large-latest", "mistral-medium-2505", "mistral-medium-2508", "mistral-medium-2604", "mistral-medium-3.5", "mistral-medium-latest", "mistral-nemo", "mistral-small-2506", "mistral-small-2603", "mistral-small-latest", "open-mistral-7b", "open-mistral-nemo", "open-mixtral-8x22b", "open-mixtral-8x7b", "pixtral-12b", "pixtral-large-latest"],
    directModelsUrl: "https://api.mistral.ai/v1/models",
    protocol: 'openai',
  },
  {
    id: 'moonshotai',
    label: "Moonshot AI (intl)",
    defaultModel: "kimi-k2.6",
    models: ["kimi-k2-0711-preview", "kimi-k2-0905-preview", "kimi-k2-thinking", "kimi-k2-thinking-turbo", "kimi-k2-turbo-preview", "kimi-k2.5", "kimi-k2.6", "kimi-k2.7-code", "kimi-k2.7-code-highspeed", "kimi-k3"],
    directModelsUrl: "https://api.moonshot.ai/v1/models",
    protocol: 'openai',
  },
  {
    id: 'moonshotai-cn',
    label: "Moonshot AI (CN)",
    defaultModel: "kimi-k2.6",
    models: ["kimi-k2-0711-preview", "kimi-k2-0905-preview", "kimi-k2-thinking", "kimi-k2-thinking-turbo", "kimi-k2-turbo-preview", "kimi-k2.5", "kimi-k2.6", "kimi-k2.7-code", "kimi-k2.7-code-highspeed", "kimi-k3"],
    directModelsUrl: "https://api.moonshot.cn/v1/models",
    protocol: 'openai',
  },
  {
    id: 'together',
    label: "Together AI",
    defaultModel: "deepseek-ai/DeepSeek-V4-Flash-0731",
    models: ["MiniMaxAI/MiniMax-M2.7", "MiniMaxAI/MiniMax-M3", "Qwen/Qwen2.5-7B-Instruct-Turbo", "Qwen/Qwen3.5-9B", "Qwen/Qwen3.6-Plus", "Qwen/Qwen3.7-Max", "deepseek-ai/DeepSeek-V4-Flash-0731", "deepseek-ai/DeepSeek-V4-Pro", "google/gemma-4-31B-it", "meta-llama/Llama-3.3-70B-Instruct-Turbo", "moonshotai/Kimi-K2.6", "moonshotai/Kimi-K2.7-Code", "moonshotai/Kimi-K3", "nvidia/nemotron-3-ultra-550b-a55b", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "thinkingmachines/Inkling", "zai-org/GLM-5.2"],
    directModelsUrl: "https://api.together.xyz/v1/models",
    protocol: 'openai',
  },
  {
    id: 'nvidia',
    label: "NVIDIA NIM",
    defaultModel: "meta/llama-3.3-70b-instruct",
    models: ["google/gemma-3-12b-it", "google/gemma-3-4b-it", "meta/llama-3.1-70b-instruct", "meta/llama-3.1-8b-instruct", "meta/llama-3.2-11b-vision-instruct", "meta/llama-3.2-90b-vision-instruct", "meta/llama-3.3-70b-instruct", "minimaxai/minimax-m3", "mistralai/mistral-7b-instruct-v0.3", "moonshotai/kimi-k2.6", "nvidia/cosmos-reason2-8b", "nvidia/llama-3.1-nemotron-70b-instruct", "nvidia/llama-3.1-nemotron-nano-8b-v1", "nvidia/llama-3.1-nemotron-nano-vl-8b-v1", "nvidia/llama-3.1-nemotron-ultra-253b-v1", "nvidia/llama-3.3-nemotron-super-49b-v1", "nvidia/llama-3.3-nemotron-super-49b-v1.5", "nvidia/nemotron-3-nano-30b-a3b", "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "nvidia/nemotron-3-super-120b-a12b", "nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia/nemotron-nano-12b-v2-vl", "nvidia/nvidia-nemotron-nano-9b-v2", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "poolside/laguna-xs-2.1", "stepfun-ai/step-3.7-flash", "thinkingmachines/inkling", "z-ai/glm-5.2"],
    directModelsUrl: "https://integrate.api.nvidia.com/v1/models",
    protocol: 'openai',
  },
  {
    id: 'fireworks',
    label: "Fireworks AI",
    defaultModel: "accounts/fireworks/models/gpt-oss-120b",
    models: ["accounts/fireworks/models/deepseek-v4-flash", "accounts/fireworks/models/deepseek-v4-flash-0731", "accounts/fireworks/models/deepseek-v4-pro", "accounts/fireworks/models/deepseek-v4-pro-0813", "accounts/fireworks/models/gpt-oss-120b", "accounts/fireworks/models/gpt-oss-20b", "accounts/fireworks/models/inkling", "accounts/fireworks/models/kimi-k2p6", "accounts/fireworks/models/kimi-k2p7-code", "accounts/fireworks/models/minimax-m2p7", "accounts/fireworks/models/minimax-m3", "accounts/fireworks/models/muse-glimmer-30b", "accounts/fireworks/models/nemotron-3-ultra-nvfp4", "accounts/fireworks/models/nemotron-lightning-3p5-30b-a3b", "accounts/fireworks/models/qwen3p7-plus", "accounts/fireworks/models/qwen3p8-max", "accounts/fireworks/routers/kimi-k2p6-fast", "accounts/fireworks/routers/kimi-k2p6-turbo", "accounts/fireworks/routers/kimi-k2p7-code-fast"],
    directModelsUrl: "https://api.fireworks.ai/inference/v1/models",
    protocol: 'openai',
  },
  {
    id: 'cerebras',
    label: "Cerebras",
    defaultModel: "gpt-oss-120b",
    models: ["gemma-4-31b", "gpt-oss-120b", "zai-glm-4.7"],
    directModelsUrl: "https://api.cerebras.ai/v1/models",
    protocol: 'openai',
  },
  {
    id: 'huggingface',
    label: "Hugging Face",
    defaultModel: "deepseek-ai/DeepSeek-V4-Flash",
    models: ["MiniMaxAI/MiniMax-M2", "MiniMaxAI/MiniMax-M2.1", "MiniMaxAI/MiniMax-M2.5", "MiniMaxAI/MiniMax-M2.7", "MiniMaxAI/MiniMax-M3", "Qwen/Qwen2.5-Coder-32B-Instruct", "Qwen/Qwen3-235B-A22B", "Qwen/Qwen3-235B-A22B-Instruct-2507", "Qwen/Qwen3-235B-A22B-Thinking-2507", "Qwen/Qwen3-30B-A3B", "Qwen/Qwen3-32B", "Qwen/Qwen3-Coder-30B-A3B-Instruct", "Qwen/Qwen3-Coder-480B-A35B-Instruct", "Qwen/Qwen3-Coder-Next", "Qwen/Qwen3-Next-80B-A3B-Instruct", "Qwen/Qwen3-Next-80B-A3B-Thinking", "Qwen/Qwen3.5-122B-A10B", "Qwen/Qwen3.5-27B", "Qwen/Qwen3.5-35B-A3B", "Qwen/Qwen3.5-397B-A17B", "Qwen/Qwen3.5-9B", "Qwen/Qwen3.6-27B", "Qwen/Qwen3.6-35B-A3B", "XiaomiMiMo/MiMo-V2-Flash", "XiaomiMiMo/MiMo-V2.5", "XiaomiMiMo/MiMo-V2.5-Pro", "deepseek-ai/DeepSeek-R1", "deepseek-ai/DeepSeek-R1-0528", "deepseek-ai/DeepSeek-V3", "deepseek-ai/DeepSeek-V3-0324", "deepseek-ai/DeepSeek-V3.1", "deepseek-ai/DeepSeek-V3.2", "deepseek-ai/DeepSeek-V4-Flash", "deepseek-ai/DeepSeek-V4-Flash-0731", "deepseek-ai/DeepSeek-V4-Pro", "google/gemma-4-26B-A4B-it", "google/gemma-4-31B-it", "meta-llama/Llama-3.1-8B-Instruct", "meta-llama/Llama-3.3-70B-Instruct", "moonshotai/Kimi-K2-Instruct", "moonshotai/Kimi-K2-Instruct-0905", "moonshotai/Kimi-K2-Thinking", "moonshotai/Kimi-K2.5", "moonshotai/Kimi-K2.6", "moonshotai/Kimi-K2.7-Code", "moonshotai/Kimi-K3", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "stepfun-ai/Step-3.5-Flash", "stepfun-ai/Step-3.7-Flash", "tencent/Hy3", "thinkingmachines/Inkling", "thinkingmachines/Inkling-Small", "zai-org/GLM-4.5", "zai-org/GLM-4.5-Air", "zai-org/GLM-4.5V", "zai-org/GLM-4.6", "zai-org/GLM-4.7", "zai-org/GLM-4.7-Flash", "zai-org/GLM-5", "zai-org/GLM-5.1", "zai-org/GLM-5.2"],
    directModelsUrl: "https://router.huggingface.co/v1/models",
    protocol: 'openai',
  },
  {
    id: 'zai',
    label: "Z.AI Coding Plan",
    defaultModel: "glm-5.2",
    models: ["glm-4.7", "glm-5-turbo", "glm-5.2", "glm-5.2-highspeed", "glm-5.3"],
    directModelsUrl: "https://api.z.ai/api/coding/paas/v4/models",
    protocol: 'openai',
  },
  {
    id: 'zai-coding-cn',
    label: "Z.AI Coding CN",
    defaultModel: "glm-5.2",
    models: ["glm-4.7", "glm-5-turbo", "glm-5.2", "glm-5.2-highspeed", "glm-5.3"],
    directModelsUrl: "https://open.bigmodel.cn/api/coding/paas/v4/models",
    protocol: 'openai',
  },
  {
    id: 'kimi-coding',
    label: "Kimi For Coding",
    defaultModel: "kimi-for-coding",
    models: ["k3", "k3-256k", "kimi-for-coding", "kimi-for-coding-highspeed"],
    directModelsUrl: "https://api.kimi.com/coding/v1/models",
    protocol: 'anthropic',
  },
  {
    id: 'minimax-coding',
    label: "MiniMax Token Plan (CN)",
    defaultModel: "MiniMax-M3",
    models: ["MiniMax-M3", "MiniMax-M3[1m]", "MiniMax-M2.7", "MiniMax-M2.7-highspeed", "MiniMax-M2"],
    directModelsUrl: "https://api.minimax.cn/anthropic/v1/models",
    protocol: 'anthropic',
  },
  {
    id: 'minimax-coding-intl',
    label: "MiniMax Token Plan (Intl)",
    defaultModel: "MiniMax-M3",
    models: ["MiniMax-M3", "MiniMax-M3[1m]", "MiniMax-M2.7", "MiniMax-M2.7-highspeed", "MiniMax-M2"],
    directModelsUrl: "https://api.minimax.io/anthropic/v1/models",
    protocol: 'anthropic',
  },
  {
    id: 'vercel-ai-gateway',
    label: "Vercel AI Gateway",
    defaultModel: "anthropic/claude-sonnet-4-6",
    models: ["anthropic/claude-sonnet-4-6", "anthropic/claude-sonnet-4-5", "anthropic/claude-sonnet-5", "anthropic/claude-opus-4-8", "anthropic/claude-opus-4-6", "anthropic/claude-opus-4-5", "anthropic/claude-haiku-4.5", "anthropic/claude-fable-5", "openai/gpt-5.2", "openai/gpt-5.2-codex", "openai/gpt-5.1-codex", "openai/gpt-5", "openai/gpt-5-mini", "openai/gpt-4o", "openai/gpt-4o-mini", "openai/gpt-4.1", "openai/gpt-oss-120b", "openai/gpt-oss-20b", "openai/o3", "openai/o4-mini", "zai/glm-5.2", "zai/glm-5.1", "zai/glm-5", "zai/glm-5-turbo", "zai/glm-4.7", "zai/glm-4.6", "deepseek/deepseek-v4-pro", "deepseek/deepseek-v4-flash", "deepseek/deepseek-v3.2", "moonshotai/kimi-k3", "moonshotai/kimi-k3-fast", "moonshotai/kimi-k2.6", "xai/grok-4.6", "xai/grok-4.3"],
    directModelsUrl: "",
    protocol: 'anthropic',
  },
  {
    id: 'ant-ling',
    label: "Ant Ling",
    defaultModel: "Ling-2.6-1T",
    models: ["Ling-2.6-1T", "Ling-2.6-flash", "Ring-2.6-1T"],
    directModelsUrl: "https://api.ant-ling.com/v1/models",
    protocol: 'openai',
  },
  {
    id: 'qwen-token-plan',
    label: "Qwen Token Plan",
    defaultModel: "qwen3.7-max",
    models: ["MiniMax-M2.5", "deepseek-v3.2", "deepseek-v4-flash", "deepseek-v4-flash-0731", "deepseek-v4-pro", "glm-5", "glm-5.1", "glm-5.2", "kimi-k2.5", "kimi-k2.6", "kimi-k2.7-code", "qwen3.6-flash", "qwen3.6-plus", "qwen3.7-max", "qwen3.7-plus", "qwen3.8-max"],
    directModelsUrl: "https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/models",
    protocol: 'openai',
  },
  {
    id: 'qwen-token-plan-cn',
    label: "Qwen Token Plan CN",
    defaultModel: "qwen3.7-max",
    models: ["MiniMax-M2.5", "deepseek-v3.2", "deepseek-v4-flash", "deepseek-v4-flash-0731", "deepseek-v4-pro", "glm-5", "glm-5.1", "glm-5.2", "kimi-k2.5", "kimi-k2.6", "kimi-k2.7-code", "qwen3.6-flash", "qwen3.6-plus", "qwen3.7-max", "qwen3.7-plus", "qwen3.8-max"],
    directModelsUrl: "https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/models",
    protocol: 'openai',
  },
  {
    id: 'xiaomi',
    label: "Xiaomi MiMo",
    defaultModel: "mimo-v2.5-pro",
    models: ["mimo-v2-flash", "mimo-v2-omni", "mimo-v2-pro", "mimo-v2.5", "mimo-v2.5-pro", "mimo-v2.5-pro-ultraspeed"],
    directModelsUrl: "https://api.xiaomimimo.com/v1/models",
    protocol: 'openai',
  },
  {
    id: 'xiaomi-token-plan-ams',
    label: "Xiaomi Token Plan (AMS)",
    defaultModel: "mimo-v2.5-pro",
    models: ["mimo-v2-pro", "mimo-v2.5", "mimo-v2.5-pro"],
    directModelsUrl: "https://token-plan-ams.xiaomimimo.com/v1/models",
    protocol: 'openai',
  },
  {
    id: 'xiaomi-token-plan-sgp',
    label: "Xiaomi Token Plan (SGP)",
    defaultModel: "mimo-v2.5-pro",
    models: ["mimo-v2-pro", "mimo-v2.5", "mimo-v2.5-pro"],
    directModelsUrl: "https://token-plan-sgp.xiaomimimo.com/v1/models",
    protocol: 'openai',
  },
  {
    id: 'xiaomi-token-plan-cn',
    label: "Xiaomi Token Plan (CN)",
    defaultModel: "mimo-v2.5-pro",
    models: ["mimo-v2-pro", "mimo-v2.5", "mimo-v2.5-pro"],
    directModelsUrl: "https://token-plan-cn.xiaomimimo.com/v1/models",
    protocol: 'openai',
  },
];

export const PROVIDER_IDS = PROVIDER_CATALOG.map((p) => p.id);

// Legacy id → canonical id. Saved auth states from older builds keep
// working: migrate on read so an old provider value never dead-ends.
// Keys are RETIRED ids — deliberately outside the ProviderName union,
// hence the string index rather than Partial<Record<ProviderName, …>>.
export const PROVIDER_MIGRATIONS: Readonly<Record<string, ProviderName>> = {
  moonshot: 'moonshotai-cn', // 2.0.5: renamed to match the dsh catalog
};

/** Map a possibly-stale saved provider id to its current canonical id. */
export function migrateProvider(p: ProviderName): ProviderName {
  return PROVIDER_MIGRATIONS[p as string] ?? p;
}
