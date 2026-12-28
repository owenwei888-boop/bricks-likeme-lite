// SPDX-License-Identifier: GPL-2.0-or-later.
// Part of the Bricks Likeme project.
// Shared implementation for providers that speak the PLAIN OpenAI
// chat-completions protocol with Bearer auth and no extra quirks
// (no attribution headers, no reasoning_content channel, native
// stream_options.include_usage). Each thin wrapper module (groq.ts, xai.ts,
// …) supplies only its name, endpoint and default model — the 1.9.8-era
// providers (glm/qwen/minimax/openrouter) predate this factory and keep
// their own modules because each carries a quirk.
import { parseSSE } from '../stream.js';
import { estimateCost } from '../../cost/pricing.js';
// maxTokens/extraBody come from providers.json so desktop matches the PHP
// proxy (坑61 single source of truth). resolveRequestCfg layers per-model
// modelOverrides on top — 1.0.25: moonshotai/qwen/token-plan entries rely
// on it (kimi-k2.6 thinking:disabled, kimi-k2.7-code must NOT receive it;
// token-plan third-party models must not see Qwen's enable_thinking).
import { resolveRequestCfg } from './cfg.js';
import type { LLMProvider, StreamChunk, ChatMessage, ProviderName } from './types.js';

export function openAICompatibleProvider(name: ProviderName, endpoint: string, defaultModel: string): LLMProvider {
  return {
    name,
    defaultModel,

    async *streamChat({ systemPrompt, userContent, model, apiKey, signal }): AsyncGenerator<StreamChunk> {
      const cfg = resolveRequestCfg(name, model);
      const body = {
        model,
        stream: true,
        stream_options: { include_usage: true },
        ...(cfg.maxTokens ? { max_tokens: cfg.maxTokens } : {}),
        ...(cfg.extraBody ?? {}),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent.map(toOpenAIContent) },
        ],
      };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal,
      });

      if (!res.ok) {
        const err = await safeJson(res);
        throw new Error(`${res.status} ${err?.error?.message ?? res.statusText}`);
      }

      let promptTokens = 0;
      let completionTokens = 0;

      for await (const evt of parseSSE(res.body as any)) {
        const delta = evt?.choices?.[0]?.delta?.content ?? '';
        if (delta) yield { delta };
        if (evt?.usage) {
          promptTokens = evt.usage.prompt_tokens ?? 0;
          completionTokens = evt.usage.completion_tokens ?? 0;
        }
      }

      yield {
        delta: '',
        usage: {
          provider: name,
          model,
          promptTokens,
          completionTokens,
          costUsd: estimateCost(name, model, promptTokens, completionTokens),
        },
      };
    },
  };
}

function toOpenAIContent(c: ChatMessage['content'][number]) {
  if (c.type === 'text') return { type: 'text', text: c.text };
  return { type: 'image_url', image_url: { url: `data:${c.image.mimeType};base64,${c.image.base64}` } };
}

async function safeJson(res: Response): Promise<any> {
  try { return await res.json(); } catch { return undefined; }
}
