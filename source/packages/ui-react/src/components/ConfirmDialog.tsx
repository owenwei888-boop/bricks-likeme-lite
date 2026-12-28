import { useState, type ReactNode } from 'react';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  requireChecked?: boolean;
}

export function ConfirmDialog({ open, title, body, confirmLabel, cancelLabel = 'Cancel', onConfirm, onCancel, requireChecked = true }: ConfirmDialogProps) {
  const [checked, setChecked] = useState(false);
  if (!open) return null;
  return (
    <div className="brickslikeme-confirm-overlay" onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="brickslikeme-confirm-dialog">
        <h3>{title}</h3>
        <div className="brickslikeme-confirm-body">{body}</div>
        {requireChecked && (
          <label className="brickslikeme-checkbox-label">
            <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            <span className="brickslikeme-checkbox-text">I understand</span>
          </label>
        )}
        <div className="brickslikeme-confirm-actions">
          <button className="brickslikeme-btn secondary" onClick={onCancel}>{cancelLabel}</button>
          <button
            className="brickslikeme-btn primary"
            onClick={onConfirm}
            disabled={requireChecked && !checked}
          >{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
