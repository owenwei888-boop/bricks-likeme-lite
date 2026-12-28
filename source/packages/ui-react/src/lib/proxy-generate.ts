// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.

import {
  SECTION_SYSTEM_PROMPT,
  PLANNER_SYSTEM_PROMPT,
  getSystemPrompt,
  generateBatchWith,
  hasCJK,
  applyMergedObjectSplit,
  coerceCommonMistakes,
  repairResponsive,
  normalizeIds,
  nonceGlobalClassNames,
  validate,
  extractJSON,
  repairJSON,
  type BatchSection,
  type BatchProgress,
} from '@bricks-likeme/core';

// Re-export the batch utilities so existing imports from this module
// (e.g. tests, BricksLikemePanel) keep working without churn.
export {
  SECTION_SYSTEM_PROMPT as SYSTEM_PROMPT,
  PLANNER_SYSTEM_PROMPT,
  parseStructuredSections,
  rewriteSectionIds,
  dedupGlobalClassesByName,
  type BatchSection,
  type BatchProgress,
};
import {
  parseStructuredSections,
  rewriteSectionIds,
  dedupGlobalClassesByName,
} from '@bricks-likeme/core';

// Local alias so CONVERT_SYSTEM_PROMPT below can stay as-is.
const SYSTEM_PROMPT = SECTION_SYSTEM_PROMPT;

export interface ProxyGenerateOptions {
  prompt: string;
  provider: string;
  model: string;
  apiKey: string;
  proxyUrl: string;
  nonce: string;
  referenceImage?: { base64: string; mimeType: string };
  systemPrompt?: string;
  /** Request structured JSON mode from providers that support it (e.g. Fast Mode slot-fill). */
  jsonMode?: boolean;
  /** Aborts the in-flight fetch. Without it, "cancel" could only stop the
   *  caller's loop — the browser request and the server-side provider
   *  stream kept burning tokens to completion (review F7, 2026-09-01). */
  signal?: AbortSignal;
}

export interface ProxyGenerateResult {
  ok: boolean;
  content?: string;
  error?: string;
  /** Set on error (1.0.22): how many seconds the request ran before failing.
   *  A sub-10s failure means the server refused it outright — nothing was
   *  generated, so a retry is safe (no double token burn). The caller's
   *  fast-fail retry keys off this. */
  elapsedS?: number;
  /** Set on error (1.0.22): the HTTP status, or undefined when the request
   *  never got a response (network throw). 5xx/429/undefined are transient
   *  candidates; 4xx are deterministic and must not be re-rolled. */
  status?: number;
  /** Why the model stopped — "length" means the output was cut off at the
   *  token limit (non-empty but truncated JSON downstream). Empty when the
   *  proxy is older than 2.0.5.4 or the provider didn't say. */
  finishReason?: string;
  usage?: {
    provider: string;
    model: string;
    promptTokens: number;
    completionTokens: number;
  };
}

// Compile-time lite flag (see globals.d.ts) — same idiom as
// BricksLikemePanel/TemplateGallery. The lite build has no batch
// generation, so its long-generation advice points at Pro; the pro build
// already has batch and gets no "shorten it" nag.
declare const BP_LITE: boolean | undefined;
const IS_LITE = typeof BP_LITE !== 'undefined' && BP_LITE === true;

/** Status-text fallback for non-JSON error bodies (gateway kills, PHP
 *  fatals over HTTP/2). 502/503/504 splits by DURATION (1.0.21, live
 *  2026-09-03): a failure after 10s+ usually means the server cut off a
 *  LONG generation — keep that wording (lite additionally suggests a
 *  shorter prompt / the Pro upgrade, which builds long pages section by
 *  section). A failure inside 10s is NOT a cutoff — the server refused
 *  the request outright (provider/gateway blip, host firewall). Telling
 *  a 2-second 502 "the server may have cut off a long generation"
 *  (the 1.0.20 live report) misdiagnosed a transient outage as a prompt
 *  problem, so the short branch coaches retry + model switch instead. */
