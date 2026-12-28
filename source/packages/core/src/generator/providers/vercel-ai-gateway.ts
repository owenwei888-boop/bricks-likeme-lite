// SPDX-License-Identifier: GPL-2.0-or-later.
// Part of the Bricks Likeme project.
// Vercel AI Gateway — Anthropic Messages protocol fronting many vendors
// (model ids are vendor-prefixed, e.g. anthropic/claude-sonnet-4-6).
// dsh-alignment 2.0.5.
import { anthropicCompatibleProvider } from './anthropicCompat.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';

export const vercelAiGatewayProvider = anthropicCompatibleProvider('vercel-ai-gateway', 'https://ai-gateway.vercel.sh/v1/messages', providerConfig['vercel-ai-gateway'].default);
