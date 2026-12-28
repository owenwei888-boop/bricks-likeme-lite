// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import type { BricksGlobalClass, BricksJSON, BricksElementSettings } from '../schema/types.js';
import { parseHTML, extractStyleBlocks, type DOMNode } from './parse-html.js';
import { parseCSS, parseInlineStyle, type CSSDecl, type CSSRule } from './parse-css.js';
import {
  analyzeSelectors,
  compareSpecificity,
  matchComplexSelector,
  type AnalyzedSelector,
  type NativeState,
  type Specificity,
} from './selectors.js';
import { mapElementName } from './map-elements.js';
import {
  mapStyleDecls,
  deepMergeSettings,
  resolveCustomPropFallbacks,
} from './map-styles.js';
import { flattenTree, type TreeNode } from './tree-builder.js';
import { scoreConfidence } from './confidence.js';
import { validate } from '../schema/validate.js';
import { uid } from '../util/uid.js';
import { coerceCommonMistakes } from '../generator/index.js';
import { repairResponsive } from '../generator/responsive.js';

const MAX_HTML = 500_000;
const MAX_CSS = 200_000;
const MAX_JS = 50_000;

const CONTAINER_TAGS = new Set([
  'section', 'header', 'footer', 'main', 'aside', 'article', 'nav',
  'ul', 'ol', 'dl', 'figure', 'fieldset',
]);

const KNOWN_KEYS = new Set([
  'text', 'tag', 'link', 'image', 'alt', 'code', 'label',
  '_padding', '_margin', '_background', '_border', '_typography',
  '_display', '_direction', '_flexDirection', '_flexWrap', '_alignItems', '_alignSelf',
  '_justifyContent', '_order', '_flexGrow', '_flexShrink', '_flexBasis',
  '_gap', '_gridTemplateColumns', '_gridTemplateRows', '_gridGap',
  '_gridItemColumnSpan', '_gridItemRowSpan',
  '_width', '_widthMin', '_widthMax', '_maxWidth',
  '_height', '_heightMin', '_heightMax',
  '_boxShadow', '_position', '_top', '_right', '_bottom', '_left', '_zIndex',
  '_rowGap', '_columnGap', '_overflow', '_opacity',
  '_objectFit', '_objectPosition', '_aspectRatio',
  '_cssCustom', '_cssGlobalClasses', '_gradient',
]);

/** Inline elements whose text is already captured by the enclosing
 *  text/heading/button element (via orderedText). */
const INLINE_TAGS = new Set([
  'b', 'strong', 'i', 'em', 'u', 's', 'small', 'span', 'mark',
  'sub', 'sup', 'abbr', 'cite', 'q', 'kbd', 'samp', 'var', 'code', 'time',
]);

/** Non-visual HTML tags skipped from Bricks element emission. */
const SKIP_TAGS = new Set([
  'meta', 'title', 'style', 'link', 'head', 'script',
  'noscript', 'base', 'br', 'wbr',
]);

/** CSS properties that inherit from ancestor elements to text-bearing descendants. */
const INHERITABLE_PROPS = new Set([
  'color', 'font-family', 'font-size', 'font-weight', 'font-style',
  'line-height', 'letter-spacing', 'text-align', 'text-transform',
  'direction', 'white-space',
]);

/** Properties headings override in UA stylesheets (do not inherit from body/html). */
const HEADING_UA_PROPS = new Set(['font-size', 'font-weight']);

/** Canonical Bricks viewport widths, wide → narrow. */
const TIERS = [
  { name: 'desktop', width: 1440, suffix: '' },
  { name: 'tablet_landscape', width: 1199, suffix: ':tablet_landscape' },
  { name: 'tablet_portrait', width: 991, suffix: ':tablet_portrait' },
  { name: 'mobile_landscape', width: 767, suffix: ':mobile_landscape' },
  { name: 'mobile_portrait', width: 478, suffix: ':mobile_portrait' },
] as const;

export interface ConvertOptions {
  allowJavaScript?: boolean;
  javascript?: string;
  aiFallback?: boolean;
}

export interface ConvertResult {
  ok: boolean;
  json?: BricksJSON;
  confidence: number;
  warnings: string[];
  fallbackUsed?: 'ai';
}

// ── Media Query Parser & Bricks Breakpoint Evaluator ─────────────────────────

export type MediaQueryInfo =
  | { kind: 'none' }
  | { kind: 'width'; minPx?: number; maxPx?: number; raw: string }
  | { kind: 'custom'; raw: string };

function toPx(numStr: string, unit: string): number {
  const n = parseFloat(numStr);
  const u = unit.toLowerCase();
  if (u === 'em' || u === 'rem') return n * 16;
  return n;
}

/** Parse a CSS `@media` parameter string into either a Bricks-mappable width
 *  range (`minPx` / `maxPx`, supporting decimals, `em`/`rem`, and Level 4
 *  range syntax like `width <= 768px`) or a `custom` media query for `_cssCustom`. */
