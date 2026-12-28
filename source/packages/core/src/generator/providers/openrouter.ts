// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import { parseSSE } from '../stream.js';
import { estimateCost } from '../../cost/pricing.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';
import { resolveRequestCfg } from './cfg.js';
import type { LLMProvider, StreamChunk, ChatMessage } from './types.js';

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

export const openrouterProvider: LLMProvider = {
  name: 'openrouter',
  defaultModel: providerConfig.openrouter.default,

  async *streamChat({ systemPrompt, userContent, model, apiKey, signal }): AsyncGenerator<StreamChunk> {
    // maxTokens/extraBody from providers.json via resolveRequestCfg (坑61).
    // No entry sets them for openrouter today — model names here are
    // vendor-prefixed routes; a per-model modelOverrides entry is the path
    // if a specific route needs reasoning params.
    const cfg = resolveRequestCfg('openrouter', model);
    const body = {
      model,
      stream: true,
      ...(cfg.maxTokens ? { max_tokens: cfg.maxTokens } : {}),
      ...(cfg.extraBody ?? {}),
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent.map(toOpenAIContent) },
      ],
    };

    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': 'https://brickslikeme.com',
        'X-Title': 'Bricks Likeme',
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
        provider: 'openrouter',
        model,
        promptTokens,
        completionTokens,
        costUsd: estimateCost('openrouter', model, promptTokens, completionTokens),
      },
    };
  },
};

function toOpenAIContent(c: ChatMessage['content'][number]) {
  if (c.type === 'text') return { type: 'text', text: c.text };
  return { type: 'image_url', image_url: { url: `data:${c.image.mimeType};base64,${c.image.base64}` } };
}

async function safeJson(res: Response): Promise<any> {
  try { return await res.json(); } catch { return undefined; }
}
