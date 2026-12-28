// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
//
// Measured overflow fixes (1.0.30, expanded for class-channel grids, flex rows,
// min-width, vw/rem/calc widths, auto-fit grids, and grid-column spans).
// The heuristic repair passes clamp widths and collapse grids based on what the
// JSON SAYS; this pass clamps based on what the RENDER MEASURED — an element
// caught sticking past the viewport gets a targeted edit at the matching
// breakpoint tier, then the audit re-measures. Conservative by design:
//
//   A. fixed-px / rem / vw / calc(100%+…) `_width` and oversized `_widthMin`
//      → clamped to "100%" / "0" at the target breakpoint (and mobile_landscape
//      when overflowing ≥480px);
//   B. text-bearing offenders get `overflow-wrap:anywhere` via a COMPLETE
//      `#brxe-{id}` rule in element `_cssCustom` (the only channel Bricks
//      emits verbatim — the 1.0.23 law; a bare declaration would die), plus
//      `white-space: normal` when `nowrap` is a culprit;
//   C. an offender inside a multi-track grid (element OR worn globalClass,
//      including `repeat(auto-fit|auto-fill, minmax(…))`) stacks the grid to
//      `minmax(0, 1fr)` and resets multi-column `_gridItemColumnSpan` children
//      to `span 1` so implicit columns never synthesize;
//   D. an offender inside a non-wrapping horizontal flex row (explicit `row` /
//      `row-reverse` OR implicit `display: flex` with omitted `_direction`)
//      gets `_flexWrap = "wrap"`, and falls back to `_direction = "column"` +
//      `_widthMin = "0"` if wrapping alone still overflows on the next round.
//
// Typography is deliberately NOT capped: a big heading is a design decision,
// and the wrap fix already defuses the long-word overflow class. Font-driven
// overflow survives as a named finding instead.

import { RENDER_BREAKPOINTS } from './render.js';
import type { OverflowFinding } from './types.js';

const TEXT_ELEMENTS = new Set(['heading', 'text-basic', 'text', 'text-link', 'link', 'button', 'html', 'code']);
const FLEX_LAYOUT_CONTAINERS = new Set(['section', 'container', 'block', 'div']);

function byIdMap(content: any[]): Map<string, any> {
  const m = new Map<string, any>();
  for (const el of content) {
    if (el && typeof el === 'object' && el.id !== undefined) m.set(String(el.id), el);
  }
  return m;
}

/** Breakpoint suffix that governs `viewport`. */
function breakpointForViewport(viewport: number): 'mobile_portrait' | 'mobile_landscape' | 'tablet_portrait' {
  if (viewport <= 478) return 'mobile_portrait';
  if (viewport <= 767) return 'mobile_landscape';
  return 'tablet_portrait';
}

/** Parse a px/rem length into px, or null. */
function pxOrRem(raw: string): number | null {
  const t = raw.trim();
  let m = /^(\d+(?:\.\d+)?)(?:px)?$/i.exec(t);
  if (m) return parseFloat(m[1]!);
  m = /^(\d+(?:\.\d+)?)rem$/i.exec(t);
  if (m) return parseFloat(m[1]!) * 16;
  return null;
}

/** Top-level track count of a grid-template-columns value, best effort
 *  (local sibling of responsive.ts's countTracks — "repeat(3, …)" → 3).
 *  Also treats `repeat(auto-fit|auto-fill, minmax(Npx|Nrem, …))` as multi-track
 *  (returns 2) when the min track exceeds the viewport's safe width. */
