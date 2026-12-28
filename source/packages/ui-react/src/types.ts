import type { ProviderName } from '@bricks-likeme/core';

export interface AuthState {
  apiKey: string;
  provider: ProviderName;
  model: string;
  /** Unix timestamp (seconds) of the last save; compared against WP's
   *  `settingsUpdatedAt` so newer editor choices aren't clobbered on reload. */
  savedAt?: number;
}

export interface CostTracker {
  monthlyUsd: number;
  resetMonth: string;
}

export interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

export type PanelTab = 'ai' | 'import' | 'templates';

export interface MountConfig {
  proxyUrl?: string;
  nonce?: string;
  defaultProvider?: ProviderName;
  defaultModel?: string;
  hasGlobalKey?: boolean;
  canManageOptions?: boolean;
  settingsUpdatedAt?: number;
  acssDetected?: boolean;
  proTemplatesUrl?: string;
  i18n?: Partial<{
    title: string;
    generateBtn: string;
    convertBtn: string;
    clearBtn: string;
  }>;
}

export interface HealthIssue {
  id: string;
  type: 'error' | 'warning';
  title: string;
  message: string;
  fixable: boolean;
}

/** License state returned by the WP REST /license/state endpoint. */
export interface LicenseState {
  activated: boolean;
  status?: 'active' | 'refunded' | 'revoked' | 'invalid' | 'unknown';
  plan?: 'pro-lifetime' | 'pro-updates';
  updates_until?: string | null;
  activations_count?: number;
  max_activations?: number;
  first_activated?: string;
  last_verified?: string;
  key_masked?: string;
  is_pro?: boolean;
}
