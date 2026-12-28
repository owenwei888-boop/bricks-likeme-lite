// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import { getProvider, type ProviderName, type TokenUsage } from './providers/index.js';
import { getSystemPrompt } from './prompts/few-shot.js';
import { extractJSON } from './extract-json.js';
import { repairJSON, applyMergedObjectSplit } from './repair.js';
import { normalizeIds } from './normalize-ids.js';
import { nonceGlobalClassNames } from './nonce-classes.js';
import { acssGridTrackCount, repairResponsive } from './responsive.js';
import { validate } from '../schema/validate.js';
import type { BricksJSON } from '../schema/types.js';

export { getSystemPrompt };
export {
  extractBlueprintCatalog,
  selectBlueprintsForPrompt,
  isSingleSectionPrompt,
  buildSlotFillPrompt,
  parseBlueprintFillPlan,
  hydrateBlueprints,
} from './fast-blueprint.js';
export type {
  BricksDocument,
  BlueprintSlotKind,
  BlueprintSlot,
  BlueprintTemplateInput,
  BlueprintEntry,
  ThemeTokens,
  BlueprintSectionFill,
  BlueprintFillPlan,
  SelectBlueprintsOptions,
} from './fast-blueprint.js';

export interface GenerateOptions {
  provider: ProviderName;
  apiKey: string;
  model?: string;
  referenceImage?: { base64: string; mimeType: string };
  signal?: AbortSignal;
}

export type GenerateEvent =
  | { type: 'thinking'; content: string }
  | { type: 'content'; content: string }
  | { type: 'complete'; result: BricksJSON; usage: TokenUsage }
  | { type: 'error'; message: string };

export async function* generate(
  prompt: string,
  opts: GenerateOptions,
): AsyncGenerator<GenerateEvent> {
  const provider = getProvider(opts.provider);
  const model = opts.model ?? provider.defaultModel;

  let stream: AsyncGenerator<{ delta: string; thinking?: string; usage?: TokenUsage }>;
  try {
    stream = provider.streamChat({
      systemPrompt: getSystemPrompt(),
      userContent: [
        { type: 'text', text: prompt },
        ...(opts.referenceImage
          ? [{ type: 'image' as const, image: opts.referenceImage }]
          : []),
      ],
      model,
      apiKey: opts.apiKey,
      signal: opts.signal,
    });
  } catch (e: any) {
    yield { type: 'error', message: e?.message ?? 'Failed to start generation' };
    return;
  }

  let fullOutput = '';
  let finalUsage: TokenUsage | undefined;

  try {
    for await (const chunk of stream) {
      if (chunk.thinking) yield { type: 'thinking', content: chunk.thinking };
      if (chunk.delta) {
        fullOutput += chunk.delta;
        yield { type: 'content', content: chunk.delta };
      }
      if (chunk.usage) finalUsage = chunk.usage;
    }
  } catch (e: any) {
    yield { type: 'error', message: e?.message ?? 'Stream failed' };
    return;
  }

  const extracted = extractJSON(fullOutput);
  if (!extracted) {
    yield { type: 'error', message: 'Could not parse JSON from LLM output: no JSON found' };
    return;
  }

  let parsed: any;
  let parsedText = extracted;
  try {
    parsed = JSON.parse(parsedText);
  } catch {
    parsedText = repairJSON(parsedText);
    try {
      parsed = JSON.parse(parsedText);
    } catch (e: any) {
      yield { type: 'error', message: `JSON parse failed after repair: ${e.message}` };
      return;
    }
  }
  // The merged-objects collapse PARSES as valid JSON (duplicate keys, last
  // wins) — repairJSON never sees it. Split on the text level (2026-08-31
  // corpus: three cards merged into one, children orphaned).
  parsed = applyMergedObjectSplit(parsedText, parsed);

  parsed = coerceCommonMistakes(parsed);

  // 1.0.32: the single-shot path now runs the SAME responsive repair the
  // batch path always has (order mirrors batch: coerce → repair → ids →
  // nonce). Two things ride on this: the ACSS token materialization + diet
  // (the token-first prompt below makes single-shot lean on it — without
  // this call the tokens would wear as classes but never become settings on
  // sites without Automatic.css), and the cascade/repair passes that filled
  // breakpoint holes batch-side only. Idempotent on already-clean payloads.
  repairResponsive(parsed);

  // Single-shot output goes straight from the model to validation — unlike
  // the batch path, nothing re-id'd it. M3-class models invent mnemonic ids
  // ("hhd1", "prtag") that violate the 6-char rule and kill otherwise good
  // pages (user corpus 2026-08-30, T2/T4); re-id deterministically instead
  // of asking the model to count. Batch runs rewriteSectionIds per section
  // and never showed this failure.
  normalizeIds(parsed);
  // 1.0.28 (pitfall 131): the classless prompt forbids classes, but coerce
  // salvages them when the model drifts — salt their names the same as every
  // class-ful path so a drifted payload can't hit the site class store.
  nonceGlobalClassNames(parsed);

  const validation = validate(parsed);
  if (!validation.ok) {
    yield {
      type: 'error',
      message: `Schema validation failed: ${validation.errors.join('; ')}`,
    };
    return;
  }

  yield {
    type: 'complete',
    result: parsed as BricksJSON,
    usage: finalUsage ?? {
      provider: opts.provider,
      model,
      promptTokens: 0,
      completionTokens: 0,
      costUsd: 0,
    },
  };
}

