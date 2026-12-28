// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import type { BricksJSON } from './types.js';

export function loadSample(raw: unknown): BricksJSON {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Sample is not an object');
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.content)) {
    throw new Error('Sample.content must be an array');
  }
  return obj as unknown as BricksJSON;
}
