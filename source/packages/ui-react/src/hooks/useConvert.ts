import { useCallback, useState } from 'react';
import { convert as coreConvert, type ConvertResult } from '@bricks-likeme/core';

export interface ConvertParams {
  html: string;
  css: string;
  allowJavaScript?: boolean;
  javascript?: string;
}

export interface UseConvertApi {
  run: (p: ConvertParams) => Promise<ConvertResult>;
  isProcessing: boolean;
  result: ConvertResult | null;
  reset: () => void;
}

/**
 * HTML/CSS → Bricks JSON conversion.
 *
 * IMPORTANT: convert() runs ENTIRELY in the browser via core's synchronous
 * parser — it never calls the WP REST proxy. This is by design: there's no
 * LLM involved, no API key needed, and no CSP issue to work around. Proxy
 * mode and `window.bricksLikemeConfig.proxyUrl` are intentionally
 * ignored on this code path. See useGenerate.ts for the proxy-aware path.
 */
export function useConvert(): UseConvertApi {
  const [isProcessing, setProcessing] = useState(false);
  const [result, setResult] = useState<ConvertResult | null>(null);

  const run = useCallback(async (p: ConvertParams): Promise<ConvertResult> => {
    setProcessing(true);
    try {
      // convert() is synchronous but CAN throw (malformed CSS → CssSyntaxError,
      // absurd nesting depth → RangeError). Callers toast on `!r.ok` — a
      // THROWN error reached no toast at all, so the Convert button just sat
      // there doing nothing (live report 2026-09-01: lite build, simple hero
      // HTML, zero feedback on click). Catch here and hand the message back
      // as a failing result so both call sites report it.
      try {
        const r = coreConvert(p.html, p.css, { allowJavaScript: p.allowJavaScript, javascript: p.javascript });
        setResult(r);
        return r;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const r: ConvertResult = { ok: false, confidence: 0, warnings: [`Converter error: ${msg}`] };
        setResult(r);
        return r;
      }
    } finally {
      setProcessing(false);
    }
  }, []);

  const reset = useCallback(() => setResult(null), []);

  return { run, isProcessing, result, reset };
}
