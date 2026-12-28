// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
//
// Bricks JSON → self-contained HTML document (the measurement half of the
// 1.0.30 overflow gate). Fidelity rules, learned from 坑128 (the render.mjs
// lesson): the renderer must reproduce LIVE emission semantics, not editor
// semantics —
//
//   • `_cssCustom` is appended VERBATIM into the <style> block. A bare
//     declaration ("direction: rtl;") is invalid at the top level and the
//     browser's CSS parser drops it, exactly like Bricks' verbatim stylesheet
//     emission on the live page. We never "helpfully" wrap or apply it.
//   • Unknown `:suffix` keys (the lg/md/sm/xl/xs aliases Bricks discards)
//     are inert here too.
//   • Breakpoint semantics: base = desktop, `key:<bp>` applies under a
//     max-width media query; group objects (_typography/_padding/…) are
//     PER-PROPERTY overlays — a property absent from the breakpoint group
//     falls back to the base property (the same semantics repairResponsive
//     pass 6 documents).
//   • Numeric fields Bricks treats as px (_width/_height/gaps/padding sides/
//     border widths/offsets) get a px unit; typography font-size passes
//     through verbatim so a calc()/em value lives or dies by the same CSS the
//     live page would see.
//
// What it does NOT model (deliberate): Bricks' own emission BUGS — a value
// the renderer applies but live drops (the 坑132 calc()-font suspicion) will
// measure clean here. The audit's findings cover what layout math says
// overflows; live-only channel deaths stay the repair pipeline's territory.
// Also unmodelled: clipping — a child inside overflow:hidden paints past its
// box here (rect is unclipped), so a live-invisible overflow can be named as
// a finding. The auto-fixes are conservative, so the cost is a redundant
// clamp, never damage; generator payloads rarely carry overflow:hidden.
// Unknown-live-semantics edge: a global-class NAME containing a space — the
// worn class attr splits it into two classes while the emitted rule escapes
// it as one (`.foo\ bar`). Live Bricks' own handling of spaced names was
// never verified; the corpus (BEM + nonce names) never produces one, so the
// renderer mirrors the escape and leaves the question to live evidence.

import type { RenderInput } from './types.js';

/** Bricks' four responsive breakpoints, wide→narrow, with their default
 *  max-widths (Bricks 1.x/2.x defaults; the same numbers the repair passes
 *  are written against). At a 375px phone, ALL FOUR queries match. */
const BREAKPOINTS: ReadonlyArray<readonly [string, number]> = [
  ['tablet_landscape', 1199],
  ['tablet_portrait', 991],
  ['mobile_landscape', 767],
  ['mobile_portrait', 478],
];
const BP_NAMES = BREAKPOINTS.map(([n]) => n);

/** Interaction-state suffixes — real Bricks keys, emitted as :hover rules. */
const STATE_SUFFIXES = new Set(['hover', 'active', 'focus']);

/** Elements Bricks renders as flex-column containers by default (the theme's
 *  .brxe-container behavior) — the default the generator's explicit
 *  _display/_direction keys usually override anyway. */
const CONTAINER_NAMES = new Set(['block', 'div', 'container']);

/** Minimal page reset mirroring what a Bricks site's base stylesheet gives
 *  us: border-box, no body margin, capped images. The probe rule rides the
 *  same <style> block as everything else: the measurement side reads its
 *  computed width to prove the block APPLIED (a CSP that strips inline
 *  styles leaves the sentinel meta in place — without this probe that
 *  environment would measure an unstyled document and report a confident
 *  all-clear over garbage). */
const PROBE_W = 137;
const renderAutoGrid = (n: number): string =>
  `repeat(auto-fit, minmax(min(100%, max(calc((var(--content-width, 1200px) - ${n - 1} * var(--grid-gap, 24px)) / ${n} * 0.7), (100% - ${n - 1} * var(--grid-gap, 24px)) / ${n})), 1fr))`;
