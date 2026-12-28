// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
export type ProviderName =
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'deepseek'
  | 'glm'
  | 'minimax'
  | 'minimax-intl'
  | 'minimax-coding'
  | 'minimax-coding-intl'
  | 'qwen'
  | 'gemini'
  | 'groq'
  | 'xai'
  | 'mistral'
  | 'moonshotai'
  | 'moonshotai-cn'
  | 'together'
  | 'nvidia'
  | 'fireworks'
  | 'cerebras'
  | 'huggingface'
  | 'zai'
  | 'zai-coding-cn'
  | 'kimi-coding'
  | 'vercel-ai-gateway'
  | 'ant-ling'
  | 'qwen-token-plan'
  | 'qwen-token-plan-cn'
  | 'xiaomi'
  | 'xiaomi-token-plan-ams'
  | 'xiaomi-token-plan-sgp'
  | 'xiaomi-token-plan-cn';
// 2026-08-29 (2.0.5): the provider list is aligned with the dsh catalog
// (@earendil-works/pi-ai) — coding-plan endpoints included. 'moonshot' was
// renamed to 'moonshotai-cn'; saved ids are migrated on read (see
// provider-catalog.generated.ts). Keep in sync with providers.json (30 ids
// since 2.0.5.6: minimax CN + international are separate accounts/endpoints)
// — the gen-provider-config.mjs build fails on drift.

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; image: { base64: string; mimeType: string } }
  >;
}

export interface StreamChunk {
  delta: string;
  thinking?: string;
  usage?: TokenUsage;
}

export interface TokenUsage {
  provider: ProviderName;
  model: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
}

export interface LLMProvider {
  name: ProviderName;
  defaultModel: string;
  streamChat(params: {
    systemPrompt: string;
    userContent: ChatMessage['content'];
    model: string;
    apiKey: string;
    signal?: AbortSignal;
  }): AsyncGenerator<StreamChunk>;
}
