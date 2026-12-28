// SPDX-License-Identifier: GPL-2.0-or-later.
// Part of the Bricks Likeme project.
// Plain OpenAI-compatible endpoint — see openaiCompat.ts.
import { openAICompatibleProvider } from './openaiCompat.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';

export const huggingfaceProvider = openAICompatibleProvider('huggingface', 'https://router.huggingface.co/v1/chat/completions', providerConfig.huggingface.default);
