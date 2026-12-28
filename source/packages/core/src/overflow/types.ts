// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
//
// Shared types for the paste-time overflow gate (1.0.30): the generation
// pipeline validates the JSON's SHAPE, but nothing ever measured the layout —
// the user's phone was the first renderer (the "half a day fighting mobile
// overflow" report, 2026-09-10). The gate renders the finished payload with a
// mini Bricks-semantics renderer, measures it at a phone viewport, names the
// offenders, applies conservative fixes and re-measures.

/** A Bricks page payload ({ content, globalClasses }) — the shape every
 *  generation path (batch merge, single shot, desktop IPC) produces. */
export interface RenderInput {
  content: any[];
  globalClasses?: any[];
}

/** One element that sticks past the viewport after rendering. Leaf-most by
 *  construction (an overflowing parent that contains an overflowing child is
 *  the child's fault and is dropped from the report). */
export interface OverflowFinding {
  /** Element id from the payload (matches content[].id). */
  id: string;
  /** Bricks element name ('heading', 'block', …) from the payload. */
  name: string;
  /** Element label, when the model wrote one — the friendlier handle. */
  label?: string;
  /** Rendered HTML tag. */
  tag: string;
  /** Absolute right edge in px (viewport is 375 — right 402 = 27px over). */
  right: number;
  /** How far past the viewport, px. */
  overflowPx: number;
  /** Rendered outer width, px. */
  width: number;
  /** Computed font-size in px, for text elements. */
  fontSize?: number;
  /** Best-effort computed-style reasons, human readable. */
  culprits: string[];
}

/** Result of the audit. `checked: false` means the environment couldn't
 *  measure (no DOM, iframe blocked) — the gate degrades to a no-op and says
 *  so; it NEVER blocks a paste on its own failure. */
export interface OverflowAuditReport {
  checked: boolean;
  /** Why measuring was skipped, when checked is false. */
  reason?: string;
  /** Viewport width the audit ran at (primary mobile viewport, default 375). */
  viewport: number;
  /** All viewports audited (e.g. [375, 768]). */
  viewportsChecked?: number[];
  /** Fix→re-measure iterations executed. */
  rounds: number;
  /** Human notes for every fix actually written (round-capped). */
  fixed: string[];
  /** Offenders still past the viewport AFTER the fixes — reported, never
   *  silently shipped. Empty array when the page measures clean. */
  findings: OverflowFinding[];
}
