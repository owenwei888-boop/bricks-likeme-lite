import type { BricksJSON } from '@bricks-likeme/core';

/**
 * Write Bricks JSON to clipboard in the exact format Bricks v2 expects.
 *
 * Bricks v2 clipboard format (discovered by copying an element in the editor):
 * {
 *   "content": [...],                          // flat element array
 *   "source": "bricksCopiedElements",          // magic string — without this, Bricks ignores the paste
 *   "sourceUrl": "https://yoursite.com",       // origin URL
 *   "version": "2.3.5"                         // Bricks version
 * }
 *
 * Without "source": "bricksCopiedElements", Ctrl+V in the Bricks canvas does nothing.
 */
export async function writeBricksJSON(json: BricksJSON): Promise<boolean> {
  // Build the clipboard payload ONCE so the success path and the
  // execCommand fallback write byte-identical contents to the clipboard.
  // (Previously the fallback rebuilt a smaller object that dropped
  // globalClasses + globalElements, so the fallback paste silently lost
  // the generated CSS classes — a hard-to-notice data-loss bug.)
  const clipData = {
    content: json.content || [],
    source: 'bricksCopiedElements',
    sourceUrl: typeof window !== 'undefined' ? window.location.origin : '',
    version: detectBricksVersion(),
    globalClasses: (json as any).globalClasses || [],
    globalElements: (json as any).globalElements || [],
  };
  const text = JSON.stringify(clipData);

  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fallback: try execCommand('copy') with the SAME payload.
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
}

/**
 * Detect the Bricks version from the page globals.
 * Falls back to "2.0.0" if not detectable.
 */
function detectBricksVersion(): string {
  if (typeof window === 'undefined') return '2.0.0';
  const w = window as any;
  // Bricks stores version in various places depending on version
  if (w.bricksData?.version) return String(w.bricksData.version);
  if (w.BRICKS_VERSION) return String(w.BRICKS_VERSION);
  // Try to read from script URLs (bricks builder JS includes version)
  const scripts = Array.from(document.querySelectorAll('script[src*="bricks"]'));
  for (const s of scripts) {
    const m = s.getAttribute('src')?.match(/ver=([0-9.]+)/);
    if (m && m[1]) return m[1];
  }
  // Try CSS links
  const links = Array.from(document.querySelectorAll('link[href*="bricks"]'));
  for (const l of links) {
    const m = l.getAttribute('href')?.match(/ver=([0-9.]+)/);
    if (m && m[1]) return m[1];
  }
  // Try data attributes
  const bricksEl = document.querySelector('[data-bricks-version]');
  if (bricksEl?.getAttribute('data-bricks-version')) {
    return bricksEl.getAttribute('data-bricks-version')!;
  }
  return '2.3.5'; // Fallback to a recent Bricks v2 version
}

/**
 * Try to click the Bricks "Paste (All)" button in the toolbar.
 * Bricks v1 had this button; Bricks v2 may not (paste is via Ctrl+V).
 */
export function clickBricksPaste(): boolean {
  // Bricks v1 selectors
  const importButton = document.querySelector('span[data-name="import"]') as HTMLElement | null;
  if (importButton) {
    importButton.click();
    return true;
  }
  const pasteButton = document.querySelector('[data-balloon="Paste (All)"]') as HTMLElement | null;
  if (pasteButton) {
    pasteButton.click();
    return true;
  }
  // Bricks v2: no paste button — user must Ctrl+V manually
  return false;
}