/** Normalize common LLM output drift before validation. Exported so the
 *  batch path (batch.ts) and the panel's proxy path (useGenerate.ts) run
 *  the SAME coercion instead of drifted copies. */
export function coerceCommonMistakes(json: any): any {
  json = coerceContentShape(json);
  if (!json || typeof json !== 'object') return json;
  if (Array.isArray(json?.content)) {
    // Pre-scan class-channel `_position` / offset keys so an element wearing a
    // positioned globalClass also gets bare `left`/`right`/`top`/`bottom`
    // coerced (live 1.0.38 CNC JSON: `bmn00e` `"left":"-24"`, `bmn00f` `"right":"-18"`).
    const positionedClasses = new Set<string>();
    if (Array.isArray(json.globalClasses)) {
      for (const gc of json.globalClasses) {
        if (!gc || typeof gc !== 'object' || !gc.settings || typeof gc.settings !== 'object') continue;
        if (Object.keys(gc.settings).some((ok) => /^_(?:position|top|right|bottom|left)(?::|$)/.test(ok))) {
          if (typeof gc.id === 'string' && gc.id) positionedClasses.add(gc.id);
          if (typeof gc.name === 'string' && gc.name) positionedClasses.add(gc.name);
        }
      }
    }
    for (const el of json.content) {
      if (typeof el?.id === 'number') {
        el.id = String(el.id).padStart(6, '0').slice(0, 6);
      }
      // 2.0.5.14 (review): numeric parent/children refs must go through the
      // SAME zero-padded rewrite as ids. Padding id 1 → "000001" while parent
      // 1 became "1" and children [2] stayed numeric meant refs could NEVER
      // resolve — batch counted them as ghost children (burning a full retry
      // per section) and then pruned refs to elements that exist.
      if (typeof el?.parent === 'number') {
        el.parent = el.parent === 0 ? 0 : String(el.parent).padStart(6, '0').slice(0, 6);
      } else if (el?.parent === '0') {
        el.parent = 0;
      }
      if (Array.isArray(el?.children)) {
        el.children = el.children.map((c: unknown) =>
          typeof c === 'number' ? String(c).padStart(6, '0').slice(0, 6) : c,
        );
      }
      const padding = el?.settings?._padding;
      if (padding && typeof padding === 'object') {
        for (const k of Object.keys(padding)) {
          if (typeof padding[k] === 'number') {
            padding[k] = String(padding[k]);
          }
        }
      }
      // `label` drifts INTO settings when the model merges repeated siblings
      // (2026-08-31 corpus: "Card 1"/"Card 2"/"Card 3" landed inside settings).
      // Bricks reads element labels from the TOP level — lift it so the
      // structure tree shows them, then drop the misplaced copy.
      if (el?.settings && typeof el.settings.label === 'string') {
        if (typeof el.label !== 'string' || !el.label) el.label = el.settings.label;
        delete el.settings.label;
      }
      const classPositioned = Array.isArray(el?.settings?._cssGlobalClasses)
        && el.settings._cssGlobalClasses.some((ref: unknown) => typeof ref === 'string' && positionedClasses.has(ref));
      repairSettingsKeys(el?.settings, classPositioned);
      // Bricks elements carry exactly these top-level keys. The model
      // sometimes ships invention alongside them (live corpus 2026-09-01 P4:
      // "settings_shim":{} and "_settings_skip":true on the hero wrapper) —
      // inert weight Bricks ignores at best; strip to the known shape.
      // STYLE keys that landed one brace early (P14 dark section, same day:
      // "_alignItems"/"_typography" at the element TOP LEVEL) are MOVED into
      // settings instead of stripped — stripping silently deleted the card's
      // centering and the section rendered left-clamped on mobile.
      if (el && typeof el === 'object') {
        let settings: any = null;
        for (const k of Object.keys(el)) {
          if (k === 'id' || k === 'name' || k === 'parent' || k === 'children'
            || k === 'settings' || k === 'label') continue;
          if (k.startsWith('_') && !INVENTED_TOP_KEYS.has(k)) {
            if (!settings) {
              settings = el.settings && typeof el.settings === 'object' ? el.settings : (el.settings = {});
            }
            if (settings[k] === undefined) settings[k] = (el as any)[k];
          }
          delete (el as any)[k];
        }
      }
    }
    reconcileParentChild(json.content);
    if (Array.isArray(json.globalClasses)) {
      for (const gc of json.globalClasses) {
        // Same repair for class definitions: style keys one brace early on a
        // globalClass are inert (Bricks reads them from settings only), and
        // this exact shape is what the P14 dark-card centering loss looked
        // like — move them in, then drop the stray copy.
        if (gc && typeof gc === 'object') {
          let s: any = null;
          for (const k of Object.keys(gc)) {
            if (k === 'id' || k === 'name' || k === 'settings') continue;
            if (k.startsWith('_') && !INVENTED_TOP_KEYS.has(k)) {
              if (!s) {
                s = gc.settings && typeof gc.settings === 'object' ? gc.settings : (gc.settings = {});
              }
              if (s[k] === undefined) s[k] = gc[k];
            }
            delete gc[k];
          }
        }
        repairSettingsKeys(gc?.settings);
      }
    }
    stripHiddenHelpers(json);
    stripDeadInteractionCss(json);
    adoptOrphanGridClasses(json);
  }
  return json;
}