const ROOT_DESIGN_TOKENS = [
  '--grid-1:minmax(0,1fr)',
  '--grid-2:repeat(2,minmax(0,1fr))',
  '--grid-3:repeat(3,minmax(0,1fr))',
  '--grid-4:repeat(4,minmax(0,1fr))',
  '--grid-5:repeat(5,minmax(0,1fr))',
  '--grid-6:repeat(6,minmax(0,1fr))',
  '--grid-7:repeat(7,minmax(0,1fr))',
  '--grid-8:repeat(8,minmax(0,1fr))',
  '--grid-9:repeat(9,minmax(0,1fr))',
  '--grid-10:repeat(10,minmax(0,1fr))',
  '--grid-11:repeat(11,minmax(0,1fr))',
  '--grid-12:repeat(12,minmax(0,1fr))',
  `--grid-auto-2:${renderAutoGrid(2)}`,
  `--grid-auto-3:${renderAutoGrid(3)}`,
  `--grid-auto-4:${renderAutoGrid(4)}`,
  `--grid-auto-5:${renderAutoGrid(5)}`,
  `--grid-auto-6:${renderAutoGrid(6)}`,
  '--space-3xs:clamp(0.4rem, 0.35rem + 0.2vw, 0.55rem)',
  '--space-2xs:clamp(0.6rem, 0.54rem + 0.28vw, 0.8rem)',
  '--space-xs:clamp(0.85rem, 0.78rem + 0.35vw, 1.125rem)',
  '--space-s:clamp(1.05rem, 0.95rem + 0.5vw, 1.4rem)',
  '--space-m:clamp(1.35rem, 1.15rem + 0.9vw, 2rem)',
  '--space-l:clamp(1.75rem, 1.4rem + 1.6vw, 2.85rem)',
  '--space-xl:clamp(2.25rem, 1.7rem + 2.5vw, 4rem)',
  '--space-xxl:clamp(2.75rem, 2rem + 3.5vw, 5.25rem)',
  '--section-space-xs:clamp(1.75rem, 1.4rem + 1.6vw, 2.75rem)',
  '--section-space-s:clamp(2.5rem, 2rem + 2.4vw, 4rem)',
  '--section-space-m:clamp(3.25rem, 2.5rem + 3.5vw, 5.5rem)',
  '--section-space-l:clamp(4rem, 3rem + 4.8vw, 7rem)',
  '--section-space-xl:clamp(5rem, 3.6rem + 6.2vw, 8.75rem)',
  '--section-space-xxl:clamp(6rem, 4.2rem + 7.5vw, 10.5rem)',
  '--gutter:clamp(1.25rem, 1rem + 1vw, 2rem)',
  '--grid-gap:clamp(1.25rem, 1rem + 1vw, 2rem)',
  '--content-gap:clamp(1.25rem, 1rem + 1vw, 2rem)',
  '--container-gap:clamp(1.25rem, 1rem + 1vw, 2rem)',
  '--width-s:640px',
  '--width-m:960px',
  '--width-l:1200px',
  '--width-xl:1366px',
  '--content-width:1200px',
  '--radius-xs:4px',
  '--radius-s:6px',
  '--radius-m:8px',
  '--radius-l:12px',
  '--radius-xl:16px',
  '--radius:8px',
  '--text-xs:clamp(0.75rem, 0.72rem + 0.12vw, 0.85rem)',
  '--text-s:clamp(0.85rem, 0.82rem + 0.16vw, 0.95rem)',
  '--text-m:clamp(0.95rem, 0.9rem + 0.22vw, 1.1rem)',
  '--text-l:clamp(1.125rem, 1rem + 0.5vw, 1.45rem)',
  '--text-xl:clamp(1.35rem, 1.15rem + 0.9vw, 1.9rem)',
  '--text-xxl:clamp(1.65rem, 1.3rem + 1.5vw, 2.6rem)',
  '--h1:clamp(1.85rem, 1.4rem + 2.1vw, 3.1rem)',
  '--h2:clamp(1.5rem, 1.2rem + 1.3vw, 2.35rem)',
  '--h3:clamp(1.25rem, 1.05rem + 0.85vw, 1.8rem)',
  '--h4:clamp(1.1rem, 0.98rem + 0.5vw, 1.4rem)',
  '--h5:clamp(1rem, 0.94rem + 0.28vw, 1.2rem)',
  '--h6:clamp(0.9rem, 0.86rem + 0.18vw, 1.05rem)',
].join(';');
const BASE_CSS = [
  '*,*::before,*::after{box-sizing:border-box}',
  `:root{${ROOT_DESIGN_TOKENS}}`,
  'body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#111;background:#fff}',
  ':where([data-bl-name="section"]){display:flex;flex-direction:column;align-items:center;width:100%;margin-block:0}',
  ':where([data-bl-name="container"]){display:flex;flex-direction:column;width:1100px;max-width:100%;margin-left:auto;margin-right:auto}',
  ':where([data-bl-name="block"]){display:flex;flex-direction:column;width:100%}',
  'img{max-width:100%;height:auto}',
  ':where(button,.bricks-button){font:inherit;padding:12px 24px;white-space:nowrap}',
  `.bl-audit-probe{position:fixed;left:-9999px;top:0;width:${PROBE_W}px;height:2px}`,
].join('\n');

