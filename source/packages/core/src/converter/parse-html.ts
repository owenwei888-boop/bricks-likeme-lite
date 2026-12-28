// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import posthtml from 'posthtml';

export interface DOMNode {
  tagName: string;
  attrs: Record<string, string>;
  children: DOMNode[];
  /** Full subtree text (own + descendants), space-normalized. */
  textContent: string;
  /** Only the text DIRECTLY inside this element (no descendants). */
  directText: string;
  /** Document-order text: own text and child subtree text interleaved in
   *  source order — `<p>Hello <b>bold</b>!</p>` yields "Hello bold!" instead
   *  of the old "Hello ! bold" (own-segments-first) scrambling. */
  orderedText: string;
  /** Pre-indexed parent reference for O(1) selector ancestor traversal.
   *  Optional so hand-constructed test fixtures without `parent` still work. */
  parent?: DOMNode | null;
  /** Preserved raw HTML markup for self-contained elements like `<svg>`. */
  rawHTML?: string;
  /** Raw undecoded text content (used to extract `<style>` sheets verbatim). */
  rawText?: string;
}

interface InternalNode extends DOMNode {
  /** Text runs with their position: `pos` = children.length when the run
   *  arrived, so runs before child k have pos === k. */
  _runs: Array<{ pos: number; text: string }>;
  _rawText?: string;
  _verbatimText?: string;
}

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const COMMENT_RE = /<!--[\s\S]*?-->/g;

export function parseHTML(html: string): DOMNode {
  // posthtml's typings omit `closingSingleTag` and mark `process` as Promise-only,
  // but `sync: true` returns a Result synchronously at runtime. Cast to any.
  const result = (posthtml() as any).process(html, {
    skipParse: false,
    closingSingleTag: 'slash',
    sync: true,
  }) as { tree: any[] };
  return buildRoot(result.tree);
}

/** Collect all inline `<style>` tag contents in document order. */
export function extractStyleBlocks(root: DOMNode): string[] {
  const styles: string[] = [];
  function visit(node: DOMNode): void {
    if (node.tagName === 'style') {
      const css = (node.rawText ?? node.directText ?? '').trim();
      if (css) styles.push(css);
      return;
    }
    for (const c of node.children) visit(c);
  }
  visit(root);
  return styles;
}

function buildRoot(nodes: any[]): DOMNode {
  const root: InternalNode = {
    tagName: 'root',
    attrs: {},
    children: [],
    textContent: '',
    directText: '',
    orderedText: '',
    parent: null,
    _runs: [],
  };
  for (const n of nodes) walk(n, root);
  computeText(root);

  // If the parsed body is exactly one element, return that element directly so
  // callers can use `dom.tagName` / `dom.attrs` without traversing a wrapper.
  const elementChildren = root.children;
  if (elementChildren.length === 1) {
    const single = elementChildren[0]!;
    single.parent = null;
    return single;
  }
  return root;
}

function serializePostHTMLNode(n: any): string {
  if (n == null) return '';
  if (typeof n === 'string') return n.replace(COMMENT_RE, '');
  if (n.type === 'text') return typeof n.text === 'string' ? n.text.replace(COMMENT_RE, '') : '';
  const tag = String(n.tag ?? '').trim();
  if (!tag) return '';
  const attrs = Object.entries(n.attrs ?? {})
    .map(([k, v]) => (v === '' ? ` ${k}` : ` ${k}="${escapeAttrValue(String(v))}"`))
    .join('');
  if (VOID_TAGS.has(tag.toLowerCase())) {
    return `<${tag}${attrs} />`;
  }
  const inner = Array.isArray(n.content) ? n.content.map(serializePostHTMLNode).join('') : '';
  return `<${tag}${attrs}>${inner}</${tag}>`;
}

