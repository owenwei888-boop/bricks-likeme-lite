// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import type { DOMNode } from './parse-html.js';

export type Combinator = ' ' | '>' | '+' | '~';
export type NativeState = 'hover' | 'focus' | 'active';

export interface AttrSelector {
  name: string;
  op?: '=' | '~=' | '|=' | '^=' | '$=' | '*=';
  value?: string;
  caseInsensitive?: boolean;
}

export interface PseudoSelector {
  name: string;
  isElement: boolean;
  arg?: string;
}

export interface CompoundSelector {
  tag?: string;
  universal?: boolean;
  id?: string;
  classes: string[];
  attrs: AttrSelector[];
  pseudos: PseudoSelector[];
}

export interface ComplexSelector {
  compounds: CompoundSelector[];
  combinators: Combinator[];
  raw: string;
}

export type Specificity = [number, number, number];

export interface AnalyzedSelector {
  raw: string;
  complex: ComplexSelector;
  specificity: Specificity;
  /** Bricks native interactive state when the subject has solely :hover/:focus/:active. */
  nativeState?: NativeState;
  /** Pseudo-class / pseudo-element suffix on the subject to attach to `%root%` in `_cssCustom`. */
  pseudoTail?: string;
  /** True if an ancestor/sibling compound has a dynamic state (e.g. `.card:hover .title`). */
  hasAncestorDynamicPseudo: boolean;
  /** True if the selector uses structural pseudos like :nth-child / :first-child / sibling combinators. */
  usesStructuralPseudo: boolean;
  /** Set when selector targets strictly a single class (e.g. `.btn`, `.btn:hover`, `.btn::before`). */
  singleClassName?: string;
}

/** Legacy shape retained for backward compatibility with `parseSelector()`. */
export interface SelectorPart {
  type: 'tag' | 'class' | 'id' | 'universal';
  value: string;
}

export interface SelectorSequence {
  parts: SelectorPart[];
  combinators: Combinator[];
}

const STRUCTURAL_PSEUDOS = new Set([
  'first-child', 'last-child', 'only-child', 'empty', 'root',
  'first-of-type', 'last-of-type', 'only-of-type',
  'nth-child', 'nth-last-child', 'nth-of-type', 'nth-last-of-type',
  'not', 'is', 'where',
]);

const LEGACY_PSEUDO_ELEMENTS = new Set([
  'before', 'after', 'first-line', 'first-letter',
]);

const NATIVE_STATES = new Set<string>(['hover', 'focus', 'active']);

/** Split a comma-separated CSS selector list while respecting (), [], quotes, and escapes. */
export function splitSelectorList(raw: string): string[] {
  const out: string[] = [];
  let cur = '';
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote: string | null = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (ch === '\\' && i + 1 < raw.length) {
      cur += ch + raw[i + 1]!;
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
    if (ch === '(') parenDepth++;
    else if (ch === ')' && parenDepth > 0) parenDepth--;
    else if (ch === '[') bracketDepth++;
    else if (ch === ']' && bracketDepth > 0) bracketDepth--;
    else if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      const trimmed = cur.trim();
      if (trimmed) out.push(trimmed);
      cur = '';
      continue;
    }
    cur += ch;
  }
  const trimmed = cur.trim();
  if (trimmed) out.push(trimmed);
  return out;
}

function isWhitespace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

function isIdentChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 65 && code <= 90) || // A-Z
    (code >= 97 && code <= 122) || // a-z
    ch === '-' || ch === '_' || code >= 128
  );
}

/** Read a CSS identifier including backslash escapes (e.g. Tailwind `.md\:grid-cols-2`, `.w-1\/2`). */
function readIdent(s: string, start: number): { value: string; next: number } {
  let i = start;
  let out = '';
  while (i < s.length) {
    const ch = s[i]!;
    if (ch === '\\' && i + 1 < s.length) {
      // Hex escape: \2f or \00002f (optional trailing single whitespace)
      const hexMatch = /^([0-9a-fA-F]{1,6})[ \t\r\n\f]?/.exec(s.slice(i + 1));
      if (hexMatch) {
        const cp = parseInt(hexMatch[1]!, 16);
        out += cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '\uFFFD';
        i += 1 + hexMatch[0].length;
      } else {
        out += s[i + 1]!;
        i += 2;
      }
      continue;
    }
    if (isIdentChar(ch)) {
      out += ch;
      i++;
      continue;
    }
    break;
  }
  return { value: out, next: i };
}

