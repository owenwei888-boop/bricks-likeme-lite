import { createRoot } from 'react-dom/client';
import React from 'react';
import { BricksLikemePanel } from './components/BricksLikemePanel.js';
import { AITab } from './components/AITab.js';
import { ImportTab } from './components/ImportTab.js';
import { TemplateGallery } from './components/TemplateGallery.js';
import { ApiKeyModal } from './components/ApiKeyModal.js';
import { LicenseModal } from './components/LicenseModal.js';
import { ConfirmDialog } from './components/ConfirmDialog.js';
import { ToastContainer } from './components/Toast.js';
import { TEMPLATE_LIBRARY } from './lib/template-library.js';
import type { MountConfig } from './types.js';

export { BricksLikemePanel };
export { AITab } from './components/AITab.js';
export { ImportTab } from './components/ImportTab.js';
export { TemplateGallery } from './components/TemplateGallery.js';
export { ApiKeyModal } from './components/ApiKeyModal.js';
export { PROVIDER_CATALOG, PROVIDER_IDS, PROVIDER_MIGRATIONS, migrateProvider } from './components/provider-catalog.generated.js';
export type { CatalogEntry } from './components/provider-catalog.generated.js';
export { LicenseModal } from './components/LicenseModal.js';
export { ConfirmDialog } from './components/ConfirmDialog.js';
export { ToastContainer } from './components/Toast.js';
export { AI_PLACEHOLDERS } from './components/AITab.js';
export { TEMPLATE_LIBRARY, CATEGORY_META } from './lib/template-library.js';
export type { LibraryTemplate } from './lib/template-library.js';
export { proxyGenerate, proxyGenerateBatch } from './lib/proxy-generate.js';
export type { ProxyGenerateOptions, ProxyGenerateResult, ProxyGenerateBatchOptions, ProxyBatchRequestItem, ProxyBatchItemResult } from './lib/proxy-generate.js';
export { writeBricksJSON, clickBricksPaste } from './lib/clipboard.js';
export { useLicense } from './hooks/useLicense.js';
export type { UseLicense } from './hooks/useLicense.js';
export type { MountConfig, AuthState, Toast, PanelTab, HealthIssue, LicenseState } from './types.js';
export type { AITabProps } from './components/AITab.js';
export type { ImportTabProps } from './components/ImportTab.js';
export type { TemplateGalleryProps } from './components/TemplateGallery.js';
export type { ApiKeyModalProps } from './components/ApiKeyModal.js';

export function mountBricksLikeme(target: HTMLElement, config: MountConfig = {}): { unmount: () => void } {
  const root = createRoot(target);
  root.render(React.createElement(BricksLikemePanel, { config }));
  return { unmount: () => root.unmount() };
}

declare global {
  interface Window {
    bricksLikemeConfig?: MountConfig;
    mountBricksLikeme?: typeof mountBricksLikeme;
  }
}

if (typeof window !== 'undefined') {
  window.mountBricksLikeme = mountBricksLikeme;
  const tryMount = () => {
    // Top-frame guard: the Bricks builder loads this bundle in BOTH the
    // builder document and the canvas iframe it embeds, so the trigger
    // button rendered twice — once at the viewport corner (builder frame,
    // the one to keep) and once inside the canvas (iframe). Mount only in
    // the top-level document. Identity comparison only, never throws —
    // not even cross-origin or sandboxed.
    if (window.top !== window.self) return;
    if (window.bricksLikemeConfig) {
      // Double-mount guard: the bundle can be enqueued twice (WP sometimes
      // loads it in both header and footer contexts, or a page builder
      // re-injects scripts). Without this, two panels stacked on the page,
      // each with its own trigger button and state.
      if (document.getElementById('brickslikeme-root')) return;
      const target = document.createElement('div');
      target.id = 'brickslikeme-root';
      document.body.appendChild(target);
      mountBricksLikeme(target, window.bricksLikemeConfig);
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', tryMount);
  } else {
    setTimeout(tryMount, 0);
  }
}