function httpFallback(status: number, elapsedS: number): string {
  // 522/524/525 are CLOUDFLARE codes (the WP REST proxy sits behind CF on
  // the live site): 524 = the origin didn't finish in ~100s, 522 = origin
  // never connected, 525 = TLS handshake failed. No retry advice helps 524
  // — the same slow generation dies again — the fix is a faster path
  // (1.0.23, live 2026-09-03: two sections died "HTTP 524 after 126s" while
  // the plugin's own 220s timeout was still running).
  if (status === 524) {
    return (
      `HTTP 524 — Cloudflare gave up waiting for the server after ${elapsedS}s (its ~100s limit).` +
      ` The section was likely still generating: use a faster model (MiniMax), split the page into batch mode sections, or ask the host to route the REST endpoint around the Cloudflare proxy.`
    );
  }
  if (status === 522 || status === 525) {
    return `HTTP ${status} — Cloudflare could not reach the server (after ${elapsedS}s). Press Generate again; if it keeps failing, the host or DNS is down.`;
  }
  if (status === 502 || status === 503 || status === 504) {
    if (elapsedS < 10) {
      return (
        `HTTP ${status} — the server rejected the request after ${elapsedS}s, too fast to be a generation cutoff.` +
        ` Usually a transient provider/gateway error: press Generate again; if it keeps failing, switch the model or provider to isolate it.`
      );
    }
    const base = `HTTP ${status} — the server may have cut off a long generation (after ${elapsedS}s).`;
    if (IS_LITE) {
      return `${base} Try a shorter prompt (one section at a time), or upgrade to Pro and use batch generation — it builds long pages section by section (brickslikeme.com/lite-upgrade).`;
    }
    return base;
  }
  return `HTTP ${status} (after ${elapsedS}s)`;
}

/** First ~140 chars of a non-JSON error body, whitespace-collapsed. When the
 *  fallback branch fires, the response came from a gateway, not our WP
 *  envelope — "nginx" vs "cloudflare" vs "LiteSpeed" in the excerpt is the
 *  single fact that says WHICH side failed, and until 1.0.21 it was read and
 *  thrown away (res.json() consumed the body, the catch discarded it). */
function bodyExcerpt(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim().slice(0, 140);
  return flat ? ` Server body: ${JSON.stringify(flat)}.` : '';
}

/** Extract the best error message a failed proxy response can give. The body
 *  wins when it carries one (our WP envelope, or a provider passthrough);
 *  otherwise fall through to httpFallback() — a gateway kill (502/503/504)
 *  answers with an HTML page and HTTP/2 drops the reason phrase, so there is
 *  often NO message at all in the body. 2.0.5.7: the previous inline
 *  `.catch(() => ({ error: res.statusText || `HTTP ${status}` }))` pre-filled
 *  a truthy "HTTP 502" placeholder, which made the `|| httpFallback(...)`
 *  behind it unreachable dead code — the 502/503/504 advice never rendered
 *  (user report: bare "❌ HTTP 502" on 2.0.5.6). elapsedS feeds the fallback
 *  branch: how long the request ran before dying is the single most
 *  diagnostic fact (instant config failure vs 30s host kill vs 120s/220s
 *  socket limit). 1.0.21: read the body ONCE as text and parse manually —
 *  res.json() consumed it, so the excerpt below was impossible. */
async function proxyError(res: Response, elapsedS: number): Promise<string> {
  const text = await res.text().catch(() => '');
  let err: unknown = null;
  if (text) {
    try {
      err = JSON.parse(text);
    } catch {
      err = null;
    }
  }
  const raw = (err as { error?: unknown } | null)?.error;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  // Some upstreams nest: { error: { message: "..." } }
  if (raw && typeof raw === 'object') {
    const inner = (raw as { message?: unknown }).message;
    if (typeof inner === 'string' && inner.trim()) return inner.trim();
  }
  // 2.0.5.14: WordPress REST failures don't use {error} — an expired session
  // nonce answers 401/403 with {code:"rest_cookie_invalid_nonce", message:"…"}.
  // Surfacing the message (instead of a bare "HTTP 403") turns an opaque
  // fast-fail into an actionable one: reload the editor page.
  const wpMsg = (err as { message?: unknown } | null)?.message;
  if (typeof wpMsg === 'string' && wpMsg.trim()) {
    return (res.status === 401 || res.status === 403)
      ? `${wpMsg.trim()} — reload the Bricks editor page and try again.`
      : wpMsg.trim();
  }
  return `${httpFallback(res.status, elapsedS)}${bodyExcerpt(text)}`;
}

/** With thinking disabled (MiniMax-class extraBody from providers.json),
 * reasoning models drift to English for CJK prompts — the system prompt's
 * LANGUAGE rule alone stops being obeyed. An explicit directive in the USER
 * message restores prompt-language output (live-verified 2026-08-30: "OUR
 * TEAM" without it, "认识我们的团队" with it). Skipped when the batch
 * page-context wrapper already carried its own directive. */
