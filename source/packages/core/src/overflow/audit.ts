// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
//
// The overflow gate's orchestrator (1.0.30): render → measure at a phone
// viewport → fix → re-measure, max two fix rounds. Findings that survive the
// fixes are NAMED, never silently shipped — and the gate itself can never
// block a paste: if anything in here throws (no DOM, CSP'd iframe), the
// report says checked:false and generation proceeds untouched.
//
// 🔄 The iframe collection logic below has a hand-maintained twin in
// scripts/overflow-physics-check.mjs (real-Chromium verification, since
// jsdom can't exercise it). Change the metrics here → mirror there → run it.

import { renderBricksDocument, AUDIT_PROBE_WIDTH } from './render.js';
import { applyOverflowFixes } from './fix.js';
import type { OverflowAuditReport, OverflowFinding, RenderInput } from './types.js';

/** Slack before an element counts as overflowing (sub-pixel rounding). */
const TOLERANCE_PX = 2;

/** Cap on named findings per audit — enough to act on, small enough to read. */
const MAX_FINDINGS = 8;

export type MeasureFn = (html: string, viewport: number) => Promise<OverflowFinding[]>;

/** Render + measure in a hidden offscreen iframe. `scrolling="no"` keeps the
 *  viewport exactly `viewport` wide (no classic scrollbar stealing 15px —
 *  phones use overlay scrollbars). Same-origin srcdoc inherits the panel's
 *  origin, so getComputedStyle works. EVERY failure shape REJECTS (→ the
 *  report says checked:false → "fit check skipped"): an absent sentinel
 *  (frame never rendered), a probe that didn't apply (host CSP stripped the
 *  styles — measuring an unstyled shell would be a confident all-clear over
 *  garbage), zero measurable elements, or the 3s timeout. Resolving an
 *  empty list on any of those would be the one lie this gate must not tell. */