function readBalanced(s: string, start: number, open: string, close: string): { content: string; next: number } {
  let depth = 0;
  let quote: string | null = null;
  let i = start;
  for (; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === '\\' && i + 1 < s.length) {
      i++;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) {
        return { content: s.slice(start + 1, i), next: i + 1 };
      }
    }
  }
  return { content: s.slice(start + 1), next: s.length };
}

function parseAttrSelector(inner: string): AttrSelector | null {
  const s = inner.trim();
  if (!s) return null;
  const nameRes = readIdent(s, 0);
  const name = nameRes.value.toLowerCase();
  if (!name) return null;
  let i = nameRes.next;
  while (i < s.length && isWhitespace(s[i])) i++;
  if (i >= s.length) return { name };

  let op: AttrSelector['op'];
  const two = s.slice(i, i + 2);
  if (two === '~=' || two === '|=' || two === '^=' || two === '$=' || two === '*=') {
    op = two;
    i += 2;
  } else if (s[i] === '=') {
    op = '=';
    i += 1;
  } else {
    return { name };
  }

  while (i < s.length && isWhitespace(s[i])) i++;
  let value = '';
  if (s[i] === '"' || s[i] === "'") {
    const q = s[i]!;
    i++;
    while (i < s.length && s[i] !== q) {
      if (s[i] === '\\' && i + 1 < s.length) {
        value += s[i + 1]!;
        i += 2;
      } else {
        value += s[i]!;
        i++;
      }
    }
    if (s[i] === q) i++;
  } else {
    while (i < s.length && !isWhitespace(s[i])) {
      if (s[i] === '\\' && i + 1 < s.length) {
        value += s[i + 1]!;
        i += 2;
      } else {
        value += s[i]!;
        i++;
      }
    }
  }
  while (i < s.length && isWhitespace(s[i])) i++;
  const flag = s[i]?.toLowerCase();
  return { name, op, value, caseInsensitive: flag === 'i' };
}

function emptyCompound(): CompoundSelector {
  return { classes: [], attrs: [], pseudos: [] };
}

function isCompoundEmpty(c: CompoundSelector): boolean {
  return !c.tag && !c.universal && !c.id && c.classes.length === 0 && c.attrs.length === 0 && c.pseudos.length === 0;
}

export function parseComplexSelector(raw: string): ComplexSelector | null {
  const s = raw.trim();
  if (!s) return null;

  const compounds: CompoundSelector[] = [];
  const combinators: Combinator[] = [];
  let cur = emptyCompound();
  let pendingSpace = false;

  const flushIfNeeded = (comb: Combinator) => {
    if (!isCompoundEmpty(cur)) {
      compounds.push(cur);
      cur = emptyCompound();
    }
    if (compounds.length > 0) {
      if (combinators.length >= compounds.length) {
        // Explicit combinator replaces pending whitespace combinator.
        combinators[combinators.length - 1] = comb;
      } else {
        combinators.push(comb);
      }
    }
    pendingSpace = false;
  };

  let i = 0;
  while (i < s.length) {
    const ch = s[i]!;
    if (isWhitespace(ch)) {
      while (i < s.length && isWhitespace(s[i])) i++;
      if (!isCompoundEmpty(cur)) {
        compounds.push(cur);
        cur = emptyCompound();
      }
      if (compounds.length > 0) pendingSpace = true;
      continue;
    }

    if (ch === '>' || ch === '+' || ch === '~') {
      flushIfNeeded(ch);
      i++;
      while (i < s.length && isWhitespace(s[i])) i++;
      continue;
    }

    if (pendingSpace) {
      if (compounds.length > 0 && combinators.length < compounds.length) {
        combinators.push(' ');
      }
      pendingSpace = false;
    }

    if (ch === '.') {
      const id = readIdent(s, i + 1);
      if (id.value) {
        cur.classes.push(id.value);
        i = id.next;
        continue;
      }
      i++;
      continue;
    }

    if (ch === '#') {
      const id = readIdent(s, i + 1);
      if (id.value) {
        cur.id = id.value;
        i = id.next;
        continue;
      }
      i++;
      continue;
    }

    if (ch === '*') {
      cur.universal = true;
      i++;
      continue;
    }

    if (ch === '[') {
      const bal = readBalanced(s, i, '[', ']');
      const attr = parseAttrSelector(bal.content);
      if (attr) cur.attrs.push(attr);
      i = bal.next;
      continue;
    }

    if (ch === ':') {
      let isElement = false;
      let start = i + 1;
      if (s[start] === ':') {
        isElement = true;
        start++;
      }
      const nameRes = readIdent(s, start);
      const name = nameRes.value.toLowerCase();
      i = nameRes.next;
      if (!name) continue;
      if (LEGACY_PSEUDO_ELEMENTS.has(name)) isElement = true;
      let arg: string | undefined;
      if (s[i] === '(') {
        const bal = readBalanced(s, i, '(', ')');
        arg = bal.content.trim();
        i = bal.next;
      }
      cur.pseudos.push({ name, isElement, arg });
      continue;
    }

    // Tag selector (must start with letter or escaped ident)
    if (/[a-zA-Z]/.test(ch)) {
      const tagRes = readIdent(s, i);
      if (tagRes.value) {
        cur.tag = tagRes.value.toLowerCase();
        i = tagRes.next;
        continue;
      }
    }

    // Unknown token — skip safely to avoid infinite loop
    i++;
  }

  if (!isCompoundEmpty(cur)) {
    compounds.push(cur);
  }
  // Drop any trailing dangling combinator
  while (combinators.length >= compounds.length && combinators.length > 0) {
    combinators.pop();
  }
  if (compounds.length === 0) return null;
  return { compounds, combinators, raw: s };
}

