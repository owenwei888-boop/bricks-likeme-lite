// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
//
// License modal — shown when user clicks "Activate Pro" in the panel header
// or when they try to use a gated feature without a license.

import { useState } from 'react';
import type { UseLicense } from '../hooks/useLicense.js';

interface Props {
  open: boolean;
  license: UseLicense;
  onClose: () => void;
  onSuccess?: () => void;
}

export function LicenseModal({ open, license, onClose, onSuccess }: Props) {
  const [keyInput, setKeyInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!open) return null;

  const state = license.state;
  const activated = state?.activated && state?.is_pro;

  async function handleActivate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const trimmed = keyInput.trim().toUpperCase();
    if (!trimmed) {
      setErr('Paste your license key (BL-XXXX-XXXX-XXXX).');
      setBusy(false);
      return;
    }
    const result = await license.activate(trimmed);
    if (result.ok) {
      setKeyInput('');
      setBusy(false);
      onSuccess?.();
    } else {
      setErr(result.error || 'Activation failed.');
      setBusy(false);
    }
  }

  async function handleDeactivate() {
    if (!confirm('Deactivate this license on this site? You can re-activate later by entering the key again.')) return;
    setBusy(true);
    setErr(null);
    const result = await license.deactivate();
    if (!result.ok) setErr(result.error || 'Deactivation failed.');
    setBusy(false);
  }

  return (
    <div className="brickslikeme-modal open" role="dialog" aria-label="Bricks Likeme license">
      <div className="brickslikeme-modal-backdrop" onClick={onClose} />
      <div className="brickslikeme-modal-container" onClick={(e) => e.stopPropagation()} data-bl-theme="dark" style={{ maxWidth: 480 }}>
        <div className="brickslikeme-header">
          <div className="brickslikeme-header-left">
            <span className="brickslikeme-header-logo">{activated ? '✓ Pro active' : 'Activate Pro'}</span>
          </div>
          <button className="brickslikeme-close" onClick={onClose} aria-label="Close">×</button>
        </div>

        <div className="brickslikeme-content" style={{ padding: '24px 24px 32px' }}>
          {!activated ? (
            <>
              <p style={{ marginBottom: 16, fontSize: 14, lineHeight: 1.5, color: 'var(--bai-text-secondary)' }}>
                Paste your license key to unlock Batch Generate and the full 87-template library. The key is in your purchase email — format <code style={{ fontFamily: 'var(--bai-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)', background: 'var(--bai-surface-elevated)', color: 'var(--bai-text-primary, #e2e8f0)', padding: '2px 6px', borderRadius: 3, fontSize: 12 }}>BL-XXXX-XXXX-XXXX</code>.
              </p>
              {/* 1.0.13 (desktop live-report): this input used two text-color
              token names that styles.css never defines (a phantom
              `--bai-text` and a nonexistent tertiary variant; --bai-mono is
              undefined everywhere too). An undefined var with no fallback
              makes the property invalid-at-computed-value-time, so color
              fell back to INHERIT — in the desktop app that inherits the
              light theme's near-black body text onto the dark modal's input
              background: the key was invisible unless selected. Every var
              below now names a token that actually exists, with a dark
              fallback as belt-and-suspenders. See
              tests/license-modal-vars.test.ts — it cross-checks every
              var() against styles.css. */}
            <form onSubmit={handleActivate}>
                <input
                  type="text"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder="BL-XXXX-XXXX-XXXX"
                  autoFocus
                  style={{
                    width: '100%',
                    padding: '12px 14px',
                    background: 'var(--bai-surface-elevated)',
                    color: 'var(--bai-text-primary, #e2e8f0)',
                    border: '1px solid var(--bai-border)',
                    fontFamily: 'var(--bai-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)',
                    fontSize: 14,
                    letterSpacing: '0.04em',
                    marginBottom: 12,
                  }}
                />
                <button
                  type="submit"
                  className="brickslikeme-btn primary"
                  disabled={busy}
                  style={{ width: '100%' }}
                >
                  {busy ? 'Activating…' : 'Activate license'}
                </button>
              </form>
              {err && (
                <p style={{ marginTop: 12, fontSize: 13, color: 'var(--bai-danger, #dc2626)' }}>⚠ {err}</p>
              )}
              <p style={{ marginTop: 16, fontSize: 12, color: 'var(--bai-text-muted, #64748b)' }}>
                Don't have a license yet? <a href="https://brickslikeme.com/pricing" target="_blank" rel="noopener" style={{ color: 'var(--bai-primary)' }}>Buy Bricks Likeme Pro →</a>
              </p>
            </>
          ) : (
            <>
              <div style={{ background: 'var(--bai-surface-elevated)', padding: 16, marginBottom: 16 }}>
                <div style={{ fontSize: 13, color: 'var(--bai-text-secondary)', marginBottom: 4 }}>License key</div>
                <code style={{ fontFamily: 'var(--bai-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)', fontSize: 14 }}>{state?.key_masked}</code>
              </div>
              <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '8px 16px', fontSize: 13, marginBottom: 16 }}>
                <dt style={{ color: 'var(--bai-text-secondary)' }}>Plan</dt>
                <dd>{state?.plan === 'pro-updates' ? 'Pro + Updates' : 'Pro Lifetime'}</dd>
                <dt style={{ color: 'var(--bai-text-secondary)' }}>Status</dt>
                <dd>{state?.status}</dd>
                {state?.updates_until && (
                  <>
                    <dt style={{ color: 'var(--bai-text-secondary)' }}>Updates until</dt>
                    <dd>{new Date(state.updates_until).toLocaleDateString()}</dd>
                  </>
                )}
                <dt style={{ color: 'var(--bai-text-secondary)' }}>Activations</dt>
                <dd>{state?.activations_count} / {state?.max_activations}</dd>
                <dt style={{ color: 'var(--bai-text-secondary)' }}>Last verified</dt>
                <dd>{state?.last_verified ? new Date(state.last_verified).toLocaleString() : '—'}</dd>
              </dl>
              <button
                onClick={handleDeactivate}
                disabled={busy}
                className="brickslikeme-btn secondary"
                style={{ width: '100%' }}
              >
                {busy ? 'Deactivating…' : 'Deactivate on this site'}
              </button>
              {err && (
                <p style={{ marginTop: 12, fontSize: 13, color: 'var(--bai-danger, #dc2626)' }}>⚠ {err}</p>
              )}
              <p style={{ marginTop: 16, fontSize: 12, color: 'var(--bai-text-muted, #64748b)' }}>
                Manage activations or request refund at <a href="https://brickslikeme.com/account" target="_blank" rel="noopener" style={{ color: 'var(--bai-primary)' }}>brickslikeme.com/account →</a>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