async function measureInIframe(html: string, viewport: number): Promise<OverflowFinding[]> {
  if (typeof document === 'undefined') throw new Error('no DOM');
  // jsdom has no layout engine — every rect is 0 and srcdoc never lays out.
  // Report "can't measure" instead of a confident all-clear.
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
    throw new Error('environment has no layout engine');
  }
  return new Promise<OverflowFinding[]>((resolve, reject) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.setAttribute('scrolling', 'no');
    // The frame renders UNTRUSTED model output (text / _cssCustom pass
    // through verbatim for measurement fidelity) in the editor's own
    // origin. allow-same-origin WITHOUT allow-scripts keeps the document
    // measurable (styles apply, layout runs, contentDocument readable)
    // while making script execution inside it impossible — an onerror=
    // smuggled into generated text can never fire.
    iframe.setAttribute('sandbox', 'allow-same-origin');
    iframe.tabIndex = -1;
    Object.assign(iframe.style, {
      position: 'fixed',
      left: '-10000px',
      top: '0',
      width: `${viewport}px`,
      height: '900px',
      border: '0',
      visibility: 'hidden',
      pointerEvents: 'none',
    } as Partial<CSSStyleDeclaration>);
    let settled = false;
    const finish = (findings: OverflowFinding[]) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      iframe.remove();
      resolve(findings);
    };
    // Every failure shape REJECTS (→ checked:false → "fit check skipped").
    // Resolving [] instead would report a confident all-clear over a
    // measurement that never happened — the one lie this gate must not tell.
    const fail = (msg: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      iframe.remove();
      reject(new Error(msg));
    };
    const timer = setTimeout(() => fail('measurement frame timed out'), 3000);
    iframe.onload = () => {
      try {
        const doc = iframe.contentDocument;
        // Sentinel meta from renderBricksDocument distinguishes "measured
        // and clean" from "never rendered" (CSP-blocked srcdoc/style,
        // about:blank fallback): absent sentinel = no measurement.
        if (!doc || !doc.body || !doc.querySelector('meta[name="bl-audit-sentinel"]')) {
          fail('measurement frame did not render');
          return;
        }
        const view = iframe.contentWindow ?? (doc.defaultView as Window | null);
        if (!view) {
          fail('measurement frame has no view');
          return;
        }
        // Style-application probe: the sentinel proves the DOCUMENT loaded,
        // not that the <style> block APPLIED. A host CSP that strips inline
        // styles leaves the meta intact while every rule dies — measuring
        // the unstyled shell would report a confident all-clear over garbage.
        const probe = doc.querySelector('.bl-audit-probe');
        const probeW = probe ? probe.getBoundingClientRect().width : -1;
        if (Math.abs(probeW - AUDIT_PROBE_WIDTH) > 1) {
          fail('measurement styles did not apply (host CSP?)');
          return;
        }
        const nodes = Array.from(doc.querySelectorAll<HTMLElement>('[data-bl-id]'));
        // An empty render is a failed measurement, not a clean one: a payload
        // whose content array is non-empty but renders zero elements (shape
        // drift, wholesale orphaning) must never buy a "no overflow" line.
        if (nodes.length === 0) {
          fail('payload rendered no measurable elements');
          return;
        }
        interface Cand { el: HTMLElement; right: number; left: number; over: number; width: number }
        const cands: Cand[] = [];
        for (const el of nodes) {
          const cs = view.getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
          const r = el.getBoundingClientRect();
          if (r.width <= 0 && r.height <= 0) continue;
          // Triple metric: right-edge overflow + left-edge overflow (negative
          // margins/offsets/RTL) + internal content overflow (long word inside
          // a viewport-wide block).
          const sticks = r.right - viewport;
          const leftOver = Math.max(0, -r.left);
          const content = el.scrollWidth - el.clientWidth;
          const over = Math.max(sticks, leftOver, content);
          if (over > TOLERANCE_PX) {
            cands.push({
              el,
              right: Math.max(r.right, r.left + el.scrollWidth),
              left: r.left,
              over,
              width: Math.max(r.width, el.scrollWidth),
            });
          }
        }
        // Leaf-most: an overflowing ancestor that CONTAINS another offender
        // is that offender's amplifier, not the cause — report the child.
        const kept = cands.filter((c) => !cands.some((o) => o !== c && c.el.contains(o.el)));
        kept.sort((a, b) => b.over - a.over);
        const findings: OverflowFinding[] = kept.slice(0, MAX_FINDINGS).map((c) => {
          const cs = view.getComputedStyle(c.el);
          const culprits: string[] = [];
          // Computed width of a block is ALWAYS a used px value — listing it
          // unconditionally is noise that crowds out the real culprit. Only
          // a width WIDER than the viewport is diagnostic.
          const wNum = parseFloat(cs.width);
          if (Number.isFinite(wNum) && wNum > viewport) culprits.push(`width ${cs.width}`);
          if (c.left < -TOLERANCE_PX) culprits.push(`left ${Math.round(c.left)}px`);
          if (cs.minWidth && cs.minWidth !== 'auto' && cs.minWidth !== '0px') culprits.push(`min-width ${cs.minWidth}`);
          if (cs.display === 'grid' && cs.gridTemplateColumns) culprits.push(`grid ${cs.gridTemplateColumns}`);
          if (cs.display === 'flex' && cs.flexWrap === 'nowrap') culprits.push('flex nowrap');
          if (cs.whiteSpace === 'nowrap' || cs.whiteSpace === 'pre') culprits.push('white-space nowrap');
          const fs = parseFloat(cs.fontSize);
          if (fs >= 40) culprits.push(`font-size ${cs.fontSize}`);
          return {
            id: String(c.el.dataset.blId ?? ''),
            name: String(c.el.dataset.blName ?? ''),
            label: c.el.dataset.blLabel || undefined,
            tag: c.el.tagName.toLowerCase(),
            right: Math.round(c.right),
            overflowPx: Math.round(c.over),
            width: Math.round(c.width),
            fontSize: Number.isFinite(fs) && fs > 0 ? Math.round(fs) : undefined,
            culprits,
          };
        });
        const validFindings = findings.filter((f) => f.id);
        // Document-level backstop: catches overflow caused by pseudo-elements
        // (::before/::after with 50vw/100vw) or unmeasured nodes when no
        // individual [data-bl-id] element reported overflow.
        const docOver = doc.documentElement.scrollWidth - viewport;
        if (validFindings.length === 0 && docOver > TOLERANCE_PX) {
          const rootEl = nodes[0]!;
          validFindings.push({
            id: String(rootEl.dataset.blId ?? ''),
            name: String(rootEl.dataset.blName ?? ''),
            label: rootEl.dataset.blLabel || undefined,
            tag: rootEl.tagName.toLowerCase(),
            right: Math.round(doc.documentElement.scrollWidth),
            overflowPx: Math.round(docOver),
            width: Math.round(doc.documentElement.scrollWidth),
            culprits: [`document scrollWidth ${Math.round(doc.documentElement.scrollWidth)}px`],
          });
        }
        finish(validFindings);
      } catch (e: any) {
        // A crash mid-collection is a failed measurement, not a clean one.
        fail(e?.message ? String(e.message) : 'measurement failed');
      }
    };
    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  });
}