export function parseComplexSelectors(raw: string): ComplexSelector[] {
  const out: ComplexSelector[] = [];
  for (const part of splitSelectorList(raw)) {
    const parsed = parseComplexSelector(part);
    if (parsed) out.push(parsed);
  }
  return out;
}

/** Legacy parser kept for existing tests (`parseSelector('.hero h1')`). */
export function parseSelector(raw: string): SelectorSequence[] {
  return parseComplexSelectors(raw).map((cs) => {
    const parts: SelectorPart[] = [];
    for (const c of cs.compounds) {
      if (c.universal) parts.push({ type: 'universal', value: '*' });
      if (c.tag) parts.push({ type: 'tag', value: c.tag });
      if (c.id) parts.push({ type: 'id', value: c.id });
      for (const cls of c.classes) parts.push({ type: 'class', value: cls });
    }
    return { parts, combinators: [...cs.combinators] };
  });
}

/** Compute CSS Selectors Level 4 specificity `[id, class/attr/pseudo-class, tag/pseudo-element]`. */
export function computeSpecificity(complex: ComplexSelector): Specificity {
  let a = 0;
  let b = 0;
  let c = 0;
  for (const comp of complex.compounds) {
    if (comp.id) a += 1;
    b += comp.classes.length + comp.attrs.length;
    if (comp.tag) c += 1;
    for (const p of comp.pseudos) {
      if (p.isElement) {
        c += 1;
      } else if (p.name === 'where') {
        // :where() always has 0 specificity
      } else if ((p.name === 'is' || p.name === 'not') && p.arg) {
        const inner = parseComplexSelectors(p.arg);
        let best: Specificity = [0, 0, 0];
        for (const sub of inner) {
          const sp = computeSpecificity(sub);
          if (compareSpecificity(sp, best) > 0) best = sp;
        }
        a += best[0];
        b += best[1];
        c += best[2];
      } else {
        b += 1;
      }
    }
  }
  return [a, b, c];
}

export function compareSpecificity(s1: Specificity, s2: Specificity): number {
  if (s1[0] !== s2[0]) return s1[0] - s2[0];
  if (s1[1] !== s2[1]) return s1[1] - s2[1];
  return s1[2] - s2[2];
}

function isDynamicPseudo(p: PseudoSelector): boolean {
  return p.isElement || !STRUCTURAL_PSEUDOS.has(p.name);
}

function formatPseudo(p: PseudoSelector): string {
  const prefix = p.isElement ? '::' : ':';
  return p.arg !== undefined ? `${prefix}${p.name}(${p.arg})` : `${prefix}${p.name}`;
}