export function parseMediaQuery(rawMedia?: string): MediaQueryInfo {
  if (!rawMedia || !rawMedia.trim()) return { kind: 'none' };
  const raw = rawMedia.trim();

  // Comma-separated OR media lists stay custom to avoid semantic distortion.
  if (raw.includes(',')) return { kind: 'custom', raw };

  // Strip optional leading `only screen and` / `screen and` / `all and`
  const cleaned = raw.replace(/^(?:only\s+)?(?:screen|all)\s+and\s+/i, '').trim();
  if (/^(?:print|speech|not\b)/i.test(cleaned)) return { kind: 'custom', raw };

  // Split top-level `and` clauses
  const clauses = cleaned.split(/\s+and\s+/i).map((c) => c.trim()).filter(Boolean);
  let minPx: number | undefined;
  let maxPx: number | undefined;

  for (const clause of clauses) {
    // Strip outer parens
    const inner = clause.replace(/^\(\s*/, '').replace(/\s*\)$/, '').trim();

    // Classic `max-width: 767.98px` or `max-width: 48rem`
    let m = /^max-width\s*:\s*(\d+(?:\.\d+)?)(px|em|rem)$/i.exec(inner);
    if (m) {
      const px = toPx(m[1]!, m[2]!);
      maxPx = maxPx === undefined ? px : Math.min(maxPx, px);
      continue;
    }

    // Classic `min-width: 768px` or `min-width: 48rem`
    m = /^min-width\s*:\s*(\d+(?:\.\d+)?)(px|em|rem)$/i.exec(inner);
    if (m) {
      const px = toPx(m[1]!, m[2]!);
      minPx = minPx === undefined ? px : Math.max(minPx, px);
      continue;
    }

    // Level 4 double range: `480px <= width <= 1024px`
    m = /^(\d+(?:\.\d+)?)(px|em|rem)\s*(<=|<)\s*width\s*(<=|<)\s*(\d+(?:\.\d+)?)(px|em|rem)$/i.exec(inner);
    if (m) {
      const lo = toPx(m[1]!, m[2]!) + (m[3] === '<' ? 0.01 : 0);
      const hi = toPx(m[5]!, m[6]!) - (m[4] === '<' ? 0.01 : 0);
      minPx = minPx === undefined ? lo : Math.max(minPx, lo);
      maxPx = maxPx === undefined ? hi : Math.min(maxPx, hi);
      continue;
    }

    // Level 4 single range: `width <= 768px` / `width < 768px` / `width >= 768px` / `width > 768px`
    m = /^width\s*(<=|<|>=|>)\s*(\d+(?:\.\d+)?)(px|em|rem)$/i.exec(inner);
    if (m) {
      const op = m[1]!;
      const px = toPx(m[2]!, m[3]!);
      if (op === '<=' || op === '<') {
        const hi = op === '<' ? px - 0.01 : px;
        maxPx = maxPx === undefined ? hi : Math.min(maxPx, hi);
      } else {
        const lo = op === '>' ? px + 0.01 : px;
        minPx = minPx === undefined ? lo : Math.max(minPx, lo);
      }
      continue;
    }

    // Reversed Level 4 single range: `768px >= width` / `768px <= width`
    m = /^(\d+(?:\.\d+)?)(px|em|rem)\s*(<=|<|>=|>)\s*width$/i.exec(inner);
    if (m) {
      const px = toPx(m[1]!, m[2]!);
      const op = m[3]!;
      if (op === '>=' || op === '>') {
        const hi = op === '>' ? px - 0.01 : px;
        maxPx = maxPx === undefined ? hi : Math.min(maxPx, hi);
      } else {
        const lo = op === '<' ? px + 0.01 : px;
        minPx = minPx === undefined ? lo : Math.max(minPx, lo);
      }
      continue;
    }

    // Any other feature (prefers-color-scheme, orientation, hover, min-height, etc.) → custom
    return { kind: 'custom', raw };
  }

  if (minPx === undefined && maxPx === undefined) return { kind: 'custom', raw };

  // Pure max-width > 1200px has no Bricks desktop breakpoint → preserve via `_cssCustom`.
  if (minPx === undefined && maxPx !== undefined && maxPx > 1200) {
    return { kind: 'custom', raw };
  }
  // Pure min-width > 1440px (ultra-wide desktop) → preserve via `_cssCustom`.
  if (minPx !== undefined && maxPx === undefined && minPx > 1440) {
    return { kind: 'custom', raw };
  }

  return { kind: 'width', minPx, maxPx, raw };
}

/** Map a pure `max-width` media query directly to its Bricks breakpoint suffix. */
export function responsiveSuffixFor(media: string): string {
  const info = parseMediaQuery(media);
  if (info.kind !== 'width' || info.minPx !== undefined || info.maxPx === undefined) return '';
  const w = info.maxPx;
  if (w <= 480) return ':mobile_portrait';
  if (w <= 768) return ':mobile_landscape';
  if (w <= 1024) return ':tablet_portrait';
  if (w <= 1200) return ':tablet_landscape';
  return '';
}

