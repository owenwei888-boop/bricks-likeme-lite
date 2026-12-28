import { useEffect, useRef, useState } from 'react';
import { AITab, type BatchLogEntry } from './AITab.js';
import { ImportTab } from './ImportTab.js';
import { TemplateGallery } from './TemplateGallery.js';
import { ApiKeyModal } from './ApiKeyModal.js';
import { LicenseModal } from './LicenseModal.js';
import { HealthBadge } from './HealthBadge.js';
import { HealthPanel } from './HealthPanel.js';
import { ToastContainer } from './Toast.js';
import { useAuth } from '../hooks/useAuth.js';
import { useLicense } from '../hooks/useLicense.js';
import { useProTemplates } from '../hooks/useProTemplates.js';
import { useToast } from '../hooks/useToast.js';
import { useGenerate } from '../hooks/useGenerate.js';
import { useConvert } from '../hooks/useConvert.js';
import { useHealthChecks } from '../hooks/useHealthChecks.js';
import { writeBricksJSON, clickBricksPaste } from '../lib/clipboard.js';
import {
  isPromptTooShort,
  isSingleSectionPrompt,
  SECTION_SYSTEM_PROMPT,
  auditMobileOverflow,
  describeFinding,
  extractBlueprintCatalog,
  selectBlueprintsForPrompt,
  buildSlotFillPrompt,
  parseBlueprintFillPlan,
  hydrateBlueprints,
  type BlueprintEntry,
} from '@bricks-likeme/core';
import { proxyGenerate, proxyConvert, proxyGenerateFullPage, normalizeAIDoc, type BatchProgress } from '../lib/proxy-generate.js';
import type { LibraryTemplate } from '../lib/template-library.js';
import { t } from '../lib/i18n.js';
import type { AuthState, MountConfig, PanelTab } from '../types.js';
import '../lib/styles.css';

// Declared (not imported) because vite `define` replaces it statically at
// build time — the lite build (build-wp-plugin-lite.sh) inlines 'true' and
// rollup's dead-code elimination drops every gated branch, so no license UI
// and no batch code ship in the lite bundle. The full build defines 'false'.
// The lite zip is a RECOMPILE of this same source, never a fork: pro changes
// flow into lite only when a lite release is explicitly rebuilt.
// typeof-guarded so vitest (no define replacement) gets false instead of a
// ReferenceError; after vite replacement it folds to a constant either way.
declare const BP_LITE: boolean | undefined;
const IS_LITE = typeof BP_LITE !== 'undefined' && BP_LITE === true;

interface Props {
  config: MountConfig;
}

