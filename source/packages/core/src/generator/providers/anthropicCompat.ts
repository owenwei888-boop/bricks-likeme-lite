// SPDX-License-Identifier: GPL-2.0-or-later.
// Part of the Bricks Likeme project.
// Shared implementation for providers that speak the Anthropic Messages
// protocol with dual auth (x-api-key + Authorization: Bearer, same value —
// see the header block below) — Anthropic itself plus the Anthropic-
// compatible coding-plan gateways added in the 2.0.5 dsh alignment pass
// (Kimi For Coding at api.kimi.com/coding, Vercel AI Gateway). Each thin
// wrapper module supplies only its name, endpoint and default model.
import { parseSSE } from '../stream.js';
import { estimateCost } from '../../cost/pricing.js';
import type { LLMProvider, StreamChunk, ProviderName } from './types.js';

export function anthropicCompatibleProvider(
  name: ProviderName,
  endpoint: string,
  defaultModel: string,
  // Per-provider ceiling from providers.json (the same value the PHP proxy
  // reads via request_cfg). MiniMax-M3 burns 7-8k tokens on hidden thinking
  // first, so the old flat 8192 produced finish_reason "length" with an
  // EMPTY completion on that provider; callers that don't pass a ceiling
  // (anthropic itself, kimi-coding, vercel-ai-gateway) keep the 8192 default.
  maxTokens: number = 8192,
): LLMProvider {
  return {
    name,
    defaultModel,

    async *streamChat({ systemPrompt, userContent, model, apiKey, signal }): AsyncGenerator<StreamChunk> {
      const isMiniMaxCoding = name === 'minimax-coding' || name === 'minimax-coding-intl';
      const body: Record<string, unknown> = {
        model,
        max_tokens: maxTokens,
        stream: true,
        ...(systemPrompt
          ? {
            system: [{
              type: 'text',
              text: systemPrompt,
              cache_control: { type: 'ephemeral' },
            }],
          }
          : {}),
        ...(isMiniMaxCoding ? { thinking: { type: 'disabled' } } : {}),
        messages: [{
          role: 'user',
          content: userContent.map((c) =>
            c.type === 'text'
              ? { type: 'text', text: c.text }
              : { type: 'image', source: { type: 'base64', media_type: c.image.mimeType, data: c.image.base64 } },
          ),
        }],
      };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          // Some Anthropic-compatible gateways (MiniMax Token Plan) document
          // ANTHROPIC_AUTH_TOKEN (Bearer) auth — send both flavours.
          'Authorization': `Bearer ${apiKey}`,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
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
        if (evt?.type === 'content_block_delta' && evt.delta?.text) {
          yield { delta: evt.delta.text };
        } else if (evt?.type === 'thinking_delta' && evt.delta?.thinking) {
          yield { delta: '', thinking: evt.delta.thinking };
        } else if (evt?.type === 'message_delta' && evt.usage) {
          completionTokens = evt.usage.output_tokens ?? completionTokens;
        } else if (evt?.type === 'message_start' && evt.message?.usage) {
          promptTokens = evt.message.usage.input_tokens ?? 0;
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

async function safeJson(res: Response): Promise<any> {
  try { return await res.json(); } catch { return undefined; }
}