function mediaAppliesAtWidth(info: MediaQueryInfo, width: number): boolean {
  if (info.kind === 'none') return true;
  if (info.kind === 'custom') return false;
  // Snap standard breakpoint boundaries cleanly to Bricks' 4 canonical thresholds:
  //   max-width 480px → mobile_portrait (478px)
  //   max-width 768px → mobile_landscape (767px)
  //   max-width 992px / 1024px → tablet_portrait (991px)
  //   max-width 1200px → tablet_landscape (1199px)
  let effectiveMax = info.maxPx;
  if (effectiveMax !== undefined) {
    if (effectiveMax <= 480) effectiveMax = Math.max(effectiveMax, 478);
    else if (effectiveMax <= 768) effectiveMax = Math.max(effectiveMax, 767);
    else if (effectiveMax <= 1024) effectiveMax = Math.max(effectiveMax, 991);
    else if (effectiveMax <= 1200) effectiveMax = Math.max(effectiveMax, 1199);
  }
  if (info.minPx !== undefined && width < info.minPx) return false;
  if (effectiveMax !== undefined && width > effectiveMax) return false;
  return true;
}

// ── Cascade & `_cssCustom` Assembly ──────────────────────────────────────────

interface MatchedDeclEntry {
  decl: CSSDecl;
  specificity: Specificity;
  isInline: boolean;
  isInherited: boolean;
  order: number;
  mediaInfo: MediaQueryInfo;
  nativeState?: NativeState;
  pseudoTail?: string;
}

interface ParsedRuleEntry {
  rule: CSSRule;
  mediaInfo: MediaQueryInfo;
  selectors: AnalyzedSelector[];
}

function compareEntries(a: MatchedDeclEntry, b: MatchedDeclEntry): number {
  if (a.isInherited !== b.isInherited) return a.isInherited ? -1 : 1;
  if (a.decl.important !== b.decl.important) return a.decl.important ? 1 : -1;
  if (a.isInline !== b.isInline) return a.isInline ? 1 : -1;
  const sp = compareSpecificity(a.specificity, b.specificity);
  if (sp !== 0) return sp;
  return a.order - b.order;
}

/** Deduplicate sorted declarations by property (last wins), preserving winning
 *  declaration order so shorthand-then-longhand overrides stay accurate. */
function dedupDecls(entries: MatchedDeclEntry[]): CSSDecl[] {
  const sorted = [...entries].sort(compareEntries);
  const lastIdxByProp = new Map<string, number>();
  for (let i = 0; i < sorted.length; i++) {
    lastIdxByProp.set(sorted[i]!.decl.prop, i);
  }
  const winning: CSSDecl[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (lastIdxByProp.get(sorted[i]!.decl.prop) === i) {
      winning.push(sorted[i]!.decl);
    }
  }
  return winning;
}

function formatDecl(d: CSSDecl): string {
  return `${d.prop}: ${d.value}${d.important ? ' !important' : ''};`;
}

/** Build a complete CSS rule (NEVER bare declarations — Bricks emits `_cssCustom` verbatim). */
function formatCustomCssRule(selector: string, decls: CSSDecl[], media?: string): string {
  if (decls.length === 0) return '';
  const body = decls.map((d) => `  ${formatDecl(d)}`).join('\n');
  const rule = `${selector} {\n${body}\n}`;
  if (!media) return rule;
  return `@media ${media} {\n${rule.split('\n').map((l) => `  ${l}`).join('\n')}\n}`;
}

function appendCustomCss(settings: BricksElementSettings, block: string): void {
  const trimmed = block.trim();
  if (!trimmed) return;
  const existing = typeof settings._cssCustom === 'string' ? settings._cssCustom.trim() : '';
  if (!existing) {
    settings._cssCustom = trimmed;
  } else if (!existing.includes(trimmed)) {
    settings._cssCustom = `${existing}\n${trimmed}`;
  }
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  const ka = Object.keys(a as Record<string, unknown>);
  const kb = Object.keys(b as Record<string, unknown>);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as any)[k], (b as any)[k]));
}

/** Compute the minimal settings patch needed at a narrower breakpoint to
 *  transform `prevTier` settings into `currTier` settings, including restoring
 *  CSS initial defaults when a mobile-first `min-width` rule stops applying. */
function diffTierSettings(
  prevTier: BricksElementSettings,
  currTier: BricksElementSettings,
): BricksElementSettings {
  const diff: BricksElementSettings = {};

  // Keys set/changed in current tier
  for (const [k, v] of Object.entries(currTier)) {
    if (k === '_cssCustom' || k === '_cssGlobalClasses') continue;
    const prev = prevTier[k];
    if (deepEqual(prev, v)) continue;
    if (
      v && typeof v === 'object' && !Array.isArray(v) &&
      prev && typeof prev === 'object' && !Array.isArray(prev)
    ) {
      // For box/border groups (`_padding`, `_margin`, `_border`), emit the full
      // effective group when any subkey changes so Bricks' breakpoint fallback
      // (which falls back to desktop base rather than adjacent tier) never drops
      // sides set by a wider mobile tier. For `_typography`, emit changed subkeys.
      if (k === '_padding' || k === '_margin') {
        diff[k] = { ...(v as Record<string, unknown>) };
      } else {
        const subDiff: Record<string, unknown> = {};
        for (const [sk, sv] of Object.entries(v as Record<string, unknown>)) {
          if (!deepEqual((prev as any)[sk], sv)) subDiff[sk] = sv;
        }
        if (Object.keys(subDiff).length > 0) diff[k] = subDiff;
      }
    } else {
      diff[k] = v;
    }
  }

  // Keys present in wider tier (e.g., from mobile-first `@media (min-width: 768px)`)
  // that are ABSENT in this narrower tier → restore safe CSS defaults so desktop-only
  // layout doesn't leak onto phones!
  for (const [k, prevVal] of Object.entries(prevTier)) {
    if (k === '_cssCustom' || k === '_cssGlobalClasses') continue;
    if (currTier[k] !== undefined) continue;
    if (k === '_display') diff[k] = 'block';
    else if (k === '_direction' && prevVal === 'row') diff[k] = 'column';
    else if (k === '_gridTemplateColumns') diff[k] = '1fr';
    else if (k === '_width') diff[k] = 'auto';
    else if (k === '_widthMax') diff[k] = 'none';
    else if (k === '_rowGap' || k === '_columnGap' || k === '_gridGap') diff[k] = '0';
    else if (k === '_padding' || k === '_margin') diff[k] = { top: '0', right: '0', bottom: '0', left: '0' };
  }

  return diff;
}

