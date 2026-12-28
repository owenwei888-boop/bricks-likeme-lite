// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.

/**
 * Extract the JSON object from an LLM response.
 *
 * Strategy:
 *   1. fenced block (```json / ```jsonc / ```json5 / plain ```) — strong
 *      signal, returned as-is even when it still needs repair downstream
 *   2. no fence: first BALANCED {...} span that JSON.parses as-is; a prose
 *      sentence containing `{content}` used to hijack extraction because
 *      the first brace always won
 *   3. no parseable candidate: first balanced span (repair gets a chance
 *      on a clean cut); tail fallback as last resort
 */
export function extractJSON(raw: string): string {
  let s = raw;
  const endIdx = s.indexOf('<<<END>>>');
  if (endIdx >= 0) s = s.slice(0, endIdx);

  const fences = [...s.matchAll(/```(?:json[a-z0-9]*)?\s*([\s\S]*?)```/g)];
  if (fences.length > 1) {
    // Two fenced blocks = the multi-document shape again (one section per
    // fence). The single-fence regex below would only ever see the first.
    const merged = tryMergeDocs(
      fences.flatMap((m) => {
        const inner = m[1]!.trim();
        return inner.startsWith('{') ? balancedObjects(inner) : [];
      }),
    );
    if (merged) return merged;
  }
  const fenceMatch = fences[0];
  if (fenceMatch) {
    const inner = fenceMatch[1]!.trim();
    if (inner.startsWith('{')) {
      const merged = tryMergeDocs(balancedObjects(inner));
      if (merged) return merged;
      return inner;
    }
  }

  // Bare-object reply (the normal case for section prompts): the whole
  // response IS the JSON. Return it even when a brace was dropped mid-stream
  // — the repair layer can close missing braces, but it cannot recover a
  // document it was never handed. Before this early return, ONE missing `}`
  // left the outer object forever unbalanced, balancedObjects() surfaced
  // only inner fragments, and a globalClasses entry like {"id":"cls10",…}
  // (valid JSON on its own) won the looksLikeObject() race — a 30k-char
  // document got replaced by a 270-char fragment that parsed "successfully"
  // with no content array, and the section silently vanished (live corpus
  // 2026-08-30). Guards keep the old behavior where it was right:
  // replies not starting with `{` (prose-wrapped) and replies not ending
  // with `}` (trailing prose, or a truncated stream where the caller needs
  // the finish_reason signal, not a silently repaired doc) still take the
  // candidate path below.
  const trimmed = s.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    if (looksLikeObject(trimmed)) return trimmed;
    const cands = balancedObjects(trimmed);
    const merged = tryMergeDocs(cands);
    if (merged) return merged;
    // Starts with `{`, ends with `}`, but doesn't parse. Two shapes look
    // identical from the ends: a brace dropped mid-stream (repair must see
    // the WHOLE document) vs. a complete valid object followed by trailing
    // junk that merely ends in `}` (a stray second object, prose with a
    // brace). balancedObjects() separates them: only the junk case yields
    // a JSON-parseable span anchored at the reply's very first character —
    // recover that object instead of starving it of the salvage (2.0.5.16
    // review; the whole-doc path made these fail parse → repair → retry).
    const anchored = cands[0];
    if (anchored && looksLikeObject(anchored) && trimmed.startsWith(anchored)) {
      return anchored;
    }
    return trimmed;
  }

  const candidates = balancedObjects(s);
  const merged = tryMergeDocs(candidates);
  if (merged) return merged;
  for (const cand of candidates) {
    if (looksLikeObject(cand)) return cand;
  }
  if (candidates.length > 0) return candidates[0]!;

  const firstBrace = s.indexOf('{');
  return firstBrace < 0 ? '' : s.slice(firstBrace);
}

function looksLikeObject(s: string): boolean {
  if (!s.startsWith('{')) return false;
  try {
    JSON.parse(s);
    return true;
  } catch {
    return false;
  }
}