/** Settings-key drift repair (2026-09-01 live corpus, path-pack.com pricing
 *  pasted back from Bricks): the model writes border radius as a SEPARATE
 *  literal key `"_border.radius"` beside `"_border"` — Bricks only reads it
 *  nested (`_border: {radius: {...}}`, the shape our own few-shots teach),
 *  so every card/badge/button rendered square-cornered. Fold it in wherever
 *  it appears — object, shorthand string ("8" → all four sides), and
 *  breakpoint-suffixed forms (`_border.radius:mobile_portrait` folds into
 *  the valid `_border:mobile_portrait` variant); the nested definition wins
 *  if both exist. Also strips the invented pseudo-element keys
 *  `_cssCustom:before` / `_cssCustom:before_2` (not Bricks keys, pure inert
 *  weight the model emits when it wants list markers — the prompt now puts
 *  ✓ in the text itself). */
/** Invented top-level keys seen in live corpora — these look like style keys
 * (underscore-prefixed) but are model inventions, never Bricks settings, so
 * they are stripped rather than moved into settings. */
const INVENTED_TOP_KEYS = new Set(['settings_shim', '_settings_skip']);

function repairSettingsKeys(settings: any, inheritedPosition = false): void {
  if (!settings || typeof settings !== 'object') return;
  const hasPositionOrOffset = inheritedPosition
    || Object.keys(settings).some((ok) => /^_(?:position|top|right|bottom|left)(?::|$)/.test(ok));
  for (const k of Object.keys(settings)) {
    if (k.startsWith('_cssCustom:')) {
      delete settings[k];
      continue;
    }
    // 1.0.14 (A2 live corpus 2026-09-02, path-pack.com): the hero's orange
    // decorative blob shipped with "_positionTop":"-40" and
    // "_positionRight":"-40" — INVENTED keys. The real Bricks offset keys are
    // _top/_right/_bottom/_left (verified against the template library: 82
    // _position uses, zero _positionTop). Bricks discards the invented pair,
    // so the decoration ignores its offsets entirely. Map them into the real
    // keys (breakpoint suffixes included), injection-only.
    const pos = /^_(positionTop|positionRight|positionBottom|positionLeft)(?::([a-z_]+))?$/.exec(k);
    if (pos) {
      const real = '_' + pos[1]!.slice('position'.length).toLowerCase();
      const target = pos[2] ? `${real}:${pos[2]}` : real;
      if (settings[target] === undefined) settings[target] = settings[k];
      delete settings[k];
      continue;
    }
    // 1.0.39 (live CNC JSON `bmn00e`/`bmn00f`): bare offset keys `top`/`right`/
    // `bottom`/`left` (and `:bp` variants) alongside `_position` or `_top`..
    // `_left` — Bricks only reads underscore-prefixed `_top`/`_right`/`_bottom`/`_left`.
    const bareOff = /^(top|right|bottom|left)(?::(tablet_landscape|tablet_portrait|mobile_landscape|mobile_portrait))?$/.exec(k);
    if (bareOff && hasPositionOrOffset && (typeof settings[k] === 'string' || typeof settings[k] === 'number')) {
      const target = bareOff[2] ? `_${bareOff[1]}:${bareOff[2]}` : `_${bareOff[1]}`;
      if (settings[target] === undefined) settings[target] = String(settings[k]);
      delete settings[k];
      continue;
    }
    // 1.0.39 (live CNC JSON): `_minHeight` (and `:bp` variants) → Bricks' `_heightMin`.
    const mh = /^_minHeight(?::([a-z_]+))?$/.exec(k);
    if (mh) {
      const target = mh[1] ? `_heightMin:${mh[1]}` : '_heightMin';
      if (settings[target] === undefined) settings[target] = settings[k];
      delete settings[k];
      continue;
    }
    // 1.0.10 (pro live round 2026-09-01, TaskFlow/Ember batch pages pasted
    // back from Bricks): the model spells text alignment two invented ways —
    // a flat kebab key `_text-align` (with breakpoint suffixes: the footer
    // copyright's `_text-align:mobile_landscape` never fired, so the line
    // stayed left on mobile) and camelCase `_textAlign` (Ember hero
    // container). Bricks only reads it nested
    // (`_typography: { "text-align": ... }`); fold both in, breakpoint
    // variants into `_typography:<bp>`, nested definition wins.
    // 1.0.16 (A4 live corpus 2026-09-02): the navbar's burger show/hide
    // mechanism shipped as CSS property names WITHOUT the leading
    // underscore — "display":"none" at base + "display:mobile_landscape":
    // "block" on the burger, "display:mobile_landscape":"none" on the nav
    // links. Bricks reads only _display (the rare non-underscore settings
    // are things like text/tag/iconSize — display is never one), so the
    // whole mechanism was inert: the burger showed on DESKTOP (the navbar
    // "designed like a mobile navbar" report) and the link row never hid on
    // phones (page-wide horizontal overflow). Map display[:bp] to
    // _display[:bp], injection-only, real key wins.
    const disp = /^display(?::(tablet_landscape|tablet_portrait|mobile_landscape|mobile_portrait))?$/.exec(k);
    if (disp && (typeof settings[k] === 'string' || typeof settings[k] === 'number')) {
      // 1.0.17 (review P1): folding a LONE bare "display":"none" on a
      // text-bearing element activated permanent hiding — pre-fold the bare
      // key was inert and the content merely leaked visible (the A1
      // fake-accordion defect family), post-fold it became a real _display
      // the paste can never undo (no JavaScript runs to show it again).
      // Same philosophy as stripDeadInteractionCss: content hidden with no
      // companion show rule is unreachable content — drop the key. A none
      // WITH a show rule (the A4 burger: base none + mobile "block") keeps
      // folding; non-text elements (nav links, decorations) fold as-is.
      const val = String(settings[k]).trim().toLowerCase();
      const hasShowRule = Object.keys(settings).some((other) => {
        if (other === k) return false;
        const m = /^(?:_?display)(?::(?:tablet_landscape|tablet_portrait|mobile_landscape|mobile_portrait))?$/.exec(other);
        if (!m) return false;
        const v = settings[other];
        return typeof v === 'string' && v.trim().toLowerCase() !== 'none';
      });
      if (val === 'none' && !hasShowRule && typeof settings.text === 'string' && settings.text.trim()) {
        delete settings[k];
        continue;
      }
      const targetKey = disp[1] ? `_display:${disp[1]}` : '_display';
      if (settings[targetKey] === undefined) settings[targetKey] = String(settings[k]);
      delete settings[k];
      continue;
    }
    const ta = /^_text-align(?::([a-z_]+))?$/.exec(k) || /^_textAlign(?::([a-z_]+))?$/.exec(k);
    if (ta && (typeof settings[k] === 'string' || typeof settings[k] === 'number')) {
      const targetKey = ta[1] ? `_typography:${ta[1]}` : '_typography';
      const typo = settings[targetKey] && typeof settings[targetKey] === 'object'
        ? settings[targetKey]
        : (settings[targetKey] = {});
      if (typo['text-align'] === undefined) typo['text-align'] = String(settings[k]);
      delete settings[k];
      continue;
    }
    // Same corpus: `_maxWidth` on the Ember hero container — the Bricks key
    // is `_widthMax`, so the 900px cap never applied as written.
    if (k === '_maxWidth') {
      if (settings._widthMax === undefined) settings._widthMax = settings[k];
      delete settings[k];
      continue;
    }
    const m = /^_border\.radius(?::([a-z_]+))?$/.exec(k);
    if (!m) continue;
    const targetKey = m[1] ? `_border:${m[1]}` : '_border';
    const val = settings[k];
    let radius: unknown = val;
    if (typeof val === 'string' || typeof val === 'number') {
      const s = String(val);
      radius = { top: s, right: s, bottom: s, left: s };
    }
    if (radius && typeof radius === 'object') {
      const border = settings[targetKey] && typeof settings[targetKey] === 'object'
        ? settings[targetKey]
        : (settings[targetKey] = {});
      if (!border.radius || typeof border.radius !== 'object') border.radius = radius;
    }
    delete settings[k];
  }

  // 1.0.14 (A3 live corpus 2026-09-02, synthwave pricing): the mirror image
  // of the one-brace-EARLY drift 1.0.9 fixed — style keys nested one brace
  // too DEEP, INSIDE a sibling style-group object. The highlight tier wrote
  // `_background:{color:{…}, _boxShadow:"0 0 24px …", _cssCustom:"order:-1;"}`
  // and the divider wrote `_background:{color:{…}, _margin:{…}}` — Bricks
  // reads subkeys of a style group only (color/width/radius/…, none of which
  // ever start with "_"), so the trapped keys silently vanish: no glow, no
  // order, no spacing. Real subkeys are never underscore-prefixed, so any
  // `_x` key found inside a style-group object is misplaced by definition.
  // Lift it to the settings top level (same-suffixed breakpoint variant when
  // the group itself is suffixed); a pre-existing top-level key wins.
  const GROUP_KEY = /^_[A-Za-z0-9]+(?::(tablet_landscape|tablet_portrait|mobile_landscape|mobile_portrait))?$/;
  for (const k of Object.keys(settings)) {
    if (!GROUP_KEY.test(k)) continue;
    const group = settings[k];
    if (!group || typeof group !== 'object' || Array.isArray(group)) continue;
    const suffix = GROUP_KEY.exec(k)![1];
    for (const sub of Object.keys(group)) {
      if (!sub.startsWith('_')) continue;
      const target = suffix ? `${sub}:${suffix}` : sub;
      if (settings[target] === undefined) settings[target] = group[sub];
      delete group[sub];
    }
    // Same corpus, second defect on the same objects: `_border.width` written
    // as "0.1rem"/"0.2rem" (our own prompt line taught "0.2rem" — fixed
    // there too). _border.width is a unitless px field like _gridGap
    // (1.0.8's "24" not "1.5rem"): a unit-suffixed value renders no border
    // at all, which is how the pricing page shipped with bare side cards
    // next to a highlighted one. rem→px at the 16px root, px suffix stripped.
    if (/^_border(?::[a-z_]+)?$/.test(k) && group && typeof group === 'object') {
      const w = group.width;
      if (typeof w === 'string') group.width = normalizeUnitlessPx(w);
      else if (w && typeof w === 'object') {
        for (const side of Object.keys(w)) {
          w[side] = normalizeUnitlessPx(w[side]);
        }
      }
    }
    // Same corpus, third defect: `_background.color.raw` carrying a
    // linear-gradient(). CSS background-color REJECTS gradients — the whole
    // declaration is dropped, the section/card renders transparent, and a
    // dark-themed page shows white behind white text (the "pricing renders
    // washed out" screenshot). Move the gradient to _cssCustom as
    // background-image — written here as a BARE transport form; the page-level
    // pass in repairResponsive (1.0.23) wraps every bare _cssCustom body into
    // a complete `.class { … }` rule, because Bricks emits the string
    // verbatim and a bare declaration never renders; the invalid color.raw
    // is removed. Base form only — breakpoint-suffixed gradients are rare
    // and _cssCustom:<bp> is not a verified key, so those are left alone.
    if (k === '_background' && group && typeof group === 'object') {
      const raw = group?.color?.raw;
      if (typeof raw === 'string' && /^\s*(linear|radial|conic)-gradient\(/i.test(raw)) {
        const existing = typeof settings._cssCustom === 'string' ? settings._cssCustom : '';
        const base = existing ? existing.replace(/;\s*$/, '') + ';' : '';
        settings._cssCustom = base + `background-image: ${raw.trim()};`;
        delete group.color.raw;
        if (group.color && Object.keys(group.color).length === 0) delete group.color;
      }
    }
    // 1.0.39 (live CNC JSON `bmn00d`): flat `_boxShadow: { x, y, blur, spread, color }`
    // → Bricks v2 structured `{ values: { offsetX, offsetY, blur, spread }, color }`.
    if (/^_boxShadow(?::[a-z_]+)?$/.test(k) && group && typeof group === 'object' && !('values' in group)) {
      if ('x' in group || 'y' in group || 'offsetX' in group || 'offsetY' in group || 'blur' in group || 'spread' in group) {
        const vals: Record<string, string> = {};
        const ox = group.offsetX ?? group.x;
        const oy = group.offsetY ?? group.y;
        if (ox !== undefined) vals.offsetX = String(normalizeUnitlessPx(String(ox)));
        if (oy !== undefined) vals.offsetY = String(normalizeUnitlessPx(String(oy)));
        if (group.blur !== undefined) vals.blur = String(normalizeUnitlessPx(String(group.blur)));
        if (group.spread !== undefined) vals.spread = String(normalizeUnitlessPx(String(group.spread)));
        const next: Record<string, any> = { values: vals };
        if (group.color !== undefined) next.color = group.color;
        if (group.inset !== undefined) next.inset = group.inset;
        settings[k] = next;
      }
    }
  }
  // 1.0.39 (live CNC JSON `bmn00r`): missing `#` on hex color objects
  // (`{ hex: "17242c" }` → `{ hex: "#17242c" }`). Walk color-bearing subtrees.
  normalizeHexColors(settings);
}

/** Add a missing leading `#` to 3/4/6/8-digit hex strings inside Bricks color objects. */
function normalizeHexColors(node: any, depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 5) return;
  if (Array.isArray(node)) {
    for (const item of node) normalizeHexColors(item, depth + 1);
    return;
  }
  if (typeof node.hex === 'string') {
    const t = node.hex.trim();
    if (/^(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(t)) {
      node.hex = `#${t}`;
    }
  }
  for (const v of Object.values(node)) {
    if (v && typeof v === 'object') normalizeHexColors(v, depth + 1);
  }
}

/** Normalize a value that must be a unitless px number in Bricks (_gridGap,
 *  _border.width): "2px" → "2", "0.1rem" → "1.6" (16px root). Values with
 *  var()/calc()/% or any other shape are returned untouched — a wrong
 *  conversion would fabricate a style the model never wrote. */
function normalizeUnitlessPx(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const s = value.trim();
  let m = /^(-?\d+(?:\.\d+)?)px$/i.exec(s);
  if (m) return m[1]!;
  m = /^(-?\d+(?:\.\d+)?)rem$/i.exec(s);
  if (m) return String(Math.round(parseFloat(m[1]!) * 16 * 10) / 10);
  return value;
}

/** Drop hidden glyph-helper elements (same corpus): the model wanted ✓
 *  feature markers, failed via `_cssCustom` pseudo keys, and ALSO emitted
 *  hidden text elements ("✓", ".") whose `_display:"none"` did not take
 *  effect in Bricks — they rendered as stray glyphs below the CTA buttons.
 *  A leaf element whose entire text is ≤3 chars and whose display is none
 *  (inline or via a class) is junk with no design intent — drop it from
 *  content and from its parent's children. Anything with real content,
 *  children, or visibility stays. Elements with duplicate or missing ids
 *  are never considered: keying drops by id there could delete an innocent
 *  real element that shares the id (review 2026-09-01) — the validator
 *  reports those loudly instead. Class refs resolve by id first; a ref
 *  that IS an existing class id only counts as hidden when THAT class is
 *  hidden (name matching stays as the fallback for the name-in-refs drift,
 *  so a hidden class's NAME cannot shadow a visible class's id). */
function stripHiddenHelpers(json: any): void {
  if (!Array.isArray(json?.content)) return;
  const classes = Array.isArray(json.globalClasses) ? json.globalClasses : [];
  const allIds = new Set<string>();
  for (const gc of classes) {
    if (typeof gc?.id === 'string' && gc.id) allIds.add(gc.id);
  }
  const hiddenIds = new Set<string>();
  const hiddenNames = new Set<string>();
  for (const gc of classes) {
    if (gc?.settings?._display === 'none') {
      if (typeof gc.id === 'string' && gc.id) hiddenIds.add(gc.id);
      if (typeof gc.name === 'string' && gc.name) hiddenNames.add(gc.name);
    }
  }
  const idCount = new Map<string, number>();
  for (const el of json.content) {
    if (!el || typeof el !== 'object' || typeof el.id !== 'string' || !el.id) continue;
    idCount.set(el.id, (idCount.get(el.id) ?? 0) + 1);
  }
  const dropped = new Set<string>();
  for (const el of json.content) {
    if (!el || typeof el !== 'object') continue;
    if (typeof el.id !== 'string' || !el.id || idCount.get(el.id) !== 1) continue;
    const text = typeof el.settings?.text === 'string' ? el.settings.text.trim() : '';
    if (!text || text.length > 3) continue;
    if (Array.isArray(el.children) && el.children.length > 0) continue;
    const ownHidden = el.settings?._display === 'none';
    const classHidden = Array.isArray(el.settings?._cssGlobalClasses)
      && el.settings._cssGlobalClasses.some((ref: unknown) => {
        if (typeof ref !== 'string') return false;
        return allIds.has(ref) ? hiddenIds.has(ref) : hiddenNames.has(ref);
      });
    // 1.0.16 (A1 live corpus 2026-09-02): the fake-accordion FAQ shipped a
    // "+" and a "−" text span beside EVERY question — the toggle icons of an
    // interaction that cannot exist in a paste (no JavaScript runs), so they
    // rendered as stray glyphs whether or not the model hid them. A leaf
    // element whose entire text is toggle punctuation is junk the same way a
    // hidden ✓ helper is.
    // 1.0.17 (review P1): en-dash/em-dash are NOT toggle glyphs — a lone "—"
    // or "–" is the standard "not included" placeholder in pricing feature
    // lists, and the 1.0.16 charset silently deleted those rows. Only the
    // real toggle punctuation remains: +, hyphen-minus, minus sign.
    const toggleGlyph = /^[+\-−]{1,3}$/.test(text);
    if (ownHidden || classHidden || toggleGlyph) dropped.add(el.id);
  }
  if (dropped.size === 0) return;
  json.content = json.content.filter((el: any) => !dropped.has(String(el?.id)));
  for (const el of json.content) {
    if (Array.isArray(el.children)) {
      el.children = el.children.filter((c: unknown) => !dropped.has(String(c)));
    }
  }
}

/** Strip dead-interaction CSS from text-bearing elements (1.0.16, A1 live
 *  corpus 2026-09-02): the fake-accordion FAQ wrote "display: none;" on every
 *  answer (defeated anyway by the same element's own _display:"flex", so the
 *  answers leaked visible in a broken half-card layout) and "cursor: pointer"
 *  on every question. A pasted Bricks section runs NO JavaScript — nothing can
 *  ever toggle, so display:none on CONTENT is always a defect (the content
 *  would be unreachable when it does apply) and pointer is a promise the
 *  section cannot keep. Both declarations are removed from _cssCustom on
 *  elements that carry text; every other declaration survives. Class-level
 *  _cssCustom is left alone — a shared class may deliberately hide
 *  decorations, and only content elements were defective live. */
function stripDeadInteractionCss(json: any): void {
  if (!Array.isArray(json?.content)) return;
  // 1.0.17 (review P2): two legitimate patterns must survive the strip.
  // (a) A declaration INSIDE @media — responsive show/hide is pure CSS and
  //     works in a paste (the 1.0.16 regex ate "@media (max-width:478px){
  //     display:none }" down to an empty rule, killing phone hiding).
  // (b) A none WITH a companion show rule in the same stylesheet
  //     (".q:hover .a{display:block}" after ".a{display:none}") — that is a
  //     working CSS-only accordion; only a LONE none is dead. cursor:pointer
  //     stays strippable everywhere on content: :hover alone cannot toggle
  //     anything.
  // The strip also now covers class-level _cssCustom, but only for classes
  // referenced by at least one text-bearing element — the same fake
  // accordion written into a globalClass (settings hoisting taught by the
  // prompt) previously sailed through untouched (review P2: class channel).
  const stripOne = (css: string): string => {
    // Split @media{...} blocks out; strip only the remainder.
    const media: string[] = [];
    const rest = css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, (m) => {
      media.push(m);
      return '';
    });
    const hasShowRule = /display\s*:\s*(?!none\b)[a-z-]+/i.test(css);
    let out = rest;
    if (!hasShowRule) {
      out = out.replace(/(?:display\s*:\s*none)\s*;?\s*/gi, '');
    }
    out = out.replace(/(?:cursor\s*:\s*pointer)\s*;?\s*/gi, '');
    // Orphaned "!important" left behind by a stripped declaration.
    out = out.replace(/(^|;)\s*!important\s*;?\s*/gi, '$1');
    return (out.replace(/\s{2,}/g, ' ').trim() + ' ' + media.join(' ')).trim();
  };
  const textClassIds = new Set<string>();
  for (const el of json.content) {
    if (!el || typeof el !== 'object') continue;
    const s = el.settings;
    if (!s || typeof s !== 'object') continue;
    const hasText = typeof s.text === 'string' && !!s.text.trim();
    if (hasText && Array.isArray(s._cssGlobalClasses)) {
      for (const ref of s._cssGlobalClasses) textClassIds.add(String(ref));
    }
    if (!hasText) continue;
    if (typeof s._cssCustom !== 'string' || !s._cssCustom) continue;
    const stripped = stripOne(s._cssCustom);
    if (!stripped) delete s._cssCustom;
    else if (stripped !== s._cssCustom) s._cssCustom = stripped;
  }
  for (const gc of json.globalClasses || []) {
    if (!gc || typeof gc !== 'object') continue;
    if (typeof gc.id !== 'string' || !textClassIds.has(gc.id)) continue;
    const s = gc.settings;
    if (!s || typeof s !== 'object' || typeof s._cssCustom !== 'string' || !s._cssCustom) continue;
    const stripped = stripOne(s._cssCustom);
    if (!stripped) delete s._cssCustom;
    else if (stripped !== s._cssCustom) s._cssCustom = stripped;
  }
}