function escapeAttrValue(s: string): string {
  return s.replace(/"/g, '&quot;');
}

function walk(n: any, parent: InternalNode): void {
  if (n == null) return;
  if (typeof n === 'string') {
    if (parent.tagName === 'style') {
      parent._verbatimText = (parent._verbatimText ?? '') + n;
    }
    const stripped = n.replace(COMMENT_RE, '');
    if (stripped) recordText(parent, stripped);
    return;
  }
  if (n.type === 'text') {
    const raw = typeof n.text === 'string' ? n.text : '';
    if (parent.tagName === 'style') {
      parent._verbatimText = (parent._verbatimText ?? '') + raw;
    }
    const stripped = raw.replace(COMMENT_RE, '');
    if (stripped) recordText(parent, stripped);
    return;
  }
  if (!n.tag && typeof n.tag !== 'string') {
    // PostHTML comment/doctype/directive node without a tag — skip.
    return;
  }
  // HTML tag and attribute names are case-insensitive — normalize so
  // `<DIV CLASS="hero">` produces attrs.class, not attrs.CLASS (which no
  // selector or class-detection ever looked at).
  const attrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(n.attrs ?? {})) {
    attrs[k.toLowerCase()] = String(v);
  }
  const tagName = String(n.tag ?? 'div').toLowerCase();
  const node: InternalNode = {
    tagName,
    attrs,
    children: [],
    textContent: '',
    directText: '',
    orderedText: '',
    parent,
    _runs: [],
  };
  if (tagName === 'svg') {
    node.rawHTML = serializePostHTMLNode(n);
  }
  parent.children.push(node);
  for (const c of n.content ?? []) walk(c, node);
  if (tagName === 'style' && node._verbatimText !== undefined) {
    node.rawText = node._verbatimText;
  }
}

function recordText(parent: InternalNode, raw: string): void {
  const text = decodeEntities(raw);
  if (!text.trim()) return;
  parent._runs.push({ pos: parent.children.length, text });
  parent._rawText = (parent._rawText || '') + text;
}

function computeText(node: InternalNode): string {
  // orderedText: interleave runs and child subtree text in document order.
  let ordered = '';
  const emit = (t: string) => {
    const trimmed = t.replace(/\s+/g, ' ');
    if (!trimmed.trim()) return;
    if (ordered && !/\s$/.test(ordered)) ordered += ' ';
    ordered += trimmed.trim();
  };
  let childIdx = 0;
  for (const run of node._runs) {
    while (childIdx < run.pos && childIdx < node.children.length) {
      emit(computeText(node.children[childIdx] as InternalNode));
      childIdx++;
    }
    emit(run.text);
  }
  while (childIdx < node.children.length) {
    emit(computeText(node.children[childIdx] as InternalNode));
    childIdx++;
  }
  node.orderedText = ordered.trim();

  node.directText = (node._rawText ?? '').replace(/\s+/g, ' ').trim();

  // Legacy textContent: own segments first, then children (kept for the
  // heading/button full-subtree use case; orderedText is preferred).
  let text = node._rawText || '';
  for (const c of node.children) {
    const t = computeTextLegacy(c as InternalNode);
    if (!t) continue;
    if (text && !text.endsWith(' ')) text += ' ';
    text += t;
  }
  node.textContent = text.trim();
  return node.orderedText;
}

function computeTextLegacy(node: InternalNode): string {
  let text = node._rawText || '';
  for (const c of node.children) {
    const t = computeTextLegacy(c as InternalNode);
    if (!t) continue;
    if (text && !text.endsWith(' ')) text += ' ';
    text += t;
  }
  node.textContent = text.trim();
  return node.textContent;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', copy: '©', reg: '®', trade: '™',
  eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', uuml: 'ü', ouml: 'ö', auml: 'ä',
};

/** posthtml leaves some entities undecoded; text settings must carry the
 *  decoded characters or Bricks renders literal "&amp;" on the page. */
function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_m, d: string) => {
      const code = parseInt(d, 10);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : _m;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h: string) => {
      const code = parseInt(h, 16);
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : _m;
    })
    .replace(/&([a-zA-Z][a-zA-Z0-9]*);/g, (m, name: string) => NAMED_ENTITIES[name] ?? m);
}

export function isEmptyRoot(node: DOMNode): boolean {
  return node.tagName === 'root';
}
