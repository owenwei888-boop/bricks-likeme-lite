// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import { useCallback, useRef, useState } from 'react';
import {
  generate as coreGenerate,
  getSystemPrompt,
  coerceCommonMistakes,
  normalizeIds,
  nonceGlobalClassNames,
  repairResponsive,
  validate,
  extractJSON,
  repairJSON,
  applyMergedObjectSplit,
  type GenerateOptions,
  type GenerateEvent,
  type ProviderName,
} from '@bricks-likeme/core';
import { proxyGenerate } from '../lib/proxy-generate.js';

// Compile-time lite flag (see globals.d.ts) — gates the token-limit
// coaching copy: lite points at the Pro upgrade for batch generation.
declare const BP_LITE: boolean | undefined;

export interface GenerateParams extends Omit<GenerateOptions, 'apiKey' | 'provider' | 'model'> {
  prompt: string;
  apiKey: string;
  provider: GenerateOptions['provider'];
  model?: string;
  /** Optional system prompt override (e.g. Pro single-section fast-path uses
   *  SECTION_SYSTEM_PROMPT; Lite / reference-image defaults to compact getSystemPrompt()). */
  systemPrompt?: string;
}

export interface UseGenerateApi {
  run: (params: GenerateParams) => Promise<GenerateEvent>;
  cancel: () => void;
  /** Re-sync displayed/copyable JSON after post-generation in-place mutations
   *  such as `auditMobileOverflow()`. */
  syncResult: (doc: unknown) => void;
  isProcessing: boolean;
  thinking: string;
  codeBuffer: string;
  status: string;
  reset: () => void;
}

interface WindowWithProxyConfig extends Window {
  bricksLikemeConfig?: {
    proxyUrl?: string;
    nonce?: string;
  };
}

function readProxyConfig(): { proxyUrl?: string; nonce?: string } {
  if (typeof window === 'undefined') return {};
  const w = window as WindowWithProxyConfig;
  return {
    proxyUrl: w.bricksLikemeConfig?.proxyUrl,
    nonce: w.bricksLikemeConfig?.nonce,
  };
}