function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function cssEscape(s: string): string {
  return s.replace(/([^\w-])/g, '\\$1');
}

/** Unitless number → px (Bricks' numeric fields); anything else verbatim. */
function len(v: unknown): string {
  const t = String(v ?? '').trim();
  return /^[+-]?\d+(?:\.\d+)?$/.test(t) ? `${t}px` : t;
}

/** Bricks color object ({raw}|{hex}|{rgb}) or plain string → CSS value. */
function colorOf(v: any): string | null {
  if (typeof v === 'string') return v.trim() || null;
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if (typeof v.raw === 'string' && v.raw.trim()) return v.raw.trim();
    if (typeof v.hex === 'string' && v.hex.trim()) return v.hex.trim();
    if (typeof v.rgb === 'string' && v.rgb.trim()) return v.rgb.trim();
  }
  return null;
}

/** Group merge: both plain objects → per-property overlay (narrower wins);
 *  otherwise the override replaces. This is Bricks' breakpoint-group
 *  semantics (repairResponsive pass 6). */
function mergeGroup(base: any, overlay: any): any {
  if (
    base && typeof base === 'object' && !Array.isArray(base)
    && overlay && typeof overlay === 'object' && !Array.isArray(overlay)
  ) {
    return { ...base, ...overlay };
  }
  return overlay;
}

/** Family registry for one settings object: base value + which breakpoint
 *  tiers override it (and the :hover overlay, emitted separately). */
interface Family {
  base: any;
  tiers: Array<[number, any]>;
  hover?: any;
}

function collectFamilies(s: Record<string, any>): Map<string, Family> {
  const fams = new Map<string, Family>();
  for (const key of Object.keys(s)) {
    const colon = key.indexOf(':');
    const fam = colon < 0 ? key : key.slice(0, colon);
    const suffix = colon < 0 ? undefined : key.slice(colon + 1);
    const entry = fams.get(fam) ?? { base: undefined, tiers: [] };
    if (suffix === undefined) {
      entry.base = s[key];
    } else if (STATE_SUFFIXES.has(suffix)) {
      if (suffix === 'hover') entry.hover = s[key];
      // active/focus exist in Bricks but are irrelevant to static overflow
    } else {
      const ti = BP_NAMES.indexOf(suffix);
      if (ti >= 0) entry.tiers.push([ti, s[key]]);
      // unknown suffix (lg/md/…): inert, matching Bricks' silent discard
    }
    fams.set(fam, entry);
  }
  return fams;
}

/** Effective settings at tier `tierIdx` (0 = base; k = base + the first k
 *  breakpoints). Group families merge per property; scalars replace. */
function effectiveSettings(s: Record<string, any>, tierIdx: number): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [fam, e] of collectFamilies(s)) {
    let val = e.base;
    e.tiers.sort((a, b) => a[0] - b[0]);
    for (const [ti, v] of e.tiers) {
      if (ti < tierIdx) val = mergeGroup(val, v);
    }
    if (val !== undefined) out[fam] = val;
  }
  return out;
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

