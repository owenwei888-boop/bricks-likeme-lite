// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import type { BricksElement, BricksElementSettings } from '../schema/types.js';
import type { ElementName } from '../schema/element-names.js';
import { uid } from '../util/uid.js';

export interface TreeNode {
  name: string;
  settings: BricksElementSettings;
  label?: string;
  children: TreeNode[];
}

export function flattenTree(root: TreeNode, sharedUsedIds?: Set<string>): BricksElement[] {
  const flat: BricksElement[] = [];
  const usedIds = sharedUsedIds ?? new Set<string>();
  walk(root, 0, flat, usedIds);
  return flat;
}

function walk(
  node: TreeNode,
  parentId: 0 | string,
  out: BricksElement[],
  usedIds: Set<string>,
): string {
  const id = uid(usedIds);
  usedIds.add(id);
  // Reserve this element's slot now so it appears before its descendants,
  // then patch children once we've recursed.
  const el: BricksElement = {
    id,
    name: node.name as ElementName,
    parent: parentId,
    children: [],
    settings: node.settings,
  };
  if (node.label) el.label = node.label;
  out.push(el);
  for (const c of node.children) el.children.push(walk(c, id, out, usedIds));
  return id;
}

export function buildBricksJSON(
  content: BricksElement[],
  name = 'converted',
  title = 'Converted',
): {
  id: number;
  name: string;
  title: string;
  type: 'section';
  content: BricksElement[];
  templateType: 'section';
} {
  return { id: 99999, name, title, type: 'section', content, templateType: 'section' };
}