function withLanguageDirective(prompt: string): string {
  if (!hasCJK(prompt) || prompt.includes('LANGUAGE REQUIREMENT')) return prompt;
  return (
    prompt +
    '\n\nLANGUAGE REQUIREMENT (hard): every user-visible string (headings, paragraphs, button labels, labels) MUST be written in the same language as the request above. JSON keys and class names stay in English.'
  );
}

export async function proxyGenerate(opts: ProxyGenerateOptions): Promise<ProxyGenerateResult> {
  const url = opts.proxyUrl.replace(/\/$/, '') + '/generate';

  // Above the try: the catch stamps elapsedS too (1.0.22), and a t0 declared
  // inside try is invisible to it.
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-WP-Nonce': opts.nonce,
      },
      signal: opts.signal,
      body: JSON.stringify({
        prompt: withLanguageDirective(opts.prompt),
        provider: opts.provider,
        model: opts.model,
        apiKey: opts.apiKey,
        // 1.0.38: default to the compact single-shot system prompt (~9 KB)
        // instead of the 55 KB batch SECTION_SYSTEM_PROMPT. Callers that want
        // the section prompt (batch/convert) pass opts.systemPrompt explicitly.
        systemPrompt: opts.systemPrompt ?? getSystemPrompt(),
        referenceImage: opts.referenceImage,
        ...(opts.jsonMode ? { jsonMode: true } : {}),
      }),
    });

    if (!res.ok) {
      const elapsedS = Math.max(1, Math.round((Date.now() - t0) / 1000));
      return { ok: false, error: await proxyError(res, elapsedS), elapsedS, status: res.status };
    }

    const data = (await res.json()) as ProxyGenerateResult;
    return data;
  } catch (e: any) {
    const elapsedS = Math.max(1, Math.round((Date.now() - t0) / 1000));
    return { ok: false, error: e?.message || 'Proxy request failed', elapsedS, status: undefined };
  }
}

const CONVERT_SYSTEM_PROMPT = `You are a Bricks Builder v2 expert. Convert the user's HTML/CSS into proper Bricks v2 JSON with ACSS-compatible globalClasses.

${SYSTEM_PROMPT}

CONVERT MODE:
- The user's input is raw HTML (optionally with CSS).
- Parse the HTML structure and map it to Bricks v2 elements.
- Create globalClasses for ALL visual styles (do NOT use inline settings for styling — use classes).
- BEM naming: derive class names from the HTML structure (e.g. if the section looks like a hero, use "hero-converted__heading", "hero-converted__text", etc.)
- Map HTML tags to Bricks element types: <section> → section, <div> → div or container, <h1>-<h6> → heading, <p> → text-basic, <a> with button-like classes → button, <img> → image, <ul>/<li> → block with tag:"ul"/"li".
- Extract inline CSS styles and move them into globalClasses settings (NOT inline on elements).
- If CSS uses media queries, map them to responsive suffixes (:mobile_landscape, :mobile_portrait).
- Preserve all text content from the HTML.
- Preserve image URLs.
- Output the same {content, globalClasses} format as the examples above.`;

export interface ProxyConvertOptions {
  html: string;
  css?: string;
  provider: string;
  model: string;
  apiKey: string;
  proxyUrl: string;
  nonce: string;
}

export async function proxyConvert(opts: ProxyConvertOptions): Promise<ProxyGenerateResult> {
  const url = opts.proxyUrl.replace(/\/$/, '') + '/generate';

  const prompt = opts.css
    ? `Convert this HTML to Bricks v2 JSON:\n\nHTML:\n${opts.html}\n\nCSS:\n${opts.css}`
    : `Convert this HTML to Bricks v2 JSON:\n\n${opts.html}`;

  try {
    const t0 = Date.now();
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-WP-Nonce': opts.nonce,
      },
      body: JSON.stringify({
        prompt,
        provider: opts.provider,
        model: opts.model,
        apiKey: opts.apiKey,
        systemPrompt: CONVERT_SYSTEM_PROMPT,
      }),
    });

    if (!res.ok) {
      const elapsedS = Math.max(1, Math.round((Date.now() - t0) / 1000));
      return { ok: false, error: await proxyError(res, elapsedS) };
    }

    const data = (await res.json()) as ProxyGenerateResult;
    return data;
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Proxy convert failed' };
  }
}

/** Parse and harden an AI-returned Bricks doc ({content, globalClasses})
 *  with the SAME pipeline the generate paths run: merged-object split →
 *  common-mistake coercion → responsive repair → id salt/normalize → schema
 *  validation. The AI-convert path used to JSON.parse the model's text and
 *  write it straight to the clipboard — no coercion, no random id salt, no
 *  validation — so two AI conversions pasted onto one page re-created the
 *  1.0.8 id-collision defect and invalid shapes shipped unflagged
 *  (review F3, 2026-09-01). Returns the hardened doc plus non-fatal
 *  validation warnings, or the first hard failure. */