export function analyzeSelectors(raw: string): AnalyzedSelector[] {
  const out: AnalyzedSelector[] = [];
  for (const complex of parseComplexSelectors(raw)) {
    const subject = complex.compounds[complex.compounds.length - 1]!;
    const hasAncestorDynamicPseudo = complex.compounds
      .slice(0, -1)
      .some((comp) => comp.pseudos.some(isDynamicPseudo));

    const dynamicOnSubject = subject.pseudos.filter(isDynamicPseudo);
    let nativeState: NativeState | undefined;
    let pseudoTail: string | undefined;
    if (dynamicOnSubject.length === 1 && !dynamicOnSubject[0]!.isElement && NATIVE_STATES.has(dynamicOnSubject[0]!.name)) {
      nativeState = dynamicOnSubject[0]!.name as NativeState;
      pseudoTail = `:${nativeState}`;
    } else if (dynamicOnSubject.length > 0) {
      pseudoTail = dynamicOnSubject.map(formatPseudo).join('');
    }

    const usesStructuralPseudo =
      complex.combinators.some((cb) => cb === '+' || cb === '~') ||
      complex.compounds.some((comp) =>
        comp.pseudos.some((p) => !isDynamicPseudo(p) && p.name !== 'root'),
      );

    // Single-class candidate: `.foo`, `.foo:hover`, `.foo::before` (no tag/id/attr/combinator/structural-pseudo)
    let singleClassName: string | undefined;
    if (
      complex.compounds.length === 1 &&
      subject.classes.length === 1 &&
      !subject.tag &&
      !subject.id &&
      !subject.universal &&
      subject.attrs.length === 0 &&
      !subject.pseudos.some((p) => !isDynamicPseudo(p))
    ) {
      singleClassName = subject.classes[0];
    }

    out.push({
      raw: complex.raw,
      complex,
      specificity: computeSpecificity(complex),
      nativeState,
      pseudoTail,
      hasAncestorDynamicPseudo,
      usesStructuralPseudo,
      singleClassName,
    });
  }
  return out;
}

export function matchSelector(node: DOMNode, root: DOMNode, selector: string): boolean {
  const list = parseComplexSelectors(selector);
  return list.some((cs) => matchComplexSelector(node, root, cs));
}

export function matchComplexSelector(
  node: DOMNode,
  root: DOMNode,
  seq: ComplexSelector,
  opts: { allowDynamicOnSubject?: boolean } = {},
): boolean {
  if (seq.compounds.length === 0) return false;
  const lastIdx = seq.compounds.length - 1;
  const subject = seq.compounds[lastIdx]!;
  if (!matchCompound(node, root, subject, opts.allowDynamicOnSubject ?? false)) return false;
  if (lastIdx === 0) return true;
  return matchChain(node, root, seq, lastIdx - 1);
}

function matchChain(node: DOMNode, root: DOMNode, seq: ComplexSelector, idx: number): boolean {
  if (idx < 0) return true;
  const comp = seq.compounds[idx]!;
  const combinator = seq.combinators[idx]!;
  if (combinator === ' ') {
    let p: DOMNode | null = node;
    while ((p = parentOf(p, root))) {
      if (matchCompound(p, root, comp, false) && matchChain(p, root, seq, idx - 1)) return true;
    }
    return false;
  }
  if (combinator === '>') {
    const p = parentOf(node, root);
    return !!p && matchCompound(p, root, comp, false) && matchChain(p, root, seq, idx - 1);
  }
  // '+' / '~' sibling combinators
  const p = parentOf(node, root);
  if (!p) return false;
  const idxInParent = p.children.indexOf(node);
  if (idxInParent < 0) return false;
  if (combinator === '+') {
    const prev = p.children[idxInParent - 1];
    return !!prev && matchCompound(prev, root, comp, false) && matchChain(prev, root, seq, idx - 1);
  }
  for (let j = idxInParent - 1; j >= 0; j--) {
    const prev = p.children[j]!;
    if (matchCompound(prev, root, comp, false) && matchChain(prev, root, seq, idx - 1)) return true;
  }
  return false;
}

function matchCompound(
  node: DOMNode,
  root: DOMNode,
  comp: CompoundSelector,
  ignoreDynamicPseudos: boolean,
): boolean {
  if (node.tagName === 'root') return false;
  if (comp.tag && node.tagName !== comp.tag) return false;
  if (comp.id && node.attrs.id !== comp.id) return false;
  if (comp.classes.length > 0) {
    const nodeClasses = (node.attrs.class ?? '').trim().split(/\s+/).filter(Boolean);
    for (const cls of comp.classes) {
      if (!nodeClasses.includes(cls)) return false;
    }
  }
  for (const attr of comp.attrs) {
    if (!matchAttr(node, attr)) return false;
  }
  for (const p of comp.pseudos) {
    if (isDynamicPseudo(p)) {
      if (!ignoreDynamicPseudos) return false;
      continue;
    }
    if (!matchStructuralPseudo(node, root, p)) return false;
  }
  return true;
}

