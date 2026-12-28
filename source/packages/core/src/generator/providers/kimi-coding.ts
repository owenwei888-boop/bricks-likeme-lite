// SPDX-License-Identifier: GPL-2.0-or-later.
// Part of the Bricks Likeme project.
// Kimi For Coding subscription gateway — Anthropic Messages protocol
// (api.kimi.com/coding). dsh-alignment 2.0.5.
import { anthropicCompatibleProvider } from './anthropicCompat.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';

export const kimiCodingProvider = anthropicCompatibleProvider('kimi-coding', 'https://api.kimi.com/coding/v1/messages', providerConfig['kimi-coding'].default);
