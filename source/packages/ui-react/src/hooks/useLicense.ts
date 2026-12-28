// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
//
// License state hook. Reads from window.bricksLikemeConfig (set by WP via
// wp_localize_script) for REST URLs + nonce, then calls the WP REST endpoints
// to fetch / activate / deactivate.
//
// Panel consumers gate Batch Generate, template library, downloads on
// `state.is_pro === true`.

import { useCallback, useEffect, useState } from 'react';
import type { LicenseState } from '../types.js';

interface WindowLicenseConfig {
  licenseStateUrl?: string;
  licenseActivateUrl?: string;
  licenseDeactivateUrl?: string;
  nonce?: string;
}

interface WindowWithLicense {
  bricksLikemeConfig?: WindowLicenseConfig;
}

function cfg(): WindowLicenseConfig {
  if (typeof window === 'undefined') return {};
  return (window as unknown as WindowWithLicense).bricksLikemeConfig ?? {};
}

async function apiGet(url: string, nonce: string): Promise<any> {
  const r = await fetch(url, {
    headers: { 'X-WP-Nonce': nonce },
    credentials: 'same-origin',
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function apiPost(url: string, nonce: string, body: unknown): Promise<any> {
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-WP-Nonce': nonce,
    },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
}

export interface UseLicense {
  state: LicenseState | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  activate: (key: string) => Promise<{ ok: boolean; error?: string }>;
  deactivate: () => Promise<{ ok: boolean; error?: string }>;
}

export function useLicense(): UseLicense {
  const [state, setState] = useState<LicenseState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const { licenseStateUrl, nonce } = cfg();
    if (!licenseStateUrl || !nonce) {
      // Endpoints not exposed (older plugin or admin not configured) — treat as not Pro.
      setState({ activated: false, is_pro: false });
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      setError(null);
      const data = await apiGet(licenseStateUrl, nonce);
      setState(data as LicenseState);
    } catch (e: any) {
      setError(e?.message || 'Failed to load license state.');
      // Don't lock the user out on transient network failure — fall back to is_pro=false
      // only if we've never seen an active license (cached on first load).
      setState((prev) => prev ?? { activated: false, is_pro: false });
    } finally {
      setLoading(false);
    }
  }, []);

  const activate = useCallback(async (key: string): Promise<{ ok: boolean; error?: string }> => {
    const { licenseActivateUrl, nonce } = cfg();
    if (!licenseActivateUrl || !nonce) {
      return { ok: false, error: 'License endpoints not configured.' };
    }
    let res: { ok: boolean; status: number; data: any };
    try {
      res = await apiPost(licenseActivateUrl, nonce, { key });
    } catch (e: any) {
      // fetch() itself rejected (network down / request blocked) — apiPost
      // doesn't catch, so without this the rejection propagated to the modal
      // and left its busy state stuck true forever.
      return { ok: false, error: e?.message || 'Network error during activation.' };
    }
    const { ok, data } = res;
    if (!ok || !data?.success) {
      // 1.0.12: license routes are admin-only now — a 403 for an
      // editor-authenticated session should say WHO can fix it, not a bare
      // "Activation failed." (WP's rest_forbidden body uses `message`).
      const msg = data?.error || data?.message || `Activation failed (HTTP ${res.status}).`;
      return {
        ok: false,
        error: res.status === 403 ? `${msg} Ask a site administrator to activate the license.` : msg,
      };
    }
    await refresh();
    return { ok: true };
  }, [refresh]);

  const deactivate = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    const { licenseDeactivateUrl, nonce } = cfg();
    if (!licenseDeactivateUrl || !nonce) {
      return { ok: false, error: 'License endpoints not configured.' };
    }
    let res: { ok: boolean; status: number; data: any };
    try {
      res = await apiPost(licenseDeactivateUrl, nonce, {});
    } catch (e: any) {
      return { ok: false, error: e?.message || 'Network error during deactivation.' };
    }
    const { ok, data } = res;
    if (!ok || !data?.success) {
      const msg = data?.error || data?.message || `Deactivation failed (HTTP ${res.status}).`;
      return {
        ok: false,
        error: res.status === 403 ? `${msg} Ask a site administrator to deactivate the license.` : msg,
      };
    }
    await refresh();
    return { ok: true };
  }, [refresh]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { state, loading, error, refresh, activate, deactivate };
}
