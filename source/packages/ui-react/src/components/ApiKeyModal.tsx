import { useEffect, useRef, useState } from 'react';
import type { ProviderName } from '@bricks-likeme/core';
import type { AuthState } from '../types.js';
import { t } from '../lib/i18n.js';
// The provider table (29 dsh-aligned providers: labels, defaults, full model
// catalogs, direct-mode endpoints, wire protocol) is GENERATED from
// packages/core/src/providers.json — `pnpm gen:providers`. This component
// carries no provider literals of its own anymore.
import { PROVIDER_CATALOG, migrateProvider } from './provider-catalog.generated.js';
import { directModelsRequest } from '../lib/direct-models.js';

export interface ApiKeyModalProps {
  open: boolean;
  initial: AuthState;
  onSave: (a: AuthState) => void;
  onClose: () => void;
  /** Panel theme — this modal renders OUTSIDE the panel container, so the
   *  dark var overrides can't reach it via an ancestor; carry the attr here. */
  theme?: 'light' | 'dark';
  /** True when the WP server holds an encrypted global API key so the editor
   *  can sync live models and save provider/model without re-entering a key. */
  hasGlobalKey?: boolean;
}

const PROVIDERS = PROVIDER_CATALOG;

function catalogEntry(p: ProviderName) {
  return PROVIDERS.find((e) => e.id === p);
}

// Built-in model catalog per provider — the picker shows this full list
// BEFORE any API key is entered, then merges the live /models result on top
// (dedup) once a key arrives. Floor, not ceiling. In WP the same catalogs
// reach the panel through BricksLikeme_Assets::builtin_models_for_provider()
// — both read the same generated table.
function builtinModels(p: ProviderName): string[] {
  return catalogEntry(p)?.models ?? [];
}