/** Build complete Bricks settings (base + responsive tiers + native states + `%root%` `_cssCustom`)
 *  from a list of matched CSS declaration entries. */
function compileEntriesToSettings(
  entries: MatchedDeclEntry[],
  customProps: Record<string, string>,
): { settings: BricksElementSettings; customCssBlocks: number } {
  const settings: BricksElementSettings = {};
  let customCssBlocks = 0;

  // Partition entries by channel
  const viewportEntries: MatchedDeclEntry[] = [];
  const stateBuckets = new Map<NativeState, MatchedDeclEntry[]>();
  const pseudoBuckets = new Map<string, MatchedDeclEntry[]>(); // key: `${media}\0${pseudoTail}`
  const customMediaBuckets = new Map<string, MatchedDeclEntry[]>(); // key: `${media}\0${pseudoTail ?? ''}`

  for (const e of entries) {
    if (e.mediaInfo.kind === 'custom') {
      const key = `${e.mediaInfo.raw}\0${e.pseudoTail ?? ''}`;
      const list = customMediaBuckets.get(key);
      if (list) list.push(e);
      else customMediaBuckets.set(key, [e]);
      continue;
    }
    if (e.nativeState && e.mediaInfo.kind === 'none') {
      const list = stateBuckets.get(e.nativeState);
      if (list) list.push(e);
      else stateBuckets.set(e.nativeState, [e]);
      continue;
    }
    if (e.pseudoTail) {
      const mediaRaw = e.mediaInfo.kind === 'width' ? e.mediaInfo.raw : '';
      const key = `${mediaRaw}\0${e.pseudoTail}`;
      const list = pseudoBuckets.get(key);
      if (list) list.push(e);
      else pseudoBuckets.set(key, [e]);
      continue;
    }
    viewportEntries.push(e);
  }

  // 1. Evaluate 5 Bricks viewports (desktop → tablet_landscape → tablet_portrait → mobile_landscape → mobile_portrait)
  const tierMapped: Array<{ settings: BricksElementSettings; unmapped: CSSDecl[] }> = [];
  for (const tier of TIERS) {
    const active = viewportEntries.filter((e) => mediaAppliesAtWidth(e.mediaInfo, tier.width));
    const winning = dedupDecls(active);
    tierMapped.push(mapStyleDecls(winning, { customProps }));
  }

  // Base (desktop)
  const baseRes = tierMapped[0]!;
  deepMergeSettings(settings, baseRes.settings);
  if (baseRes.unmapped.length > 0) {
    appendCustomCss(settings, formatCustomCssRule('%root%', baseRes.unmapped));
    customCssBlocks++;
  }

  // Narrower responsive tiers (emit only diffs vs previous wider tier)
  let prevTierSettings = baseRes.settings;
  let prevUnmappedKey = baseRes.unmapped.map(formatDecl).join('\n');
  for (let i = 1; i < TIERS.length; i++) {
    const tier = TIERS[i]!;
    const curr = tierMapped[i]!;
    const diff = diffTierSettings(prevTierSettings, curr.settings);
    if (Object.keys(diff).length > 0) {
      const suffixed: BricksElementSettings = {};
      for (const [k, v] of Object.entries(diff)) {
        suffixed[`${k}${tier.suffix}`] = v;
      }
      deepMergeSettings(settings, suffixed);
    }
    const currUnmappedKey = curr.unmapped.map(formatDecl).join('\n');
    if (curr.unmapped.length > 0 && currUnmappedKey !== prevUnmappedKey) {
      appendCustomCss(
        settings,
        formatCustomCssRule('%root%', curr.unmapped, `(max-width: ${tier.width}px)`),
      );
      customCssBlocks++;
      prevUnmappedKey = currUnmappedKey;
    }
    prevTierSettings = curr.settings;
  }

  // 2. Native interactive states (:hover, :focus, :active)
  for (const [state, list] of stateBuckets) {
    const winning = dedupDecls(list);
    const mapped = mapStyleDecls(winning, { customProps, skipImplicitFlexRow: true });
    for (const [k, v] of Object.entries(mapped.settings)) {
      settings[`${k}:${state}`] = v;
    }
    if (mapped.unmapped.length > 0) {
      appendCustomCss(settings, formatCustomCssRule(`%root%:${state}`, mapped.unmapped));
      customCssBlocks++;
    }
  }

  // 3. Non-native pseudos & pseudo-elements (::before, ::after, :focus-visible, :hover inside @media)
  for (const [key, list] of pseudoBuckets) {
    const [mediaRaw, pseudoTail] = key.split('\0');
    const winning = dedupDecls(list).map((d) => ({
      ...d,
      value: resolveCustomPropFallbacks(d.value, customProps),
    }));
    const block = formatCustomCssRule(`%root%${pseudoTail}`, winning, mediaRaw || undefined);
    if (block) {
      appendCustomCss(settings, block);
      customCssBlocks++;
    }
  }

  // 4. Custom @media rules (prefers-color-scheme, print, >1200px, etc.)
  for (const [key, list] of customMediaBuckets) {
    const [mediaRaw, pseudoTail] = key.split('\0');
    const winning = dedupDecls(list).map((d) => ({
      ...d,
      value: resolveCustomPropFallbacks(d.value, customProps),
    }));
    const sel = pseudoTail ? `%root%${pseudoTail}` : '%root%';
    const block = formatCustomCssRule(sel, winning, mediaRaw);
    if (block) {
      appendCustomCss(settings, block);
      customCssBlocks++;
    }
  }

  return { settings, customCssBlocks };
}

