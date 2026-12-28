// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
// Google Gemini — native v1beta streaming generateContent API.
// SSE chunks carry candidates[0].content.parts[].text and usageMetadata.
import { parseSSE } from '../stream.js';
import { estimateCost } from '../../cost/pricing.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';
import type { LLMProvider, StreamChunk, ChatMessage } from './types.js';

export const geminiProvider: LLMProvider = {
  name: 'gemini',
  defaultModel: providerConfig.gemini.default,

  async *streamChat({ systemPrompt, userContent, model, apiKey, signal }): AsyncGenerator<StreamChunk> {
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

    const parts = userContent.map((c) =>
      c.type === 'text'
        ? { text: c.text }
        : { inlineData: { mimeType: c.image.mimeType, data: c.image.base64 } },
    );

    const body = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts }],
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });

    if (!res.ok) {
      const err = await safeJson(res);
      throw new Error(`${res.status} ${err?.error?.message ?? res.statusText}`);
    }

    let promptTokens = 0;
    let completionTokens = 0;

    // Reuse the shared SSE parser — `alt=sse` makes Gemini's stream the same
    // `data: {...}\n\n` framing as the OpenAI-compatible providers.
    for await (const evt of parseSSE(res.body as any)) {
      for (const part of evt?.candidates?.[0]?.content?.parts ?? []) {
        const text = part?.text ?? '';
        if (text) yield { delta: text };
      }
      if (evt?.usageMetadata) {
        promptTokens = evt.usageMetadata.promptTokenCount ?? 0;
        completionTokens = evt.usageMetadata.candidatesTokenCount ?? 0;
      }
    }

    yield {
      delta: '',
      usage: {
        provider: 'gemini',
        model,
        promptTokens,
        completionTokens,
        costUsd: estimateCost('gemini', model, promptTokens, completionTokens),
      },
    };
  },
};

async function safeJson(res: Response): Promise<any> {
  try { return await res.json(); } catch { return undefined; }
}