export function normalizeAIDoc(
  raw: string,
): { ok: true; doc: any; warnings: string[] } | { ok: false; error: string } {
  // 1.0.15: parse via core's extractJSON, not a bare JSON.parse. The convert
  // system prompt embeds the SHARED section prompt, which teaches the batch
  // protocol's <<<END>>> output marker — so models that follow the teaching
  // (verified live 2026-09-02: 6/6 MiniMax-M3 replies) end with
  // `…}<<<END>>>`, and a bare JSON.parse rejects the trailing marker. Every
  // AI-assisted conversion from those providers failed parse here and
  // silently degraded to the deterministic converter — the feature looked
  // wired up but never actually ran. extractJSON strips the marker, handles
  // code fences and multi-document merges, and hands a balanced-but-broken
  // span to repairJSON — the same pipeline the batch path has always used.
  let parsedText = extractJSON(raw);
  let parsed: any;
  if (parsedText) {
    try {
      parsed = JSON.parse(parsedText);
    } catch {
      try {
        parsedText = repairJSON(parsedText);
        parsed = JSON.parse(parsedText);
      } catch {
        parsed = undefined;
      }
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'AI returned invalid JSON' };
  }
  // Same order and same helpers as useGenerate's single-shot path —
  // imported, not mirrored, so the paths can't drift apart again.
  parsed = applyMergedObjectSplit(parsedText, parsed);
  parsed = coerceCommonMistakes(parsed);
  repairResponsive(parsed);
  normalizeIds(parsed);
  // 1.0.28 (pitfall 131): salt payload class names per run — pasted
  // globalClasses match the site-wide Bricks class store by NAME, and a
  // name an earlier paste already seeded never registers (live zero CSS).
  nonceGlobalClassNames(parsed);
  const v = validate(parsed);
  if (!v.ok) {
    return { ok: false, error: `AI conversion failed validation: ${v.errors.slice(0, 3).join('; ')}` };
  }
  return { ok: true, doc: parsed, warnings: v.warnings };
}

export interface ProxyBatchRequestItem {
  systemPrompt: string;
  userMessage: string;
  maxTokens?: number;
  jsonMode?: boolean;
}

export interface ProxyBatchItemResult {
  text: string;
  usage?: ProxyGenerateResult['usage'];
  finishReason?: string;
  error?: string;
  status?: number;
  elapsedS?: number;
}

export interface ProxyGenerateBatchOptions {
  requests: ProxyBatchRequestItem[];
  provider: string;
  model: string;
  apiKey: string;
  proxyUrl: string;
  nonce: string;
  jsonMode?: boolean;
  signal?: AbortSignal;
}

/** Fan out a batch of LLM requests through WP's parallel `curl_multi` endpoint
 *  (`POST /generate-batch`). Automatically falls back to parallel `/generate`
 *  calls if the server doesn't expose `/generate-batch` (404/405/501) or if
 *  the batch endpoint fails transiently (non-auth/non-rate-limit). */
