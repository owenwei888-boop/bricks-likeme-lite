// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.

import { useMemo, useState } from 'react';
import { repairResponsive, normalizeIds, nonceGlobalClassNames } from '@bricks-likeme/core';
import { TEMPLATE_LIBRARY, CATEGORY_META } from '../lib/template-library.js';
import type { LibraryTemplate } from '../lib/template-library.js';
import { writeBricksJSON } from '../lib/clipboard.js';
import { t } from '../lib/i18n.js';

// Same compile-time flag as BricksLikemePanel — vite `define` inlines it per
// build. The lite build (WP.org) ships an evenly-sampled subset of the
// template library instead of all 87, so the full library stays a Pro draw.
// typeof-guarded so vitest (no define replacement) gets false instead of a
// ReferenceError; after vite replacement it folds to a constant either way.
declare const BP_LITE: boolean | undefined;
const IS_LITE = typeof BP_LITE !== 'undefined' && BP_LITE === true;

// Evenly sample the library for the lite build: every category stays
// represented, at most `perCategory` templates per category, keeping the
// first entries (stable, deterministic — same source always yields the
// same subset). ~87 templates across 21 categories → ~2/category ≈ 42.
function sampleForLite(lib: LibraryTemplate[], perCategory: number): LibraryTemplate[] {
  const seen = new Map<string, number>();
  const out: LibraryTemplate[] = [];
  for (const t of lib) {
    const n = seen.get(t.category) ?? 0;
    if (n >= perCategory) continue;
    seen.set(t.category, n + 1);
    out.push(t);
  }
  return out;
}

const LIBRARY = IS_LITE ? sampleForLite(TEMPLATE_LIBRARY, 2) : TEMPLATE_LIBRARY;

export interface TemplateGalleryProps {
  onCopied?: (ok: boolean, template: LibraryTemplate) => void;
  /** Pro builds only: when true (unactivated Pro), copying/using templates is
   *  blocked and prompts the user to activate a Pro license. Always false in
   *  Lite builds (Red Line #5: zero license code in Lite). */
  locked?: boolean;
  /** Called when the user attempts to copy a template or clicks Activate while locked. */
  onRequestActivate?: () => void;
  /** Cloud-delivered templates (Pro builds, 1.0.42). Omit in Lite to use local LIBRARY. */
  templates?: LibraryTemplate[];
  /** True while cloud templates are being fetched. */
  loading?: boolean;
  /** Error message when cloud template loading failed. */
  error?: string | null;
  /** Manual refresh / retry handler for cloud templates. */
  onRefresh?: () => void;
}

