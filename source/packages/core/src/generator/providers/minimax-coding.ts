// SPDX-License-Identifier: GPL-2.0-or-later.
// Part of the Bricks Likeme project.
// MiniMax Token Plan (CN) gateway — Anthropic Messages protocol at
// api.minimax.cn/anthropic (the endpoint platform.minimax.cn's Token Plan
// docs configure for Claude Code). CN subscription keys do NOT authenticate
// on the intl realm (api.minimax.io) or the platform entries
// (/v1/text/chatcompletion_v2) — see minimax-coding-intl.ts for the intl twin.
// Added 1.0.33 after a live path-pack.com incident (2026-09-20); corrected
// to the CN realm in 1.0.34 after checking the official Token Plan docs.
import { anthropicCompatibleProvider } from './anthropicCompat.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';

export const minimaxCodingProvider = anthropicCompatibleProvider('minimax-coding', 'https://api.minimax.cn/anthropic/v1/messages', providerConfig['minimax-coding'].default, providerConfig['minimax-coding'].maxTokens);
