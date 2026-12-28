// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import type { BricksElementSettings } from '../schema/types.js';
import type { CSSDecl } from './parse-css.js';

const UNIT_RE = /^(-?\d*\.?\d+)px$/i;
const REM_RE = /^(-?\d*\.?\d+)rem$/i;
const NUM_RE = /^(-?\d*\.?\d+)$/;

const WEIGHT_MAP: Record<string, string> = {
  normal: '400', bold: '700', lighter: '300', bolder: '800',
};

const BORDER_STYLES = new Set([
  'none', 'hidden', 'dotted', 'dashed', 'solid', 'double', 'groove', 'ridge', 'inset', 'outset',
]);

const BORDER_WIDTH_KEYWORDS: Record<string, string> = {
  thin: '1', medium: '3', thick: '5',
};

const VALID_DISPLAYS = new Set([
  'flex', 'inline-flex', 'grid', 'inline-grid', 'block', 'inline-block', 'inline', 'none', 'contents',
]);

const BG_REPEAT_KEYWORDS = new Set([
  'repeat', 'no-repeat', 'repeat-x', 'repeat-y', 'space', 'round',
]);

const BG_ATTACHMENT_KEYWORDS = new Set(['scroll', 'fixed', 'local']);

const BG_POS_KEYWORDS = new Set(['left', 'right', 'top', 'bottom', 'center']);

export interface MapStylesOptions {
  /** `:root` custom properties used to inject safe fallbacks into naked `var(--x)`. */
  customProps?: Record<string, string>;
  /** When true, omit implicit `_direction: 'row'` on `display: flex` (e.g. responsive override). */
  skipImplicitFlexRow?: boolean;
}

export interface MapStylesResult {
  settings: BricksElementSettings;
  /** CSS declarations that have no exact Bricks control and belong in `%root%` `_cssCustom`. */
  unmapped: CSSDecl[];
}

export function stripUnit(v: string): string {
  const m = v.trim().match(UNIT_RE);
  if (m) return m[1]!;
  return v.trim();
}

function normalizeBorderWidth(v: string): string | null {
  const t = v.trim().toLowerCase();
  if (t === '0') return '0';
  if (BORDER_WIDTH_KEYWORDS[t]) return BORDER_WIDTH_KEYWORDS[t]!;
  const px = t.match(UNIT_RE);
  if (px) return px[1]!;
  const rem = t.match(REM_RE);
  if (rem) return String(Math.round(parseFloat(rem[1]!) * 16 * 10) / 10);
  if (/^-?\d*\.?\d+$/.test(t)) return t;
  return null;
}

/** Paren- and quote-aware whitespace splitter so `clamp(1rem, 3vw, 2rem) 24px`
 *  or `calc(100% - 20px) auto` stays intact as 2 tokens instead of shattering. */
export function splitCSSValues(v: string): string[] {
  const tokens: string[] = [];
  let cur = '';
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < v.length; i++) {
    const ch = v[i]!;
    if (ch === '\\' && i + 1 < v.length) {
      cur += ch + v[i + 1]!;
      i++;
      continue;
    }
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(') {
      depth++;
      cur += ch;
    } else if (ch === ')') {
      if (depth > 0) depth--;
      cur += ch;
    } else if (depth === 0 && /\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur) tokens.push(cur);
  return tokens;
}

