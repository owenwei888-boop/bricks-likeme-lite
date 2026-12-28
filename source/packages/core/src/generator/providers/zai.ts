// SPDX-License-Identifier: GPL-2.0-or-later.
// Part of the Bricks Likeme project.
// Plain OpenAI-compatible endpoint — see openaiCompat.ts. 2.0.5 FIX: the dsh
// catalog points zai at the Coding Plan base (api.z.ai/api/coding/paas/v4),
// NOT the standard API base — a Coding Plan key against the old URL 401s.
import { openAICompatibleProvider } from './openaiCompat.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';

export const zaiProvider = openAICompatibleProvider('zai', 'https://api.z.ai/api/coding/paas/v4/chat/completions', providerConfig.zai.default);
