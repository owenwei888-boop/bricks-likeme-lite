// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
//
// Tiny i18n helper. Reads a key→string map from window.bricksLikemeConfig.i18n
// (injected by WP via wp_localize_script in class-assets.php). When a key is
// missing we fall back to the caller-provided English string — that way the
// panel stays usable even before the WP side has shipped a translation.

type I18nDict = Record<string, string>;

interface BricksLikemeWindowConfig {
  i18n?: I18nDict;
}

function readDict(): I18nDict {
  if (typeof window === 'undefined') return {};
  const cfg = (window as unknown as { bricksLikemeConfig?: BricksLikemeWindowConfig }).bricksLikemeConfig;
  return cfg?.i18n ?? {};
}

const translations: I18nDict = readDict();

/**
 * Look up a translation key. Returns the fallback when no translation exists.
 *
 * @param key       Stable translation key (e.g. "panel.title")
 * @param fallback  English fallback shown when key is missing
 */
export function t(key: string, fallback: string): string {
  const hit = translations[key];
  return hit && hit.length > 0 ? hit : fallback;
}
