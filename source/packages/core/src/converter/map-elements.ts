// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import type { ElementName } from '../schema/element-names.js';
import type { DOMNode } from './parse-html.js';

const SECTION_TAGS = new Set(['section', 'header', 'footer', 'main', 'aside', 'article', 'nav']);
const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const TEXT_TAGS = new Set(['p', 'span', 'small', 'li', 'blockquote', 'label', 'figcaption', 'dt', 'dd']);
const BLOCK_CONTAINER_TAGS = new Set(['ul', 'ol', 'dl', 'figure', 'fieldset']);
const BTN_CLASS = /\b(btn|button|cta|primary-btn|secondary-btn)\b/i;

/** Match whole class tokens that represent a top-level section wrapper
 *  (`section`, `hero`, `cta`, `hero-section`, `cta-section`, etc.) without
 *  accidentally turning sub-elements like `hero-card`, `cta-box`, `hero-copy`,
 *  or `section-header` into nested Bricks `section` elements. */
const SECTION_CLASS_TOKEN = /^(?:section|hero|cta|[a-z0-9_-]+-section)$/i;

function hasSectionClass(cls: string): boolean {
  if (!cls.trim()) return false;
  return cls.trim().split(/\s+/).some((tok) => SECTION_CLASS_TOKEN.test(tok));
}

function isInsideSection(node: DOMNode): boolean {
  let p = node.parent;
  while (p) {
    if (p.tagName === 'root' || p.tagName === 'body' || p.tagName === 'html') return false;
    if (SECTION_TAGS.has(p.tagName)) return true;
    if (p.tagName === 'div' && hasSectionClass(p.attrs.class ?? '')) return true;
    p = p.parent;
  }
  return false;
}

function isNestedElement(node: DOMNode): boolean {
  const p = node.parent;
  if (!p) return false;
  return p.tagName !== 'root' && p.tagName !== 'body' && p.tagName !== 'html';
}

const BLOCK_CHILD_TAGS = new Set([
  'div', 'section', 'header', 'footer', 'article', 'aside', 'nav', 'main',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'ul', 'ol', 'figure', 'img', 'table',
]);

export function mapElementName(node: DOMNode): ElementName {
  const tag = node.tagName.toLowerCase();
  if (SECTION_TAGS.has(tag)) return 'section';
  if (HEADING_TAGS.has(tag)) return 'heading';
  if (TEXT_TAGS.has(tag)) return 'text-basic';
  if (BLOCK_CONTAINER_TAGS.has(tag)) return 'block';
  if (tag === 'button') return 'button';
  if (tag === 'a') {
    if (BTN_CLASS.test(node.attrs.class ?? '')) return 'button';
    // Card-wrapping anchor `<a href="..."><h3>...</h3><p>...</p></a>` → block with tag:"a"
    if (node.children.some((c) => BLOCK_CHILD_TAGS.has(c.tagName.toLowerCase()))) return 'block';
    if (node.attrs.href) return 'text-link';
    return 'text-basic';
  }
  if (tag === 'img') return 'image';
  // Inline <svg> must stay raw markup in a `code` element — Bricks `icon` only
  // renders font/library icons and has no SVG child path model.
  if (tag === 'svg') return 'code';
  if (tag === 'hr') return 'divider';
  if (tag === 'div') {
    const cls = node.attrs.class ?? '';
    if (hasSectionClass(cls) && !isInsideSection(node)) return 'section';
    // Nested <div> maps to `block` (100% width) rather than `container`
    // (which inherits Bricks' 1100px `.brxe-container` layout defaults).
    if (isNestedElement(node)) return 'block';
    return 'container';
  }
  return 'code';
}
