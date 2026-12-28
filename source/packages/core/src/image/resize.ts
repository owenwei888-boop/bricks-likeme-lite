// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import type { ResizedImage } from './types.js';

export type { ResizedImage } from './types.js';

// Vite statically replaces import.meta.env.SSR at build time, so the Node branch
// (with jimp) is dead-code-eliminated from browser bundles. The runtime fallback
// (process check) covers Node/Vitest/tsx usage without Vite.
declare const __VITE_BROWSER_BUILD__: boolean;

export async function resizeToBase64(
  input: Buffer | Blob,
  fileName?: string,
): Promise<ResizedImage> {
  // Browser path is statically chosen when Vite defines import.meta.env.SSR=false.
  // The runtime process check covers Node/Vitest where Vite doesn't run.
  const isNode =
    typeof process !== 'undefined' &&
    typeof process.versions?.node === 'string' &&
    typeof window === 'undefined';

  if (!isNode) {
    const { resizeToBase64: browserImpl } = await import('./resize-browser.js');
    return browserImpl(input, fileName);
  }
  const { resizeToBase64: nodeImpl } = await import('./resize-node.js');
  return nodeImpl(input, fileName);
}