function matchAttr(node: DOMNode, attr: AttrSelector): boolean {
  if (!(attr.name in node.attrs)) return false;
  if (!attr.op) return true;
  const rawActual = node.attrs[attr.name] ?? '';
  const rawExpected = attr.value ?? '';
  const actual = attr.caseInsensitive ? rawActual.toLowerCase() : rawActual;
  const expected = attr.caseInsensitive ? rawExpected.toLowerCase() : rawExpected;
  switch (attr.op) {
    case '=': return actual === expected;
    case '~=': return expected !== '' && !/\s/.test(expected) && actual.trim().split(/\s+/).includes(expected);
    case '|=': return actual === expected || actual.startsWith(expected + '-');
    case '^=': return expected !== '' && actual.startsWith(expected);
    case '$=': return expected !== '' && actual.endsWith(expected);
    case '*=': return expected !== '' && actual.includes(expected);
  }
}

/** Parse CSS `An+B` syntax (`odd`, `even`, `2n+1`, `3`, `-n+3`, `2n-1`). */
function matchAnPlusB(expr: string, index1Based: number): boolean {
  const s = expr.replace(/\s+/g, '').toLowerCase();
  if (s === 'odd') return index1Based % 2 === 1;
  if (s === 'even') return index1Based % 2 === 0;
  if (/^[+-]?\d+$/.test(s)) return index1Based === parseInt(s, 10);
  const m = /^([+-]?\d*)n([+-]\d+)?$/.exec(s);
  if (!m) return false;
  const aStr = m[1]!;
  const a = aStr === '' || aStr === '+' ? 1 : aStr === '-' ? -1 : parseInt(aStr, 10);
  const b = m[2] ? parseInt(m[2], 10) : 0;
  if (a === 0) return index1Based === b;
  const diff = index1Based - b;
  if (diff % a !== 0) return false;
  const n = diff / a;
  return n >= 0;
}

function matchStructuralPseudo(node: DOMNode, root: DOMNode, p: PseudoSelector): boolean {
  const parent = parentOf(node, root);
  switch (p.name) {
    case 'root':
      return parent === null || parent.tagName === 'root' || node.tagName === 'html';
    case 'empty':
      return node.children.length === 0 && !(node.directText ?? '').trim();
    case 'first-child': {
      if (!parent) return true;
      return parent.children[0] === node;
    }
    case 'last-child': {
      if (!parent) return true;
      return parent.children[parent.children.length - 1] === node;
    }
    case 'only-child': {
      if (!parent) return true;
      return parent.children.length === 1 && parent.children[0] === node;
    }
    case 'first-of-type': {
      if (!parent) return true;
      const same = parent.children.filter((c) => c.tagName === node.tagName);
      return same[0] === node;
    }
    case 'last-of-type': {
      if (!parent) return true;
      const same = parent.children.filter((c) => c.tagName === node.tagName);
      return same[same.length - 1] === node;
    }
    case 'only-of-type': {
      if (!parent) return true;
      const same = parent.children.filter((c) => c.tagName === node.tagName);
      return same.length === 1 && same[0] === node;
    }
    case 'nth-child': {
      if (!parent || !p.arg) return false;
      const idx = parent.children.indexOf(node);
      return idx >= 0 && matchAnPlusB(p.arg, idx + 1);
    }
    case 'nth-last-child': {
      if (!parent || !p.arg) return false;
      const idx = parent.children.indexOf(node);
      return idx >= 0 && matchAnPlusB(p.arg, parent.children.length - idx);
    }
    case 'nth-of-type': {
      if (!parent || !p.arg) return false;
      const same = parent.children.filter((c) => c.tagName === node.tagName);
      const idx = same.indexOf(node);
      return idx >= 0 && matchAnPlusB(p.arg, idx + 1);
    }
    case 'nth-last-of-type': {
      if (!parent || !p.arg) return false;
      const same = parent.children.filter((c) => c.tagName === node.tagName);
      const idx = same.indexOf(node);
      return idx >= 0 && matchAnPlusB(p.arg, same.length - idx);
    }
    case 'not': {
      if (!p.arg) return false;
      const inner = parseComplexSelectors(p.arg);
      return !inner.some((sub) => matchComplexSelector(node, root, sub));
    }
    case 'is':
    case 'where': {
      if (!p.arg) return false;
      const inner = parseComplexSelectors(p.arg);
      return inner.some((sub) => matchComplexSelector(node, root, sub));
    }
    default:
      return false;
  }
}

export function parentOf(node: DOMNode, root: DOMNode): DOMNode | null {
  if (node.parent !== undefined) return node.parent;
  function find(curr: DOMNode): DOMNode | null {
    for (const c of curr.children) {
      if (c === node) return curr;
      const f = find(c);
      if (f) return f;
    }
    return null;
  }
  return find(root);
}
