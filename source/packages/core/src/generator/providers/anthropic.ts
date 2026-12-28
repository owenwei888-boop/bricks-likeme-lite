// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
// Anthropic Messages API — the canonical endpoint; the 2.0.5 dsh-alignment
// gateways that speak the same protocol (kimi-coding, vercel-ai-gateway)
// go through the same factory in anthropicCompat.ts.
import { anthropicCompatibleProvider } from './anthropicCompat.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';

export const anthropicProvider = anthropicCompatibleProvider('anthropic', 'https://api.anthropic.com/v1/messages', providerConfig.anthropic.default);