export interface AuditOptions {
  /** Single viewport override (backward-compatible). When omitted alongside
   *  `viewports`, audits both phone portrait (375) and tablet portrait (768). */
  viewport?: number;
  /** Explicit list of viewports to audit (wide or narrow order). */
  viewports?: number[];
  /** Max fix→re-measure rounds (total budget across viewports). Default 2. */
  maxRounds?: number;
  /** Measurement injection point (tests supply a fake; jsdom has no layout). */
  measure?: MeasureFn;
}

const DEFAULT_VIEWPORTS = [375, 768] as const;

/** Audit (and best-effort fix) a finished payload at phone (375px) and tablet
 *  (768px) widths. Mutates `json` in place when fixes fire — call this on the
 *  SAME object handed to the clipboard so the user pastes the fixed page.
 *  Never throws. */
export async function auditMobileOverflow(json: RenderInput, opts: AuditOptions = {}): Promise<OverflowAuditReport> {
  const viewports: number[] = opts.viewports?.length
    ? [...opts.viewports]
    : opts.viewport !== undefined
      ? [opts.viewport]
      : [...DEFAULT_VIEWPORTS];
  const primaryViewport = viewports[0] ?? 375;
  const maxRounds = opts.maxRounds ?? 2;
  const measure = opts.measure ?? measureInIframe;
  try {
    const fixed: string[] = [];
    let rounds = 0;
    const survivorById = new Map<string, OverflowFinding>();
    const checkedViewports: number[] = [];

    for (const vp of viewports) {
      checkedViewports.push(vp);
      let findings = await measure(renderBricksDocument(json), vp);
      while (findings.length && rounds < maxRounds) {
        rounds++;
        const applied = applyOverflowFixes(json, findings, vp);
        if (!applied.length) break; // nothing new to try — name and shame
        fixed.push(...applied);
        findings = await measure(renderBricksDocument(json), vp);
      }
      for (const f of findings) {
        const prev = survivorById.get(f.id);
        if (!prev || f.overflowPx > prev.overflowPx) survivorById.set(f.id, f);
      }
      // If the primary viewport already exhausted the round budget with
      // unresolved findings, skip secondary viewports so maxRounds stays crisp.
      if (findings.length && rounds >= maxRounds) break;
    }

    const findings = Array.from(survivorById.values())
      .sort((a, b) => b.overflowPx - a.overflowPx)
      .slice(0, MAX_FINDINGS);
    return {
      checked: true,
      viewport: primaryViewport,
      viewportsChecked: checkedViewports,
      rounds,
      fixed,
      findings,
    };
  } catch (e: any) {
    return {
      checked: false,
      reason: e?.message ? String(e.message) : 'measurement unavailable',
      viewport: primaryViewport,
      viewportsChecked: [],
      rounds: 0,
      fixed: [],
      findings: [],
    };
  }
}

/** Compact human summary of a finding for the batch report / toasts. */
export function describeFinding(f: OverflowFinding): string {
  const who = f.label || f.name || f.tag;
  const why = f.culprits.length ? ` (${f.culprits.slice(0, 2).join(', ')})` : '';
  return `${who} +${f.overflowPx}px${why}`;
}