// Normalize the two list shapes: OpenAI-compatible {data:[{id}]} and
// Gemini {models:[{name:"models/x", supportedGenerationMethods:[...]}]}.
export function extractModelIds(json: any): string[] {
  if (Array.isArray(json?.models)) {
    return json.models
      .filter((m: any) => !Array.isArray(m?.supportedGenerationMethods) || m.supportedGenerationMethods.some((c: string) => c === 'generateContent' || c === 'streamGenerateContent'))
      .map((m: any) => String(m?.name ?? '').replace(/^models\//, ''));
  }
  if (Array.isArray(json?.data)) {
    return json.data.map((m: any) => String(m?.id ?? ''));
  }
  return [];
}

// Merge the live /models result over the built-in catalog: case-insensitive
// dedupe (live API's exact casing wins when both built-in and live contain the
// same ID ignoring case), sorted alphabetically with the default pinned first.
// Keep the currently selected custom/saved model selectable if non-empty.
export function mergeModelIds(provider: ProviderName, liveIds: string[], selectedModel?: string): string[] {
  const defaultModel = catalogEntry(provider)?.defaultModel ?? '';
  const byLower = new Map<string, string>();
  for (const m of builtinModels(provider)) {
    const s = String(m).trim();
    if (!s) continue;
    byLower.set(s.toLowerCase(), s);
  }
  for (const m of liveIds) {
    const s = String(m).trim();
    if (!s) continue;
    // Live API casing wins on case-insensitive collision.
    byLower.set(s.toLowerCase(), s);
  }
  if (selectedModel && selectedModel.trim()) {
    const s = selectedModel.trim();
    const k = s.toLowerCase();
    if (!byLower.has(k)) byLower.set(k, s);
  }
  const merged = Array.from(byLower.values()).sort((a, b) => a.localeCompare(b));
  const defaultKey = defaultModel.toLowerCase();
  const resolvedDefault = defaultKey ? byLower.get(defaultKey) : undefined;
  return resolvedDefault && merged.includes(resolvedDefault)
    ? [resolvedDefault, ...merged.filter((m) => m !== resolvedDefault)]
    : merged;
}

export function ApiKeyModal({ open, initial, onSave, onClose, theme, hasGlobalKey }: ApiKeyModalProps) {
  const effectiveHasGlobalKey = hasGlobalKey ?? Boolean(typeof window !== 'undefined' && (window as any).bricksLikemeConfig?.hasGlobalKey);
  // Saved auth may carry a retired provider id ('moonshot' pre-2.0.5) —
  // migrate on read so the picker boots on the canonical entry.
  const [provider, setProvider] = useState<ProviderName>(migrateProvider(initial.provider));
  const [model, setModel] = useState(initial.model);
  const [apiKey, setApiKey] = useState(initial.apiKey);
  const [modelOptions, setModelOptions] = useState<string[]>(() => mergeModelIds(migrateProvider(initial.provider), [], initial.model));
  const [liveModelSet, setLiveModelSet] = useState<Set<string>>(() => new Set());
  const [filter, setFilter] = useState('');
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [fetchStatus, setFetchStatus] = useState('');
  // Latest provider, readable from async callbacks — guards against a fetch
  // resolved after the user already switched providers (the onChange handler
  // resets modelOptions, but a stale in-flight promise would repopulate the
  // wrong list under the new provider).
  const providerRef = useRef(provider);
  providerRef.current = provider;
  const modelRef = useRef(model);
  modelRef.current = model;
  // Whether the CURRENT in-flight fetch should report errors. Auto-fetches
  // (on paste/open/provider-switch) start silent; an explicit ⟳ click while
  // one is already running upgrades it to loud — previously the click was
  // swallowed by the busy guard and a silent failure left the picker blank
  // with no error anywhere.
  const loudRef = useRef(false);
  // Whether the current provider's list already contains live results —
  // gates the blur auto-fetch so it doesn't refetch on every tab-through.
  const liveLoadedRef = useRef(false);

  const readProxy = () => {
    const w = typeof window !== 'undefined' ? (window as any) : undefined;
    return {
      proxyUrl: w?.bricksLikemeConfig?.proxyUrl as string | undefined,
      nonce: w?.bricksLikemeConfig?.nonce as string | undefined,
    };
  };

  // Pull the provider's live model list and merge it over the built-in
  // catalog. Prefers the WP REST proxy (Bricks editor CSP blocks direct
  // fetches); falls back to a direct call in browser-direct mode. Any
  // failure keeps the built-in list up — the picker is never empty.
  const handleFetchModels = async (opts: { silent?: boolean; keyOverride?: string; providerOverride?: ProviderName; modelOverride?: string } = {}) => {
    const key = (opts.keyOverride ?? apiKey).trim();
    const startedProvider = opts.providerOverride ?? provider;
    const { proxyUrl, nonce } = readProxy();
    const canUseServerKey = Boolean(proxyUrl && nonce && effectiveHasGlobalKey);
    if (!key && !canUseServerKey) return;
    if (fetchingModels) {
      if (!opts.silent) loudRef.current = true;
      return;
    }
    loudRef.current = !opts.silent;
    setFetchingModels(true);
    setFetchError('');
    try {
      let ids: string[] = [];
      let liveCount = 0;
      if (proxyUrl && nonce) {
        const res = await fetch(proxyUrl.replace(/\/$/, '') + '/models', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': nonce },
          body: JSON.stringify({ provider: startedProvider, apiKey: key }),
        });
        const data = await res.json().catch(() => null);
        // || not ??: an empty-string error must not render a bare message.
        if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
        ids = Array.isArray(data.models) ? data.models.map((m: unknown) => String(m)) : [];
        liveCount = typeof data.liveCount === 'number' ? data.liveCount : ids.length;
      } else {
        const entry = catalogEntry(startedProvider);
        const base = entry?.directModelsUrl ?? '';
        if (!entry || !base) throw new Error('Model listing not supported for this provider.');
        // Header policy lives in lib/direct-models.ts (unit-tested there) —
        // anthropic-protocol gateways carry BOTH auth flavours.
        const { url, headers } = directModelsRequest(entry, key);
        const res = await fetch(url, { headers });
        const data = await res.json().catch(() => null);
        // Some providers return {error: "string"} instead of {error: {message}};
        // || (not ??) so an empty-string message can't render a bare error.
        const apiErr = typeof data?.error === 'string' ? data.error : data?.error?.message;
        if (!res.ok) throw new Error(apiErr || `HTTP ${res.status}`);
        ids = extractModelIds(data);
        liveCount = ids.length;
      }
      // Provider switched while the request was in flight — the onChange
      // already reset the UI for the new provider; don't repopulate a
      // stale list under it.
      if (providerRef.current !== startedProvider) return;
      const merged = mergeModelIds(startedProvider, ids, opts.modelOverride ?? modelRef.current);
      if (!merged.length) throw new Error('Provider returned an empty model list.');
      liveLoadedRef.current = true;
      setLiveModelSet(new Set(ids.map((m) => String(m).trim().toLowerCase()).filter(Boolean)));
      setModelOptions(merged);
      setFetchStatus(`✓ Synced ${liveCount} live model${liveCount === 1 ? '' : 's'}`);
      setFilter('');
    } catch (e: any) {
      if (providerRef.current !== startedProvider) return;
      // A failed sync never blanks the picker — the built-in catalog stays
      // up so there is always something to pick.
      setLiveModelSet(new Set());
      setModelOptions(mergeModelIds(startedProvider, [], opts.modelOverride ?? modelRef.current));
      setFetchStatus('');
      if (loudRef.current) {
        setFetchError(String(e?.message || 'Fetch failed').slice(0, 200));
      }
    } finally {
      setFetchingModels(false);
    }
  };

  // This component stays mounted (returns null when closed), so useState
  // initializers only ran ONCE. If the parent's auth changed while we were
  // closed (saved from elsewhere, logout, desktop API), reopening showed the
  // months-old draft. Re-sync the draft from `initial` on every open — greet
  // the user with the built-in catalog immediately, and if a key (or saved
  // WP server key) is on file, sync the live list right away.
  useEffect(() => {
    if (open) {
      const p = migrateProvider(initial.provider);
      setProvider(p);
      setModel(initial.model);
      setApiKey(initial.apiKey);
      setModelOptions(mergeModelIds(p, [], initial.model));
      setLiveModelSet(new Set());
      liveLoadedRef.current = false;
      setFilter('');
      setFetchError('');
      setFetchStatus('');
      const { proxyUrl, nonce } = readProxy();
      const canUseServerKey = Boolean(proxyUrl && nonce && effectiveHasGlobalKey);
      if (initial.apiKey.trim() || canUseServerKey) {
        handleFetchModels({ silent: true, keyOverride: initial.apiKey, providerOverride: p, modelOverride: initial.model });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial, effectiveHasGlobalKey]);

  if (!open) return null;

  const { proxyUrl, nonce } = readProxy();
  const canUseServerKey = Boolean(proxyUrl && nonce && effectiveHasGlobalKey);
  const canSync = Boolean(apiKey.trim() || canUseServerKey);
  const canSave = Boolean(apiKey.trim() || effectiveHasGlobalKey);
  const defaultModel = catalogEntry(provider)?.defaultModel ?? '';
  const visibleOptions = modelOptions.filter((m) => !filter.trim() || m.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div className="brickslikeme-auth-modal show" data-bl-theme={theme}>
      <div className="brickslikeme-auth-modal-backdrop" onClick={onClose} />
      <div className="brickslikeme-auth-modal-container">
        <button className="brickslikeme-auth-close" onClick={onClose} aria-label="Close">×</button>
        <div className="brickslikeme-auth-header">
          <h2>Configure AI Provider</h2>
        </div>
        <div className="brickslikeme-auth-form" onSubmit={(e) => e.preventDefault()}>
          <div className="brickslikeme-form-group">
            <label>{t('apikey.provider', 'Provider')}</label>
            <select
              value={provider}
              onChange={(e) => {
                const next = e.target.value as ProviderName;
                const nextModel = migrateProvider(initial.provider) === next ? initial.model : '';
                setProvider(next);
                // Reset model to the new provider's default — otherwise a stale
                // model id from the previous provider (e.g. gpt-4o on GLM) gets
                // sent to an API that doesn't know it and errors out.
                setModel(nextModel);
                // Swap in the new provider's built-in catalog right away, then
                // sync the live list over it (key or saved server key on file).
                setModelOptions(mergeModelIds(next, [], nextModel));
                setLiveModelSet(new Set());
                liveLoadedRef.current = false;
                setFilter('');
                setFetchError('');
                setFetchStatus('');
                const keyNow = apiKey.trim();
                if (keyNow || canUseServerKey) {
                  handleFetchModels({ silent: true, keyOverride: keyNow, providerOverride: next, modelOverride: nextModel });
                }
              }}
            >
              {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </div>
          <div className="brickslikeme-form-group">
            <label>{t('apikey.apiKey', 'API Key')}</label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              // Auto-sync once the key is entered (paste + tab/click away) —
              // same flow as the reference tools: key in, official list merges
              // into the picker below.
              onBlur={() => {
                if (apiKey.trim() && !liveLoadedRef.current && !fetchingModels) {
                  handleFetchModels({ silent: true });
                }
              }}
              placeholder={effectiveHasGlobalKey && !apiKey ? 'Saved on server (leave blank to keep, or paste new key)' : 'sk-...'}
            />
          </div>
          <div className="brickslikeme-form-group">
            <div className="brickslikeme-model-label-row">
              <label>{t('apikey.model', 'Model')}</label>
              <button
                type="button"
                className="brickslikeme-fetch-models-btn"
                onClick={() => handleFetchModels()}
                // NOT disabled while fetching — an explicit click during an
                // in-flight silent auto-fetch upgrades it to loud, so the
                // retry always surfaces its error.
                disabled={!canSync}
                title="Sync the live model list from this provider"
              >
                {fetchingModels ? 'Syncing…' : '⟳ Sync models'}
              </button>
            </div>
            {/* Manual entry stays as the escape hatch (custom/fine-tuned IDs);
             * picking from the list below fills this field. */}
            <input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={defaultModel}
            />
            {modelOptions.length > 0 && (
              <>
                <input
                  className="brickslikeme-model-search"
                  type="text"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder={`Search ${modelOptions.length} models…`}
                />
                <div className="brickslikeme-model-list">
                  {visibleOptions.map((m) => {
                    const lower = m.toLowerCase();
                    const isLive = liveModelSet.has(lower);
                    const isDefault = Boolean(defaultModel) && lower === defaultModel.toLowerCase();
                    return (
                      <button
                        type="button"
                        key={m}
                        className={'brickslikeme-model-row' + (m === model ? ' active' : '')}
                        onClick={() => setModel(m)}
                      >
                        <span className="brickslikeme-model-name">{m}</span>
                        {(isLive || isDefault) && (
                          <span className="brickslikeme-model-badges">
                            {isLive && <span className="brickslikeme-model-badge live">live</span>}
                            {isDefault && <span className="brickslikeme-model-badge">default</span>}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {!visibleOptions.length && (
                    <div className="brickslikeme-model-empty">No models match “{filter.trim()}”.</div>
                  )}
                </div>
              </>
            )}
            {fetchError ? (
              <div className="brickslikeme-fetch-models-msg error">{fetchError.replace(/\.$/, '')} — showing the built-in list; pick below or type an ID manually.</div>
            ) : fetchStatus ? (
              <div className="brickslikeme-fetch-models-msg success">{fetchStatus}</div>
            ) : !fetchingModels && (
              <div className="brickslikeme-fetch-models-msg muted">
                {canUseServerKey
                  ? 'Using built-in catalog — click ⟳ Sync models to load live models using your saved server key.'
                  : 'Using built-in catalog — paste your API key to sync the provider’s official models.'}
              </div>
            )}
          </div>
          <button
            className="brickslikeme-btn primary brickslikeme-auth-submit"
            onClick={() => canSave && onSave({ apiKey: apiKey.trim(), provider, model: model || defaultModel })}
            disabled={!canSave}
          >
            {t('apikey.save', 'Save')}
          </button>
        </div>
      </div>
    </div>
  );
}
