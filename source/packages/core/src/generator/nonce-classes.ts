// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.

/**
 * Per-run name salt for payload classes (1.0.28, pitfall 131).
 *
 * Live evidence (path-pack.com, 2026-09-05, three independent hits — ②③⑥):
 * Bricks pastes `globalClasses` into the SITE-WIDE class store and matches
 * by NAME. A pasted class whose name already exists on the site (seeded by
 * every earlier test paste — the store is site-level, a fresh page does not
 * escape it) does not register its new id: live emits ZERO CSS for it while
 * the editor renders from memory (③'s `_exists:false` death marks named
 * exactly the colliding classes; ⑥ was the clean A/B — only the sections
 * reusing ②④'s names collapsed, the fresh-named sections shipped fine).
 *
 * Fix: suffix every payload class NAME with a per-run salt
 * (`hero__heading` → `hero__heading-k7f3`) so a paste can never meet a
 * same-name incumbent. Ids and element `_cssGlobalClasses` refs are UNTOUCHED
 * (refs are by class ID); every `.name` selector occurrence inside
 * `_cssCustom` strings (on classes AND elements) is rewritten with a
 * boundary-aware regex so `.hero` can never match `.hero__heading`.
 *
 * ACSS classes (`acss_import_*` ids) are deliberately EXEMPT: their id AND
 * name ARE the site binding (the "Import ACSS classes" convention —
 * normalizeIds keeps their ids literal for the same reason), and a name
 * collision there is benign: the site's incumbent class carries the same
 * ACSS styling the paste intended.
 *
 * Must run AFTER the dedup/name-merge stages (batch's
 * dedupGlobalClassesByName, normalizeIds' same-name collapse) — those merge
 * classes BY NAME, and an earlier nonce would break shared-class merging.
 */

/** Escape regex metacharacters for a literal search (class names). */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Rewrite every `.name` selector occurrence in a `_cssCustom` string,
 *  boundary-aware: `\.hero(?![\w-])` matches `.hero {` and `.hero:hover`
 *  but never `.hero__heading` or `.hero-2`. */
function renameSelector(css: string, oldName: string, newName: string): string {
  // Function replacement: literal text only — a `$`-shaped sequence in a
  // class name would otherwise be read as a replacement pattern ($&, $'…).
  return css.replace(
    new RegExp(`\\.${escapeRegExp(oldName)}(?![\\w-])`, 'g'),
    () => `.${newName}`,
  );
}

/**
 * Suffix every non-ACSS payload class name with `-{salt}` and rewrite the
 * matching selectors in all `_cssCustom` strings. Returns the number of
 * classes renamed (0 = nothing to do). Idempotent under the same salt.
 */
export function nonceGlobalClassNames(
  parsed: { content?: any[]; globalClasses?: any[] } | null | undefined,
  salt?: string,
): number {
  if (!parsed || typeof parsed !== 'object') return 0;
  const classes = parsed.globalClasses;
  if (!Array.isArray(classes) || classes.length === 0) return 0;

  const s = salt ?? Math.random().toString(36).slice(2, 6).padEnd(4, '0');
  const suffix = `-${s}`;

  // Pass 1: build the rename map (acss_import_* exempt — see header).
  const renames: Array<[string, string]> = [];
  for (const gc of classes) {
    if (!gc || typeof gc !== 'object') continue;
    if (typeof gc.id === 'string' && gc.id.startsWith('acss_import_')) continue;
    if (typeof gc.name !== 'string' || !gc.name) continue;
    if (gc.name.endsWith(suffix)) continue; // same-salt re-run: idempotent
    const newName = gc.name + suffix;
    gc.name = newName;
    renames.push([gc.name.slice(0, gc.name.length - suffix.length), newName]);
  }
  if (!renames.length) return 0;

  // Pass 2: rewrite selectors in every _cssCustom channel (classes first —
  // a class's own rule selector must follow its renamed name — then
  // elements). One pass per rename: the boundary guard makes renamed
  // selectors immune to every LATER rename (`.hero-k7f3` can't match a
  // pattern anchored on `hero`'s boundary), and prefix-shaped names
  // (`hero` vs `hero-2`) never cross-match either.
  const cssKeys = (settings: any): Array<[string, string]> => {
    if (!settings || typeof settings !== 'object') return [];
    return Object.keys(settings)
      .filter((k) => k === '_cssCustom' || k.startsWith('_cssCustom:'))
      .filter((k) => typeof settings[k] === 'string')
      .map((k) => [k, settings[k]] as [string, string]);
  };
  const applyTo = (settings: any): void => {
    for (const [key, css] of cssKeys(settings)) {
      let next = css;
      for (const [oldName, newName] of renames) {
        next = renameSelector(next, oldName, newName);
      }
      if (next !== css) settings[key] = next;
    }
  };
  for (const gc of classes) {
    if (gc && typeof gc === 'object') applyTo(gc.settings);
  }
  for (const el of parsed.content ?? []) {
    if (el && typeof el === 'object') applyTo(el.settings);
  }

  return renames.length;
}