/** Split top-level commas outside parens/quotes (detects multi-layer shadows/backgrounds). */
function splitTopLevelCommas(v: string): string[] {
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < v.length; i++) {
    const ch = v[i]!;
    if (quote) {
      cur += ch;
      if (ch === quote && v[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Inject `:root`-resolved literal fallbacks into naked `var(--x)` references
 *  so an undefined custom property on the target WP site never kills the CSS declaration. */
export function resolveCustomPropFallbacks(
  value: string,
  customProps?: Record<string, string>,
  depth = 0,
): string {
  if (!customProps || depth > 5 || !value.includes('var(')) return value;
  return value.replace(/var\(\s*(--[\w-]+)\s*\)/g, (full, name: string) => {
    const raw = customProps[name];
    if (!raw) return full;
    const resolved = resolveCustomPropFallbacks(raw.trim(), customProps, depth + 1);
    return `var(${name}, ${resolved})`;
  });
}

export function expandBox(v: string): { top: string; right: string; bottom: string; left: string } {
  const parts = splitCSSValues(v).map(stripUnit);
  let top = '0', right = '0', bottom = '0', left = '0';
  if (parts.length === 1) [top, right, bottom, left] = [parts[0]!, parts[0]!, parts[0]!, parts[0]!];
  else if (parts.length === 2) [top, right, bottom, left] = [parts[0]!, parts[1]!, parts[0]!, parts[1]!];
  else if (parts.length === 3) [top, right, bottom, left] = [parts[0]!, parts[1]!, parts[2]!, parts[1]!];
  else if (parts.length >= 4) [top, right, bottom, left] = [parts[0]!, parts[1]!, parts[2]!, parts[3]!];
  return { top, right, bottom, left };
}

function isLengthToken(tok: string): boolean {
  const t = tok.trim().toLowerCase();
  return t === '0' || /^-?\d*\.?\d+(?:px|rem|em|%|vw|vh|ch|vmin|vmax)$/.test(t) || /^(?:calc|clamp|min|max)\(/.test(t);
}

function parseBorderShorthand(v: string): { width?: string; style?: string; color?: string } | null {
  const t = v.trim();
  if (!t) return null;
  if (t.toLowerCase() === 'none' || t === '0') {
    return { width: '0', style: 'none' };
  }
  const tokens = splitCSSValues(t);
  let width: string | undefined;
  let style: string | undefined;
  const colorTokens: string[] = [];

  for (const tok of tokens) {
    const low = tok.toLowerCase();
    if (!style && BORDER_STYLES.has(low)) {
      style = low;
      continue;
    }
    if (!width) {
      const w = normalizeBorderWidth(tok);
      if (w !== null) {
        width = w;
        continue;
      }
    }
    colorTokens.push(tok);
  }
  if (!width && !style && colorTokens.length === 0) return null;
  const color = colorTokens.length > 0 ? colorTokens.join(' ') : undefined;
  return { width, style, color };
}

function parseBoxShadow(v: string): {
  values: { offsetX: string; offsetY: string; blur?: string; spread?: string };
  color?: { raw: string };
} | null {
  const t = v.trim();
  if (!t || t.toLowerCase() === 'none') return null;
  if (splitTopLevelCommas(t).length > 1) return null; // multi-layer shadow → _cssCustom
  if (/\binset\b/i.test(t) || t.includes('var(')) return null;

  const tokens = splitCSSValues(t);
  const lengths: string[] = [];
  const colorParts: string[] = [];
  for (const tok of tokens) {
    if (isLengthToken(tok) && lengths.length < 4 && colorParts.length === 0) {
      lengths.push(stripUnit(tok));
    } else if (lengths.length >= 2 || !isLengthToken(tok)) {
      colorParts.push(tok);
    } else {
      return null;
    }
  }
  if (lengths.length < 2) return null;
  const values: { offsetX: string; offsetY: string; blur?: string; spread?: string } = {
    offsetX: lengths[0]!,
    offsetY: lengths[1]!,
  };
  if (lengths[2] !== undefined) values.blur = lengths[2];
  if (lengths[3] !== undefined) values.spread = lengths[3];
  const color = colorParts.length > 0 ? { raw: colorParts.join(' ') } : undefined;
  return color ? { values, color } : { values };
}

function parseFontShorthand(v: string): Record<string, unknown> | null {
  const tokens = splitCSSValues(v.trim());
  if (tokens.length < 2) return null;
  const typo: Record<string, unknown> = {};
  let idx = 0;
  while (idx < tokens.length) {
    const low = tokens[idx]!.toLowerCase();
    if (low === 'italic' || low === 'oblique') {
      typo['font-style'] = low;
      idx++;
    } else if (low === 'bold' || low === 'bolder' || low === 'lighter' || /^[1-9]00$/.test(low)) {
      typo['font-weight'] = WEIGHT_MAP[low] ?? low;
      idx++;
    } else if (low === 'normal' || low === 'small-caps') {
      idx++;
    } else {
      break;
    }
  }
  if (idx >= tokens.length) return null;
  const sizeToken = tokens[idx]!;
  const slashIdx = sizeToken.indexOf('/');
  const sizePart = slashIdx >= 0 ? sizeToken.slice(0, slashIdx) : sizeToken;
  const lhPart = slashIdx >= 0 ? sizeToken.slice(slashIdx + 1) : undefined;
  if (!isLengthToken(sizePart)) return null;
  typo['font-size'] = stripUnit(sizePart);
  if (lhPart) typo['line-height'] = lhPart;
  idx++;
  if (idx < tokens.length) {
    typo['font-family'] = tokens.slice(idx).join(' ');
  }
  return typo;
}

function extractUrl(v: string): string | null {
  const m = /^url\(\s*(['"]?)(.*?)\1\s*\)$/i.exec(v.trim());
  return m ? m[2]! : null;
}

function isGradientValue(v: string): boolean {
  return /(?:repeating-)?(?:linear|radial|conic)-gradient\s*\(/i.test(v);
}

function isSimpleColor(v: string): boolean {
  const t = v.trim();
  if (!t) return false;
  if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(t)) return true;
  if (/^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color)\s*\(/i.test(t)) return true;
  if (/^var\s*\(/i.test(t) && splitCSSValues(t).length === 1) return true;
  // Single alphabetic CSS named color (e.g. red, transparent, currentColor, rebeccapurple)
  if (/^[a-z]+$/i.test(t) && t.toLowerCase() !== 'none') return true;
  return false;
}

function ensureObj(out: BricksElementSettings, key: string): Record<string, any> {
  if (!out[key] || typeof out[key] !== 'object' || Array.isArray(out[key])) {
    out[key] = {};
  }
  return out[key] as Record<string, any>;
}

/** Rich declaration mapper that separates Bricks-native settings from
 *  declarations requiring `%root%` `_cssCustom`. */
export function mapStyleDecls(
  declList: ReadonlyArray<CSSDecl>,
  opts: MapStylesOptions = {},
): MapStylesResult {
  const out: BricksElementSettings = {};
  const unmapped: CSSDecl[] = [];
  const typo: Record<string, unknown> = {};

  let sawDisplay: string | undefined;
  let sawFlexDirection = false;
  let borderStyleLock: string | undefined;
  let borderColorLock: string | undefined;
  const directionalBorders: CSSDecl[] = [];
  let directionalBorderConflict = false;

  for (const rawDecl of declList) {
    const k = rawDecl.prop.trim().toLowerCase();
    const v = resolveCustomPropFallbacks(rawDecl.value.trim(), opts.customProps);
    const decl: CSSDecl = { prop: k, value: v, important: rawDecl.important };

    if (!v) continue;

    // Custom property declarations (`--foo: bar`) always pass through to `_cssCustom`
    if (k.startsWith('--')) {
      unmapped.push(decl);
      continue;
    }

    switch (k) {
      // ── Spacing (shorthand + directional + logical) ──
      case 'padding':
        out._padding = expandBox(v);
        break;
      case 'padding-top':
        ensureObj(out, '_padding').top = stripUnit(v);
        break;
      case 'padding-right':
        ensureObj(out, '_padding').right = stripUnit(v);
        break;
      case 'padding-bottom':
        ensureObj(out, '_padding').bottom = stripUnit(v);
        break;
      case 'padding-left':
        ensureObj(out, '_padding').left = stripUnit(v);
        break;
      case 'padding-inline': {
        const parts = splitCSSValues(v).map(stripUnit);
        const p = ensureObj(out, '_padding');
        p.left = parts[0]!;
        p.right = parts[1] ?? parts[0]!;
        break;
      }
      case 'padding-block': {
        const parts = splitCSSValues(v).map(stripUnit);
        const p = ensureObj(out, '_padding');
        p.top = parts[0]!;
        p.bottom = parts[1] ?? parts[0]!;
        break;
      }
      case 'padding-inline-start':
        ensureObj(out, '_padding').left = stripUnit(v);
        break;
      case 'padding-inline-end':
        ensureObj(out, '_padding').right = stripUnit(v);
        break;
      case 'padding-block-start':
        ensureObj(out, '_padding').top = stripUnit(v);
        break;
      case 'padding-block-end':
        ensureObj(out, '_padding').bottom = stripUnit(v);
        break;

      case 'margin':
        out._margin = expandBox(v);
        break;
      case 'margin-top':
        ensureObj(out, '_margin').top = stripUnit(v);
        break;
      case 'margin-right':
        ensureObj(out, '_margin').right = stripUnit(v);
        break;
      case 'margin-bottom':
        ensureObj(out, '_margin').bottom = stripUnit(v);
        break;
      case 'margin-left':
        ensureObj(out, '_margin').left = stripUnit(v);
        break;
      case 'margin-inline': {
        const parts = splitCSSValues(v).map(stripUnit);
        const m = ensureObj(out, '_margin');
        m.left = parts[0]!;
        m.right = parts[1] ?? parts[0]!;
        break;
      }
      case 'margin-block': {
        const parts = splitCSSValues(v).map(stripUnit);
        const m = ensureObj(out, '_margin');
        m.top = parts[0]!;
        m.bottom = parts[1] ?? parts[0]!;
        break;
      }
      case 'margin-inline-start':
        ensureObj(out, '_margin').left = stripUnit(v);
        break;
      case 'margin-inline-end':
        ensureObj(out, '_margin').right = stripUnit(v);
        break;
      case 'margin-block-start':
        ensureObj(out, '_margin').top = stripUnit(v);
        break;
      case 'margin-block-end':
        ensureObj(out, '_margin').bottom = stripUnit(v);
        break;

      // ── Typography ──
      case 'color':
        typo.color = { raw: v };
        break;
      case 'font-size':
        typo['font-size'] = stripUnit(v);
        break;
      case 'font-weight':
        typo['font-weight'] = WEIGHT_MAP[v.toLowerCase()] ?? (NUM_RE.test(v) ? v : v);
        break;
      case 'font-family':
        typo['font-family'] = v;
        break;
      case 'font-style':
        typo['font-style'] = v;
        break;
      case 'line-height':
        typo['line-height'] = v;
        break;
      case 'letter-spacing':
        typo['letter-spacing'] = stripUnit(v);
        break;
      case 'text-align':
        // Bricks v2 reads text-align inside `_typography`, NEVER top-level `_textAlign`.
        typo['text-align'] = v;
        break;
      case 'text-transform':
        typo['text-transform'] = v;
        break;
      case 'text-decoration':
        typo['text-decoration'] = v;
        break;
      case 'font': {
        const parsed = parseFontShorthand(v);
        if (parsed) Object.assign(typo, parsed);
        else unmapped.push(decl);
        break;
      }

      // ── Display, Flex & Grid ──
      case 'display': {
        const low = v.toLowerCase();
        if (VALID_DISPLAYS.has(low)) {
          out._display = low;
          sawDisplay = low;
        } else {
          unmapped.push(decl);
        }
        break;
      }
      case 'flex-direction':
        out._direction = v;
        sawFlexDirection = true;
        break;
      case 'flex-wrap':
        out._flexWrap = v;
        break;
      case 'align-items':
        out._alignItems = v;
        break;
      case 'align-self':
        out._alignSelf = v;
        break;
      case 'justify-content':
        out._justifyContent = v;
        break;
      case 'order':
        out._order = v;
        break;
      case 'flex-grow':
        out._flexGrow = v;
        break;
      case 'flex-shrink':
        out._flexShrink = v;
        break;
      case 'flex-basis':
        out._flexBasis = v;
        break;
      case 'flex': {
        const low = v.toLowerCase();
        if (low === 'none') {
          out._flexGrow = '0';
          out._flexShrink = '0';
          out._flexBasis = 'auto';
        } else if (low === 'auto') {
          out._flexGrow = '1';
          out._flexShrink = '1';
          out._flexBasis = 'auto';
        } else {
          const parts = splitCSSValues(v);
          if (parts.length === 1 && NUM_RE.test(parts[0]!)) {
            out._flexGrow = parts[0]!;
            out._flexShrink = '1';
            out._flexBasis = '0%';
          } else if (parts.length === 1) {
            out._flexBasis = parts[0]!;
          } else if (parts.length === 2 && NUM_RE.test(parts[0]!)) {
            out._flexGrow = parts[0]!;
            if (NUM_RE.test(parts[1]!)) out._flexShrink = parts[1]!;
            else out._flexBasis = parts[1]!;
          } else if (parts.length === 3) {
            out._flexGrow = parts[0]!;
            out._flexShrink = parts[1]!;
            out._flexBasis = parts[2]!;
          } else {
            unmapped.push(decl);
          }
        }
        break;
      }
      case 'gap': {
        const parts = splitCSSValues(v);
        if (parts.length === 1) {
          const g = stripUnit(parts[0]!);
          out._rowGap = g;
          out._columnGap = g;
          out._gridGap = g;
        } else if (parts.length >= 2) {
          const row = stripUnit(parts[0]!);
          const col = stripUnit(parts[1]!);
          out._rowGap = row;
          out._columnGap = col;
          out._gridGap = `${parts[0]!} ${parts[1]!}`;
        }
        break;
      }
      case 'row-gap':
      case 'grid-row-gap':
        out._rowGap = stripUnit(v);
        break;
      case 'column-gap':
      case 'grid-column-gap':
        out._columnGap = stripUnit(v);
        break;
      case 'grid-gap':
        out._gridGap = splitCSSValues(v).length === 1 ? stripUnit(v) : v;
        break;
      case 'grid-template-columns':
        out._gridTemplateColumns = v;
        break;
      case 'grid-template-rows':
        out._gridTemplateRows = v;
        break;
      case 'grid-column':
        out._gridItemColumnSpan = v;
        break;
      case 'grid-row':
        out._gridItemRowSpan = v;
        break;

      // ── Background ──
      case 'background-color':
        if (isGradientValue(v)) {
          unmapped.push({ ...decl, prop: 'background-image' });
        } else {
          ensureObj(out, '_background').color = { raw: v };
        }
        break;
      case 'background-image': {
        const layers = splitTopLevelCommas(v);
        const url = layers.length === 1 ? extractUrl(layers[0]!) : null;
        if (url) {
          ensureObj(out, '_background').image = { url, external: true };
        } else {
          // Gradients & multi-layer images go to `_cssCustom` (Bricks has no `_background.gradient`).
          unmapped.push(decl);
        }
        break;
      }
      case 'background-size':
        ensureObj(out, '_background').size = v;
        break;
      case 'background-position':
        ensureObj(out, '_background').position = v;
        break;
      case 'background-repeat':
        ensureObj(out, '_background').repeat = v;
        break;
      case 'background-attachment':
        ensureObj(out, '_background').attachment = v;
        break;
      case 'background': {
        const low = v.toLowerCase();
        if (low === 'none' || low === 'transparent') {
          ensureObj(out, '_background').color = { raw: 'transparent' };
        } else if (isGradientValue(v) || splitTopLevelCommas(v).length > 1) {
          // Gradients & multi-layer backgrounds route cleanly to `%root%` `_cssCustom`.
          unmapped.push(decl);
        } else if (isSimpleColor(v)) {
          ensureObj(out, '_background').color = { raw: v };
        } else {
          // Attempt single-layer shorthand parse (`#0f172a url(hero.jpg) no-repeat center / cover`)
          const tokens = splitCSSValues(v);
          let parsedColor: string | undefined;
          let parsedUrl: string | undefined;
          let parsedRepeat: string | undefined;
          let parsedAttachment: string | undefined;
          const posTokens: string[] = [];
          let parsedSize: string | undefined;
          let afterSlash = false;
          let unknown = false;

          for (const tok of tokens) {
            if (tok === '/') {
              afterSlash = true;
              continue;
            }
            if (afterSlash) {
              parsedSize = parsedSize ? `${parsedSize} ${tok}` : tok;
              continue;
            }
            const slash = tok.indexOf('/');
            if (slash > 0 && !tok.startsWith('url(')) {
              posTokens.push(tok.slice(0, slash));
              parsedSize = tok.slice(slash + 1);
              afterSlash = true;
              continue;
            }
            const u = extractUrl(tok);
            if (u) {
              parsedUrl = u;
              continue;
            }
            const tl = tok.toLowerCase();
            if (BG_REPEAT_KEYWORDS.has(tl)) {
              parsedRepeat = tl;
              continue;
            }
            if (BG_ATTACHMENT_KEYWORDS.has(tl)) {
              parsedAttachment = tl;
              continue;
            }
            if (BG_POS_KEYWORDS.has(tl) || isLengthToken(tok)) {
              posTokens.push(tok);
              continue;
            }
            if (!parsedColor && isSimpleColor(tok)) {
              parsedColor = tok;
              continue;
            }
            unknown = true;
          }

          if (unknown || (!parsedColor && !parsedUrl)) {
            unmapped.push(decl);
          } else {
            const bg = ensureObj(out, '_background');
            if (parsedColor) bg.color = { raw: parsedColor };
            if (parsedUrl) bg.image = { url: parsedUrl, external: true };
            if (parsedRepeat) bg.repeat = parsedRepeat;
            if (parsedAttachment) bg.attachment = parsedAttachment;
            if (posTokens.length > 0) bg.position = posTokens.join(' ');
            if (parsedSize) bg.size = parsedSize;
          }
        }
        break;
      }

      // ── Border ──
      case 'border': {
        const parsed = parseBorderShorthand(v);
        if (parsed) {
          const b = ensureObj(out, '_border');
          if (parsed.width !== undefined) {
            b.width = { top: parsed.width, right: parsed.width, bottom: parsed.width, left: parsed.width };
          }
          if (parsed.style !== undefined) {
            b.style = parsed.style;
            borderStyleLock = parsed.style;
          }
          if (parsed.color !== undefined) {
            b.color = { raw: parsed.color };
            borderColorLock = parsed.color;
          }
        } else {
          unmapped.push(decl);
        }
        break;
      }
      case 'border-top':
      case 'border-right':
      case 'border-bottom':
      case 'border-left': {
        const side = k.slice('border-'.length) as 'top' | 'right' | 'bottom' | 'left';
        const parsed = parseBorderShorthand(v);
        directionalBorders.push(decl);
        if (!parsed) {
          directionalBorderConflict = true;
          break;
        }
        if (
          (parsed.style && borderStyleLock && parsed.style !== borderStyleLock) ||
          (parsed.color && borderColorLock && parsed.color !== borderColorLock)
        ) {
          directionalBorderConflict = true;
          break;
        }
        const b = ensureObj(out, '_border');
        if (!b.width || typeof b.width !== 'object') {
          b.width = { top: '0', right: '0', bottom: '0', left: '0' };
        }
        if (parsed.width !== undefined) b.width[side] = parsed.width;
        if (parsed.style !== undefined) {
          b.style = parsed.style;
          borderStyleLock = parsed.style;
        }
        if (parsed.color !== undefined) {
          b.color = { raw: parsed.color };
          borderColorLock = parsed.color;
        }
        break;
      }
      case 'border-width': {
        const parts = splitCSSValues(v).map((p) => normalizeBorderWidth(p) ?? stripUnit(p));
        let top = '0', right = '0', bottom = '0', left = '0';
        if (parts.length === 1) [top, right, bottom, left] = [parts[0]!, parts[0]!, parts[0]!, parts[0]!];
        else if (parts.length === 2) [top, right, bottom, left] = [parts[0]!, parts[1]!, parts[0]!, parts[1]!];
        else if (parts.length === 3) [top, right, bottom, left] = [parts[0]!, parts[1]!, parts[2]!, parts[1]!];
        else if (parts.length >= 4) [top, right, bottom, left] = [parts[0]!, parts[1]!, parts[2]!, parts[3]!];
        ensureObj(out, '_border').width = { top, right, bottom, left };
        break;
      }
      case 'border-style':
        ensureObj(out, '_border').style = v;
        borderStyleLock = v;
        break;
      case 'border-color':
        ensureObj(out, '_border').color = { raw: v };
        borderColorLock = v;
        break;
      case 'border-radius':
        if (v.includes('/')) {
          unmapped.push(decl);
        } else {
          ensureObj(out, '_border').radius = expandBox(v);
        }
        break;
      case 'border-top-left-radius': {
        const b = ensureObj(out, '_border');
        b.radius = { ...(b.radius ?? {}), top: stripUnit(v) };
        break;
      }
      case 'border-top-right-radius': {
        const b = ensureObj(out, '_border');
        b.radius = { ...(b.radius ?? {}), right: stripUnit(v) };
        break;
      }
      case 'border-bottom-right-radius': {
        const b = ensureObj(out, '_border');
        b.radius = { ...(b.radius ?? {}), bottom: stripUnit(v) };
        break;
      }
      case 'border-bottom-left-radius': {
        const b = ensureObj(out, '_border');
        b.radius = { ...(b.radius ?? {}), left: stripUnit(v) };
        break;
      }

      // ── Sizing ──
      case 'width':
        out._width = v;
        break;
      case 'min-width':
        out._widthMin = stripUnit(v);
        break;
      case 'max-width':
        out._widthMax = stripUnit(v);
        break;
      case 'height':
        out._height = v;
        break;
      case 'min-height':
        out._heightMin = stripUnit(v);
        break;
      case 'max-height':
        out._heightMax = stripUnit(v);
        break;

      // ── Positioning & Layering ──
      case 'position':
        out._position = v;
        break;
      case 'top':
        out._top = stripUnit(v);
        break;
      case 'right':
        out._right = stripUnit(v);
        break;
      case 'bottom':
        out._bottom = stripUnit(v);
        break;
      case 'left':
        out._left = stripUnit(v);
        break;
      case 'inset': {
        const box = expandBox(v);
        out._top = box.top;
        out._right = box.right;
        out._bottom = box.bottom;
        out._left = box.left;
        break;
      }
      case 'z-index':
        out._zIndex = v;
        break;

      // ── Visuals ──
      case 'overflow':
        out._overflow = v;
        break;
      case 'opacity':
        out._opacity = v;
        break;
      case 'object-fit':
        out._objectFit = v;
        break;
      case 'object-position':
        out._objectPosition = v;
        break;
      case 'aspect-ratio':
        out._aspectRatio = v;
        break;
      case 'box-shadow': {
        const shadow = parseBoxShadow(v);
        if (shadow) out._boxShadow = shadow;
        else unmapped.push(decl);
        break;
      }

      default:
        // Lossless escape hatch: every unmapped CSS property goes to `%root%` `_cssCustom`.
        unmapped.push(decl);
        break;
    }
  }

  // If directional borders conflicted (different styles/colors per side), revert partial
  // _border width/style/color and preserve all directional border declarations in `_cssCustom`.
  if (directionalBorderConflict && directionalBorders.length > 0) {
    if (out._border && typeof out._border === 'object') {
      const radius = (out._border as any).radius;
      if (radius) out._border = { radius };
      else delete out._border;
    }
    unmapped.push(...directionalBorders);
  }

  // CSS `display: flex` defaults to `flex-direction: row`, whereas Bricks containers/blocks
  // default to `column`. Emit explicit `_direction: 'row'` when `flex-direction` was omitted.
  if (
    !opts.skipImplicitFlexRow &&
    (sawDisplay === 'flex' || sawDisplay === 'inline-flex') &&
    !sawFlexDirection
  ) {
    out._direction = 'row';
  }

  if (Object.keys(typo).length > 0) out._typography = typo;
  return { settings: out, unmapped };
}

/** Backward-compatible record-based API (`mapStyles({ padding: '20px' })`). */
export function mapStyles(decls: Record<string, string>, opts: MapStylesOptions = {}): BricksElementSettings {
  const list: CSSDecl[] = Object.entries(decls).map(([prop, value]) => ({
    prop,
    value,
    important: false,
  }));
  return mapStyleDecls(list, opts).settings;
}

/** Recursive multi-level merge for nested Bricks style groups (`_padding`, `_border`, `_typography`, etc.). */
export function deepMergeSettings(target: BricksElementSettings, src: BricksElementSettings): void {
  for (const [k, v] of Object.entries(src)) {
    if (k === '_cssCustom' && typeof v === 'string' && typeof target._cssCustom === 'string') {
      if (!target._cssCustom.includes(v.trim())) {
        target._cssCustom = `${target._cssCustom.trim()}\n${v.trim()}`;
      }
      continue;
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const existing = target[k];
      if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
        const clone: Record<string, unknown> = { ...(existing as Record<string, unknown>) };
        deepMergeSettings(clone, v as BricksElementSettings);
        target[k] = clone;
      } else {
        target[k] = structuredCloneSafe(v);
      }
    } else {
      target[k] = v;
    }
  }
}

function structuredCloneSafe<T>(v: T): T {
  if (v && typeof v === 'object') {
    if (Array.isArray(v)) return v.map(structuredCloneSafe) as unknown as T;
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) out[k] = structuredCloneSafe(val);
    return out as T;
  }
  return v;
}

export function mergeSettings(a: BricksElementSettings, b: BricksElementSettings): BricksElementSettings {
  const out: BricksElementSettings = structuredCloneSafe(a);
  deepMergeSettings(out, b);
  return out;
}