/** Repair parent/children drift (2.0.5.10, extended 1.0.8). Parent pointers
 *  and children arrays are both model-handwritten and can disagree three
 *  ways:
 *
 *  1. An element's parent lists FEWER ids than elements declaring that
 *     parent (live corpus 2026-08-30: 14 elements declaring a parent whose
 *     children array held only the first 10) → append the missing ids.
 *  2. An element declares parent P1, but P2's children array claims it and
 *     P1's does not (live corpus 2026-09-01 P1: the "$129" heading declared
 *     the TIER as parent while the price block listed it). The old append
 *     double-mounted it — into P1's children AND left in P2's — so Bricks
 *     rendered the price twice, once below the CTA. When exactly one other
 *     element claims the id, that claim is the model's real intent: repoint
 *     the parent to the claimant instead of appending.
 *  3. An id listed in the children of an element that is not its (final)
 *     parent, or listed twice in one array (1.0.8): a child slot exists in
 *     exactly one parent — strip the rest, dedupe within each array. */
function reconcileParentChild(content: any[]): void {
  const byId = new Map<string, any>();
  for (const el of content) {
    if (el && (typeof el.id === 'string' || typeof el.id === 'number')) {
      byId.set(String(el.id), el);
    }
  }
  // Claim map from the ORIGINAL children arrays — evidence for case 2.
  const claims = new Map<string, any[]>();
  for (const el of content) {
    if (!el || !Array.isArray(el.children)) continue;
    for (const c of el.children) {
      const k = String(c);
      const list = claims.get(k);
      if (list) list.push(el);
      else claims.set(k, [el]);
    }
  }
  for (const el of content) {
    if (!el || el.parent === undefined || el.parent === 0 || el.parent === '0') continue;
    const parent = byId.get(String(el.parent));
    if (!parent) continue; // orphan — the validator reports it, coaching covers it
    if (!Array.isArray(parent.children)) parent.children = [];
    if (!parent.children.some((c: any) => String(c) === String(el.id))) {
      const claimants = (claims.get(String(el.id)) ?? []).filter((q: any) => q !== parent && q !== el);
      if (claimants.length === 1) el.parent = claimants[0].id;
      else parent.children.push(el.id);
    }
  }
  // Case 3: one child slot per element. Unknown ids are left for the
  // validator; ids whose element lives under a different parent are stripped
  // from this list, and a repeated id keeps only its first slot.
  for (const el of content) {
    if (!el || !Array.isArray(el.children)) continue;
    const seen = new Set<string>();
    el.children = el.children.filter((c: any) => {
      const k = String(c);
      const child = byId.get(k);
      if (child && String(child.parent) !== String(el.id)) return false;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
}

/** Adopt an orphaned ACSS grid class onto the one wrapper it was meant for
 *  (1.0.8, live corpus 2026-09-01 P4): the model defined
 *  `acss_import_grid--auto-1-2` — and a two-column wrapper class — in
 *  globalClasses but attached NEITHER to the wrapper element, so the hero
 *  rendered one stacked column on desktop. When exactly one unreferenced
 *  grid class's track count matches exactly one layout-less wrapper's child
 *  count, attach it — the responsive pass downstream materializes the full
 *  column cascade from the reference. Anything ambiguous stays untouched;
 *  leftover unreferenced classes are the validator's to report. */
function adoptOrphanGridClasses(json: any): void {
  if (!Array.isArray(json?.content) || !Array.isArray(json?.globalClasses)) return;
  const byId = new Map<string, any>();
  for (const el of json.content) {
    if (el && typeof el.id === 'string') byId.set(el.id, el);
  }
  const resolvableKids = (el: any): number =>
    Array.isArray(el?.children) ? el.children.filter((c: any) => byId.has(String(c))).length : 0;
  // Grid classes nothing references.
  const referenced = new Set<string>();
  for (const el of json.content) {
    const cls = el?.settings?._cssGlobalClasses;
    if (!Array.isArray(cls)) continue;
    for (const c of cls) referenced.add(String(c));
  }
  const orphanGrids: [string, number][] = [];
  for (const gc of json.globalClasses) {
    const id = String(gc?.id ?? '');
    if (referenced.has(id)) continue;
    const n = acssGridTrackCount(id);
    if (n !== null) orphanGrids.push([id, n]);
  }
  if (orphanGrids.length === 0) return;
  // Wrappers with no layout of their own: no display/direction/grid-template
  // settings, no grid class reference, holding 2+ resolvable children.
  const candidates = json.content.filter((el: any) => {
    if (!el || (el.name !== 'block' && el.name !== 'container' && el.name !== 'div')) return false;
    const cls = Array.isArray(el.settings?._cssGlobalClasses) ? el.settings._cssGlobalClasses : [];
    if (cls.some((c: any) => acssGridTrackCount(String(c)) !== null)) return false;
    for (const k of Object.keys(el.settings ?? {})) {
      if (k === '_display' || k === '_direction' || k.startsWith('_gridTemplateColumns')) return false;
    }
    return resolvableKids(el) >= 2;
  });
  const adopted = new Set<any>();
  for (const [gridId, n] of orphanGrids) {
    const matching = candidates.filter((el: any) => !adopted.has(el) && resolvableKids(el) === n);
    if (matching.length !== 1) continue;
    const wrapper = matching[0];
    if (!wrapper.settings || typeof wrapper.settings !== 'object') wrapper.settings = {};
    if (!Array.isArray(wrapper.settings._cssGlobalClasses)) wrapper.settings._cssGlobalClasses = [];
    wrapper.settings._cssGlobalClasses.push(gridId);
    adopted.add(wrapper);
  }
}


/** Normalize top-level shape drift: the model returned VALID JSON whose
 *  `content` is not an array (MiniMax M-series observed in the wild, 2026-08).
 *  Only fires when the shape is already wrong, so a valid document passes
 *  through untouched. When nothing matches, the document is returned as-is
 *  and validation rejects it loudly — with the full-payload display in the
 *  panel, a miss here is diagnosable, never silent. */
function coerceContentShape(json: any): any {
  // 1. Bare array of elements at the top level.
  if (Array.isArray(json)) return { content: json };
  if (!json || typeof json !== 'object') return json;
  if (Array.isArray(json.content)) return json;

  // 2. One level of wrapper — {result|data|output|response|page:{content:[…]}}.
  for (const k of ['result', 'data', 'output', 'response', 'page']) {
    const v = json[k];
    if (v && typeof v === 'object' && Array.isArray(v.content)) {
      return { content: v.content, globalClasses: v.globalClasses ?? json.globalClasses };
    }
  }

  // 3. The array landed under a sibling key — {sections:[…]}.
  if (json.content === undefined) {
    for (const k of ['sections', 'elements', 'items', 'blocks']) {
      if (Array.isArray(json[k])) {
        return { content: json[k], globalClasses: json.globalClasses };
      }
    }
  }

  // 4. Double-encoded — content is a STRING holding the real JSON.
  if (typeof json.content === 'string' && json.content.trim().startsWith('{')) {
    try {
      const inner = JSON.parse(json.content);
      const shaped = Array.isArray(inner) ? { content: inner } : inner;
      if (Array.isArray(shaped?.content)) {
        return { content: shaped.content, globalClasses: shaped.globalClasses ?? json.globalClasses };
      }
    } catch {
      // Not JSON after all — fall through and let validation reject loudly.
    }
  }

  // 5. A single section/element object instead of the array — wrap it.
  const c = json.content;
  if (c && typeof c === 'object') {
    if (typeof c.id === 'string' && typeof c.name === 'string') {
      return { content: [c], globalClasses: json.globalClasses };
    }
    for (const k of ['elements', 'children', 'sections']) {
      if (Array.isArray(c[k])) {
        return { content: c[k], globalClasses: c.globalClasses ?? json.globalClasses };
      }
    }
  }
  return json;
}
