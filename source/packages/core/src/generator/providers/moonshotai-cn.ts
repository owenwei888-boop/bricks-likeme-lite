// SPDX-License-Identifier: GPL-2.0-or-later.
// Part of the Bricks Likeme project.
// Moonshot CN host (api.moonshot.cn). Renamed from "moonshot" in 2.0.5 to match the dsh catalog naming.

import { openAICompatibleProvider } from './openaiCompat.js';
// Default model comes from providers.json — the single source of truth shared
// with the WP plugin's PHP proxy (scripts/gen-provider-config.mjs generates
// the PHP side). Editing the literal here would silently drift from PHP.
import providerConfig from '../../providers.json';

export const moonshotaiCnProvider = openAICompatibleProvider('moonshotai-cn', 'https://api.moonshot.cn/v1/chat/completions', providerConfig['moonshotai-cn'].default);
