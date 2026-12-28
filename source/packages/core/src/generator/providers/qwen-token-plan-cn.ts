// SPDX-License-Identifier: GPL-2.0-or-later.
// Part of the Bricks Likeme project.
// Alibaba Qwen Coding Plan, CN region (cn-beijing). dsh-alignment 2.0.5.

import { openAICompatibleProvider } from './openaiCompat.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';

export const qwenTokenPlanCnProvider = openAICompatibleProvider('qwen-token-plan-cn', 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions', providerConfig['qwen-token-plan-cn'].default);
