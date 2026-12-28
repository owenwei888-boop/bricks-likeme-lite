import type { HealthIssue } from '../types.js';

export function HealthBadge({ issues, onClick }: { issues: HealthIssue[]; onClick: () => void }) {
  if (issues.length === 0) return null;
  const hasError = issues.some((i) => i.type === 'error');
  const label = issues.length === 1 ? '1 issue' : `${issues.length} issues`;
  return (
    <button
      type="button"
      className={`brickslikeme-health-badge ${hasError ? 'error' : 'warning'}`}
      onClick={onClick}
      aria-label={label}
    >
      <span>{label}</span>
    </button>
  );
}
