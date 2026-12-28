// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import postcss from 'postcss';
import { splitSelectorList } from './selectors.js';

export interface CSSDecl {
  prop: string;
  value: string;
  important: boolean;
}

export interface CSSRule {
  selector: string;
  /** Latest declaration value per lowercased property (backward-compatible). */
  decls: Record<string, string>;
  /** Full ordered declaration list with `!important` flags preserved. */
  declList: CSSDecl[];
  media?: string;
  /** Monotonic source-order index across the stylesheet (including `@media`). */
  order: number;
  /** Optional `@layer` name when inside a CSS cascade layer. */
  layer?: string;
}

export interface Stylesheet {
  rules: CSSRule[];
  /** Custom properties harvested from `:root` / `html` rules (e.g. `--primary: #2563eb`). */
  customProps: Record<string, string>;
  /** Global at-rules (`@keyframes`, `@font-face`) preserved verbatim for `_cssCustom`. */
  globalAtRules: string[];
  /** Non-fatal syntax recovery warnings when input CSS had minor syntax errors. */
  parseWarnings: string[];
}

/** String-aware CSS recovery: strips SCSS `//` comments outside quotes/urls
 *  and balances unclosed braces so minor syntax typos don't abort conversion. */
function sanitizeCSS(raw: string): string {
  let out = '';
  let inSingle = false;
  let inDouble = false;
  let inBlockComment = false;
  let parenDepth = 0;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    const next = raw[i + 1];

    if (inBlockComment) {
      out += ch;
      if (ch === '*' && next === '/') {
        out += '/';
        i++;
        inBlockComment = false;
      }
      continue;
    }
    if (inSingle) {
      out += ch;
      if (ch === '\\' && next !== undefined) {
        out += next;
        i++;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      out += ch;
      if (ch === '\\' && next !== undefined) {
        out += next;
        i++;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      out += '/*';
      i++;
      continue;
    }
    // Single-line `//` comment outside quotes and outside `url(...)`
    if (ch === '/' && next === '/' && parenDepth === 0) {
      while (i < raw.length && raw[i] !== '\n') i++;
      if (i < raw.length) out += '\n';
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    out += ch;
  }

  if (inBlockComment) out += '*/';
  if (inSingle) out += "'";
  if (inDouble) out += '"';

  // Balance unclosed curly braces outside quotes/comments
  let depth = 0;
  let s1 = false;
  let s2 = false;
  let bc = false;
  let balanced = '';
  for (let i = 0; i < out.length; i++) {
    const ch = out[i]!;
    const next = out[i + 1];
    if (bc) {
      balanced += ch;
      if (ch === '*' && next === '/') { balanced += '/'; i++; bc = false; }
      continue;
    }
    if (s1) {
      balanced += ch;
      if (ch === '\\' && next !== undefined) { balanced += next; i++; }
      else if (ch === "'") s1 = false;
      continue;
    }
    if (s2) {
      balanced += ch;
      if (ch === '\\' && next !== undefined) { balanced += next; i++; }
      else if (ch === '"') s2 = false;
      continue;
    }
    if (ch === '/' && next === '*') { bc = true; balanced += '/*'; i++; continue; }
    if (ch === "'") s1 = true;
    else if (ch === '"') s2 = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      if (depth === 0) continue; // drop stray extra closing brace
      depth--;
    }
    balanced += ch;
  }
  while (depth > 0) {
    balanced += '\n}';
    depth--;
  }
  return balanced;
}

/** Combine parent and child selectors for CSS Nesting (`&` or implicit descendant). */
function resolveNestedSelectors(parentSelectors: string[], childSelectorRaw: string): string[] {
  const childList = splitSelectorList(childSelectorRaw);
  if (parentSelectors.length === 0) return childList;
  const out: string[] = [];
  for (const parent of parentSelectors) {
    for (const child of childList) {
      if (child.includes('&')) {
        out.push(child.replace(/&/g, parent));
      } else if (/^[>+~]/.test(child)) {
        out.push(`${parent} ${child}`);
      } else {
        out.push(`${parent} ${child}`);
      }
    }
  }
  return out;
}

export function parseCSS(css: string): Stylesheet {
  const rules: CSSRule[] = [];
  const customProps: Record<string, string> = {};
  const globalAtRules: string[] = [];
  const parseWarnings: string[] = [];

  if (!css.trim()) {
    return { rules, customProps, globalAtRules, parseWarnings };
  }

  let root: postcss.Root | null = null;
  try {
    root = postcss.parse(css);
  } catch (err) {
    try {
      const recovered = sanitizeCSS(css);
      root = postcss.parse(recovered);
      parseWarnings.push(
        `Recovered from CSS syntax error (${err instanceof Error ? err.message.split('\n')[0] : 'invalid syntax'})`,
      );
    } catch (err2) {
      parseWarnings.push(
        `CSS syntax error — partial/skipped stylesheet (${err2 instanceof Error ? err2.message.split('\n')[0] : 'invalid syntax'})`,
      );
      return { rules, customProps, globalAtRules, parseWarnings };
    }
  }

  let order = 0;

  function emitRule(
    selector: string,
    directDecls: CSSDecl[],
    media: string | undefined,
    layer: string | undefined,
  ): void {
    if (directDecls.length === 0) return;

    // Collect `:root` / `html` custom properties for fallback resolution
    const selectors = splitSelectorList(selector);
    const isRootScope = !media && selectors.some((s) => s === ':root' || s === 'html');
    const regularDecls: CSSDecl[] = [];
    for (const d of directDecls) {
      if (d.prop.startsWith('--')) {
        if (isRootScope) customProps[d.prop] = d.value;
        // Keep custom property declarations in declList/decls too so non-:root overrides survive
      }
      regularDecls.push(d);
    }

    const decls: Record<string, string> = {};
    for (const d of regularDecls) {
      decls[d.prop] = d.value;
    }

    rules.push({
      selector,
      decls,
      declList: regularDecls,
      ...(media ? { media } : {}),
      ...(layer ? { layer } : {}),
      order: order++,
    });
  }

  function walkContainer(
    container: postcss.Container,
    parentSelectors: string[],
    mediaStack: string[],
    layer?: string,
  ): void {
    const directDecls: CSSDecl[] = [];
    const media = mediaStack.length > 0 ? mediaStack.join(' and ') : undefined;

    for (const node of container.nodes ?? []) {
      if (node.type === 'decl') {
        directDecls.push({
          prop: node.prop.trim().toLowerCase(),
          value: node.value.trim(),
          important: Boolean(node.important),
        });
      } else if (node.type === 'rule') {
        // Flush any direct declarations collected before a nested rule (preserves order)
        if (directDecls.length > 0 && parentSelectors.length > 0) {
          emitRule(parentSelectors.join(', '), directDecls.splice(0), media, layer);
        }
        const resolved = resolveNestedSelectors(parentSelectors, node.selector);
        walkContainer(node, resolved, mediaStack, layer);
      } else if (node.type === 'atrule') {
        const name = node.name.toLowerCase();
        if (name === 'media') {
          if (directDecls.length > 0 && parentSelectors.length > 0) {
            emitRule(parentSelectors.join(', '), directDecls.splice(0), media, layer);
          }
          walkContainer(node, parentSelectors, [...mediaStack, node.params.trim()], layer);
        } else if (name === 'supports' || name === 'container') {
          if (directDecls.length > 0 && parentSelectors.length > 0) {
            emitRule(parentSelectors.join(', '), directDecls.splice(0), media, layer);
          }
          walkContainer(node, parentSelectors, mediaStack, layer);
        } else if (name === 'layer') {
          if (node.nodes && node.nodes.length > 0) {
            if (directDecls.length > 0 && parentSelectors.length > 0) {
              emitRule(parentSelectors.join(', '), directDecls.splice(0), media, layer);
            }
            walkContainer(node, parentSelectors, mediaStack, node.params.trim() || 'anonymous');
          }
        } else if (name === 'keyframes' || name === '-webkit-keyframes' || name === 'font-face') {
          globalAtRules.push(node.toString().trim());
        }
      }
    }

    if (directDecls.length > 0 && parentSelectors.length > 0) {
      emitRule(parentSelectors.join(', '), directDecls, media, layer);
    }
  }

  walkContainer(root, [], []);
  return { rules, customProps, globalAtRules, parseWarnings };
}

/** Parse an HTML element's inline `style="..."` attribute into ordered declarations. */
export function parseInlineStyle(styleAttr: string): CSSDecl[] {
  const trimmed = styleAttr.trim();
  if (!trimmed) return [];
  const wrapped = `__inline__ { ${trimmed} }`;
  const sheet = parseCSS(wrapped);
  return sheet.rules[0]?.declList ?? [];
}