export function BricksLikemePanel({ config }: Props) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<PanelTab>('ai');
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [showLicenseModal, setShowLicenseModal] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [html, setHtml] = useState('');
  const [css, setCss] = useState('');
  const [js, setJs] = useState('');
  const [useAIConvert, setUseAIConvert] = useState(false);
  const [referenceImage, setReferenceImage] = useState<{ base64: string; mimeType: string; fileName: string } | null>(null);
  // 1.0.29: the too-short block's only feedback used to be a 4s toast — a
  // Chinese user typing a complete 7-character prompt ("生成类似的结构") saw
  // Generate "do nothing". This flag lights a PERSISTENT inline hint at the
  // prompt box until the prompt clears the (now CJK-aware) minimum.
  const [shortBlocked, setShortBlocked] = useState(false);
  useEffect(() => {
    if (!isPromptTooShort(prompt, !!referenceImage)) setShortBlocked(false);
  }, [prompt, referenceImage]);
  const [lastResult, setLastResult] = useState<any>(null);
  const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  // 2.0.5.14: persistent batch report (review finding — every batch outcome
  // was a 4s auto-dismissing toast, so fast failures looked like "something
  // flashed and vanished" with nothing left to read). Persists until the
  // next run or Clear; rendered by AITab.
  const [batchLog, setBatchLog] = useState<BatchLogEntry[] | null>(null);
  const [blTheme, setBlTheme] = useState<'light' | 'dark'>(() => {
    try { return (localStorage.getItem('bl_panel_theme') as 'light' | 'dark') || 'light'; } catch { return 'light'; }
  });
  // 1.0.41: built-in zero-specificity fluid token CSS + automatic ACSS
  // detection makes the manual "Adapt to ACSS" toggle obsolete — every
  // generation uses the unified fluid design system automatically.
  // 1.0.38: Fast Mode (Blueprint) toggle — Pro-only, default ON when no
  // reference image is attached. Selects matching layout blueprints locally
  // and fills copy + theme tokens in one fast LLM call (jsonMode: true),
  // falling back gracefully to parallel bespoke batch generation if needed.
  const [fastMode, setFastMode] = useState<boolean>(() => {
    try { return localStorage.getItem('bl_fast_mode') !== '0'; } catch { return true; }
  });
  useEffect(() => {
    try { localStorage.setItem('bl_fast_mode', fastMode ? '1' : '0'); } catch { /* private mode */ }
  }, [fastMode]);
  const blueprintCatalogRef = useRef<BlueprintEntry[] | null>(null);
  const blueprintCatalogSourceRef = useRef<LibraryTemplate[] | null>(null);
  const [healthPanelOpen, setHealthPanelOpen] = useState(false);
  // Copy Result feedback (user request 2026-08-31): a successful clipboard
  // write flips the button to "✅ Copied!" for 2.5s — the toast alone was
  // easy to miss next to the button the user just clicked.
  const [copiedFlash, setCopiedFlash] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 1.0.11 (review F7): aborts the running batch. The signal reaches the
  // in-flight fetch (proxy-generate), so Cancel actually stops the request
  // and the server-side stream, instead of only hiding the progress bar.
  const batchAbortRef = useRef<AbortController | null>(null);

  const auth = useAuth();
  const license = useLicense();
  const toasts = useToast();
  const generator = useGenerate();
  const converter = useConvert();
  const health = useHealthChecks();
  const [hasGlobalKey, setHasGlobalKey] = useState<boolean>(() =>
    Boolean(config.hasGlobalKey ?? (typeof window !== 'undefined' ? (window as any).bricksLikemeConfig?.hasGlobalKey : false)),
  );
  const isConfigured = auth.isAuthenticated || hasGlobalKey;

  // Pro gating — LIVE since 1.0.36 (2026-11-30): Batch Generate requires an
  // activated license. The public beta's everything-unlocked period ended
  // with the launch of Solo/Studio/Agency pricing. In the lite build
  // (IS_LITE) batch/license code is eliminated — isPro stays false so
  // nothing accidentally reaches Pro-only paths.
  const PRO_GATE_LIVE = true;
  const isPro = !IS_LITE && (!PRO_GATE_LIVE || !!license.state?.is_pro);
  const proTemplates = useProTemplates(isPro);

  // 1.0.39: adopt WP defaultProvider/defaultModel ONLY when localStorage has no
  // user-saved entry (!savedAt) OR when WP Settings were saved more recently
  // (settingsUpdatedAt > local savedAt). Previously this unconditionally
  // overwrote localStorage on every editor reload, reverting editor picks.
  useEffect(() => {
    const winCfg = typeof window !== 'undefined' ? (window as any).bricksLikemeConfig : undefined;
    const wpProvider = config.defaultProvider ?? winCfg?.defaultProvider;
    const wpModel = config.defaultModel ?? winCfg?.defaultModel;
    const wpUpdatedAt = Number(config.settingsUpdatedAt ?? winCfg?.settingsUpdatedAt ?? 0) || 0;
    const localSavedAt = auth.auth.savedAt ?? 0;
    if ((wpProvider || wpModel) && (!localSavedAt || wpUpdatedAt > localSavedAt)) {
      auth.setAuth({
        ...auth.auth,
        provider: wpProvider ?? auth.auth.provider,
        model: wpModel ?? auth.auth.model,
        savedAt: wpUpdatedAt,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleSaveSettings(next: AuthState) {
    const now = Math.floor(Date.now() / 1000);
    auth.setAuth({ ...next, savedAt: now });
    setShowKeyModal(false);

    const proxyUrl = window.bricksLikemeConfig?.proxyUrl;
    const nonce = (window.bricksLikemeConfig as any)?.nonce;
    if (!proxyUrl || !nonce) {
      toasts.push({ type: 'success', message: 'Settings saved' });
      return;
    }

    try {
      const res = await fetch(proxyUrl.replace(/\/$/, '') + '/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': nonce },
        body: JSON.stringify({
          provider: next.provider,
          model: next.model,
          apiKey: next.apiKey,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        if (typeof data.hasGlobalKey === 'boolean') {
          setHasGlobalKey(data.hasGlobalKey);
          if (window.bricksLikemeConfig) {
            (window.bricksLikemeConfig as any).hasGlobalKey = data.hasGlobalKey;
          }
        }
        const syncedAt = typeof data.settingsUpdatedAt === 'number' && data.settingsUpdatedAt > 0
          ? data.settingsUpdatedAt
          : now;
        auth.setAuth({ ...next, savedAt: syncedAt });
        if (window.bricksLikemeConfig) {
          (window.bricksLikemeConfig as any).settingsUpdatedAt = syncedAt;
        }
        toasts.push({
          type: 'success',
          message: data.savedToWp
            ? 'Settings saved & synced to WordPress.'
            : 'Settings saved for this browser.',
        });
      } else {
        toasts.push({
          type: 'info',
          message: `Settings saved locally (WordPress sync failed: ${data?.error || `HTTP ${res.status}`}).`,
        });
      }
    } catch (e: any) {
      toasts.push({
        type: 'info',
        message: `Settings saved locally (WordPress sync failed: ${e?.message || 'network error'}).`,
      });
    }
  }

  // Keyboard shortcuts (panel only): Esc closes the topmost layer (health
  // popover → then modals' own dismiss → then the panel), Ctrl/Cmd+Enter
  // submits the ACTIVE tab. Templates has no submit action, so it's excluded.
  // Note: key/license/JS-confirm modals don't register their own Esc handler —
  // they are guarded here so Esc does nothing while they're open.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !showKeyModal && !showLicenseModal && !healthPanelOpen) {
        setOpen(false);
      }
      if (
        (e.ctrlKey || e.metaKey) && e.key === 'Enter'
        && !showKeyModal && !showLicenseModal && !healthPanelOpen
        && activeTab !== 'templates'
      ) {
        e.preventDefault();
        if (!generator.isProcessing && !converter.isProcessing && !batchRunning) {
          handleSubmit();
        }
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, showKeyModal, showLicenseModal, healthPanelOpen, prompt, html, css, js, useAIConvert, activeTab, generator.isProcessing, converter.isProcessing, batchRunning, auth.auth, referenceImage, fastMode, isPro]);

  // Closing the main panel takes its popover with it (HealthPanel renders
  // inside the modal container) — reset the flag so reopening starts clean.
  useEffect(() => {
    if (!open) setHealthPanelOpen(false);
  }, [open]);

  // Clear the copied-flash timer on unmount — a pending setTimeout firing
  // after the panel is gone would setState on an unmounted component.
  useEffect(() => () => {
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
  }, []);

  /** Trigger the browser's native clipboard-permission dialog by reading
   *  the clipboard once (value discarded — we only need the grant). */
  async function handleFixClipboard(): Promise<boolean> {
    try {
      await navigator.clipboard.readText();
      toasts.push({ type: 'success', message: 'Clipboard access granted!' });
      health.rerun();
      return true;
    } catch (e: any) {
      if (e?.name === 'NotAllowedError') {
        toasts.push({ type: 'error', message: 'Clipboard access denied. Enable it in your browser site settings for this page.' });
      } else {
        toasts.push({ type: 'info', message: 'Clipboard permission could not be requested here.' });
      }
      health.rerun();
      return false;
    }
  }

  /** Append one line to the persistent batch report. Functional update so
   *  rapid progress events can't clobber each other. */
  function appendBatchLine(entry: BatchLogEntry) {
    setBatchLog((log) => [...(log ?? []), entry]);
  }

  async function handleFastBlueprintGenerate() {
    if (!isConfigured) { setShowKeyModal(true); return; }
    if (!isPro) {
      setShowLicenseModal(true);
      toasts.push({ type: 'info', message: 'Batch Generate is a Pro feature. Activate your license to unlock it.' });
      return;
    }
    if (isPromptTooShort(prompt)) {
      setShortBlocked(true);
      toasts.push({ type: 'error', message: 'Please describe the page you want to generate (a bit more detail — Chinese/Japanese/Korean characters count double).' });
      return;
    }
    const proxyUrl = window.bricksLikemeConfig?.proxyUrl;
    const nonce = (window.bricksLikemeConfig as any)?.nonce;
    if (!proxyUrl || !nonce) {
      toasts.push({ type: 'error', message: 'Proxy mode is required for batch generation.' });
      return;
    }

    setBatchRunning(true);
    setBatchProgress({ current: 1, total: 2, sectionName: 'Fast Mode (Blueprint)', status: 'generating' });
    const controller = new AbortController();
    batchAbortRef.current = controller;
    setLastResult(null);
    generator.reset();
    setBatchLog([{ kind: 'info', text: '⚡ Fast Mode: matching layout blueprints…' }]);

    let fellBack = false;
    try {
      const activeTemplates = await proTemplates.ensureLoaded();
      if (!activeTemplates || activeTemplates.length === 0) {
        fellBack = true;
        await handleBatchGenerate({ fallbackNote: '⚡ Cloud templates unavailable — switching to parallel section generation…' });
        return;
      }
      if (!blueprintCatalogRef.current || blueprintCatalogSourceRef.current !== activeTemplates) {
        blueprintCatalogRef.current = extractBlueprintCatalog(activeTemplates);
        blueprintCatalogSourceRef.current = activeTemplates;
      }
      const catalog = blueprintCatalogRef.current;
      const selected = selectBlueprintsForPrompt(prompt.trim(), catalog);
      if (!selected || selected.length === 0) {
        fellBack = true;
        await handleBatchGenerate({ fallbackNote: '⚡ No matching blueprint — switching to parallel section generation…' });
        return;
      }

      appendBatchLine({ kind: 'info', text: `⚡ Matched ${selected.length} blueprint${selected.length === 1 ? '' : 's'}: ${selected.map((b) => b.name).join(', ')}` });
      const { systemPrompt, userMessage } = buildSlotFillPrompt(prompt.trim(), selected);
      const res = await proxyGenerate({
        prompt: userMessage,
        systemPrompt,
        provider: auth.auth.provider,
        model: auth.auth.model,
        apiKey: auth.auth.apiKey,
        proxyUrl,
        nonce,
        jsonMode: true,
        signal: controller.signal,
      });

      if (controller.signal.aborted) {
        appendBatchLine({ kind: 'info', text: '⏹ Cancelled — nothing was copied. Adjust the prompt and press Generate to start over.' });
        toasts.push({ type: 'info', message: 'Generation cancelled.' });
        return;
      }

      if (!res.ok || !res.content) {
        if (res.status === 401 || res.status === 403 || res.status === 429) {
          const msg = res.error || 'Fast Mode request failed';
          appendBatchLine({ kind: 'error', text: `❌ ${msg}` });
          toasts.push({ type: 'error', message: msg });
          return;
        }
        fellBack = true;
        await handleBatchGenerate({ fallbackNote: '⚡ Fast Mode call failed — falling back to parallel section generation…' });
        return;
      }

      const plan = parseBlueprintFillPlan(res.content);
      if (!plan) {
        fellBack = true;
        await handleBatchGenerate({ fallbackNote: '⚡ Fast Mode response could not be parsed — falling back to parallel section generation…' });
        return;
      }

      setBatchProgress({ current: 2, total: 2, sectionName: 'Hydrating blueprints', status: 'generating' });
      const hydrated = hydrateBlueprints(plan, catalog);
      if (!hydrated || !Array.isArray(hydrated.content) || hydrated.content.length === 0) {
        fellBack = true;
        await handleBatchGenerate({ fallbackNote: '⚡ Fast Mode produced an empty page — falling back to parallel section generation…' });
        return;
      }

      appendBatchLine({ kind: 'info', text: '📱 Checking phone fit (375px)…' });
      const audit = await auditMobileOverflow(hydrated as any);
      if (!audit.checked) {
        appendBatchLine({ kind: 'info', text: `📱 Fit check skipped (${audit.reason ?? 'unavailable'}) — eyeball the page at 375px after pasting.` });
      } else {
        for (const note of audit.fixed) appendBatchLine({ kind: 'warn', text: `📱 Auto-fixed: ${note}` });
        if (audit.findings.length) {
          const cap = 4;
          for (const f of audit.findings.slice(0, cap)) {
            appendBatchLine({ kind: 'warn', text: `📱 Still overflows on phones: ${describeFinding(f)}` });
          }
          if (audit.findings.length > cap) {
            appendBatchLine({ kind: 'warn', text: `📱 +${audit.findings.length - cap} more overflow spot(s) — check the page at 375px.` });
          }
          toasts.push({ type: 'info', message: `📱 ${audit.findings.length} element(s) may still overflow on phones — see the report before publishing.` });
        } else if (!audit.fixed.length) {
          appendBatchLine({ kind: 'ok', text: '📱 No horizontal overflow at 375px.' });
        }
      }

      setLastResult(hydrated);
      const copied = await writeBricksJSON(hydrated as any);
      const sc = hydrated.content.filter((e: any) => e.parent === 0).length;
      appendBatchLine({
        kind: 'ok',
        text: `⚡ ${sc} section${sc === 1 ? '' : 's'} generated (Fast Mode) — ${copied ? 'copied to clipboard, Ctrl+V in Bricks' : 'clipboard blocked: use the 📋 Copy Result button, then Ctrl+V'}`,
      });
      toasts.push({
        type: copied ? 'success' : 'error',
        message: copied
          ? `⚡ ${sc} section${sc === 1 ? '' : 's'} generated (Fast Mode). Ctrl+V to paste into Bricks.`
          : `⚡ ${sc} section${sc === 1 ? '' : 's'} generated (Fast Mode) — clipboard blocked, use the 📋 Copy Result button below.`,
      });
    } catch {
      if (controller.signal.aborted) {
        appendBatchLine({ kind: 'info', text: '⏹ Cancelled — nothing was copied.' });
        toasts.push({ type: 'info', message: 'Generation cancelled.' });
        return;
      }
      fellBack = true;
      await handleBatchGenerate({ fallbackNote: '⚡ Fast Mode encountered an error — falling back to parallel section generation…' });
    } finally {
      if (!fellBack) {
        setBatchRunning(false);
        setBatchProgress(null);
      }
    }
  }

  async function handleBatchGenerate(batchOpts?: { fallbackNote?: string }) {
    if (!isConfigured) { setShowKeyModal(true); return; }
    if (!isPro) {
      setShowLicenseModal(true);
      toasts.push({ type: 'info', message: 'Batch Generate is a Pro feature. Activate your license to unlock it.' });
      return;
    }
    if (isPromptTooShort(prompt)) {
      setShortBlocked(true);
      toasts.push({ type: 'error', message: 'Please describe the page you want to generate (a bit more detail — Chinese/Japanese/Korean characters count double).' });
      return;
    }
    const proxyUrl = window.bricksLikemeConfig?.proxyUrl;
    const nonce = (window.bricksLikemeConfig as any)?.nonce;
    if (!proxyUrl || !nonce) {
      toasts.push({ type: 'error', message: 'Proxy mode is required for batch generation.' });
      return;
    }

    setBatchRunning(true);
    setBatchProgress(null);
    const controller = new AbortController();
    batchAbortRef.current = controller;
    // Clear stale surfaces so the footer Copy Result button and the AI tab
    // can't present the PREVIOUS run's payload/output while this one runs
    // (review 2026-08-31: after a failed batch, Copy Result still served the
    // last successful page, and a stale single-shot thinking block stayed on
    // screen for the whole batch).
    setLastResult(null);
    generator.reset();
    setBatchLog(
      batchOpts?.fallbackNote
        ? [{ kind: 'info', text: batchOpts.fallbackNote }, { kind: 'info', text: '▶ Started batch generation' }]
        : [{ kind: 'info', text: '▶ Started batch generation' }],
    );

    try {
      const result = await proxyGenerateFullPage(
        prompt.trim(),
        { provider: auth.auth.provider, model: auth.auth.model, apiKey: auth.auth.apiKey, proxyUrl, nonce, signal: controller.signal, acssTokens: true },
        (p) => {
          setBatchProgress(p);
          // Live per-section trace. Retries surface as extra ▶ lines — exactly
          // the diagnostic the old 4s toast could never show.
          if (p.status === 'generating') appendBatchLine({ kind: 'info', text: `▶ ${p.current}/${p.total} ${p.sectionName}` });
          else if (p.status === 'done') appendBatchLine({ kind: 'ok', text: `✅ ${p.current}/${p.total} ${p.sectionName}` });
          else appendBatchLine({ kind: 'error', text: `❌ ${p.current}/${p.total} ${p.sectionName}` });
        },
      );

      // Persistent result lines — the toasts below are 4s echoes; this report
      // is the record of truth and survives until the next run or Clear.

      // 1.0.11 (review F7): the user pressed Cancel — discard the partial
      // merge (same policy as the desktop app) instead of pasting half a
      // page. The ❌ line for the aborted section above is the honest trace.
      if (controller.signal.aborted) {
        appendBatchLine({ kind: 'info', text: '⏹ Cancelled — partial output was discarded, nothing was copied. Adjust the prompt and press Generate to start over.' });
        toasts.push({ type: 'info', message: 'Batch cancelled.' });
        return;
      }

      const errs = result.errors ?? [];
      const warns = result.warnings ?? [];
      // 1.0.12 (review F11): errors print IN FULL — they name sections that
      // are missing from the pasted page and are the part the user must
      // read. Warnings stay capped for scroll sanity, but the cap now says
      // where the rest is (browser console) instead of just counting it.
      for (const e of errs) appendBatchLine({ kind: 'error', text: `Error: ${e}` });
      const wcap = 8;
      for (const w of warns.slice(0, wcap)) appendBatchLine({ kind: 'warn', text: `⚠ ${w}` });
      if (warns.length > wcap) {
        appendBatchLine({ kind: 'warn', text: `+${warns.length - wcap} more warning(s) — full list in the browser console (F12).` });
        // eslint-disable-next-line no-console
        console.info('[bricks-likeme] batch validation warnings:', warns);
      }

      if (result.ok && result.merged) {
        // 1.0.30 overflow gate: measure the finished page at phone width
        // BEFORE the clipboard gets it — auto-fixes land in the pasted JSON
        // and survivors are named here. The audit mutates `merged` in place
        // and can never block the copy: if measurement is unavailable it
        // reports checked:false and the paste proceeds untouched.
        appendBatchLine({ kind: 'info', text: '📱 Checking phone fit (375px)…' });
        const audit = await auditMobileOverflow(result.merged as any);
        if (!audit.checked) {
          // The reason travels with the line: a screenshot of the batch report
          // then says WHICH failure shape fired (styles stripped / frame never
          // rendered / timeout) instead of a dead "skipped" — that is the
          // diagnostic we need from the first real batches in the wild.
          appendBatchLine({ kind: 'info', text: `📱 Fit check skipped (${audit.reason ?? 'unavailable'}) — eyeball the page at 375px after pasting.` });
        } else {
          for (const note of audit.fixed) appendBatchLine({ kind: 'warn', text: `📱 Auto-fixed: ${note}` });
          if (audit.findings.length) {
            const cap = 4;
            for (const f of audit.findings.slice(0, cap)) {
              appendBatchLine({ kind: 'warn', text: `📱 Still overflows on phones: ${describeFinding(f)}` });
            }
            if (audit.findings.length > cap) {
              appendBatchLine({ kind: 'warn', text: `📱 +${audit.findings.length - cap} more overflow spot(s) — check the page at 375px.` });
            }
            toasts.push({ type: 'info', message: `📱 ${audit.findings.length} element(s) may still overflow on phones — see the report before publishing.` });
          } else if (!audit.fixed.length) {
            appendBatchLine({ kind: 'ok', text: '📱 No horizontal overflow at 375px.' });
          }
        }
        // lastResult lands only AFTER the audit finished mutating the page:
        // the footer Copy Result button activates with lastResult, and a
        // click during the (up to 3s) audit window would otherwise copy a
        // half-fixed object.
        setLastResult(result.merged);
        // 2.0.5.14: this write happens minutes after the click — the
        // transient user activation may have expired and the Bricks editor
        // iframe may lack clipboard-write permission. Discarding its result
        // produced a success toast over an empty clipboard ("paste showed
        // nothing"). Coach through the footer Copy Result button instead.
        const copied = await writeBricksJSON(result.merged as any);
        const sc = result.merged.content.filter((e: any) => e.parent === 0).length;
        appendBatchLine({
          kind: 'ok',
          text: `✅ ${sc} section${sc === 1 ? '' : 's'} generated${errs.length ? `, ${errs.length} failed` : ''} — ${copied ? 'copied to clipboard, Ctrl+V in Bricks' : 'clipboard blocked: use the 📋 Copy Result button, then Ctrl+V'}`,
        });
        toasts.push({
          type: copied ? 'success' : 'error',
          // 2.0.5.15: mirror the clipboard outcome (live T1: the iframe
          // blocks the write minutes after the click) — a success toast
          // telling the user to Ctrl+V over an empty clipboard is a lie.
          message: copied
            ? `✅ ${sc} section${sc === 1 ? '' : 's'} generated${errs.length ? `, ${errs.length} failed` : ''}. Ctrl+V to paste into Bricks.`
            : `✅ ${sc} section${sc === 1 ? '' : 's'} generated — clipboard blocked, use the 📋 Copy Result button below.`,
        });
      } else {
        appendBatchLine({ kind: 'error', text: '❌ Generation failed — no page produced. The errors above stay here; adjust the prompt and press Generate again.' });
        toasts.push({ type: 'error', message: `Generation failed: ${errs.join('; ')}` });
        // Coach the two fast-fail causes whose error text can't explain itself.
        const allErr = errs.join(' ');
        if (/rate limit/i.test(allErr)) {
          appendBatchLine({ kind: 'info', text: 'The site rate limiter kicked in — wait ~1 minute, then press Generate again.' });
        } else if (/HTTP 40[13]|nonce/i.test(allErr)) {
          appendBatchLine({ kind: 'info', text: 'Your WordPress session looks expired — reload the Bricks editor page and try again.' });
        }
      }
    } catch (e: any) {
      appendBatchLine({ kind: 'error', text: `❌ ${e?.message || 'Generation failed'}` });
      toasts.push({ type: 'error', message: e?.message || 'Generation failed' });
    } finally {
      setBatchRunning(false);
      setBatchProgress(null);
    }
  }

  async function handleSubmit() {
    if (activeTab === 'ai') {
      // Only the AI paths need a key. The Import tab's default converter is
      // deterministic and runs entirely in-browser — gating it behind the key
      // modal left key-less lite users pressing Convert to a modal instead
      // of a conversion (its AI path below re-checks auth and silently uses
      // the deterministic engine when unauthenticated).
      if (!isConfigured) {
        setShowKeyModal(true);
        return;
      }
      // CJK-aware minimum; a reference image drops it to "express intent"
      // (4) — the image itself is the design spec (1.0.29).
      if (isPromptTooShort(prompt, !!referenceImage)) {
        setShortBlocked(true);
        toasts.push({ type: 'error', message: 'Please add a little more detail — or attach a reference image (Chinese/Japanese/Korean characters count double).' });
        return;
      }
      // 2.0.5.13 — one button, one engine (user decision 2026-08-30). The
      // pro build routes Generate through the batch pipeline: page context
      // per section, per-section retry, deterministic id rewrite. A small
      // request just plans a single section, so there is no "small prompt"
      // case where the old single-shot was better. The single-shot path
      // survives for (a) lite builds and (b) reference images — the batch
      // driver has no image support, and silently dropping an attached
      // reference image would be worse than a single-shot answer.
      if (!IS_LITE && !referenceImage) {
        if (!isPro) {
          setShowLicenseModal(true);
          toasts.push({ type: 'info', message: 'Batch Generate is a Pro feature. Activate your license to unlock it.' });
          return;
        }
        // 1.0.40: single-section prompts (e.g. "Design a 3-card feature section
        // with icon, title, and description.") go straight to 1 direct LLM call
        // using SECTION_SYSTEM_PROMPT instead of hijacking into Fast Mode
        // blueprints or wasting a Planner roundtrip.
        if (isSingleSectionPrompt(prompt.trim())) {
          setLastResult(null);
          setBatchLog(null);
          const singleRes = await generator.run({
            prompt: prompt.trim(),
            apiKey: auth.auth.apiKey,
            provider: auth.auth.provider,
            model: auth.auth.model,
            systemPrompt: SECTION_SYSTEM_PROMPT,
          });
          if (singleRes.type === 'complete') {
            const audit = await auditMobileOverflow(singleRes.result as any);
            generator.syncResult(singleRes.result);
            setLastResult(singleRes.result);
            const ok = await writeBricksJSON(singleRes.result);
            if (audit.checked && audit.findings.length) {
              toasts.push({ type: 'info', message: `📱 ${audit.findings.length} element(s) may overflow on phones: ${audit.findings.map(describeFinding).slice(0, 3).join('; ')} — verify at 375px.` });
            } else if (audit.checked && audit.fixed.length) {
              toasts.push({ type: 'info', message: `📱 Auto-fixed ${audit.fixed.length} phone-fit issue(s) at 375px.` });
            }
            if (ok) {
              toasts.push({ type: 'success', message: '✅ JSON copied! Click Bricks canvas → Ctrl+V to insert.' });
            } else {
              toasts.push({ type: 'error', message: 'Clipboard write failed (browser blocked it). Use the Copy button in the footer, then Ctrl+V in Bricks.' });
            }
          } else if (singleRes.type === 'error') {
            toasts.push({ type: 'error', message: singleRes.message });
          }
          return;
        }
        if (fastMode) {
          await handleFastBlueprintGenerate();
        } else {
          await handleBatchGenerate();
        }
        return;
      }
      const result = await generator.run({
        prompt,
        apiKey: auth.auth.apiKey,
        provider: auth.auth.provider,
        model: auth.auth.model,
        referenceImage: referenceImage ?? undefined,
      });
      if (result.type === 'complete') {
        // 1.0.30: the single-shot path (lite builds, reference images) runs
        // the same phone-fit gate — fixes land in the JSON before the
        // clipboard copy; survivors surface as a toast (no batch report here).
        const audit = await auditMobileOverflow(result.result as any);
        // 1.0.38: re-sync useGenerate's codeBuffer + thinking display AFTER
        // auditMobileOverflow() mutates result.result in place (fixes codeBuffer race).
        generator.syncResult(result.result);
        // lastResult AFTER the audit (see the batch path's race note).
        setLastResult(result.result);
        const ok = await writeBricksJSON(result.result);
        if (audit.checked && audit.findings.length) {
          toasts.push({ type: 'info', message: `📱 ${audit.findings.length} element(s) may overflow on phones: ${audit.findings.map(describeFinding).slice(0, 3).join('; ')} — verify at 375px.` });
        } else if (audit.checked && audit.fixed.length) {
          toasts.push({ type: 'info', message: `📱 Auto-fixed ${audit.fixed.length} phone-fit issue(s) at 375px.` });
        }
        if (ok) {
          toasts.push({ type: 'success', message: '✅ JSON copied! Click Bricks canvas → Ctrl+V to insert.' });
        } else {
          toasts.push({ type: 'error', message: 'Clipboard write failed (browser blocked it). Use the Copy button in the footer, then Ctrl+V in Bricks.' });
        }
      } else if (result.type === 'error') {
        toasts.push({ type: 'error', message: result.message });
      }
    } else {
      if (!html.trim()) {
        toasts.push({ type: 'error', message: 'Please enter HTML to convert.' });
        return;
      }

      // Deterministic engine — the default path (instant, in-browser, no API)
      // and the fallback when the AI conversion fails outright or comes back
      // unparseable/invalid. 1.0.11 (review F3): the AI path used to dead-end
      // on invalid JSON with an error toast; it now falls back like any
      // other AI failure.
      const convertDeterministic = async () => {
        const r = await converter.run({ html, css, allowJavaScript: js.trim() !== '', javascript: js.trim() !== '' ? js : undefined });
        if (r.ok && r.json) {
          // 1.0.30: converted pages get the same phone-fit gate as generated
          // ones — user HTML carries tables and fixed widths just like model
          // output does. Fix/finding toasts mirror the generate paths; a
          // skip stays silent (no all-clear was ever shown here either).
          const audit = await auditMobileOverflow(r.json as any);
          setLastResult(r.json);
          const okCopy = await writeBricksJSON(r.json);
          if (audit.checked && audit.findings.length) {
            toasts.push({ type: 'info', message: `📱 ${audit.findings.length} element(s) may overflow on phones: ${audit.findings.map(describeFinding).slice(0, 3).join('; ')} — verify at 375px.` });
          } else if (audit.checked && audit.fixed.length) {
            toasts.push({ type: 'info', message: `📱 Auto-fixed ${audit.fixed.length} phone-fit issue(s) at 375px.` });
          }
          toasts.push(okCopy
            ? { type: 'success', message: 'Converted (deterministic). Ctrl+V in Bricks.' }
            : { type: 'error', message: 'Converted, but clipboard write failed. Use the Copy button in the footer.' });
        } else {
          toasts.push({ type: 'error', message: r.warnings[0] || 'Conversion failed.' });
        }
      };

      // AI conversion only when user explicitly opts in via the checkbox.
      // Deterministic converter is the default — it's instant and always works.
      if (useAIConvert && isConfigured && !!window.bricksLikemeConfig?.proxyUrl) {
        toasts.push({ type: 'info', message: '🤖 AI converting with template knowledge…' });
        const result = await proxyConvert({
          html,
          css: css || undefined,
          provider: auth.auth.provider,
          model: auth.auth.model,
          apiKey: auth.auth.apiKey,
          proxyUrl: window.bricksLikemeConfig!.proxyUrl!,
          nonce: (window.bricksLikemeConfig as any)!.nonce!,
        });

        // Clear any stale result first so the footer "Copy Result" button
        // doesn't offer a previously-copied payload unrelated to this run.
        setLastResult(null);

        if (!result.ok || !result.content) {
          toasts.push({ type: 'info', message: 'AI failed, using deterministic converter…' });
          await convertDeterministic();
          return;
        }

        // 1.0.11 (review F3): the same hardening pipeline the generate
        // paths run — merged-object split, common-mistake coercion,
        // responsive repair, random id salt, schema validation. Before
        // this, the model's JSON went to the clipboard raw: two AI
        // conversions on one page collided ids (the 1.0.8 defect, one path
        // over) and invalid shapes shipped with a green toast.
        const doc = normalizeAIDoc(result.content);
        if (!doc.ok) {
          toasts.push({ type: 'info', message: `${doc.error} — using deterministic converter.` });
          await convertDeterministic();
          return;
        }

        if (doc.warnings.length > 0) {
          toasts.push({ type: 'info', message: `⚠ ${doc.warnings.length} warning(s) in AI conversion: ${doc.warnings[0]}` });
        }
        // 1.0.30: AI-converted output is model JSON — the exact defect class
        // the gate exists for. Audit after the hardening pipeline, before the
        // clipboard (same contract as the generate paths).
        const audit = await auditMobileOverflow(doc.doc as any);
        // lastResult AFTER the audit (the batch path's race note): the footer
        // Copy button activates with lastResult and must not serve a
        // half-fixed object during the audit window.
        setLastResult(doc.doc);
        if (audit.checked && audit.findings.length) {
          toasts.push({ type: 'info', message: `📱 ${audit.findings.length} element(s) may overflow on phones: ${audit.findings.map(describeFinding).slice(0, 3).join('; ')} — verify at 375px.` });
        } else if (audit.checked && audit.fixed.length) {
          toasts.push({ type: 'info', message: `📱 Auto-fixed ${audit.fixed.length} phone-fit issue(s) at 375px.` });
        }
        const ok = await writeBricksJSON(doc.doc);
        toasts.push(ok
          ? { type: 'success', message: '✅ AI converted! Ctrl+V in Bricks.' }
          : { type: 'error', message: 'AI converted, but clipboard write failed. Use the Copy button in the footer.' });
      } else {
        await convertDeterministic();
      }
    }
  }

  function handleClear() {
    if (activeTab === 'ai') {
      setPrompt('');
      setReferenceImage(null);
      setLastResult(null);
      setBatchLog(null);
      generator.reset();
    } else if (activeTab === 'import') {
      setHtml(''); setCss(''); setJs('');
      setLastResult(null);
      converter.reset();
    } else {
      // templates tab — nothing to clear
    }
  }

  const i18n = config.i18n ?? {};
  void i18n; // kept for backward-compat; translations go through t()

  return (
    <>
      <button
        className={`brickslikeme-trigger ${open ? 'active' : ''}`}
        title="Bricks Likeme"
        onClick={() => setOpen((o) => !o)}
      >
        <span className="brickslikeme-logo-img" aria-hidden="true">
          <svg viewBox="0 0 256 256" focusable="false">
            <rect width="256" height="256" rx="48" fill="#2B62E3" />
            <rect x="40" y="150" width="85" height="55" rx="8" fill="#F7F9FC" />
            <rect x="132" y="150" width="85" height="55" rx="8" fill="#A9BEEA" />
            <rect x="86" y="80" width="85" height="55" rx="8" fill="#F7F9FC" />
            <path d="M200 33 C203 48 207 52 222 55 C207 58 203 62 200 77 C197 62 193 58 178 55 C193 52 197 48 200 33 Z" fill="#FFFFFF" />
          </svg>
        </span>
        <span className="brickslikeme-trigger-label">Bricks Likeme</span>
      </button>

      {open && (
        <div className="brickslikeme-modal open">
          <div className="brickslikeme-modal-backdrop" onClick={() => setOpen(false)} />
          <div className="brickslikeme-modal-container" onClick={(e) => e.stopPropagation()} data-bl-theme={blTheme}>
            <div className="brickslikeme-header">
              <div className="brickslikeme-header-left">
                <span className="brickslikeme-header-logo">{t('panel.title', 'Bricks Likeme')}</span>
                <span data-health-badge>
                  <HealthBadge issues={health.issues} onClick={() => setHealthPanelOpen((o) => !o)} />
                </span>
              </div>
              <div className="brickslikeme-header-right">
                <button
                  className="brickslikeme-btn small brickslikeme-theme-toggle"
                  onClick={() => {
                    const next = blTheme === 'light' ? 'dark' : 'light';
                    setBlTheme(next);
                    try { localStorage.setItem('bl_panel_theme', next); } catch {}
                  }}
                  title={blTheme === 'light' ? '🌙 Dark mode' : '☀️ Light mode'}
                  style={{ padding: '4px 8px', font: 'inherit', lineHeight: 1 }}
                >
                  {blTheme === 'light' ? '🌙' : '☀️'}
                </button>
                {!IS_LITE && license.state?.activated && license.state?.is_pro ? (
                  <button
                    className="brickslikeme-btn small"
                    title={`Pro ${license.state.plan === 'pro-updates' ? '+ Updates' : 'Lifetime'} · ${license.state.key_masked ?? ''}`}
                    onClick={() => setShowLicenseModal(true)}
                    style={{ font: 'inherit', padding: '4px 10px', border: '1px solid var(--bai-success, #16a34a)', color: 'var(--bai-success, #16a34a)' }}
                  >
                    ✓ Pro
                  </button>
                ) : !IS_LITE ? (
                  <button
                    className="brickslikeme-btn small"
                    title="Activate a Bricks Likeme Pro license"
                    onClick={() => setShowLicenseModal(true)}
                    style={{ font: 'inherit', padding: '4px 10px' }}
                  >
                    Activate Pro
                  </button>
                ) : null}
                {isConfigured ? (
                  <button className="brickslikeme-user-btn" onClick={() => setShowKeyModal(true)}>
                    {auth.auth.provider} ⚙
                  </button>
                ) : (
                  <button className="brickslikeme-btn small primary" onClick={() => setShowKeyModal(true)}>
                    {t('panel.configure', 'Configure')}
                  </button>
                )}
                <button
                  className="brickslikeme-close"
                  onClick={() => setOpen(false)}
                  aria-label={t('panel.close', 'Close')}
                >
                  ×
                </button>
              </div>
            </div>

            <div className="brickslikeme-nav">
              <button
                className={`brickslikeme-nav-btn ${activeTab === 'ai' ? 'active' : ''}`}
                onClick={() => setActiveTab('ai')}
              >
                ✨ <span>{t('nav.generate', 'Generate with Bricks Likeme')}</span>
              </button>
              <button
                className={`brickslikeme-nav-btn ${activeTab === 'import' ? 'active' : ''}`}
                onClick={() => setActiveTab('import')}
              >
                📥 <span>{t('nav.import', 'Import HTML & CSS')}</span>
              </button>
              <button
                className={`brickslikeme-nav-btn ${activeTab === 'templates' ? 'active' : ''}`}
                onClick={() => setActiveTab('templates')}
              >
                📦 <span>{t('nav.templates', 'Templates')}</span>
              </button>
            </div>

            <div className="brickslikeme-content">
              {activeTab === 'ai' ? (
                <AITab
                  prompt={prompt}
                  onPromptChange={setPrompt}
                  onImageChange={setReferenceImage}
                  onImageError={(m) => toasts.push({ type: 'error', message: m })}
                  image={referenceImage}
                  shortBlocked={shortBlocked}
                  onSubmit={handleSubmit}
                  isProcessing={generator.isProcessing}
                  thinking={generator.thinking}
                  status={generator.status}
                  batchLog={batchLog}
                  batchRunning={batchRunning}
                  fastMode={fastMode}
                  onFastModeChange={setFastMode}
                />
              ) : activeTab === 'import' ? (
                <>
                  <ImportTab
                    html={html}
                    css={css}
                    js={js}
                    onChange={(field, value) => field === 'html' ? setHtml(value) : field === 'css' ? setCss(value) : setJs(value)}
                  />
                  {isConfigured && !!window.bricksLikemeConfig?.proxyUrl && (
                    <label className="brickslikeme-checkbox-label" style={{ marginTop: 8, fontSize: 12 }}>
                      <input
                        type="checkbox"
                        checked={useAIConvert}
                        onChange={(e) => setUseAIConvert(e.target.checked)}
                      />
                      <span className="brickslikeme-checkbox-text">🤖 AI-assisted conversion (slower, better quality, uses API credits)</span>
                    </label>
                  )}
                </>
              ) : (
                <TemplateGallery
                  locked={!IS_LITE && PRO_GATE_LIVE && !license.state?.is_pro}
                  templates={IS_LITE ? undefined : proTemplates.templates}
                  loading={!IS_LITE && proTemplates.loading}
                  error={!IS_LITE ? proTemplates.error : null}
                  onRefresh={!IS_LITE && isPro ? () => { void proTemplates.refresh(); } : undefined}
                  onRequestActivate={!IS_LITE ? () => {
                    setShowLicenseModal(true);
                    toasts.push({ type: 'info', message: 'Templates require an active Pro license. Activate your license to unlock.' });
                  } : undefined}
                  onCopied={(ok, template) => {
                    toasts.push({
                      type: ok ? 'success' : 'error',
                      message: ok
                        ? `✅ "${template.name}" copied! Ctrl+V in Bricks.`
                        : `Copy failed for "${template.name}".`,
                    });
                  }}
                />
              )}
            </div>

            {activeTab !== 'templates' && (
            <div className="brickslikeme-footer">
              {batchProgress && (
                <div style={{ width: '100%', marginBottom: 6, padding: '4px 8px', background: 'var(--bai-surface-elevated)', borderRadius: 6, fontSize: 11, color: 'var(--bai-text-secondary)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                    <span>{batchProgress.status === 'done' ? '✅' : batchProgress.status === 'failed' ? '❌' : '⏳'} {batchProgress.sectionName} ({batchProgress.current}/{batchProgress.total})</span>
                  </div>
                  <div style={{ height: 3, background: 'var(--bai-border)', borderRadius: 2, overflow: 'hidden' }}>
                    <div style={{ width: `${(batchProgress.current / batchProgress.total) * 100}%`, height: '100%', background: 'var(--bai-primary)', transition: 'width 0.3s' }} />
                  </div>
                </div>
              )}
              <div className="brickslikeme-footer-right">
                {batchRunning && (
                  <button
                    className="brickslikeme-btn secondary"
                    onClick={() => batchAbortRef.current?.abort()}
                    title="Stop the running batch — partial output is discarded"
                  >
                    ⏹ {t('footer.cancel', 'Cancel')}
                  </button>
                )}
                {lastResult && !generator.isProcessing && !batchRunning && (
                  <button
                    className="brickslikeme-btn secondary"
                    onClick={async () => {
                      const ok = await writeBricksJSON(lastResult);
                      toasts.push({ type: ok ? 'success' : 'error', message: ok ? '✅ Copied! Ctrl+V in Bricks.' : 'Copy failed. Select the code panel and copy manually (Ctrl+C).' });
                      if (ok) {
                        setCopiedFlash(true);
                        if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
                        copiedTimerRef.current = setTimeout(() => setCopiedFlash(false), 2500);
                      } else {
                        // A lingering "✅ Copied!" from an earlier success must
                        // not survive a failed re-copy (review 2.0.5.14).
                        setCopiedFlash(false);
                      }
                    }}
                  >
                    {copiedFlash ? '✅ Copied! Ctrl+V in Bricks' : `📋 ${t('footer.copyResult', 'Copy Result')}`}
                  </button>
                )}
                <button className="brickslikeme-btn secondary" onClick={handleClear}>
                  {t('footer.clear', 'Clear')}
                </button>
                <button
                  className="brickslikeme-btn primary"
                  onClick={handleSubmit}
                  disabled={generator.isProcessing || converter.isProcessing || batchRunning}
                  title={activeTab === 'ai' && !IS_LITE && !referenceImage ? "AI plans your page, generates it section by section (each with page context + retry), then merges into one full page. Tip: list sections explicitly (e.g. 'Hero: ...', 'Features: ...') to preserve all of them." : activeTab === 'ai' && !IS_LITE && referenceImage ? 'Generate from your prompt + reference image (single shot).' : undefined}
                >
                  {/* 2.0.5.13: pro's Generate IS the batch engine now — the
                      progress label lives on the button itself (the separate
                      Batch Generate button was removed in the merge). */}
                  {activeTab === 'ai'
                    ? (batchRunning ? `⏳ ${batchProgress?.sectionName ?? ''} (${batchProgress?.current ?? 0}/${batchProgress?.total ?? '?'})` : t('footer.generate', 'Generate'))
                    : t('footer.convert', 'Convert')}
                </button>
              </div>
            </div>
            )}

            <HealthPanel
              open={healthPanelOpen}
              issues={health.issues}
              onFixClipboard={handleFixClipboard}
              onClose={() => setHealthPanelOpen(false)}
              onRerun={health.rerun}
            />
          </div>
        </div>
      )}

      <ApiKeyModal
        open={showKeyModal}
        initial={auth.auth}
        hasGlobalKey={hasGlobalKey}
        onSave={handleSaveSettings}
        onClose={() => setShowKeyModal(false)}
        theme={blTheme}
      />

      {!IS_LITE && (
        <LicenseModal
          open={showLicenseModal}
          license={license}
          onClose={() => setShowLicenseModal(false)}
        />
      )}

      <ToastContainer toasts={toasts.list} onDismiss={toasts.dismiss} />
    </>
  );
}