export function TemplateGallery({ onCopied, locked, onRequestActivate, templates, loading, error, onRefresh }: TemplateGalleryProps) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const isLocked = !IS_LITE && !!locked;
  const activeLibrary = templates ?? LIBRARY;

  const categories = useMemo(() => {
    const set = new Set(activeLibrary.map(t => t.category));
    return ['all', ...Array.from(set).sort()];
  }, [activeLibrary]);

  const effectiveCategory = activeCategory === 'all' || categories.includes(activeCategory) ? activeCategory : 'all';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeLibrary.filter(t => {
      if (effectiveCategory !== 'all' && t.category !== effectiveCategory) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        (t.preview || '').toLowerCase().includes(q);
    });
  }, [activeLibrary, query, effectiveCategory]);

  async function handleCopy(template: LibraryTemplate) {
    if (isLocked) {
      onRequestActivate?.();
      return;
    }
    // Deep-clone so we never mutate the static TEMPLATE_LIBRARY entry, then
    // harden responsive breakpoints + salt element ids + nonce global class
    // names so copied templates don't overflow on mobile or collide on repeat paste.
    const cloned = JSON.parse(JSON.stringify(template.data));
    repairResponsive(cloned);
    normalizeIds(cloned);
    nonceGlobalClassNames(cloned);
    const ok = await writeBricksJSON(cloned);
    if (ok) {
      setCopiedId(template.id);
      setTimeout(() => setCopiedId(null), 2000);
    }
    onCopied?.(ok, template);
  }

  const totalCount = activeLibrary.length;
  const matchCount = filtered.length;

  return (
    <div className="brickslikeme-panel brickslikeme-template-gallery-panel active">
      {isLocked && (
        <div className="brickslikeme-gallery-lock-banner" role="status">
          <div className="brickslikeme-gallery-lock-text">
            <strong>🔒 {t('gallery.lockedTitle', 'Pro License Required')}</strong>
            <span>{t('gallery.lockedDesc', 'Activate your Pro license to unlock 88+ cloud templates.')}</span>
          </div>
          <button
            type="button"
            className="brickslikeme-btn small primary"
            onClick={() => onRequestActivate?.()}
          >
            {t('gallery.activateLicense', 'Activate License')}
          </button>
        </div>
      )}

      {isLocked && totalCount === 0 ? (
        <div className="brickslikeme-gallery-state">
          <div className="brickslikeme-gallery-state-icon" aria-hidden="true">🔒</div>
          <div className="brickslikeme-gallery-state-title">{t('gallery.lockedEmptyTitle', '88+ Pro Cloud Templates Locked')}</div>
          <div className="brickslikeme-gallery-state-desc">
            {t('gallery.lockedEmptyDesc', 'Templates are delivered directly from the cloud once your Pro license is activated on this site.')}
          </div>
        </div>
      ) : !isLocked && loading && totalCount === 0 ? (
        <div className="brickslikeme-gallery-state" role="status">
          <div className="brickslikeme-progress-spinner" />
          <div className="brickslikeme-gallery-state-title">{t('gallery.loading', 'Loading Pro templates…')}</div>
        </div>
      ) : !isLocked && error && totalCount === 0 ? (
        <div className="brickslikeme-gallery-state is-error" role="alert">
          <div className="brickslikeme-gallery-state-title">{t('gallery.loadErrorTitle', 'Could not load Pro templates')}</div>
          <div className="brickslikeme-gallery-state-desc">{error}</div>
          {onRefresh && (
            <button
              type="button"
              className="brickslikeme-btn small primary"
              onClick={onRefresh}
            >
              ⟳ {t('gallery.retry', 'Retry')}
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Search */}
          <div className="brickslikeme-gallery-search-row">
            <input
              type="search"
              className="brickslikeme-gallery-search"
              placeholder={t('gallery.searchPlaceholder', `Search ${totalCount} templates…`)}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={t('gallery.searchLabel', 'Search templates')}
            />
            <span className="brickslikeme-gallery-count">{matchCount}/{totalCount}</span>
            {!isLocked && onRefresh && (
              <button
                type="button"
                className="brickslikeme-btn small secondary brickslikeme-gallery-refresh"
                onClick={onRefresh}
                disabled={loading}
                aria-label={t('gallery.refreshLabel', 'Refresh templates')}
                title={t('gallery.refreshTitle', 'Refresh cloud templates')}
              >
                ⟳
              </button>
            )}
          </div>

          {/* Category filter chips */}
          <div className="brickslikeme-gallery-categories">
            {categories.map(cat => {
              const meta = CATEGORY_META[cat];
              const isActive = effectiveCategory === cat;
              const count = cat === 'all' ? totalCount : activeLibrary.filter(t => t.category === cat).length;
              const label = cat === 'all' ? '🌐 All' : `${meta?.icon || '❓'} ${meta?.label || cat}`;
              return (
                <button
                  key={cat}
                  type="button"
                  className={`brickslikeme-gallery-chip ${isActive ? 'active' : ''}`}
                  onClick={() => setActiveCategory(cat)}
                >
                  {label} <span className="brickslikeme-gallery-chip-count">{count}</span>
                </button>
              );
            })}
          </div>

          {/* Template cards */}
          {matchCount === 0 ? (
            <div className="brickslikeme-gallery-empty">{t('gallery.noTemplates', 'No templates match your search.')}</div>
          ) : (
            <div className="brickslikeme-gallery-cards">
              {filtered.map(t => (
                <TemplateCard
                  key={t.id}
                  template={t}
                  onCopy={handleCopy}
                  copied={copiedId === t.id}
                  locked={isLocked}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface CardProps {
  template: LibraryTemplate;
  onCopy: (t: LibraryTemplate) => void;
  copied: boolean;
  locked?: boolean;
}

function TemplateCard({ template, onCopy, copied, locked }: CardProps) {
  const elementCount = template.data.content?.length ?? 0;
  const classCount = template.data.globalClasses?.length ?? 0;
  const meta = CATEGORY_META[template.category];

  return (
    <div className="brickslikeme-template-card">
      <div className="brickslikeme-template-card-icon">{meta?.icon || '📦'}</div>
      <div className="brickslikeme-template-card-body">
        <div className="brickslikeme-template-card-title">{template.name}</div>
        {template.preview && (
          <div className="brickslikeme-template-card-preview">{template.preview.slice(0, 60)}…</div>
        )}
        <div className="brickslikeme-template-card-meta">
          <span className="brickslikeme-template-card-badge">{template.category}</span>
          <span className="brickslikeme-template-card-stats">{elementCount} el · {classCount} cls</span>
        </div>
      </div>
      <button
        type="button"
        className={`brickslikeme-btn small ${locked ? 'secondary is-locked' : copied ? 'secondary' : 'primary'} brickslikeme-template-copy`}
        onClick={() => onCopy(template)}
        title={locked ? t('gallery.activateTooltip', 'Activate Pro license to copy this template') : undefined}
      >
        {locked
          ? '🔒 ' + t('gallery.activatePro', 'Activate Pro')
          : copied
            ? '✅ ' + t('gallery.copied', 'Copied!')
            : '📋 ' + t('gallery.copy', 'Copy')}
      </button>
    </div>
  );
}