export function useGenerate(): UseGenerateApi {
  const [isProcessing, setProcessing] = useState(false);
  const [thinking, setThinking] = useState('');
  const [codeBuffer, setCode] = useState('');
  const [status, setStatus] = useState('');
  const controllerRef = useRef<AbortController | null>(null);
  // Monotonic generation id — bumped each time run() starts. Used to detect
  // when a newer generate has superseded us: if so, the older finally block
  // must NOT clear isProcessing (the user is still waiting on the newer one).
  const genIdRef = useRef(0);

  const reset = useCallback(() => {
    setThinking(''); setCode(''); setStatus('');
  }, []);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    setProcessing(false);
  }, []);

  const syncResult = useCallback((doc: unknown) => {
    const outJson = JSON.stringify(doc);
    setCode(outJson);
    setThinking((prev) => {
      const marker = '\n\n━━━ Generated JSON ━━━\n';
      const idx = prev.indexOf(marker);
      if (idx === -1) return prev;
      return prev.slice(0, idx) + marker + outJson;
    });
  }, []);

  const run = useCallback(async (params: GenerateParams): Promise<GenerateEvent> => {
    const myGenId = ++genIdRef.current;
    setProcessing(true);
    reset();
    controllerRef.current = new AbortController();
    let finalEvent: GenerateEvent = { type: 'error', message: 'No events received' };

    const { proxyUrl, nonce } = readProxyConfig();
    const useProxy = !!(proxyUrl && nonce);

    if (useProxy) {
      // ---- PROXY MODE (WP plugin, bypasses Bricks editor CSP) ----
      // Non-streaming: a single round-trip; the user sees "Generating..." until done.
      setStatus('Generating via proxy...');
      setThinking('Sending request to AI provider via WordPress server...');

      try {
        const call = () => proxyGenerate({
          prompt: params.prompt,
          provider: params.provider,
          model: params.model ?? '',
          apiKey: params.apiKey,
          proxyUrl: proxyUrl!,
          nonce: nonce!,
          // 1.0.40: allow caller override (Pro single-section fast-path passes
          // SECTION_SYSTEM_PROMPT); otherwise default to compact getSystemPrompt().
          systemPrompt: params.systemPrompt ?? getSystemPrompt(),
          referenceImage: params.referenceImage,
          // 1.0.22: cancel now aborts the in-flight fetch (the AbortController
          // existed since F7 but was never wired into this call — the browser
          // request and the provider stream burned to completion anyway).
          signal: controllerRef.current?.signal,
        });
        let result = await call();

        // 1.0.22 fast-fail retry (lite's ONLY generation path — batch got its
        // retry in 1.0.21, the single-shot path had nothing): a request the
        // server REFUSED within 10s never generated anything (no token burn),
        // and 5xx/429/network failures are the transient family one re-roll
        // clears. 4xx is deterministic (bad key, short prompt) — retrying it
        // just doubles the noise. Slow failures (10s+) skip the retry: the
        // user has already waited, and a second long attempt deserves an
        // explicit decision, not a silent doubling.
        const transient = result.status === undefined || result.status >= 500 || result.status === 429;
        const fast = result.elapsedS !== undefined && result.elapsedS <= 10;
        if ((!result.ok || !result.content) && transient && fast && !controllerRef.current?.signal?.aborted) {
          setThinking((t) => t + `\n⚠ First attempt was refused after ${result.elapsedS}s (transient server error) — retrying once...`);
          setStatus('Retrying (server refused the first attempt)...');
          result = await call();
        }

        if (!result.ok || !result.content) {
          // The abort surfaces here too, not just in the catch: proxyGenerate
          // swallows the fetch rejection and returns it as {ok:false} — an
          // aborted cancel must not render as a red ❌ error either way.
          if (controllerRef.current?.signal?.aborted) {
            setStatus('Cancelled');
            setThinking((t) => t + '\n■ Cancelled.');
            finalEvent = { type: 'error', message: 'Cancelled' };
            return finalEvent;
          }
          setStatus('Error');
          // || not ??: an empty-string error (HTTP/2 fatal with HTML body)
          // must not render as a bare "❌ " — always say SOMETHING.
          setThinking('❌ ' + (result.error || 'Generation failed'));
          finalEvent = { type: 'error', message: result.error || 'Generation failed' };
          return finalEvent;
        }

        const jsonStr = extractJSON(result.content);
        if (!jsonStr) {
          setStatus('Error');
          setThinking('❌ AI response did not contain valid JSON.\n\nRaw response:\n' + result.content?.slice(0, 500));
          finalEvent = { type: 'error', message: 'Could not extract JSON from AI response' };
          return finalEvent;
        }

        let parsed: any;
        let parsedText = jsonStr;
        try {
          parsed = JSON.parse(parsedText);
        } catch {
          parsedText = repairJSON(jsonStr);
          try {
            parsed = JSON.parse(parsedText);
          } catch (e: any) {
            setStatus('Error');
            // "Unterminated string" / "Unexpected end of JSON" = the output
            // stops mid-stream: the text ends before the JSON closes. That is
            // TRUNCATION, not corruption — with reasoning models (MiniMax
            // M-series, etc.) part of the max_tokens budget is burned on
            // hidden thinking, so the visible JSON gets cut early even when
            // the request itself succeeded. Detect it from the error alone:
            // some providers return finish_reason "stop" on early cuts.
            const msg = e?.message || 'unknown';
            const truncated = /Unterminated string|Unexpected end of JSON/i.test(msg);
            // Token-limit coaching mirrors the 502 split: pro has batch
            // generation (sections are generated one at a time, so "ask
            // for fewer sections" is noise); lite keeps the advice and
            // points at the Pro upgrade for batch. 2.0.5.8: the why-text
            // must reach the THINKING panel too — finalEvent alone meant
            // the user stared at a bare "JSON parse failed" with no cause.
            const why = result.finishReason === 'length' || truncated
              ? (typeof BP_LITE !== 'undefined' && BP_LITE === true
                ? ' — the output was cut off before the JSON finished'
                  + (result.finishReason === 'length' ? ' (finish_reason: length)' : '')
                  + '. Reasoning models burn part of the token budget on hidden thinking; try a shorter page, fewer sections, or a non-reasoning model — or upgrade to Pro for batch generation, which builds long pages one section at a time'
                : ' — the output was cut off before the JSON finished'
                  + (result.finishReason === 'length' ? ' (finish_reason: length)' : '')
                  + '. Reasoning models burn part of the token budget on hidden thinking; try a shorter page, fewer sections, a non-reasoning model, or batch generation, which builds long pages one section at a time')
              // 2.0.5.9: structural corruption (the JSON is complete but
              // malformed) gets the same coaching — long multi-section pages
              // are the dominant producer of it, and the 502 path already
              // coaches; a bare "Expected ',' or '}'" left the user guessing
              // (user report 2026-08-30: TOC blog, position 5671).
              : (typeof BP_LITE !== 'undefined' && BP_LITE === true
                ? ' — the model produced malformed JSON. This usually happens when one prompt asks for many sections at once. Try a shorter prompt (one section at a time) — or upgrade to Pro for batch generation, which builds long pages section by section (brickslikeme.com/lite-upgrade)'
                : ' — the model produced malformed JSON. This usually happens when one prompt asks for many sections at once. Try a shorter prompt (one section at a time), or use batch generation, which builds long pages section by section');
            // Full JSON, not a 500-char teaser: the break usually sits deep
            // in the output, and the full text is what a fix needs (copy it
            // out verbatim). Capped at 60k chars to keep the panel usable.
            setThinking('❌ JSON parse failed: ' + msg + why + '\n\n' + jsonErrorContext(jsonStr, msg) + '\n\nExtracted JSON (full):\n' + jsonStr.slice(0, 60000) + (jsonStr.length > 60000 ? `\n…${jsonStr.length - 60000} more chars truncated` : ''));
            finalEvent = { type: 'error', message: `JSON parse failed: ${msg}${why}` };
            return finalEvent;
          }
        }

        // The merged-objects collapse PARSES as valid JSON (duplicate keys,
        // last wins), so repairJSON never sees it — the page only dies later
        // at schema validation over the collapsed siblings' orphaned children
        // (live 2026-08-31, lite reference-image test: 3 cards → 1). Split on
        // the text level, shared helper with core and batch.
        parsed = applyMergedObjectSplit(parsedText, parsed);

        // Same coercion as core's direct mode — imported, not mirrored, so
        // the two paths can't drift apart again.
        parsed = coerceCommonMistakes(parsed);

        // 2.0.5.15: deterministic responsive repair — same pass the batch
        // driver runs per section. Single-shot pages drift identically
        // (mobile-first bases → desktop renders stacked; unknown suffixes
        // silently dropped by Bricks), and the lite/pro single path deserves
        // the same guarantee (live T1 corpus 2026-08-31). Mutates in place.
        repairResponsive(parsed);

        // Re-id deterministically (core's direct mode does this inside
        // generate()). The model invents mnemonic ids ("hhd1", "prtag") that
        // fail the 6-char rule and kill otherwise excellent pages (user
        // corpus 2026-08-30: tests T2 + T4, both single-shot, both dead on
        // ids alone). Batch is immune — rewriteSectionIds re-ids per section.
        normalizeIds(parsed);
        // 1.0.28 (pitfall 131): salt payload class names per run — a name
        // already registered on the site's class store doesn't re-register,
        // and the live page drops all of its CSS (editor still renders it).
        nonceGlobalClassNames(parsed);
        // Downstream text must reflect the normalized doc: the pasted payload
        // with the model's original ids would still fail in Bricks. Compact —
        // matches what the model's raw text looked like and keeps the
        // clipboard payload small.
        const outJson = JSON.stringify(parsed);

        const validation = validate(parsed);
        if (!validation.ok) {
          setStatus('Error');
          // Same escape door as the parse failure above: show the FULL
          // payload. "content must be an array" with no payload is
          // undiagnosable — the whole point is seeing what the model
          // actually produced so the coercion can be extended.
          // 2.0.5.10: this was the LAST bare failure path. A long
          // multi-section prompt returned a lone heading object with no
          // content wrapper (live 2026-08-30) and the user got four error
          // lines with no cause and no next step — the parse-failure path
          // has coached since 2.0.5.9; validation failures now do too.
          const fragment = !Array.isArray(parsed?.content);
          const what = fragment
            ? 'only a fragment instead of a complete section'
            : 'structurally inconsistent JSON';
          const why = typeof BP_LITE !== 'undefined' && BP_LITE === true
            ? ` — the model returned ${what}. This usually happens when one prompt asks for many sections at once. Try a shorter prompt (one section at a time) — or upgrade to Pro for batch generation, which builds long pages section by section (brickslikeme.com/lite-upgrade)`
            : ` — the model returned ${what}. This usually happens when one prompt asks for many sections at once. Try a shorter prompt (one section at a time), or use batch generation, which builds long pages section by section`;
          setThinking('❌ Schema validation failed:\n' + validation.errors.join('\n')
            + '\n(content is ' + (parsed?.content === undefined ? 'missing' : Array.isArray(parsed.content) ? 'an array' : 'a ' + typeof parsed.content) + ')'
            + why
            + '\n\nExtracted JSON (full):\n' + jsonStr.slice(0, 60000) + (jsonStr.length > 60000 ? `\n…${jsonStr.length - 60000} more chars truncated` : ''));
          finalEvent = {
            type: 'error',
            message: `Schema validation failed: ${validation.errors.join('; ')}${why}`,
          };
          return finalEvent;
        }

        // Warnings are the report channel for non-fatal defects (blank-box
        // containers, inconsistent sibling cards). The batch driver surfaces
        // them per section; this single-shot path used to compute them and
        // throw them away — a regenerated page could ship the exact live
        // defect with a green Done (review 2026-09-01). Show them BEFORE the
        // JSON dump so they aren't buried under it.
        if (validation.warnings.length > 0) {
          setThinking((t) => t + '\n\n⚠ ' + validation.warnings.join('\n⚠ '));
        }

        setThinking((t) => t + '\n\n━━━ Generated JSON ━━━\n' + outJson);
        setCode(outJson);
        setStatus('Done');

        const usage = result.usage ?? {
          provider: params.provider,
          model: params.model ?? '',
          promptTokens: 0,
          completionTokens: 0,
        };

        finalEvent = {
          type: 'complete',
          result: parsed,
          usage: {
            provider: usage.provider as ProviderName,
            model: usage.model,
            promptTokens: usage.promptTokens,
            completionTokens: usage.completionTokens,
            // TokenUsage requires the field; money is no longer estimated on
            // this path (2.0.5.9 — provider list prices churn too fast).
            // The desktop app computes real costs from core's own events.
            costUsd: 0,
          },
        };
        return finalEvent;
      } catch (e: any) {
        // 1.0.22: the abort signal is wired now, so cancelling rejects the
        // in-flight fetch here — "The user aborted a request." is not an
        // error worth a red ❌.
        if (controllerRef.current?.signal?.aborted) {
          setStatus('Cancelled');
          setThinking((t) => t + '\n■ Cancelled.');
          finalEvent = { type: 'error', message: 'Cancelled' };
          return finalEvent;
        }
        setStatus('Error');
        setThinking('❌ ' + (e?.message || 'Proxy generation failed'));
        finalEvent = { type: 'error', message: e?.message || 'Proxy generation failed' };
        return finalEvent;
      } finally {
        // Only clear isProcessing if we're still the active generation.
        // A double-click that started a newer run owns the spinner; our
        // job is to bail silently and let the newer one finish.
        if (genIdRef.current === myGenId) {
          setProcessing(false);
        }
      }
    }

    // ---- DIRECT MODE (desktop app, no CSP restrictions) ----
    try {
      const stream = coreGenerate(params.prompt, {
        apiKey: params.apiKey,
        provider: params.provider,
        model: params.model,
        signal: controllerRef.current.signal,
        referenceImage: params.referenceImage,
      });

      let inCode = false;
      for await (const evt of stream) {
        // NOTE: assign finalEvent BEFORE the type switch — the error/complete
        // branches break out of the loop and this assignment must run first
        // so a post-loop reader sees the right event.
        finalEvent = evt;
        if (evt.type === 'thinking') {
          setStatus('Thinking...');
          setThinking((t) => t + evt.content);
        } else if (evt.type === 'content') {
          if (!inCode) {
            inCode = true;
            setStatus('Generating code...');
            setThinking((t) => t + '\n\n━━━ Generated Code ━━━\n');
          }
          setThinking((t) => t + evt.content);
          setCode((c) => c + evt.content);
        } else if (evt.type === 'complete') {
          setStatus('Done');
          break;
        } else if (evt.type === 'error') {
          setStatus('Error');
          break;
        }
      }
    } catch (e: any) {
      finalEvent = { type: 'error', message: e?.message || 'Generation failed' };
      setStatus('Error');
    } finally {
      // See comment in proxy-mode finally: only clear if we're the active gen.
      if (genIdRef.current === myGenId) {
        setProcessing(false);
      }
    }
    return finalEvent;
  }, [reset]);

  return { run, cancel, syncResult, isProcessing, thinking, codeBuffer, status, reset };
}

// extractJSON and repairJSON used to be inlined here as local copies of
// core's generator utilities. They are now imported from @bricks-likeme/core
// (see import block above) so there's a single source of truth. The same
// now applies to coerceCommonMistakes (round 4: the local mirror had
// already drifted from core's version).

/**
 * Pull the error offset out of a V8 JSON.parse message ("... at position N
 * (line L column C)") and show the surrounding source — the first 500 chars
 * almost never contain the actual break, so without this the reported
 * extract looks perfectly valid and the bug is invisible.
 */
function jsonErrorContext(jsonStr: string, message?: string): string {
  const m = /position (\d+)/.exec(message ?? '');
  if (!m) return '';
  const pos = Number(m[1]);
  const from = Math.max(0, pos - 120);
  const to = Math.min(jsonStr.length, pos + 120);
  return `Around position ${pos}:\n…${jsonStr.slice(from, pos)}⏎${jsonStr.slice(pos, to)}…`;
}