/**
 * 1.0.8 (live corpus P12, 2026-09-01): a "Spanish testimonials + Arabic
 * pricing" request made the model emit TWO complete section documents in one
 * reply — two adjacent JSON objects. Extraction kept the first and silently
 * dropped the second: half the request vanished with no error, no warning.
 * When ≥2 candidates each parse into a section document ({content:[…]}),
 * merge them into ONE: content concatenates and the later doc's ids are
 * renamed wherever they'd collide, so its class refs keep pointing at ITS
 * definitions. Exact duplicate repeats (model re-emitting the same doc) are
 * dropped, not merged.
 */
function tryMergeDocs(candidates: string[]): string | null {
  const docs: any[] = [];
  for (const c of candidates) {
    if (!c.startsWith('{')) continue;
    try {
      const o = JSON.parse(c);
      if (o && typeof o === 'object' && Array.isArray(o.content) && o.content.length > 0) docs.push(o);
    } catch {
      // not a complete section document — skip
    }
  }
  const unique: any[] = [];
  for (const d of docs) {
    const key = JSON.stringify(d);
    if (!unique.some((u) => JSON.stringify(u) === key)) unique.push(d);
  }
  if (unique.length < 2) return null;
  return JSON.stringify(mergeSectionDocs(unique));
}

/** Concatenate section documents into one, re-idding the later ones. */
function mergeSectionDocs(docs: any[]): any {
  const content: any[] = [];
  const globalClasses: any[] = [];
  const used = new Set<string>();
  const fresh = (): string => {
    let n = 0;
    let id = '';
    do {
      id = ('m' + n.toString(36)).padEnd(6, '0');
      n++;
    } while (used.has(id));
    used.add(id);
    return id;
  };

  // Doc 0 keeps its ids verbatim — the merge only re-ids INCOMING docs.
  for (const gc of docs[0].globalClasses ?? []) {
    if (gc && typeof gc.id === 'string' && gc.id) {
      used.add(gc.id);
      globalClasses.push(gc);
    }
  }
  for (const el of docs[0].content) {
    if (el && typeof el.id === 'string' && el.id) used.add(el.id);
  }
  content.push(...docs[0].content);

  for (const doc of docs.slice(1)) {
    // acss_import_* class ids ARE the site binding — a duplicate dedups onto
    // the merged copy instead of re-iding (same rule as normalizeIds).
    const clsMap = new Map<string, string>();
    for (const gc of doc.globalClasses ?? []) {
      if (!(gc && typeof gc.id === 'string' && gc.id)) continue;
      if (gc.id.startsWith('acss_import_')) {
        clsMap.set(gc.id, gc.id);
        if (!globalClasses.some((g: any) => g.id === gc.id)) {
          globalClasses.push(gc);
          used.add(gc.id);
        }
        continue;
      }
      const nid = fresh();
      clsMap.set(gc.id, nid);
      globalClasses.push({ ...gc, id: nid });
    }
    const elMap = new Map<string, string>();
    const els: any[] = [];
    for (const el of doc.content) {
      if (!(el && typeof el === 'object')) continue;
      const oid = typeof el.id === 'string' && el.id ? el.id : fresh();
      const nid = fresh();
      if (!elMap.has(oid)) elMap.set(oid, nid); // first-wins, like normalizeIds
      els.push({ ...el, id: nid });
    }
    for (const el of els) {
      if (el.parent !== 0 && el.parent !== '0' && el.parent !== undefined) {
        el.parent = elMap.get(String(el.parent)) ?? el.parent;
      }
      if (Array.isArray(el.children)) {
        el.children = el.children.map((c: unknown) => (typeof c === 'string' ? elMap.get(c) ?? c : c));
      }
      const cls = el.settings && Array.isArray(el.settings._cssGlobalClasses)
        ? el.settings._cssGlobalClasses
        : null;
      if (cls) {
        el.settings._cssGlobalClasses = cls.map((c: unknown) => (typeof c === 'string' ? clsMap.get(c) ?? c : c));
      }
    }
    content.push(...els);
  }

  return { ...docs[0], content, globalClasses };
}

/** All balanced top-level {...} spans, in order of appearance. */
function balancedObjects(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escape = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (escape) { escape = false; continue; }
    if (inString) {
      if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && start >= 0) out.push(s.slice(start, i + 1));
      }
    }
  }
  return out;
}
