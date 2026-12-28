// SPDX-License-Identifier: GPL-2.0-or-later.
// Part of the Bricks Likeme project.
// Zhipu CN Coding Plan endpoint (open.bigmodel.cn/api/coding/paas/v4) — dsh-alignment 2.0.5.

import { openAICompatibleProvider } from './openaiCompat.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';

export const zaiCodingCnProvider = openAICompatibleProvider('zai-coding-cn', 'https://open.bigmodel.cn/api/coding/paas/v4/chat/completions', providerConfig['zai-coding-cn'].default);
