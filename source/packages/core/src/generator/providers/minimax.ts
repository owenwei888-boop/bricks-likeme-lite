// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
// MiniMax uses an OpenAI-compatible API. Some models interleave a reasoning
// field (`reasoning_content`) before the final answer — surface it as the
// thinking channel so the UI can show it without polluting generated JSON.
//
// Two entries share this implementation (2.0.5.6): CN (api.minimax.chat) and
// International (api.minimax.io) are separate accounts with separate keys —
// same wire protocol, different domains.
import { parseSSE } from '../stream.js';
import { estimateCost } from '../../cost/pricing.js';
// Default models come from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literals here would silently drift from PHP.
import providerConfig from '../../providers.json';
import { resolveRequestCfg } from './cfg.js';
import type { LLMProvider, StreamChunk, ChatMessage } from './types.js';

function minimaxAt(name: 'minimax' | 'minimax-intl', endpoint: string): LLMProvider {
  return {
    name,
    defaultModel: providerConfig[name].default,

    async *streamChat({ systemPrompt, userContent, model, apiKey, signal }): AsyncGenerator<StreamChunk> {
      // maxTokens/extraBody come from providers.json so desktop matches the
      // PHP proxy (坑61 single source of truth). Without them the server
      // default applies: M-series reasoning burns the output budget on
      // hidden thinking before the first content token, and every long
      // section dies with finish_reason "length" (live-diagnosed 2026-08-30
      // — the batch-quality report that started 2.0.5.12). 1.0.25:
      // resolveRequestCfg layers per-model modelOverrides on top.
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
        throw new Error(`${res.status} ${err?.error?.message ?? err?.base_resp?.status_message ?? res.statusText}`);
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
          provider: name,
          model,
          promptTokens,
          completionTokens,
          // Both entries price off the MiniMax table — intl per-token rates
          // match CN for the M-series (estimateCost returns 0 for unknown
          // model ids, so a missing row degrades to free, not a crash).
          costUsd: estimateCost('minimax', model, promptTokens, completionTokens),
        },
      };
    },
  };
}

export const minimaxProvider = minimaxAt('minimax', 'https://api.minimax.chat/v1/text/chatcompletion_v2');
export const minimaxIntlProvider = minimaxAt('minimax-intl', 'https://api.minimax.io/v1/text/chatcompletion_v2');

function toOpenAIContent(c: ChatMessage['content'][number]) {
  if (c.type === 'text') return { type: 'text', text: c.text };
  return { type: 'image_url', image_url: { url: `data:${c.image.mimeType};base64,${c.image.base64}` } };
}

async function safeJson(res: Response): Promise<any> {
  try { return await res.json(); } catch { return undefined; }
}
