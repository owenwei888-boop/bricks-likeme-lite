// SPDX-License-Identifier: GPL-2.0-or-later
// Direct (browser-to-provider) /models request construction, extracted from
// ApiKeyModal so the auth-header policy is unit-testable. The WP panel always
// goes through the PHP proxy; this path is the desktop app / direct mode.
import type { CatalogEntry } from '../components/provider-catalog.generated';

export interface DirectModelsRequest {
  url: string;
  headers: Record<string, string>;
}

/** Auth shape follows the provider's wire protocol. Anthropic-protocol
 *  gateways get BOTH flavours (same value): x-api-key is the Anthropic
 *  standard, but the MiniMax Token Plan realm is documented for
 *  Authorization: Bearer — a gateway that reads only one ignores the other
 *  (same policy as core's anthropicCompat.ts and the PHP proxy's
 *  headers_for()). Gemini takes the key in the query string; everything
 *  else is OpenAI-style Bearer. */
export function directModelsRequest(entry: CatalogEntry, key: string): DirectModelsRequest {
  const headers: Record<string, string> = {};
  let url = entry.directModelsUrl;
  if (entry.protocol === 'anthropic') {
    headers['x-api-key'] = key;
    headers['Authorization'] = 'Bearer ' + key;
    headers['anthropic-version'] = '2023-06-01';
  } else if (entry.protocol === 'gemini') {
    url += '?key=' + encodeURIComponent(key);
  } else {
    headers['Authorization'] = 'Bearer ' + key;
  }
  return { url, headers };
}
