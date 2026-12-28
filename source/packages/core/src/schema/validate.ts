// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import { ELEMENT_NAMES } from './element-names.js';
import { FORBIDDEN_KEYS } from './style-keys.js';
import type { BricksElement, BricksGlobalClass, BricksJSON, ValidationResult } from './types.js';

const ID_RE = /^[a-z0-9]{6}$/;
const BOX_KEYS_WITH_STRING_VALUES = ['_padding', '_margin'];

export function validate(json: BricksJSON): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Array.isArray(json?.content)) {
    return { ok: false, errors: ['content must be an array'], warnings };
  }

  const byId = new Map<string, BricksElement>();
  const definedClasses = new Set<string>(
    (json.globalClasses ?? []).filter((g) => g && typeof g.id === 'string').map((g) => g.id),
  );
  // Settings of each defined class — the empty-container check consults them
  // to recognize decorative divs whose visuals live entirely in a class.
  const classSettingsById = new Map<string, any>(
    (json.globalClasses ?? [])
      .filter((g) => g && typeof g.id === 'string')
      .map((g) => [g.id as string, (g as BricksGlobalClass).settings ?? {}]),
  );
  for (const el of json.content) {
    // LLM output routinely omits `children` on leaf elements and `settings`
    // when empty. Both are optional in Bricks — normalize in place instead
    // of throwing `el.children is not iterable` (which used to kill the
    // ENTIRE batch, merged sections and all, over one malformed element).
    if (!Array.isArray(el.children)) el.children = [];
    if (!el.settings || typeof el.settings !== 'object') el.settings = {};
    if (!ID_RE.test(el.id)) {
      errors.push(`Element id "${el.id}" must be 6 chars [a-z0-9]`);
      continue;
    }
    if (byId.has(el.id)) errors.push(`Duplicate id "${el.id}"`);
    byId.set(el.id, el);
  }

  for (const el of json.content) {
    if (!(ELEMENT_NAMES as readonly string[]).includes(el.name)) {
      errors.push(`Unknown element name "${el.name}" on id ${el.id}`);
    }

    for (const forbidden of FORBIDDEN_KEYS) {
      if (forbidden in el.settings) {
        errors.push(`Forbidden key "${forbidden}" on id ${el.id}`);
      }
    }

    // Dangling class reference (1.0.8, live corpus 2026-09-01 P1: all three
    // pricing tiers referenced a "prctier" class globalClasses never
    // defined — silently unstyled). A generated doc defines every class it
    // references; a ref with no definition renders bare.
    for (const cls of Array.isArray(el.settings._cssGlobalClasses)
      ? (el.settings._cssGlobalClasses as unknown[])
      : []) {
      if (!definedClasses.has(String(cls))) {
        warnings.push(
          `Element ${el.label ? `"${el.label}"` : el.id} references class "${cls}" that globalClasses does not define — it will have no styling (dangling reference)`,
        );
      }
    }

    for (const childId of el.children) {
      if (!byId.has(childId)) {
        errors.push(`Element ${el.id} has child "${childId}" not in content`);
      }
    }

    if (el.parent !== 0) {
      const parent = byId.get(String(el.parent));
      if (!parent) {
        errors.push(`Orphan element ${el.id}: parent "${el.parent}" not found`);
      } else if (!parent.children.includes(el.id)) {
        errors.push(`Element ${el.id} parent ${parent.id} does not list it as a child`);
      }
    }

    for (const [k, v] of Object.entries(el.settings)) {
      if (BOX_KEYS_WITH_STRING_VALUES.includes(k) && v && typeof v === 'object') {
        for (const [side, val] of Object.entries(v as Record<string, unknown>)) {
          if (val !== undefined && val !== null && typeof val !== 'string') {
            errors.push(`_padding.${side} on ${el.id} must be string, got ${typeof val}`);
          }
        }
      }
    }

    // Empty structural box (2026-08-31 live report: a pricing grid shipped
    // with a borderless, content-less tier column — visible on the canvas
    // but invisible in the report). Non-fatal: warn so the batch report
    // names the exact element instead of the user discovering a blank
    // column after pasting.
    // 1.0.14 (A3 live report 2026-09-02): decorative divs — the synthwave
    // "Neon Grid Floor", "Sun", "Halo" — are childless BY DESIGN: their
    // entire visual comes from a globalClass carrying a _background or
    // _cssCustom (gradients, glows). Three false "blank box" warnings per
    // hero buried the real ones. A referenced class with real visuals is
    // content as far as this check is concerned.
    const hasVisualClass = Array.isArray(el.settings._cssGlobalClasses)
      && (el.settings._cssGlobalClasses as unknown[]).some((ref) => {
        const gs = classSettingsById.get(String(ref));
        if (!gs || typeof gs !== 'object') return false;
        const bg = gs._background;
        const bgVisible = typeof bg === 'string' ? bg.length > 0
          : (bg && typeof bg === 'object' && Object.keys(bg).length > 0);
        const cssVisible = typeof gs._cssCustom === 'string' && gs._cssCustom.trim().length > 0;
        return Boolean(bgVisible || cssVisible);
      });
    if (
      (el.name === 'container' || el.name === 'block' || el.name === 'div')
      && el.children.length === 0
      && !el.settings.text && !el.settings.image && !el.settings.icon
      && !hasVisualClass
    ) {
      warnings.push(
        `Empty container ${el.label ? `"${el.label}"` : el.id} renders as a blank box — fill it or remove it`,
      );
    }
  }

  // Sibling card consistency (2026-09-01, user directive "borders unified,
  // not the first card missing while the rest have them"): twice in live
  // 1.0.2 runs ONE sibling card shipped without the shared card class its
  // brothers carried — the border lived in that class, so one column
  // rendered bare. Detect the signature: among structural siblings, a
  // class carried by EVERY other sibling but absent from one. Alternating
  // designs (footer shade on every second column, a --popular tier) never
  // hit this — their extra classes are carried by SOME siblings, not by
  // all-but-one.
  const siblingBoxes = new Map<string, BricksElement[]>();
  for (const el of json.content) {
    if (el.name !== 'block' && el.name !== 'container' && el.name !== 'div') continue;
    const key = String(el.parent);
    const list = siblingBoxes.get(key);
    if (list) list.push(el);
    else siblingBoxes.set(key, [el]);
  }
  for (const boxes of siblingBoxes.values()) {
    if (boxes.length < 3) continue;
    // Set per element: a duplicated class ref on ONE sibling must not count
    // twice (review 2026-09-01) — the raw array inflated the count and
    // produced "every sibling shares this" warnings over a class only that
    // one sibling carried twice.
    const sets = boxes.map((b) => new Set(
      Array.isArray(b.settings._cssGlobalClasses) ? b.settings._cssGlobalClasses : [],
    ));
    const classCount = new Map<string, number>();
    for (const s of sets) {
      for (const cls of s) classCount.set(cls, (classCount.get(cls) ?? 0) + 1);
    }
    boxes.forEach((b, i) => {
      const own = sets[i]!;
      const flagged: string[] = [];
      for (const [cls, n] of classCount) {
        if (n !== boxes.length - 1 || own.has(cls)) continue;
        // Alternation guard (review 2026-09-01): the taught
        // white/shade/white tier pattern materializes "white" as a CLASS on
        // tiers 1+3 — count 2 of 3 trips the all-but-one signature on tier
        // 2 even though the difference is deliberate. Only flag when the
        // outlier adds nothing the carriers lack: its class set must be a
        // subset of what EVERY carrier of the missing class carries. A tier
        // with its own --shade variant (or a stacked --popular) is design;
        // an outlier with a strict subset (or nothing) is drift.
        const carrierIntersection = sets
          .filter((s) => s.has(cls))
          .reduce<Set<string> | null>((acc, s) => {
            if (acc === null) return new Set(s);
            for (const c of [...acc]) if (!s.has(c)) acc.delete(c);
            return acc;
          }, null);
        if (carrierIntersection && [...own].every((c) => carrierIntersection.has(c))) {
          flagged.push(cls);
        }
      }
      if (flagged.length) {
        warnings.push(
          `Inconsistent siblings: ${b.label ? `"${b.label}"` : b.id} is missing class(es) ${flagged.join(', ')} that every sibling card shares — check its border/background`,
        );
      }
    });
  }

  // One dark card among light siblings (1.0.8, live corpus 2026-09-01 P1):
  // the "most popular" tier swapped its background to
  // var(--neutral-ultra-dark) while its siblings kept the shared white —
  // unreadable content and a broken-looking row. The prompt now forbids the
  // swap; this surfaces the drift in the report when a model does it anyway.
  // A whole dark-themed row (every card dark) is a design, never flagged.
  const classById = new Map<string, BricksGlobalClass>(
    (json.globalClasses ?? []).filter((g) => g && typeof g.id === 'string').map((g) => [g.id, g]),
  );
  const backgroundColorsOf = (el: BricksElement): string[] => {
    const out: string[] = [];
    const own = (el.settings as any)?._background?.color;
    if (own) out.push(String(own.raw ?? own));
    for (const cls of Array.isArray(el.settings._cssGlobalClasses)
      ? (el.settings._cssGlobalClasses as unknown[])
      : []) {
      const gc = classById.get(String(cls));
      const c = (gc?.settings as any)?._background?.color;
      if (c) out.push(String(c.raw ?? c));
    }
    return out;
  };
  const isDarkColor = (v: string): boolean => {
    const s = v.toLowerCase();
    if (/dark|black/.test(s) && !/light/.test(s)) return true;
    const hex = /^#([0-9a-f]{6})$/.exec(s.trim());
    if (hex) {
      const n = parseInt(hex[1]!, 16);
      const luma = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
      return luma < 0.35;
    }
    return false;
  };
  for (const boxes of siblingBoxes.values()) {
    if (boxes.length < 3) continue;
    const darks = boxes.filter((b) => backgroundColorsOf(b).some(isDarkColor));
    if (darks.length === 1) {
      const b = darks[0]!;
      warnings.push(
        `${b.label ? `"${b.label}"` : b.id} swaps to a dark background while every sibling card stays light — a highlighted card should stack a stronger border on the shared look instead of replacing it`,
      );
    }
  }

  // Defined but referenced by nothing (1.0.8, live corpus 2026-09-01 P4: the
  // model defined a two-column wrapper class and a grid--auto-1-2 but
  // attached neither — the hero shipped stacked on desktop). Grid classes
  // are adopted deterministically in coercion; whatever else stays defined
  // yet unreferenced surfaces here.
  const referencedClasses = new Set<string>();
  for (const el of json.content) {
    for (const cls of Array.isArray(el.settings._cssGlobalClasses)
      ? (el.settings._cssGlobalClasses as unknown[])
      : []) {
      referencedClasses.add(String(cls));
    }
  }
  for (const gc of json.globalClasses ?? []) {
    if (gc && typeof gc.id === 'string' && !referencedClasses.has(gc.id)) {
      warnings.push(
        `Class "${gc.name ?? gc.id}" is defined but no element references it — dead weight, or a layout class that failed to attach`,
      );
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}