/** Longhands for a box property given as a scalar or a {side: value} object. */
function sideDecls(prop: string, v: any, out: string[]): void {
  if (v === undefined || v === null) return;
  if (typeof v === 'string' || typeof v === 'number') {
    out.push(`${prop}:${len(v)}`);
    return;
  }
  if (typeof v === 'object' && !Array.isArray(v)) {
    for (const side of SIDES) {
      const sv = (v as any)[side];
      if (sv !== undefined && sv !== null && String(sv).trim() !== '') {
        out.push(`${prop}-${side}:${len(sv)}`);
      }
    }
  }
}

/** Turn one effective-settings object into CSS declarations. `isContainer`
 *  supplies Bricks' flex display ONLY when the element itself sets `_direction`
 *  without `_display` — base container defaults live in `BASE_CSS` via
 *  zero-specificity `:where(...)` so worn `globalClasses` (display:grid /
 *  flex-direction:row) are NEVER clobbered by `#brxe-{id}` ID specificity. */
function declsOf(e: Record<string, any>, isContainer: boolean): string[] {
  const d: string[] = [];
  const disp = e['_display'] !== undefined ? String(e['_display']) : undefined;
  const dir = e['_direction'] !== undefined ? String(e['_direction']) : undefined;
  if (disp !== undefined) d.push(`display:${disp}`);
  else if (isContainer && dir !== undefined) d.push('display:flex');
  // Responsive visibility: ONLY the boolean form means hidden. The corpus's
  // `_hidden: {_cssClasses: …}` objects are style-variant configs that render
  // VISIBLE on live — mapping them to none would invent phantom differences.
  // Emitted after _display so a hidden element wins over its display value.
  if (e['_hidden'] === true) d.push('display:none');
  if (dir !== undefined) {
    if ((disp ?? (isContainer ? 'flex' : undefined)) === 'grid') {
      d.push(`grid-auto-flow:${dir === 'column' ? 'column' : 'row'}`);
    } else {
      d.push(`flex-direction:${dir}`);
    }
  }
  if (e['_gridTemplateColumns'] !== undefined) d.push(`grid-template-columns:${e['_gridTemplateColumns']}`);
  if (e['_gridItemColumnSpan'] !== undefined && String(e['_gridItemColumnSpan']).trim() !== '') {
    d.push(`grid-column:${e['_gridItemColumnSpan']}`);
  }
  if (e['_gridItemRowSpan'] !== undefined && String(e['_gridItemRowSpan']).trim() !== '') {
    d.push(`grid-row:${e['_gridItemRowSpan']}`);
  }
  if (e['_gridGap'] !== undefined) d.push(`gap:${len(e['_gridGap'])}`);
  if (e['_rowGap'] !== undefined) d.push(`row-gap:${len(e['_rowGap'])}`);
  if (e['_columnGap'] !== undefined) d.push(`column-gap:${len(e['_columnGap'])}`);
  if (e['_justifyContent'] !== undefined) d.push(`justify-content:${e['_justifyContent']}`);
  if (e['_alignItems'] !== undefined) d.push(`align-items:${e['_alignItems']}`);
  // nowrap is a DIRECT horizontal-overflow cause (a flex row whose children
  // can't wrap) — the corpus carries a real "nowrap" on a card row.
  if (e['_flexWrap'] !== undefined) d.push(`flex-wrap:${e['_flexWrap']}`);
  if (e['_flexBasis'] !== undefined && String(e['_flexBasis']).trim() !== '') {
    d.push(`flex-basis:${len(e['_flexBasis'])}`);
  }
  if (e['_flexShrink'] !== undefined && String(e['_flexShrink']).trim() !== '') {
    d.push(`flex-shrink:${e['_flexShrink']}`);
  }
  if (e['_width'] !== undefined) d.push(`width:${len(e['_width'])}`);
  if (e['_widthMin'] !== undefined && String(e['_widthMin']).trim() !== '') {
    d.push(`min-width:${len(e['_widthMin'])}`);
  }
  if (e['_widthMax'] !== undefined) d.push(`max-width:${len(e['_widthMax'])}`);
  if (e['_height'] !== undefined) d.push(`height:${len(e['_height'])}`);
  sideDecls('padding', e['_padding'], d);
  sideDecls('margin', e['_margin'], d);
  if (e['_position'] !== undefined) d.push(`position:${e['_position']}`);
  if (e['_overflow'] !== undefined) d.push(`overflow:${e['_overflow']}`);
  if (e['_whiteSpace'] !== undefined && String(e['_whiteSpace']).trim() !== '') {
    d.push(`white-space:${e['_whiteSpace']}`);
  }
  if (typeof e['_transform'] === 'string' && e['_transform'].trim() !== '') {
    d.push(`transform:${e['_transform'].trim()}`);
  }
  for (const [k, css] of [['_top', 'top'], ['_right', 'right'], ['_bottom', 'bottom'], ['_left', 'left']] as const) {
    if (e[k] !== undefined) d.push(`${css}:${len(e[k])}`);
  }
  if (e['_zIndex'] !== undefined) d.push(`z-index:${e['_zIndex']}`);

  const typo = e['_typography'];
  if (typo && typeof typo === 'object' && !Array.isArray(typo)) {
    const t = typo as Record<string, any>;
    // Unitless numeric font-size / letter-spacing become px (matching Bricks'
    // live stylesheet emission, text--* tokens, and converter output); CSS
    // functions and explicit units (calc()/clamp()/em/rem) pass through verbatim.
    for (const [k, css] of [
      ['font-size', 'font-size'], ['letter-spacing', 'letter-spacing'],
    ] as const) {
      if (t[k] !== undefined && t[k] !== null && String(t[k]).trim() !== '') d.push(`${css}:${len(t[k])}`);
    }
    for (const [k, css] of [
      ['font-weight', 'font-weight'], ['font-style', 'font-style'],
      ['line-height', 'line-height'], ['text-align', 'text-align'],
      ['text-transform', 'text-transform'], ['text-decoration', 'text-decoration'], ['font-family', 'font-family'],
    ] as const) {
      if (t[k] !== undefined && t[k] !== null && String(t[k]).trim() !== '') d.push(`${css}:${t[k]}`);
    }
    const c = colorOf(t.color);
    if (c) d.push(`color:${c}`);
  }

  const border = e['_border'];
  if (border && typeof border === 'object' && !Array.isArray(border)) {
    const b = border as Record<string, any>;
    if (b.style !== undefined) d.push(`border-style:${b.style}`);
    const bc = colorOf(b.color);
    if (bc) d.push(`border-color:${bc}`);
    sideDecls('border-width', b.width, d);
    if (b.radius !== undefined && b.radius !== null) {
      if (typeof b.radius === 'string' || typeof b.radius === 'number') {
        d.push(`border-radius:${len(b.radius)}`);
      } else if (typeof b.radius === 'object') {
        for (const [corner, v] of Object.entries(b.radius)) {
          if (v !== undefined && v !== null && String(v).trim() !== '') {
            d.push(`border-radius-${corner.replace(/([A-Z])/g, '-$1').toLowerCase()}:${len(v)}`);
          }
        }
      }
    }
  }

  const bg = e['_background'];
  if (bg && typeof bg === 'object' && !Array.isArray(bg)) {
    const g = bg as Record<string, any>;
    const bc = colorOf(g.color);
    if (bc) d.push(`background-color:${bc}`);
    if (typeof g.image === 'string' && g.image.trim()) d.push(`background-image:${g.image}`);
  }

  if (e['_boxShadow'] !== undefined && typeof e['_boxShadow'] === 'string') {
    d.push(`box-shadow:${e['_boxShadow']}`);
  }
  return d;
}

