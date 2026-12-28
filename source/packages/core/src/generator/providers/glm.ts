// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
// Zhipu GLM uses an OpenAI-compatible API.
import { parseSSE } from '../stream.js';
import { estimateCost } from '../../cost/pricing.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';
import { resolveRequestCfg } from './cfg.js';
import type { LLMProvider, StreamChunk, ChatMessage } from './types.js';

const ENDPOINT = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';

export const glmProvider: LLMProvider = {
  name: 'glm',
  defaultModel: providerConfig.glm.default,

  async *streamChat({ systemPrompt, userContent, model, apiKey, signal }): AsyncGenerator<StreamChunk> {
    // maxTokens/extraBody from providers.json (坑61 single source, shared with
    // the PHP proxy). 1.0.24: GLM entries gained `thinking: disabled` there —
    // live GLM 5.2 sections ran past the Cloudflare ~100s ceiling (D3 batch).
    // 1.0.25: resolveRequestCfg layers per-model modelOverrides on top.
    const cfg = resolveRequestCfg('glm', model);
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

    const res = await fetch(ENDPOINT, {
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
        provider: 'glm',
        model,
        promptTokens,
        completionTokens,
        costUsd: estimateCost('glm', model, promptTokens, completionTokens),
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