export async function proxyGenerateBatch(
  opts: ProxyGenerateBatchOptions,
): Promise<ProxyBatchItemResult[]> {
  if (opts.requests.length === 0) return [];

  const base = opts.proxyUrl.replace(/\/$/, '');
  const batchUrl = base + '/generate-batch';
  const t0 = Date.now();

  const fallbackToSingle = async (): Promise<ProxyBatchItemResult[]> => {
    if (opts.signal?.aborted) {
      return opts.requests.map(() => ({ text: '', error: 'Cancelled' }));
    }
    return Promise.all(
      opts.requests.map(async (req) => {
        const r = await proxyGenerate({
          prompt: req.userMessage,
          systemPrompt: req.systemPrompt,
          provider: opts.provider,
          model: opts.model,
          apiKey: opts.apiKey,
          proxyUrl: opts.proxyUrl,
          nonce: opts.nonce,
          jsonMode: req.jsonMode ?? opts.jsonMode,
          signal: opts.signal,
        });
        return {
          text: r.ok && r.content ? r.content : '',
          usage: r.usage,
          finishReason: r.finishReason,
          error: r.ok && r.content ? undefined : (r.error || 'Proxy generate failed'),
          status: r.status,
          elapsedS: r.elapsedS,
        };
      }),
    );
  };

  try {
    const res = await fetch(batchUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-WP-Nonce': opts.nonce,
      },
      signal: opts.signal,
      body: JSON.stringify({
        provider: opts.provider,
        model: opts.model,
        apiKey: opts.apiKey,
        ...(opts.jsonMode ? { jsonMode: true } : {}),
        requests: opts.requests.map((req) => {
          const msg = withLanguageDirective(req.userMessage);
          return {
            prompt: msg,
            userMessage: msg,
            systemPrompt: req.systemPrompt,
            ...(req.maxTokens !== undefined ? { maxTokens: req.maxTokens } : {}),
            ...(req.jsonMode !== undefined ? { jsonMode: req.jsonMode } : {}),
          };
        }),
      }),
    });

    const elapsedS = Math.max(1, Math.round((Date.now() - t0) / 1000));

    if (!res.ok) {
      // Auth/session/rate-limit failures apply equally to /generate — surface
      // directly instead of multiplying them into N doomed requests.
      if (res.status === 401 || res.status === 403 || res.status === 429) {
        const err = await proxyError(res, elapsedS);
        return opts.requests.map(() => ({ text: '', error: err, status: res.status, elapsedS }));
      }
      return fallbackToSingle();
    }

    const data = (await res.json().catch(() => null)) as
      | {
          ok?: boolean;
          results?: Array<{
            ok?: boolean;
            content?: string;
            finishReason?: string;
            error?: string;
            status?: number;
            usage?: ProxyGenerateResult['usage'];
          }>;
        }
      | null;

    if (!data || !data.ok || !Array.isArray(data.results) || data.results.length !== opts.requests.length) {
      return fallbackToSingle();
    }

    return data.results.map((item) => ({
      text: item?.ok && item.content ? item.content : '',
      usage: item?.usage,
      finishReason: item?.finishReason,
      error: item?.ok && item.content ? undefined : (item?.error || 'Proxy batch item failed'),
      status: item?.status,
      elapsedS,
    }));
  } catch {
    if (opts.signal?.aborted) {
      return opts.requests.map(() => ({ text: '', error: 'Cancelled' }));
    }
    return fallbackToSingle();
  }
}

// === Smart batch generation ===============================================
//
// Delegates to core's generateBatchWith() so this path and the desktop IPC
// path share the exact same planner/section prompts, structured-input
// parser, id rewrite, and class dedup. Only the LLM driver differs:
// here it goes through the WP REST proxy (browser → WP → AI provider);
// in desktop it goes through core's provider stream (Electron main → AI).

export async function proxyGenerateFullPage(
  userPrompt: string,
  opts: { provider: string; model: string; apiKey: string; proxyUrl: string; nonce: string; signal?: AbortSignal; acssTokens?: boolean },
  onProgress?: (p: BatchProgress) => void,
): Promise<{ ok: boolean; merged?: { content: any[]; globalClasses: any[] }; errors: string[]; warnings?: string[]; plan?: BatchSection[] }> {
  // The proxy generateFn: returns raw model output (a string), throwing on
  // network/server errors so core's driver loop can record them per-section.
  // The signal is accepted (core's driver forwards its own) so an abort
  // rejects the in-flight fetch instead of just breaking the caller's loop.
  const generateFn = async (prompt: string, systemPrompt: string, signal?: AbortSignal): Promise<string> => {
    const r = await proxyGenerate({
      prompt,
      provider: opts.provider,
      model: opts.model,
      apiKey: opts.apiKey,
      proxyUrl: opts.proxyUrl,
      nonce: opts.nonce,
      systemPrompt,
      signal: signal ?? opts.signal,
    });
    if (!r.ok || !r.content) {
      throw new Error(r.error || 'Proxy generate failed');
    }
    return r.content;
  };

  // Parallel batch hook (1.0.38): sends up to N sections in a single PHP
  // curl_multi roundtrip via /generate-batch, with automatic fallback to
  // /generate if the server doesn't expose /generate-batch.
  const generateBatchFn = async (
    requests: ProxyBatchRequestItem[],
    signal?: AbortSignal,
  ): Promise<ProxyBatchItemResult[]> => {
    return proxyGenerateBatch({
      requests,
      provider: opts.provider,
      model: opts.model,
      apiKey: opts.apiKey,
      proxyUrl: opts.proxyUrl,
      nonce: opts.nonce,
      signal: signal ?? opts.signal,
    });
  };

  const result = await generateBatchWith({
    userPrompt,
    signal: opts.signal,
    onProgress,
    generateFn,
    generateBatchFn,
    acssTokens: opts.acssTokens,
  });

  return {
    ok: result.ok,
    merged: result.merged,
    errors: result.errors,
    warnings: result.warnings,
    plan: result.plan,
  };
}
