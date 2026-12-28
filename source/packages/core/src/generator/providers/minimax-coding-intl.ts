// SPDX-License-Identifier: GPL-2.0-or-later.
// Part of the Bricks Likeme project.
// MiniMax Token Plan (Intl) gateway — Anthropic Messages protocol at
// api.minimax.io/anthropic, for subscriptions bought on platform.minimax.io.
// CN-console keys must use the minimax-coding entry instead: the two Token
// Plan realms have separate accounts, and a key from one answers
// 401 "login fail" on the other (verified live, 2026-09-21).
import { anthropicCompatibleProvider } from './anthropicCompat.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';

export const minimaxCodingIntlProvider = anthropicCompatibleProvider('minimax-coding-intl', 'https://api.minimax.io/anthropic/v1/messages', providerConfig['minimax-coding-intl'].default, providerConfig['minimax-coding-intl'].maxTokens);