function trackCount(v: unknown, viewport = 375): number {
  if (typeof v !== 'string') return 0;
  const repeat = /repeat\(\s*(\d+)\s*,/.exec(v);
  if (repeat) return parseInt(repeat[1]!, 10);
  const autoMin = /repeat\(\s*auto-(?:fit|fill)\s*,\s*minmax\(\s*(\d+(?:\.\d+)?)(px|rem)\s*,/i.exec(v);
  if (autoMin) {
    const px = autoMin[2]!.toLowerCase() === 'rem' ? parseFloat(autoMin[1]!) * 16 : parseFloat(autoMin[1]!);
    if (px > viewport - 32) return 2;
  }
  const gridVar = /var\(--grid-(\d+)\)/.exec(v);
  if (gridVar) return parseInt(gridVar[1]!, 10);
  if (v.includes('var(') || v.includes('calc(')) return 0;
  let depth = 0;
  let tracks = 0;
  let sawToken = false;
  for (const ch of v) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && /\S/.test(ch)) sawToken = true;
    else if (depth === 0 && /\s/.test(ch) && sawToken) {
      tracks++;
      sawToken = false;
    }
  }
  if (sawToken) tracks++;
  return tracks;
}

/** Effective scalar setting at `viewport`: base overridden by every breakpoint
 *  whose max-width matches `viewport` (wide → narrow). */
function effectiveScalar(settings: Record<string, any> | undefined, fam: string, viewport = 375): any {
  if (!settings || typeof settings !== 'object') return undefined;
  let val = settings[fam];
  for (const [bp, mw] of RENDER_BREAKPOINTS) {
    if (viewport <= mw) {
      const v = settings[`${fam}:${bp}`];
      if (v !== undefined) val = v;
    }
  }
  return val;
}

/** Resolve all globalClasses worn by `el` (both id and name references,
 *  matching renderBricksDocument and post-nonce payloads). */
function wornClassesOf(
  el: any,
  classById: Map<string, any>,
  classByName: Map<string, any>,
): any[] {
  const refs = el?.settings?._cssGlobalClasses;
  if (!Array.isArray(refs)) return [];
  const out: any[] = [];
  for (const ref of refs) {
    if (typeof ref !== 'string') continue;
    const gc = classById.get(ref) ?? classByName.get(ref);
    if (gc && gc.settings && typeof gc.settings === 'object') out.push(gc);
  }
  return out;
}

/** Effective scalar across worn classes + element settings (element wins,
 *  matching CSS #brxe-{id} > .class specificity). */
function effectiveAcrossChannels(
  el: any,
  fam: string,
  viewport: number,
  classById: Map<string, any>,
  classByName: Map<string, any>,
): any {
  let val: any = undefined;
  for (const gc of wornClassesOf(el, classById, classByName)) {
    const cv = effectiveScalar(gc.settings, fam, viewport);
    if (cv !== undefined) val = cv;
  }
  const own = effectiveScalar(el?.settings, fam, viewport);
  if (own !== undefined) val = own;
  return val;
}

/** Numeric px estimate of a width-like setting (`640`, `640px`, `40rem`,
 *  `100vw`, `calc(100% + 40px)`), or null for `%`/`auto`/safe `var()`. */
function widthLikePx(v: unknown, viewport: number): { px: number; label: string; isVwOrCalc: boolean } | null {
  if (typeof v === 'number' && Number.isFinite(v)) return { px: v, label: `${Math.round(v)}px`, isVwOrCalc: false };
  if (typeof v !== 'string') return null;
  const t = v.trim();
  const pr = pxOrRem(t);
  if (pr !== null) return { px: pr, label: `${Math.round(pr)}px`, isVwOrCalc: false };
  const vw = /^(\d+(?:\.\d+)?)vw$/i.exec(t);
  if (vw) {
    const n = parseFloat(vw[1]!);
    return { px: (n / 100) * viewport, label: t, isVwOrCalc: true };
  }
  const calcPlus = /calc\(\s*100%\s*\+\s*(\d+(?:\.\d+)?)(px|rem)\s*\)/i.exec(t);
  if (calcPlus) {
    const add = calcPlus[2]!.toLowerCase() === 'rem' ? parseFloat(calcPlus[1]!) * 16 : parseFloat(calcPlus[1]!);
    return { px: viewport + add, label: t, isVwOrCalc: true };
  }
  return null;
}

/** Does a `_gridItemColumnSpan` value force >1 column (synthesizing implicit
 *  tracks inside a 1-column mobile grid)? */
function isMultiColumnSpan(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  const t = v.trim().toLowerCase();
  if (!t || t === 'auto' || t === 'span 1' || t === '1 / -1' || t === '1 / span 1' || t === '1 / 2') return false;
  const sp = /span\s+(\d+)/.exec(t);
  if (sp) return parseInt(sp[1]!, 10) >= 2;
  const slash = /^(\d+)\s*\/\s*(\d+)$/.exec(t);
  if (slash) return parseInt(slash[2]!, 10) > 2;
  return false;
}

/** Apply one round of fixes for the measured findings. Mutates `json` in
 *  place (the panel audits the SAME object it copies to the clipboard) and
 *  returns human notes for the report — only for edits actually written,
 *  so a second round on already-fixed shapes adds nothing and the audit
 *  loop terminates. */
export function applyOverflowFixes(json: { content: any[]; globalClasses?: any[] }, findings: OverflowFinding[], viewport = 375): string[] {
  const notes: string[] = [];
  const byId = byIdMap(Array.isArray(json.content) ? json.content : []);
  // Classes resolve by id AND by name (payloads carry both reference shapes —
  // the same two channels renderBricksDocument resolves; after the 1.0.28
  // name-nonce pass, name references are the common case).
  const classById = new Map<string, any>();
  const classByName = new Map<string, any>();
  for (const gc of Array.isArray(json.globalClasses) ? json.globalClasses : []) {
    if (!gc || typeof gc !== 'object') continue;
    if (gc.id !== undefined) classById.set(String(gc.id), gc);
    if (gc.name !== undefined) classByName.set(String(gc.name), gc);
  }
  const seen = new Set<string>();
  const bp = breakpointForViewport(viewport);
  const tierWord = bp === 'tablet_portrait' ? 'tablets' : 'phones';

  for (const f of findings) {
    const el = byId.get(f.id);
    if (!el) continue;
    if (!el.settings || typeof el.settings !== 'object') el.settings = {};
    const s = el.settings as Record<string, any>;
    const handle = f.label || f.name || f.tag;
    const alsoLandscape = bp === 'mobile_portrait' && (f.right >= 480 || f.width >= 480);

    // A. Oversized `_width` (px / rem / vw / calc(100%+…), including padded
    //    children wider than viewport - 80) → 100% at the failing breakpoint.
    {
      const shouldClampWidth = (w: { px: number; isVwOrCalc: boolean } | null): boolean =>
        w !== null && (w.isVwOrCalc || w.px > viewport - 80);

      const wEl = widthLikePx(effectiveScalar(s, '_width', viewport), viewport);
      if (shouldClampWidth(wEl) && s[`_width:${bp}`] !== '100%') {
        s[`_width:${bp}`] = '100%';
        if (alsoLandscape && wEl!.px >= 480 && s['_width:mobile_landscape'] !== '100%') {
          s['_width:mobile_landscape'] = '100%';
        }
        notes.push(`clamped ${handle} width ${wEl!.label} → 100% on ${tierWord}`);
        seen.add(`w:${f.id}`);
      } else if (wEl === null) {
        // Width may live on a worn class — fix it there (the C10 subtitle).
        for (const gc of wornClassesOf(el, classById, classByName)) {
          const gs = gc.settings as Record<string, any>;
          const w = widthLikePx(effectiveScalar(gs, '_width', viewport), viewport);
          if (shouldClampWidth(w) && gs[`_width:${bp}`] !== '100%') {
            gs[`_width:${bp}`] = '100%';
            if (alsoLandscape && w!.px >= 480 && gs['_width:mobile_landscape'] !== '100%') {
              gs['_width:mobile_landscape'] = '100%';
            }
            notes.push(`clamped ${handle} width ${w!.label} → 100% on ${tierWord} (via its class)`);
            seen.add(`w:${f.id}`);
            break;
          }
        }
      }
    }

    // A2. Oversized `_widthMin` (min-width) → "0" at the failing breakpoint
    //     so flex/grid items can shrink to fit the viewport.
    {
      const minEl = widthLikePx(effectiveScalar(s, '_widthMin', viewport), viewport);
      if (minEl !== null && minEl.px > 0 && (minEl.px > viewport - 80 || f.overflowPx > 2) && s[`_widthMin:${bp}`] !== '0') {
        s[`_widthMin:${bp}`] = '0';
        if (alsoLandscape && minEl.px >= 480 && s['_widthMin:mobile_landscape'] !== '0') {
          s['_widthMin:mobile_landscape'] = '0';
        }
        notes.push(`relaxed ${handle} min-width ${minEl.label} → 0 on ${tierWord}`);
        seen.add(`minw:${f.id}`);
      } else if (minEl === null) {
        for (const gc of wornClassesOf(el, classById, classByName)) {
          const gs = gc.settings as Record<string, any>;
          const mw = widthLikePx(effectiveScalar(gs, '_widthMin', viewport), viewport);
          if (mw !== null && mw.px > 0 && (mw.px > viewport - 80 || f.overflowPx > 2) && gs[`_widthMin:${bp}`] !== '0') {
            gs[`_widthMin:${bp}`] = '0';
            if (alsoLandscape && mw.px >= 480 && gs['_widthMin:mobile_landscape'] !== '0') {
              gs['_widthMin:mobile_landscape'] = '0';
            }
            notes.push(`relaxed ${handle} min-width ${mw.label} → 0 on ${tierWord} (via its class)`);
            seen.add(`minw:${f.id}`);
            break;
          }
        }
      }
    }

    // B. Long-word breaker on text-bearing offenders (and white-space:normal
    //    when nowrap prevented wrapping). Complete rule only — a bare
    //    declaration in _cssCustom never renders (1.0.23 law).
    if (TEXT_ELEMENTS.has(String(el.name)) || /^h[1-6]$/.test(f.tag) || f.tag === 'p' || f.tag === 'button' || f.tag === 'a') {
      const sel = `#brxe-${String(f.id).replace(/([^\w-])/g, '\\$1')}`;
      const rule = `${sel}{overflow-wrap:anywhere}`;
      const css = typeof s._cssCustom === 'string' ? s._cssCustom : '';
      if (!css.includes(`${sel}{overflow-wrap`)) {
        s._cssCustom = css ? `${css}\n${rule}` : rule;
        notes.push(`let ${handle} wrap long words on ${tierWord}`);
        seen.add(`wrap:${f.id}`);
      }
      const hasNowrap = f.culprits.includes('white-space nowrap')
        || effectiveAcrossChannels(el, '_whiteSpace', viewport, classById, classByName) === 'nowrap';
      if (hasNowrap && s[`_whiteSpace:${bp}`] !== 'normal') {
        s[`_whiteSpace:${bp}`] = 'normal';
        notes.push(`allowed ${handle} text to wrap (white-space:normal) on ${tierWord}`);
        seen.add(`ws:${f.id}`);
      }
    }

    // C. Offender in a multi-track grid (element OR worn globalClass,
    //    including `repeat(auto-fit|auto-fill, minmax(…))`) → stack it and
    //    reset multi-column `_gridItemColumnSpan` on its direct children so
    //    CSS Grid does not synthesize implicit extra tracks.
    let node: any = el;
    for (let up = 0; up < 4 && node; up++) {
      const effDisp = effectiveAcrossChannels(node, '_display', viewport, classById, classByName);
      const effGtc = effectiveAcrossChannels(node, '_gridTemplateColumns', viewport, classById, classByName);
      if (effDisp === 'grid' || typeof effGtc === 'string') {
        if (!node.settings || typeof node.settings !== 'object') node.settings = {};
        const ns = node.settings as Record<string, any>;
        const tracks = trackCount(effGtc, viewport);
        if (tracks >= 2) {
          const key = `grid:${node.id}:${bp}`;
          if (!seen.has(key) && ns[`_gridTemplateColumns:${bp}`] !== 'minmax(0, 1fr)') {
            ns[`_gridTemplateColumns:${bp}`] = 'minmax(0, 1fr)';
            if (alsoLandscape && ns['_gridTemplateColumns:mobile_landscape'] === undefined) {
              ns['_gridTemplateColumns:mobile_landscape'] = 'minmax(0, 1fr)';
            }
            notes.push(`stacked the ${tracks}-column grid around ${handle} on ${tierWord}`);
            seen.add(key);
          }
        }
        // Reset direct children's multi-column `_gridItemColumnSpan` whenever
        // the grid is stacked (or was already 1-track while a child's `span 3`
        // created implicit tracks).
        const nowGtc = effectiveAcrossChannels(node, '_gridTemplateColumns', viewport, classById, classByName);
        if (trackCount(nowGtc, viewport) <= 1 && Array.isArray(node.children)) {
          for (const cid of node.children) {
            const child = byId.get(String(cid));
            if (!child) continue;
            const span = effectiveAcrossChannels(child, '_gridItemColumnSpan', viewport, classById, classByName);
            if (isMultiColumnSpan(span)) {
              if (!child.settings || typeof child.settings !== 'object') child.settings = {};
              const cs = child.settings as Record<string, any>;
              const sk = `span:${child.id}:${bp}`;
              if (!seen.has(sk) && cs[`_gridItemColumnSpan:${bp}`] !== 'span 1') {
                cs[`_gridItemColumnSpan:${bp}`] = 'span 1';
                if (alsoLandscape && cs['_gridItemColumnSpan:mobile_landscape'] === undefined) {
                  cs['_gridItemColumnSpan:mobile_landscape'] = 'span 1';
                }
                notes.push(`reset ${child.label || child.name || child.id} grid column span on ${tierWord}`);
                seen.add(sk);
              }
            }
          }
        }
        if (tracks >= 2) break; // nearest grid stacked
      }
      const parent = byId.get(String(node.parent));
      if (!parent || parent === node) break;
      node = parent;
    }

    // D. Offender inside a horizontal flex row (explicit `row`/`row-reverse`
    //    OR implicit `display: flex` with omitted `_direction`): first allow
    //    wrapping (`_flexWrap = "wrap"`), and if still overflowing on a later
    //    round stack vertically (`_direction = "column"`) + `_widthMin = "0"`.
    //    Restricted strictly to layout containers (section/container/block/div)
    //    — NEVER stamp `_direction`/`_flexWrap` on leaf elements like
    //    `text-basic`/`heading`/`button` (live 1.0.38 defect `bmn02q`).
    let flexNode: any = FLEX_LAYOUT_CONTAINERS.has(String(el.name)) ? el : byId.get(String(el.parent));
    for (let up = 0; up < 4 && flexNode; up++) {
      if (!FLEX_LAYOUT_CONTAINERS.has(String(flexNode.name))) {
        const parent = byId.get(String(flexNode.parent));
        if (!parent || parent === flexNode) break;
        flexNode = parent;
        continue;
      }
      const effDisp = effectiveAcrossChannels(flexNode, '_display', viewport, classById, classByName);
      if (effDisp === 'flex' || effDisp === 'inline-flex') {
        const effDir = effectiveAcrossChannels(flexNode, '_direction', viewport, classById, classByName);
        const isRow = effDir === undefined || effDir === 'row' || effDir === 'row-reverse';
        if (isRow) {
          if (!flexNode.settings || typeof flexNode.settings !== 'object') flexNode.settings = {};
          const fns = flexNode.settings as Record<string, any>;
          const effWrap = effectiveAcrossChannels(flexNode, '_flexWrap', viewport, classById, classByName);
          const wrapKey = `fwrap:${flexNode.id}:${bp}`;
          const colKey = `fcol:${flexNode.id}:${bp}`;
          if (effWrap !== 'wrap' && effWrap !== 'wrap-reverse') {
            if (!seen.has(wrapKey) && fns[`_flexWrap:${bp}`] !== 'wrap') {
              fns[`_flexWrap:${bp}`] = 'wrap';
              if (alsoLandscape && fns['_flexWrap:mobile_landscape'] === undefined) {
                fns['_flexWrap:mobile_landscape'] = 'wrap';
              }
              notes.push(`enabled flex-wrap on the row around ${handle} on ${tierWord}`);
              seen.add(wrapKey);
            }
          } else if (!seen.has(colKey) && fns[`_direction:${bp}`] !== 'column') {
            fns[`_direction:${bp}`] = 'column';
            if (alsoLandscape && fns['_direction:mobile_landscape'] === undefined) {
              fns['_direction:mobile_landscape'] = 'column';
            }
            if (s[`_widthMin:${bp}`] === undefined) s[`_widthMin:${bp}`] = '0';
            notes.push(`stacked the flex row around ${handle} to column on ${tierWord}`);
            seen.add(colKey);
          }
          break;
        }
      }
      const parent = byId.get(String(flexNode.parent));
      if (!parent || parent === flexNode) break;
      flexNode = parent;
    }
  }
  return notes;
}
