// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
// Alibaba Qwen (DashScope OpenAI-compatible mode).
import { parseSSE } from '../stream.js';
import { estimateCost } from '../../cost/pricing.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';
import { resolveRequestCfg } from './cfg.js';
import type { LLMProvider, StreamChunk, ChatMessage } from './types.js';

const ENDPOINT = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';

export const qwenProvider: LLMProvider = {
  name: 'qwen',
  defaultModel: providerConfig.qwen.default,

  async *streamChat({ systemPrompt, userContent, model, apiKey, signal }): AsyncGenerator<StreamChunk> {
    // 1.0.25: Qwen3.x commercial models default to thinking ON (DashScope
    // doc) — enable_thinking:false comes from providers.json via
    // resolveRequestCfg so desktop matches the PHP proxy (坑61).
    const cfg = resolveRequestCfg('qwen', model);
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
      throw new Error(`${res.status} ${err?.error?.message ?? err?.message ?? res.statusText}`);
    }

    let promptTokens = 0;
    let completionTokens = 0;

    for await (const evt of parseSSE(res.body as any)) {
      const choice = evt?.choices?.[0] ?? {};
      const reasoning = choice?.delta?.reasoning_content ?? '';
      if (reasoning) yield { delta: '', thinking: reasoning };
      const delta = choice?.delta?.content ?? '';
      if (delta) yield { delta };
      if (evt?.usage) {
        promptTokens = evt.usage.prompt_tokens ?? 0;
        completionTokens = evt.usage.completion_tokens ?? 0;
      }
    }

    yield {
      delta: '',
      usage: {
        provider: 'qwen',
        model,
        promptTokens,
        completionTokens,
        costUsd: estimateCost('qwen', model, promptTokens, completionTokens),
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