/** Subtract `classEffective` from `elementEffective` so element-level `#brxe-{id}`
 *  settings ONLY store overrides that actually differ from worn `globalClasses`.
 *  Prevents lower-specificity tag rules from inverting class specificity on Bricks. */
function diffElementOverClasses(
  elementSettings: BricksElementSettings,
  classSettings: BricksElementSettings,
): BricksElementSettings {
  const out: BricksElementSettings = {};
  for (const [k, v] of Object.entries(elementSettings)) {
    if (k === '_cssGlobalClasses') continue;
    const cv = classSettings[k];
    if (k === '_cssCustom' && typeof v === 'string') {
      if (typeof cv === 'string') {
        const classBlocks = new Set(cv.split(/\n(?=%root%|@media)/).map((s) => s.trim()));
        const extra = v
          .split(/\n(?=%root%|@media)/)
          .map((s) => s.trim())
          .filter((b) => b && !classBlocks.has(b));
        if (extra.length > 0) out._cssCustom = extra.join('\n');
      } else {
        out._cssCustom = v;
      }
      continue;
    }
    if (deepEqual(v, cv)) continue;
    if (
      v && typeof v === 'object' && !Array.isArray(v) &&
      cv && typeof cv === 'object' && !Array.isArray(cv)
    ) {
      const sub: Record<string, unknown> = {};
      for (const [sk, sv] of Object.entries(v as Record<string, unknown>)) {
        if (!deepEqual(sv, (cv as any)[sk])) sub[sk] = sv;
      }
      if (Object.keys(sub).length > 0) out[k] = sub;
    } else {
      out[k] = v;
    }
  }
  return out;
}

// ── Main Converter Entrypoint ────────────────────────────────────────────────

