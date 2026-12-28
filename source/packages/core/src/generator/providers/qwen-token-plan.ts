// SPDX-License-Identifier: GPL-2.0-or-later.
// Part of the Bricks Likeme project.
// Alibaba Qwen Coding Plan subscription endpoint (token-plan.maas.aliyuncs.com, SG region) — serves qwen + partner models. dsh-alignment 2.0.5.

import { openAICompatibleProvider } from './openaiCompat.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';

export const qwenTokenPlanProvider = openAICompatibleProvider('qwen-token-plan', 'https://token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1/chat/completions', providerConfig['qwen-token-plan'].default);