interface StyleSink {
  css: string[];
  custom: string[];
  hover: string[];
}

/** Emit base rule + one media block per breakpoint tier (full effective set
 *  per tier, so narrower queries simply override). Tiers whose declarations
 *  equal the previous tier's are skipped — same cascade, less CSS. */
function emitRules(sel: string, settings: Record<string, any>, isContainer: boolean, sink: StyleSink): void {
  const fams = collectFamilies(settings);
  const famHover = new Map<string, any>();
  for (const [fam, e] of fams) if (e.hover !== undefined) famHover.set(fam, e.hover);
  if (famHover.size) {
    const decls = declsOf(Object.fromEntries(famHover), isContainer);
    if (decls.length) sink.hover.push(`${sel}:hover{${decls.join(';')}}`);
  }
  let prev = '\0none';
  for (let t = 0; t <= BREAKPOINTS.length; t++) {
    const eff = effectiveSettings(settings, t);
    const decls = declsOf(eff, isContainer);
    const key = decls.join(';');
    if (!decls.length) {
      prev = key;
      continue;
    }
    if (key === prev) continue;
    if (t === 0) sink.css.push(`${sel}{${decls.join(';')}}`);
    else sink.css.push(`@media (max-width:${BREAKPOINTS[t - 1]![1]}px){${sel}{${decls.join(';')}}}`);
    prev = key;
  }
}

