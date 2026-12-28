// SPDX-License-Identifier: GPL-2.0-or-later.
// Part of the Bricks Likeme project.
// Xiaomi MiMo coding plan, Singapore region. dsh-alignment 2.0.5.

import { openAICompatibleProvider } from './openaiCompat.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';

export const xiaomiTokenPlanSgpProvider = openAICompatibleProvider('xiaomi-token-plan-sgp', 'https://token-plan-sgp.xiaomimimo.com/v1/chat/completions', providerConfig['xiaomi-token-plan-sgp'].default);