export function convert(html: string, css: string, opts: ConvertOptions = {}): ConvertResult {
  if (!html.trim()) {
    return { ok: false, confidence: 0, warnings: ['HTML is empty'] };
  }
  if (html.length > MAX_HTML) {
    return {
      ok: false,
      confidence: 0,
      warnings: [`HTML exceeds size limit of ${MAX_HTML / 1000}KB`],
    };
  }
  if (css.length > MAX_CSS) {
    return {
      ok: false,
      confidence: 0,
      warnings: [`CSS exceeds size limit of ${MAX_CSS / 1000}KB`],
    };
  }
  if (opts.javascript && opts.javascript.length > MAX_JS) {
    return {
      ok: false,
      confidence: 0,
      warnings: [`JavaScript exceeds size limit of ${MAX_JS / 1000}KB`],
    };
  }

  const dom = parseHTML(html);

  // Extract inline `<style>` tags from pasted HTML and combine with CSS input.
  const embeddedStyles = extractStyleBlocks(dom);
  const combinedCss = [...embeddedStyles, css].filter((s) => s.trim()).join('\n');
  if (combinedCss.length > MAX_CSS) {
    return {
      ok: false,
      confidence: 0,
      warnings: [`CSS exceeds size limit of ${MAX_CSS / 1000}KB`],
    };
  }

  const sheet = parseCSS(combinedCss);
  const parsedRules: ParsedRuleEntry[] = sheet.rules.map((rule) => ({
    rule,
    mediaInfo: parseMediaQuery(rule.media),
    selectors: analyzeSelectors(rule.selector),
  }));

  // Per-rule telemetry (counted ONCE per rule, never multiplied by DOM node count)
  let cssUsesUnresolvedVar = false;
  let cssUsesNthChild = false;
  let minWidthRuleCount = 0;
  let customMediaRuleCount = 0;
  let hasForm = false;
  let hasIframe = false;
  let hasCanvas = false;
  let totalCustomCssBlocks = 0;
  const ancestorDynamicRules: string[] = [];

  for (const pr of parsedRules) {
    for (const d of pr.rule.declList) {
      if (d.prop.startsWith('--')) continue;
      // Flag unresolved naked `var(--x)` that is not defined in `:root`
      const nakedVars = d.value.matchAll(/var\(\s*(--[\w-]+)\s*\)/g);
      for (const m of nakedVars) {
        if (!sheet.customProps[m[1]!]) {
          cssUsesUnresolvedVar = true;
        }
      }
    }
    if (pr.mediaInfo.kind === 'width' && pr.mediaInfo.minPx !== undefined) {
      minWidthRuleCount++;
    } else if (pr.mediaInfo.kind === 'custom') {
      customMediaRuleCount++;
    }
    for (const sel of pr.selectors) {
      if (sel.usesStructuralPseudo) cssUsesNthChild = true;
      if (sel.hasAncestorDynamicPseudo) {
        const decls = pr.rule.declList.map((d) => ({
          ...d,
          value: resolveCustomPropFallbacks(d.value, sheet.customProps),
        }));
        const block = formatCustomCssRule(sel.raw, decls, pr.rule.media);
        if (block) ancestorDynamicRules.push(block);
      }
    }
  }

  // Group clean single-class rules by class name for real `globalClasses` synthesis.
  const singleClassEntries = new Map<string, MatchedDeclEntry[]>();
  for (const pr of parsedRules) {
    for (const sel of pr.selectors) {
      if (!sel.singleClassName || sel.hasAncestorDynamicPseudo) continue;
      let list = singleClassEntries.get(sel.singleClassName);
      if (!list) {
        list = [];
        singleClassEntries.set(sel.singleClassName, list);
      }
      for (const decl of pr.rule.declList) {
        list.push({
          decl,
          specificity: sel.specificity,
          isInline: false,
          isInherited: false,
          order: pr.rule.order,
          mediaInfo: pr.mediaInfo,
          nativeState: sel.nativeState,
          pseudoTail: sel.pseudoTail,
        });
      }
    }
  }

  const usedIds = new Set<string>();
  const globalClassMap = new Map<string, BricksGlobalClass>();

  function getOrCreateGlobalClass(className: string): BricksGlobalClass | null {
    if (globalClassMap.has(className)) return globalClassMap.get(className)!;
    const entries = singleClassEntries.get(className);
    if (!entries || entries.length === 0) return null;
    const compiled = compileEntriesToSettings(entries, sheet.customProps);
    if (Object.keys(compiled.settings).length === 0) return null;
    totalCustomCssBlocks += compiled.customCssBlocks;
    const id = uid(usedIds);
    usedIds.add(id);
    const gc: BricksGlobalClass = {
      id,
      name: className,
      settings: compiled.settings,
    };
    globalClassMap.set(className, gc);
    return gc;
  }

  /** Collect all matching CSS declarations for a DOM node (stylesheet + inline style + inherited). */
  function collectNodeEntries(
    node: DOMNode,
    inherited: CSSDecl[],
    isHeading: boolean,
  ): MatchedDeclEntry[] {
    const matched: MatchedDeclEntry[] = [];

    // Inherited typography/color defaults (lowest priority)
    for (const decl of inherited) {
      if (isHeading && HEADING_UA_PROPS.has(decl.prop)) continue;
      matched.push({
        decl,
        specificity: [0, 0, 0],
        isInline: false,
        isInherited: true,
        order: -1,
        mediaInfo: { kind: 'none' },
      });
    }

    // Stylesheet rules
    for (const pr of parsedRules) {
      for (const sel of pr.selectors) {
        if (sel.hasAncestorDynamicPseudo) continue;
        if (matchComplexSelector(node, dom, sel.complex, { allowDynamicOnSubject: true })) {
          for (const decl of pr.rule.declList) {
            matched.push({
              decl,
              specificity: sel.specificity,
              isInline: false,
              isInherited: false,
              order: pr.rule.order,
              mediaInfo: pr.mediaInfo,
              nativeState: sel.nativeState,
              pseudoTail: sel.pseudoTail,
            });
          }
        }
      }
    }

    // Inline `style="..."` attribute (highest author specificity)
    if (node.attrs.style) {
      const inlineDecls = parseInlineStyle(node.attrs.style);
      for (const decl of inlineDecls) {
        matched.push({
          decl,
          specificity: [1, 0, 0],
          isInline: true,
          isInherited: false,
          order: Number.MAX_SAFE_INTEGER,
          mediaInfo: { kind: 'none' },
        });
      }
    }

    return matched;
  }

  /** Extract winning desktop inheritable declarations for passing down to descendants. */
  function nextInherited(node: DOMNode, parentInherited: CSSDecl[]): CSSDecl[] {
    const entries = collectNodeEntries(node, parentInherited, false)
      .filter((e) => e.mediaInfo.kind === 'none' && !e.nativeState && !e.pseudoTail);
    const winning = dedupDecls(entries);
    return winning.filter((d) => INHERITABLE_PROPS.has(d.prop));
  }

  /** Apply synthesized `globalClasses` + diffed element overrides to `settings`. */
  function applyStylesToElement(
    node: DOMNode,
    settings: BricksElementSettings,
    inherited: CSSDecl[],
    isTextBearing: boolean,
    isHeading: boolean,
  ): void {
    const nodeClasses = (node.attrs.class ?? '').trim().split(/\s+/).filter(Boolean);
    const wornClasses: BricksGlobalClass[] = [];
    for (const cls of nodeClasses) {
      const gc = getOrCreateGlobalClass(cls);
      if (gc && !wornClasses.includes(gc)) wornClasses.push(gc);
    }

    const classEffective: BricksElementSettings = {};
    if (wornClasses.length > 0) {
      settings._cssGlobalClasses = wornClasses.map((gc) => gc.id);
      for (const gc of wornClasses) {
        if (gc.settings) deepMergeSettings(classEffective, gc.settings);
      }
    }

    const entries = collectNodeEntries(node, isTextBearing ? inherited : [], isHeading);
    const compiled = compileEntriesToSettings(entries, sheet.customProps);
    totalCustomCssBlocks += compiled.customCssBlocks;

    const overrides = wornClasses.length > 0
      ? diffElementOverClasses(compiled.settings, classEffective)
      : compiled.settings;
    deepMergeSettings(settings, overrides);
  }

  const syntheticRoot: TreeNode = { name: 'section', settings: {}, children: [] };
  const topChildren = dom.tagName === 'root' ? dom.children : [dom];

  function build(node: DOMNode, parent: TreeNode, inherited: CSSDecl[]): void {
    const tag = node.tagName.toLowerCase();
    if (SKIP_TAGS.has(tag)) return;

    if (tag === 'form') hasForm = true;
    if (tag === 'iframe') hasIframe = true;
    if (tag === 'canvas') hasCanvas = true;

    // Unwrap structural document wrappers (`html`, `body`) while propagating their inherited CSS
    if (tag === 'html' || tag === 'body') {
      const childInherited = nextInherited(node, inherited);
      for (const c of node.children) build(c, parent, childInherited);
      return;
    }

    const name = mapElementName(node);

    // Inline <svg> → raw SVG markup in a `code` element (do NOT recurse into <path>/<rect>)
    if (tag === 'svg') {
      const settings: BricksElementSettings = {
        code: node.rawHTML || '<svg></svg>',
      };
      applyStylesToElement(node, settings, inherited, false, false);
      parent.children.push({ name: 'code', settings, children: [] });
      return;
    }

    // Leaf element that maps to `code` (e.g. `<td>`, `<th>`) carrying text → plain text-basic
    if (name === 'code' && node.children.length === 0 && node.directText) {
      emitText(node.orderedText || node.directText, node, parent, inherited);
      return;
    }

    // Unrecognized container tags (e.g. `<table>`, `<tr>`, `<form>`) → preserve children
    if (
      name === 'code' &&
      !CONTAINER_TAGS.has(tag) &&
      node.children.length > 0
    ) {
      const childInherited = nextInherited(node, inherited);
      if (node.directText) emitText(node.directText, node, parent, childInherited);
      for (const c of node.children) build(c, parent, childInherited);
      return;
    }

    const settings: BricksElementSettings = {};
    const isTextBearing = name === 'heading' || name === 'text-basic' || name === 'text-link' || name === 'button';
    const isHeading = name === 'heading';

    if (name === 'heading') {
      settings.tag = tag;
      settings.text = node.orderedText || node.textContent;
    } else if (name === 'text-basic') {
      settings.text = node.orderedText || node.textContent;
    } else if (name === 'text-link') {
      settings.text = node.orderedText || node.textContent;
      if (node.attrs.href) {
        settings.link = {
          url: node.attrs.href,
          type: /^https?:\/\//i.test(node.attrs.href) ? 'external' : 'internal',
          isFrontPage: false,
        };
      }
    } else if (name === 'button') {
      settings.text = node.orderedText || node.textContent;
      if (tag === 'a' && node.attrs.href) {
        settings.link = {
          url: node.attrs.href,
          type: /^https?:\/\//i.test(node.attrs.href) ? 'external' : 'internal',
          isFrontPage: false,
        };
      }
    } else if (name === 'image') {
      if (node.attrs.src) {
        settings.image = { url: node.attrs.src, external: true };
      }
      if (node.attrs.alt) settings.alt = node.attrs.alt;
    } else if (name === 'block') {
      if (tag === 'ul' || tag === 'ol' || tag === 'dl' || tag === 'figure' || tag === 'a') {
        settings.tag = tag;
      }
      if (tag === 'a' && node.attrs.href) {
        settings.link = {
          url: node.attrs.href,
          type: /^https?:\/\//i.test(node.attrs.href) ? 'external' : 'internal',
          isFrontPage: false,
        };
      }
    } else if (name === 'code') {
      const attrStr = Object.entries(node.attrs)
        .map(([k, v]) => ` ${k}="${v}"`)
        .join('');
      const inner = (node.directText ? node.directText + ' ' : '') + node.children.map((c) => c.textContent).join('');
      settings.code = `<${tag}${attrStr}>${inner}</${tag}>`;
    }

    const carriesOwnText =
      (name === 'container' || name === 'section' || name === 'block') && !!node.directText;

    applyStylesToElement(node, settings, inherited, isTextBearing, isHeading);

    const treeNode: TreeNode = { name, settings, children: [] };
    parent.children.push(treeNode);

    const childInherited = nextInherited(node, inherited);

    if (carriesOwnText) {
      const textSettings: BricksElementSettings = { text: node.directText };
      if (childInherited.length > 0) {
        const inh = mapStyleDecls(childInherited, { customProps: sheet.customProps });
        if (inh.settings._typography) textSettings._typography = inh.settings._typography;
      }
      treeNode.children.push({ name: 'text-basic', settings: textSettings, children: [] });
    }

    // Inline formatting inside heading / text-basic / text-link / button is already
    // captured by `orderedText` — skip inline children to prevent duplicate text leaves.
    for (const c of node.children) {
      if (isTextBearing && INLINE_TAGS.has(c.tagName.toLowerCase())) continue;
      build(c, treeNode, childInherited);
    }
  }

  function emitText(text: string, node: DOMNode, parent: TreeNode, inherited: CSSDecl[]): void {
    const settings: BricksElementSettings = { text };
    applyStylesToElement(node, settings, inherited, true, false);
    parent.children.push({ name: 'text-basic', settings, children: [] });
  }

  for (const child of topChildren) build(child, syntheticRoot, []);

  if (opts.allowJavaScript && opts.javascript) {
    syntheticRoot.children.push({
      name: 'code',
      settings: { code: opts.javascript, label: 'JavaScript' },
      children: [],
    });
  }

  const flat: ReturnType<typeof flattenTree> = [];
  for (const child of syntheticRoot.children) {
    flat.push(...flattenTree(child, usedIds));
  }

  const globalClasses = Array.from(globalClassMap.values());

  // Attach global `@keyframes` / `@font-face` / ancestor-dynamic rules to first root element's `_cssCustom`
  const globalCssExtras = [...sheet.globalAtRules, ...ancestorDynamicRules];
  if (globalCssExtras.length > 0 && flat.length > 0) {
    const rootEl = flat[0]!;
    for (const block of globalCssExtras) {
      appendCustomCss(rootEl.settings, block);
    }
  }

  const jsonObj: BricksJSON = {
    id: 99999,
    name: 'converted',
    title: 'Converted',
    type: 'section',
    content: flat,
    templateType: 'section',
    ...(globalClasses.length > 0 ? { globalClasses } : {}),
  };

  // Post-harden with the shared Bricks pipeline (`coerceCommonMistakes` + `repairResponsive`)
  // so converted grids/flex rows/widths get deterministic mobile safety too.
  // Snapshot minimal empty-box input so `repairResponsive`'s empty-block sweeper never
  // turns a deliberately empty `<div></div>` snippet into an empty document.
  const preCount = jsonObj.content.length;
  const preSnapshot = preCount <= 2 ? JSON.stringify(jsonObj) : null;
  coerceCommonMistakes(jsonObj);
  repairResponsive(jsonObj as any);
  if (preSnapshot && jsonObj.content.length === 0) {
    const restored = JSON.parse(preSnapshot) as BricksJSON;
    jsonObj.content = restored.content;
    if (restored.globalClasses) jsonObj.globalClasses = restored.globalClasses;
  }

  // Strip any globalClasses that became unreferenced after repair passes
  if (jsonObj.globalClasses && jsonObj.globalClasses.length > 0) {
    const referenced = new Set<string>();
    for (const el of jsonObj.content) {
      if (Array.isArray(el.settings._cssGlobalClasses)) {
        for (const id of el.settings._cssGlobalClasses) referenced.add(String(id));
      }
    }
    jsonObj.globalClasses = jsonObj.globalClasses.filter((gc) => referenced.has(gc.id));
    if (jsonObj.globalClasses.length === 0) delete jsonObj.globalClasses;
  }

  const validation = validate(jsonObj);

  let unknownKeys = 0;
  for (const el of jsonObj.content) {
    for (const k of Object.keys(el.settings)) {
      if (!isKnownKey(k)) unknownKeys++;
    }
  }
  for (const gc of jsonObj.globalClasses ?? []) {
    for (const k of Object.keys(gc.settings ?? {})) {
      if (!isKnownKey(k)) unknownKeys++;
    }
  }

  const conf = scoreConfidence({
    cssUsesVar: cssUsesUnresolvedVar,
    cssUsesNthChild,
    hasForm,
    hasIframe,
    hasCanvas,
    orphanCheckFailed: !validation.ok,
    unknownSettingsKeys: unknownKeys,
    customCssRuleCount: totalCustomCssBlocks,
  });

  const warnings: string[] = [...sheet.parseWarnings, ...conf.reasons];
  if (minWidthRuleCount > 0) {
    warnings.push(
      `${minWidthRuleCount} mobile-first @media (min-width) rule${minWidthRuleCount === 1 ? '' : 's'} inverted to Bricks desktop-first breakpoints`,
    );
  }
  if (customMediaRuleCount > 0) {
    warnings.push(
      `${customMediaRuleCount} custom @media rule${customMediaRuleCount === 1 ? '' : 's'} preserved in _cssCustom`,
    );
  }
  for (const e of validation.errors) warnings.push(`Validation: ${e}`);

  return {
    ok: validation.ok,
    json: jsonObj,
    confidence: conf.score,
    warnings,
  };
}

function isKnownKey(k: string): boolean {
  if (KNOWN_KEYS.has(k)) return true;
  if (/^_[a-zA-Z]+:(tablet_landscape|tablet_portrait|mobile_landscape|mobile_portrait|hover|active|focus)$/.test(k)) {
    return true;
  }
  return false;
}