function tagFor(el: any): string {
  const n = String(el?.name || 'div');
  switch (n) {
    case 'section': return 'section';
    case 'heading': {
      const t = el?.settings?.tag;
      return /^h[1-6]$/.test(String(t)) ? String(t) : 'h2';
    }
    case 'text-basic':
    case 'text': return 'p';
    case 'button': return 'button';
    case 'text-link':
    case 'link': return 'a';
    case 'image': return 'img';
    case 'nav':
    case 'nav-menu': return 'nav';
    default: return 'div';
  }
}

/** Render the element tree to HTML. data-bl-* attributes are the measurement
 *  side's map back to payload elements. */
function renderElement(el: any, byId: Map<string, any>, classNameById: Map<string, string>, classNames: Set<string>, out: string[], depth = 0): void {
  if (!el || typeof el !== 'object' || depth > 30) return;
  const id = String(el.id ?? '');
  const tag = tagFor(el);
  const worn: string[] = [];
  const refs = el?.settings?._cssGlobalClasses;
  if (Array.isArray(refs)) {
    for (const ref of refs) {
      if (typeof ref !== 'string') continue;
      // Payloads reference classes by id OR by name (both are supported
      // drift shapes in this pipeline — repairResponsive pass g).
      const name = classNameById.get(ref) ?? (classNames.has(ref) ? ref : null);
      if (name) worn.push(name);
    }
  }
  const attrs = [
    `id="brxe-${escapeAttr(id)}"`,
    `class="${worn.map(escapeAttr).join(' ').trim()}"`,
    `data-bl-id="${escapeAttr(id)}"`,
    `data-bl-name="${escapeAttr(String(el.name ?? ''))}"`,
  ];
  if (typeof el.label === 'string' && el.label.trim()) attrs.push(`data-bl-label="${escapeAttr(el.label.trim())}"`);

  if (tag === 'img') {
    const img = el?.settings?.image;
    const src = typeof img === 'string' ? img : typeof img?.url === 'string' ? img.url : '';
    out.push(`<img ${attrs.join(' ')} src="${escapeAttr(src)}" alt="">`);
    return;
  }

  const inner: string[] = [];
  const text = el?.settings?.text;
  if (typeof text === 'string' && text.trim()) inner.push(text);
  const code = el?.settings?.code;
  if (typeof code === 'string' && code.trim()) inner.push(code);
  const kids = Array.isArray(el.children) ? el.children : [];
  for (const c of kids) {
    const child = typeof c === 'string' ? byId.get(c) : c;
    if (child) renderElement(child, byId, classNameById, classNames, inner, depth + 1);
  }
  out.push(`<${tag} ${attrs.join(' ')}>${inner.join('')}</${tag}>`);
}

/** Render a full HTML document for the payload. Pure string building — no
 *  DOM — so it runs (and is tested) in Node exactly as in the browser. */
