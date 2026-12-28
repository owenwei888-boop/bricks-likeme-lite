// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.

/**
 * Deterministic id normalization for single-shot generation output.
 *
 * Live corpus (MiniMax-M3, user reports 2026-08-30, tests T2 + T4): the model
 * does not reliably COUNT — it invents mnemonic ids ("hhd1", "prtag", "gsc",
 * "prf1a") that violate the 6-char [a-z0-9] rule even while trying to follow
 * it ("prsec1" and "prhead" were 6 chars in the same payload; "prh2" and
 * "prsub" were not). Every such id fails schema validation and kills the
 * whole page — over otherwise EXCELLENT content (the T4 pricing payload had
 * a highlighted tier with scale+shadow and 4→2→1 responsive columns).
 *
 * A second drift shape (wrapper A/B/C experiment, same day): the model puts
 * class NAMES into `_cssGlobalClasses` ("hero") instead of class ids, and/or
 * uses the name as the class id. A third: the same class NAME defined twice
 * (two "btn--primary" entries with different ids).
 *
 * Ids are internal — Bricks only needs them unique and well-formed. So we do
 * NOT ask the model for cooperation: re-id every element and class from a
 * counter, remap parent/children/_cssGlobalClasses by old id OR by class
 * name, and collapse same-name classes to the first definition (same
 * semantics as the batch merge's dedupGlobalClassesByName). This is the
 * single-shot sibling of batch's rewriteSectionIds, which the batch path
 * already runs per section — which is exactly why batch never showed this
 * failure.
 */

const ID_LEN = 6;

export function normalizeIds(parsed: any, salt?: string): void {
  if (!parsed || typeof parsed !== 'object') return;
  const content = parsed.content;
  if (!Array.isArray(content)) return; // validator reports this shape error

  // 1.0.8: ids only need uniqueness WITHIN one generation — but users paste
  // several single-shot sections onto the SAME page, and a deterministic
  // counter starting at 000000 collides across pastes (live 2026-09-01 lite
  // test round: from the 4th pasted section on, trees cross-linked and whole
  // sections rendered as stacked columns despite perfectly correct layout
  // settings — stats/team/testimonial grids all "collapsed"). A per-run
  // random 3-char salt namespaces every generation; tests pass an explicit
  // salt for deterministic assertions ('000' reproduces the old sequence).
  const s = salt ?? Math.random().toString(36).slice(2, 5).padEnd(3, '0');
  let counter = 0;
  const nextId = () => s + (counter++).toString(36).padStart(3, '0');

  const clsIdMap = new Map<string, string>(); // old class id -> new id
  const clsNameMap = new Map<string, string>(); // class name -> surviving new id
  const keptClasses: any[] = [];

  if (Array.isArray(parsed.globalClasses)) {
    for (const gc of parsed.globalClasses) {
      if (!gc || typeof gc !== 'object') {
        keptClasses.push(gc);
        continue;
      }
      const name = typeof gc.name === 'string' ? gc.name : '';
      const survivor = name ? clsNameMap.get(name) : undefined;
      if (survivor !== undefined) {
        // Same-name duplicate: redirect references to the first definition
        // and drop this one (batch's merge dedups identically).
        if (typeof gc.id === 'string' && gc.id) clsIdMap.set(gc.id, survivor);
        continue;
      }
      // ACSS utility ids ARE the site binding — the id is what re-connects a
      // pasted element to the class the site already imported from the ACSS
      // plugin (settings deliberately empty: the plugin stylesheet supplies
      // the CSS). Re-iding them would sever that binding and plant a dead
      // duplicate class — same rule batch's rewriteSectionIds got in 2.0.5.18.
      if (typeof gc.id === 'string' && gc.id.startsWith('acss_import_')) {
        clsIdMap.set(gc.id, gc.id); // identity: element refs stay literal
        if (name) clsNameMap.set(name, gc.id);
        keptClasses.push(gc);
        continue;
      }
      const nid = nextId();
      if (typeof gc.id === 'string' && gc.id) clsIdMap.set(gc.id, nid);
      if (name) clsNameMap.set(name, nid);
      gc.id = nid;
      keptClasses.push(gc);
    }
    parsed.globalClasses = keptClasses;
  }

  const elIdMap = new Map<string, string>();
  for (const el of content) {
    if (!el || typeof el !== 'object') continue;
    const nid = nextId();
    // First-wins on duplicate old ids (same semantics as the class dedup
    // below): references resolve to the FIRST element that claimed the id;
    // later claimants still get unique ids of their own.
    if (typeof el.id === 'string' && el.id && !elIdMap.has(el.id)) elIdMap.set(el.id, nid);
    el.id = nid;
  }

  const byId = new Map<string, any>();
  for (const el of content) {
    if (el && typeof el === 'object') byId.set(el.id, el);
  }

  for (const el of content) {
    if (!el || typeof el !== 'object') continue;
    if (typeof el.parent === 'string' && el.parent !== '0') {
      el.parent = elIdMap.get(el.parent) ?? el.parent;
    }
    if (Array.isArray(el.children)) {
      el.children = el.children.map((id: unknown) =>
        typeof id === 'string' ? (elIdMap.get(id) ?? id) : id,
      );
    }
    const settings = el.settings;
    if (settings && Array.isArray(settings._cssGlobalClasses)) {
      // Old id first, then the class NAME (drift shape #2) — same survivor.
      // Dedup preserving order: an old-id ref and a name ref for the SAME
      // survivor both remap to it (["b1","btn--primary"] → ["000000","000000"]
      // — review 2.0.5.14); batch's merge dedup already collapses these.
      const seenCls = new Set<string>();
      settings._cssGlobalClasses = settings._cssGlobalClasses
        .map((ref: unknown) => {
          if (typeof ref !== 'string') return ref;
          return clsIdMap.get(ref) ?? clsNameMap.get(ref) ?? ref;
        })
        .filter((ref: unknown) => {
          if (typeof ref !== 'string') return true;
          if (seenCls.has(ref)) return false;
          seenCls.add(ref);
          return true;
        });
    }
  }

  // Parent pointers are the source of truth; children arrays are derived data
  // the model writes by hand (same rule as coerceCommonMistakes' reconcile).
  // Re-run it AFTER re-idding: a duplicate old id (first-wins above) leaves
  // the later claimant correctly parented but absent from its parent's
  // children list — append it in document order instead of failing.
  for (const el of content) {
    if (!el || typeof el !== 'object') continue;
    if (el.parent === undefined || el.parent === 0 || el.parent === '0') continue;
    const parent = byId.get(String(el.parent));
    if (!parent) continue;
    if (!Array.isArray(parent.children)) parent.children = [];
    if (!parent.children.includes(el.id)) parent.children.push(el.id);
  }

  // Prune children refs that still resolve to nothing — the model listed
  // children it never emitted (batch corpus 2026-08-31 showed this shape on
  // T1; the single-shot sibling of rewriteSectionIds' prune). Left in,
  // validate() rejects the whole page over ghosts that render as gaps.
  for (const el of content) {
    if (!el || typeof el !== 'object' || !Array.isArray(el.children)) continue;
    if (el.children.some((id: unknown) => typeof id !== 'string' || !byId.has(id as string))) {
      el.children = el.children.filter((id: unknown) => typeof id === 'string' && byId.has(id as string));
    }
  }
}
