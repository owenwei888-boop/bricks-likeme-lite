import { useEffect, useRef, useState } from 'react';
import type { HealthIssue } from '../types.js';

export interface HealthPanelProps {
  open: boolean;
  issues: HealthIssue[];
  onFixClipboard: () => Promise<boolean>; // true = granted
  onClose: () => void;
  onRerun: () => void;
}

/**
 * Floating site-health card anchored under the header badge: lists every
 * environment issue that blocks the clipboard → Bricks paste flow, with a
 * one-click fix for clipboard permission (calls clipboard.readText() to
 * trigger the browser's native grant dialog).
 */
export function HealthPanel({ open, issues, onFixClipboard, onClose, onRerun }: HealthPanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [requesting, setRequesting] = useState(false);

  // Close on outside click / Esc while open. Clicks on the header badge
  // ([data-health-badge], which sits outside this popover) are skipped —
  // the badge itself toggles the panel, so letting the outside-click close
  // here would eat the toggle (mousedown close → click re-open).
  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      const target = e.target as Element | null;
      if (!target || (ref.current && ref.current.contains(target as Node))) return;
      if (typeof target.closest === 'function' && target.closest('[data-health-badge]')) return;
      onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  async function handleFix(issue: HealthIssue) {
    if (requesting) return;
    setRequesting(true);
    try {
      const granted = await onFixClipboard();
      if (!granted) {
        // Denied — user must flip it in browser site settings; re-check anyway
        onRerun();
      }
    } finally {
      setRequesting(false);
    }
  }

  return (
    <div ref={ref} className="brickslikeme-health-panel show" role="dialog" aria-label="Site health">
      <div className="brickslikeme-health-panel-header">
        <div className="brickslikeme-health-panel-title">
          <svg viewBox="0 0 24 24" fill="none" width="15" height="15">
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          </svg>
          Site Health
        </div>
        <button type="button" className="brickslikeme-health-close" onClick={onClose} aria-label="Close">
          <svg viewBox="0 0 24 24" fill="none" width="14" height="14">
            <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <div className="brickslikeme-health-issues">
        {issues.length === 0 ? (
          <div className="brickslikeme-health-all-good">
            <svg viewBox="0 0 24 24" fill="none" width="28" height="28">
              <circle cx="12" cy="12" r="10" stroke="#10b981" strokeWidth="2" />
              <path d="M8 12l3 3 5-5" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>All checks passed</span>
          </div>
        ) : (
          issues.map((issue) => (
            <div key={issue.id} className={`brickslikeme-health-issue brickslikeme-health-issue--${issue.type}`}>
              <div className="brickslikeme-health-issue-icon">
                {issue.type === 'error' ? (
                  <svg viewBox="0 0 24 24" fill="none" width="16" height="16">
                    <circle cx="12" cy="12" r="10" stroke="#dc2626" strokeWidth="2" />
                    <path d="M12 8v4M12 16h.01" stroke="#dc2626" strokeWidth="2.5" strokeLinecap="round" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" width="16" height="16">
                    <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" stroke="#d97706" strokeWidth="2" fill="none" />
                    <line x1="12" y1="9" x2="12" y2="13" stroke="#d97706" strokeWidth="2" strokeLinecap="round" />
                    <line x1="12" y1="17" x2="12.01" y2="17" stroke="#d97706" strokeWidth="2.5" strokeLinecap="round" />
                  </svg>
                )}
              </div>
              <div className="brickslikeme-health-issue-body">
                <div className="brickslikeme-health-issue-title">{issue.title}</div>
                <div className="brickslikeme-health-issue-desc">{issue.message}</div>
                {issue.fixable && (
                  <button
                    type="button"
                    className="brickslikeme-health-fix-btn"
                    disabled={requesting}
                    onClick={() => handleFix(issue)}
                  >
                    {requesting ? (
                      <>
                        <svg className="brickslikeme-health-btn-spinner" viewBox="0 0 24 24" width="12" height="12">
                          <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" fill="none" strokeDasharray="32" strokeLinecap="round" />
                        </svg>
                        Requesting…
                      </>
                    ) : (
                      <>
                        {issue.type === 'error' ? 'Enable Access' : 'Grant Access'}
                        <svg viewBox="0 0 24 24" fill="none" width="11" height="11">
                          <path d="M5 12h14M12 5l7 7-7 7" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