export function renderBricksDocument(json: RenderInput): string {
  const content = Array.isArray(json.content) ? json.content : [];
  const classes = Array.isArray(json.globalClasses) ? json.globalClasses : [];
  const byId = new Map<string, any>();
  for (const el of content) {
    if (el && typeof el === 'object' && el.id !== undefined) byId.set(String(el.id), el);
  }
  const classNameById = new Map<string, string>();
  const classNames = new Set<string>();
  for (const gc of classes) {
    if (!gc || typeof gc !== 'object' || gc.id === undefined) continue;
    const name = String(gc.name ?? gc.id);
    classNameById.set(String(gc.id), name);
    classNames.add(name);
  }

  const body: string[] = [];
  // Roots = parent 0/'0'/absent ONLY. An element whose parent id points
  // nowhere (orphan) is dropped, matching live Bricks — promoting it to a
  // top-level block would manufacture a phantom overflow source the live
  // page never renders.
  const roots = content.filter((el: any) => {
    if (!el || typeof el !== 'object') return false;
    const p: any = el.parent;
    return p === 0 || p === '0' || p === undefined || p === null;
  });
  for (const root of roots) renderElement(root, byId, classNameById, classNames, body);

  // Reachable ids only: orphans also lose their element CSS (live Bricks
  // emits nothing for elements outside the structure — a stray #brxe rule
  // for a dropped node is dead weight, not fidelity).
  const reachable = new Set<string>();
  const walk = (el: any, depth = 0): void => {
    if (!el || typeof el !== 'object' || depth > 30) return;
    if (el.id !== undefined) reachable.add(String(el.id));
    for (const c of Array.isArray(el.children) ? el.children : []) {
      walk(typeof c === 'string' ? byId.get(c) : c, depth + 1);
    }
  };
  for (const root of roots) walk(root);

  const sink: StyleSink = { css: [BASE_CSS], custom: [], hover: [] };
  // Breakpoint-suffixed `_cssCustom:<bp>` (a real Bricks key; the corpus's
  // hero-9 carries one): emitted VERBATIM under that tier's media query,
  // appended AFTER the base custom block — live appends it as an additional
  // media-wrapped block and lets the cascade (narrower block later) win.
  // `%root%` expands to the owning class or element selector, matching Bricks'
  // live `parse_css` replacement.
  const expandRoot = (raw: string, sel: string): string =>
    raw.includes('%root%') ? raw.replace(/%root%/g, () => sel) : raw;
  const pushCustomWithTiers = (s: Record<string, any>, sel: string): void => {
    if (typeof s._cssCustom === 'string' && s._cssCustom.trim()) sink.custom.push(expandRoot(s._cssCustom, sel));
    for (const [bp, mw] of BREAKPOINTS) {
      const v = s[`_cssCustom:${bp}`];
      if (typeof v === 'string' && v.trim()) sink.custom.push(`@media (max-width:${mw}px){${expandRoot(v, sel)}}`);
    }
  };
  for (const gc of classes) {
    if (!gc || typeof gc !== 'object' || !gc.settings || typeof gc.settings !== 'object') continue;
    const name = String(gc.name ?? gc.id);
    const sel = `.${cssEscape(name)}`;
    emitRules(sel, gc.settings, false, sink);
    pushCustomWithTiers(gc.settings as Record<string, any>, sel);
  }
  for (const el of content) {
    if (!el || typeof el !== 'object') continue;
    const id = String(el.id ?? '');
    if (!id || !reachable.has(id)) continue;
    const s = el.settings && typeof el.settings === 'object' ? el.settings : {};
    const sel = `#brxe-${cssEscape(id)}`;
    emitRules(sel, s, CONTAINER_NAMES.has(String(el.name)), sink);
    pushCustomWithTiers(s as Record<string, any>, sel);
  }

  const css = [...sink.css, ...sink.hover, ...sink.custom].join('\n');
  // bl-audit-sentinel: the measurement side's proof the document actually
  // rendered — its absence (CSP-blocked srcdoc, about:blank fallback) means
  // "no measurement", never "no overflow".
  // img-src 'none': the measurement frame must never touch the network — a
  // payload with hotlinked images would make the iframe's load event wait
  // on dozens of remote fetches (pushing measurement into its own timeout,
  // silently disarming the gate for exactly the image-heavy pages). Layout
  // impact is zero: BASE_CSS already caps img width and blocked images are
  // zero-rect (excluded from measurement either way).
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="img-src 'none'"><meta name="bl-audit-sentinel" content="1"><title>audit</title><style>${css}</style></head><body>${body.join('\n')}<div class="bl-audit-probe" aria-hidden="true"></div></body></html>`;
}

/** Exposed for the fix pass: which breakpoint names exist, wide→narrow. */
export const RENDER_BREAKPOINTS = BREAKPOINTS;

/** The style-application probe's expected width (see BASE_CSS). The
 *  measurement side imports this — a magic number copied there would drift. */
export const AUDIT_PROBE_WIDTH = PROBE_W;
