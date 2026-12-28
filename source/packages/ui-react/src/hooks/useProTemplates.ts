// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.

import { useCallback, useEffect, useRef, useState } from 'react';
import { TEMPLATE_LIBRARY, type LibraryTemplate } from '../lib/template-library.js';

declare const BP_LITE: boolean | undefined;
const IS_LITE = typeof BP_LITE !== 'undefined' && BP_LITE === true;

export interface UseProTemplatesApi {
  templates: LibraryTemplate[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<LibraryTemplate[]>;
  ensureLoaded: () => Promise<LibraryTemplate[]>;
}

function readProTemplatesConfig(): { url?: string; nonce?: string } {
  if (typeof window === 'undefined') return {};
  const cfg = (window as any).bricksLikemeConfig;
  return {
    url: typeof cfg?.proTemplatesUrl === 'string' && cfg.proTemplatesUrl.trim() ? cfg.proTemplatesUrl.trim() : undefined,
    nonce: typeof cfg?.nonce === 'string' ? cfg.nonce : undefined,
  };
}

/** Cloud Pro templates loader (1.0.42 Anti-Crack Layer 2).
 *  - Lite (IS_LITE === true): uses local TEMPLATE_LIBRARY with zero network calls.
 *  - Unactivated Pro (!isPro): holds [] and performs zero fetches.
 *  - Activated Pro with proTemplatesUrl: fetches live catalog from WP REST proxy
 *    (/brickslikeme/v1/pro/templates), deduplicating concurrent requests.
 *  - Activated Pro without proTemplatesUrl (local dev / unit tests): falls back
 *    cleanly to TEMPLATE_LIBRARY. */
export function useProTemplates(isPro: boolean): UseProTemplatesApi {
  const [templates, setTemplates] = useState<LibraryTemplate[]>(() => {
    if (IS_LITE) return TEMPLATE_LIBRARY;
    if (!isPro) return [];
    const { url } = readProTemplatesConfig();
    return url ? [] : TEMPLATE_LIBRARY;
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isProRef = useRef(isPro);
  isProRef.current = isPro;
  const templatesRef = useRef<LibraryTemplate[]>(templates);
  templatesRef.current = templates;
  const loadedRef = useRef<boolean>(IS_LITE || (isPro && !readProTemplatesConfig().url));
  const inFlightRef = useRef<Promise<LibraryTemplate[]> | null>(null);

  const fetchFromCloud = useCallback(async (forceRefresh: boolean): Promise<LibraryTemplate[]> => {
    if (IS_LITE) return TEMPLATE_LIBRARY;
    if (!isProRef.current) {
      templatesRef.current = [];
      loadedRef.current = false;
      setTemplates([]);
      setLoading(false);
      setError(null);
      return [];
    }

    const { url, nonce } = readProTemplatesConfig();
    if (!url) {
      templatesRef.current = TEMPLATE_LIBRARY;
      loadedRef.current = true;
      setTemplates(TEMPLATE_LIBRARY);
      setLoading(false);
      setError(null);
      return TEMPLATE_LIBRARY;
    }

    if (!forceRefresh && loadedRef.current && templatesRef.current.length > 0) {
      return templatesRef.current;
    }
    if (!forceRefresh && inFlightRef.current) {
      return inFlightRef.current;
    }

    const reqUrl = forceRefresh
      ? `${url}${url.includes('?') ? '&' : '?'}refresh=1`
      : url;

    let promise: Promise<LibraryTemplate[]> | null = null;
    promise = (async (): Promise<LibraryTemplate[]> => {
      setLoading(true);
      setError(null);
      try {
        const headers: Record<string, string> = {};
        if (nonce) headers['X-WP-Nonce'] = nonce;
        const res = await fetch(reqUrl, { method: 'GET', headers });
        const data = (await res.json().catch(() => null)) as
          | { ok?: boolean; templates?: LibraryTemplate[]; error?: string; code?: string }
          | null;

        // Ignore stale resolution if license was deactivated while in-flight.
        if (!isProRef.current) {
          templatesRef.current = [];
          loadedRef.current = false;
          setTemplates([]);
          return [];
        }

        if (res.status === 403 || data?.code === 'pro_license_required' || data?.code === 'license_revoked') {
          templatesRef.current = [];
          loadedRef.current = false;
          setTemplates([]);
          setError(data?.error || 'An active Pro license is required to access Pro templates.');
          return [];
        }

        if (!res.ok || !data?.ok || !Array.isArray(data.templates)) {
          setError(data?.error || `Failed to load Pro templates (HTTP ${res.status}).`);
          return templatesRef.current;
        }

        templatesRef.current = data.templates;
        loadedRef.current = true;
        setTemplates(data.templates);
        setError(null);
        return data.templates;
      } catch (e: any) {
        if (!isProRef.current) return [];
        setError(e?.message || 'Network error while loading Pro templates.');
        return templatesRef.current;
      } finally {
        setLoading(false);
        if (inFlightRef.current === promise) {
          inFlightRef.current = null;
        }
      }
    })();

    inFlightRef.current = promise;
    return promise;
  }, []);

  useEffect(() => {
    if (IS_LITE) return;
    if (!isPro) {
      inFlightRef.current = null;
      templatesRef.current = [];
      loadedRef.current = false;
      setTemplates([]);
      setLoading(false);
      setError(null);
      return;
    }
    void fetchFromCloud(false);
  }, [isPro, fetchFromCloud]);

  const refresh = useCallback(() => fetchFromCloud(true), [fetchFromCloud]);
  const ensureLoaded = useCallback(() => fetchFromCloud(false), [fetchFromCloud]);

  if (IS_LITE) {
    return {
      templates: TEMPLATE_LIBRARY,
      loading: false,
      error: null,
      refresh: async () => TEMPLATE_LIBRARY,
      ensureLoaded: async () => TEMPLATE_LIBRARY,
    };
  }

  return { templates, loading, error, refresh, ensureLoaded };
}
