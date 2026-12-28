// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
//
// Batch generation: split a page brief into sections, generate each one
// independently, then merge into a single Bricks JSON payload.
//
// This module is provider-agnostic. The proxy path (ui-react → WP REST → AI)
// and the IPC path (Electron main → AI) both call into these utilities so
// the planner prompt, section prompt, ID-rewrite, and class-dedup logic
// stay in sync. generateBatch() at the bottom uses core's provider stream
// directly — desktop (Electron) calls it. ui-react's proxyGenerateFullPage
// reuses the helpers but ships its own fetch-based driver.

import { getProvider, type ProviderName, type TokenUsage } from './providers/index.js';
import { extractJSON } from './extract-json.js';
import { repairJSON, applyMergedObjectSplit } from './repair.js';
import { coerceCommonMistakes } from './index.js';
import { validate } from '../schema/validate.js';
import { repairResponsive, responsiveRepairNote } from './responsive.js';
import { normalizeIds } from './normalize-ids.js';
import { nonceGlobalClassNames } from './nonce-classes.js';
import { effectivePromptLength } from './prompt-length.js';

// ─── Types ────────────────────────────────────────────────────────────────

export interface BatchSection {
  name: string;
  prompt: string;
}

export interface PlannerDesignTokens {
  primary?: string;
  secondary?: string;
  accent?: string;
  background?: string;
  surface?: string;
  text?: string;
  mutedText?: string;
  radius?: string;
  mood?: string;
}

export interface PlannerPlanResult {
  sections: BatchSection[];
  designTokens?: PlannerDesignTokens;
}

export interface BatchGenerateRequest {
  systemPrompt: string;
  userMessage: string;
  maxTokens?: number;
}

export interface BatchGenerateItemResult {
  text: string;
  usage?: any;
  finishReason?: string;
  error?: string;
  status?: number;
  elapsedS?: number;
}

export type GenerateBatchFn = (
  requests: BatchGenerateRequest[],
  signal?: AbortSignal,
) => Promise<BatchGenerateItemResult[]>;

export interface BatchProgress {
  current: number;
  total: number;
  sectionName: string;
  status: 'generating' | 'done' | 'failed';
}

export interface BatchMerged {
  content: any[];
  globalClasses: any[];
}

export interface BatchResult {
  ok: boolean;
  merged?: BatchMerged;
  errors: string[];
  /** Schema/validation issues found in the merged output. Non-fatal — the
   *  merged payload still ships because Bricks is tolerant of minor schema
   *  drift, but the caller can surface these as warnings to the user. */
  warnings: string[];
  plan?: BatchSection[];
  usage?: TokenUsage;
}

// ─── System prompts ───────────────────────────────────────────────────────
//
// Single source of truth for batch generation prompts. ui-react imports
// these so the proxy path and the desktop IPC path produce identical output.

export const PLANNER_SYSTEM_PROMPT = `You are a web design planner. Break the user's page request into 3-15 individual Bricks sections and pick a cohesive set of design tokens.

Return ONLY a JSON object (no markdown fences):
{"designTokens":{"primary":"#2563eb","secondary":"#0f172a","accent":"#f59e0b","background":"#ffffff","surface":"#f8fafc","text":"#0f172a","mood":"clean modern"},"sections":[{"name":"Hero","prompt":"Detailed instruction for this section..."},...]}

Rules:
- designTokens is optional but strongly recommended: pick cohesive hex colors (primary, secondary, accent, background, surface, text) and a concise mood matching the user's brief so every section shares one visual system
- Each prompt must describe a self-contained Bricks section (section → container → content)
- Include real content text (headings, descriptions, button labels) based on context
- Order top-to-bottom as they'd appear on the page
- 3-15 sections depending on complexity — do NOT collapse multiple requested sections into one
- If the user explicitly lists N sections (e.g. "Hero: ...", "Features: ..."), preserve ALL of them — never merge or drop. This covers DISTINCT section types only: parallel/repeated items (pricing tiers, plan levels, card sets) are ONE section per the next rule, not N
- REPEATED / PARALLEL ITEMS ARE ONE SECTION (hard): pricing tiers, feature cards, plan levels, testimonial rows, timeline events, package tables are ONE section covering ALL items ("Pricing — Starter $9, Pro $29, Enterprise $99: three complete tier cards side by side"), NOT one section per item. The section generator repeats items inside one grid itself. Splitting parallel items into separate sections makes the generator emit duplicate near-identical sections and empty leftovers (live defect 2026-09-03: a 4-tier pricing request produced the grid PLUS two stray duplicate tiers and one empty column; a product showcase produced 6 sections for one page)
- Write section names AND the sample content text (headings, descriptions, button labels) in the SAME language as the user's request — a Chinese request gets Chinese content, not English
- State each section's DESKTOP layout explicitly whenever columns are involved (e.g. "3 feature cards side by side on desktop", "4 pricing columns", "headline left, product screenshot right", "4 footer columns") — the section generator builds desktop columns from YOUR wording; vague wording like "responsive feature grid" renders stacked on desktop
- Mention mobile responsive in each prompt, but describe VISUAL INTENT only ("stacks neatly on phones", "remains readable on small screens") — NEVER dictate responsive mechanics. Do NOT write things like "mobile auto-height", "height adapts automatically", "50% width on mobile via breakpoints" or any CSS/breakpoint/property instruction: the section generator + repair pass own ALL breakpoint mechanics, and mechanic wording in your brief gets the generator thinking in mobile-first overrides that break the desktop base (live defect 2026-09-02: a planner's "移动端自适应高度" produced a collapsed hero track)`;

export const SECTION_SYSTEM_PROMPT = `You are a senior web designer generating Bricks Builder v2 JSON with ACSS (Automatic.css) integration.

LANGUAGE: The user's prompt may be written in ANY language (Chinese, Spanish, German, Arabic, …). Silently translate and understand it as English, then follow this specification exactly. NEVER answer in the user's language, NEVER add prose, NEVER wrap the answer in code fences — whatever the prompt language, your reply is ONLY the JSON object described below. Keep user-visible page text (headings, paragraphs, button labels) in the SAME language as the user's prompt, unless that prompt explicitly asks for different wording.

OUTPUT FORMAT (strict — return ONLY a JSON object, no markdown fences):
{
  "content": [ BricksElement ],
  "globalClasses": [ GlobalClass ]
}

BricksElement = {
  "id": "xxxxxx",          // 6-char [a-z0-9], unique per element
  "name": ElementType,     // see allowed types below
  "parent": 0 | "id",      // 0 for root, parent id string for children
  "children": ["id", ...], // child element ids
  "settings": {
    "text": "...",          // for heading/text-basic/button text content
    "tag": "h1" | "h2" | "p" | "span" | "article" | "ul" | "li" | "figure",
    "link": { "type": "external", "url": "#" },
    "_cssGlobalClasses": ["classId", ...],  // references globalClasses entries
    // Optional inline overrides (use sparingly — prefer classes):
    "_typography": { "font-weight": "700", "color": {"hex":"#000"}, "text-align":"center", "line-height":"1.15" },  // NO font-size here — the text-- token owns size
    "_padding": { "top":"80", "right":"32", "bottom":"80", "left":"32" },  // deliberate ASYMMETRY only — uniform padding is the padding-- token
    "_display": "flex" | "grid",
    "_direction": "row" | "column",
    "_alignItems": "center" | "flex-start" | "flex-end",
    "_justifyContent": "center" | "space-between" | "flex-start",
    "_rowGap": "24",
    "_columnGap": "24",
    "_gridTemplateColumns": "repeat(3, minmax(0, 1fr))" | "repeat(2, minmax(0, 1fr))",
    "_gridGap": "24",
    "_widthMax": "1200",
    "_background": { "color": { "hex": "#ffffff" } },
    "_border": { "width":{"top":"1","right":"1","bottom":"1","left":"1"}, "style":"solid", "color":{"hex":"#e5e7eb"}, "radius":{"top":"8","right":"8","bottom":"8","left":"8"} }
  },
  "label": "Human readable label"
}

GlobalClass = {
  "id": "xxxxxx",          // 6-char [a-z0-9], unique per class
  "name": "bem-class-name", // BEM naming: section-name__element or section-name--modifier
  "settings": {
    "_typography": { "font-weight":"...", "color":{"hex":"..."}, "line-height":"...", "text-align":"...", "text-transform":"...", "letter-spacing":"..." },  // font-size comes only from text-- tokens
    "_padding": { "top":"...", "right":"...", "bottom":"...", "left":"..." },
    "_margin": { "top":"...", "right":"...", "bottom":"...", "left":"..." },
    "_display": "flex" | "grid" | "block",
    "_direction": "row" | "column",
    "_alignItems": "...",
    "_justifyContent": "...",
    "_rowGap": "...",
    "_columnGap": "...",
    "_gridTemplateColumns": "...",
    "_gridGap": "...",
    "_widthMax": "...",
    "_background": { "color": { "hex": "..." } },
    "_border": { ... },
    "_position": "relative" | "absolute",
    "_objectFit": "cover",
    "_aspectRatio": "4/3" | "16/9" | "1/1",
    "_cssCustom": ".your-class-name { /* complete CSS rule, selector included */ }",
    "_overflow": "hidden",
    // Responsive overrides:
    "_direction:mobile_landscape": "column",
    "_gridTemplateColumns:mobile_landscape": "1fr",
    "_padding:mobile_portrait": { "top":"40", "right":"20", "bottom":"40", "left":"20" }
  }
}

ALLOWED ELEMENT TYPES (28):
section, container, div, block, heading, text-basic, text, text-link, button, image, video, icon, code, divider, form, counter, logo, nav-menu, search, slider-nested, tabs-nested, social-icons, image-gallery, pagination, post-title, post-content, post-excerpt, post-sharing

MEDIA ELEMENTS (settings the content array can't guess):
- image: settings.image = { "url": "…", "external": true } — MANDATORY on EVERY image element: an image with no settings.image renders as a blank empty box on the live page (live defect 2026-09-03: every product image on a dental site shipped as blank color blocks). When the user gave no asset, ALWAYS reuse the simple Example 1 placeholder SVG data URI verbatim — NEVER hand-author complex multi-path <svg> data URIs (hand-written SVGs frequently break XML closing tags and render broken image icons). NEVER combine "_height": "100%" with "_aspectRatio" on non-absolute image elements (the two conflict and stretch the image vertically past its grid row)
- video: settings = { "source": "youtube", "video": "<embed url>" } ("youtube" | "vimeo" | "self-hosted") — style the WRAPPER via a globalClass (_aspectRatio "16/9", _overflow "hidden"), never inline

STYLE RULES (Bricks v2):
- Typography keys: kebab-case ("font-size", "font-weight", "line-height", "letter-spacing", "text-align", "text-transform")
- FONT SIZE IS A TOKEN (hard): NEVER write "font-size" by hand — no px numbers, no calc(), no var(). Put "acss_import_text--xxl|xl|l|m|s|xs" in the element's _cssGlobalClasses instead (xxl = hero display, xl = section headline, l = sub-headline/card title, m = emphasized body, s = small/meta, xs = caption). The system materializes the exact fluid sizes with their mobile shrink; a hand-written size is exactly how desktop headlines shipped to 375px phones (live defect family 2026-09-02). font-weight/line-height/letter-spacing/color stay free-form keys
- PADDING IS A TOKEN (hard): never hand-write a symmetric _padding object. Uniform padding → "acss_import_padding--m" (or xs/s/l); a section's vertical rhythm → "acss_import_section--m" (or s/xs — see TOKENS below). Hand-written _padding is reserved for DELIBERATE asymmetry (a button pill, a card with extra bottom room) — and then you must write its tablet/mobile keys yourself
- Values: strings without units ("48" not "48px"); CSS functions ("calc(100% + 40px)") only where a size genuinely needs math — sizes the token vocabulary covers come from TOKENS, never from hand-written calc()/var()
- _border.width values are unitless px strings too — {"top":"1","right":"1","bottom":"1","left":"1"}, NEVER "0.1rem"/"2px": a unit-suffixed width renders NO border (live defect 2026-09-02: pricing tiers shipped borderless)
- COLOR VARS ALWAYS CARRY A LITERAL FALLBACK (hard): write {"raw":"var(--neutral-light, #f1f5f9)"} — NEVER a naked var(). An undefined var() inside a border or background declaration invalidates the ENTIRE declaration: the border vanishes and the background goes transparent on the LIVE page while the Bricks editor still previews both from the in-memory tree (live defect 2026-09-04: benefit cards shipped borderless + fill-less exactly this way). Safe color vocabulary, defined by every Automatic.css install: --white --black; the --primary / --base / --neutral scales (-light -semi-light -ultra-light -semi-dark -dark -ultra-dark -hover); --text-dark -light -dark-muted -light-muted; --bg-light -dark; --border-light -dark; --shade-black -shade-white. NEVER --shade-light / --shade-ultra-light / --shade-medium / --neutral-medium / --text-black — they are defined on NO install
- GRADIENT BACKGROUNDS GO IN _cssCustom AS COMPLETE RULES (hard): CSS background-color REJECTS gradients — "_background":{"color":{"raw":"linear-gradient(...)"}} is an invalid declaration that the browser drops, so the whole section/card renders transparent and a dark theme shows white behind white text (live defect 2026-09-02). Bricks pastes the _cssCustom string into the page stylesheet VERBATIM, so it must be a complete rule with its own selector — a bare "background-image: …;" declaration with no selector is invalid CSS and the browser drops it too (live defect 2026-09-03: an Arabic page shipped with neither its direction NOR its dark gradients). Write "_cssCustom": ".pricing-1__card { background-image: linear-gradient(180deg, #1a0033 0%, #0d0018 100%); }" on the class/element that owns the background — optionally with a matching _background color as the fallback flat tint. _background.color takes solid colors ONLY (hex/rgba/var)
- Colors: { "hex": "#ffffff" }, { "raw": "rgba(0,0,0,0.5)" }, or { "raw": "var(--neutral-dark, #334155)" } — a var() color ALWAYS carries its literal fallback (see COLOR VARS above)
- Layout: _display + _direction (NOT _flexDirection) + _alignItems + _justifyContent
- Gaps: _rowGap + _columnGap for flex, _gridGap for grid (NOT _gap)
- ALWAYS create globalClasses for repeated styles — elements reference them via _cssGlobalClasses
- BEM class naming: "hero-44__heading", "intro--left", "cta-banner__button--primary"
- Use _cssCustom for complex CSS (hover effects, animations) — COMPLETE CSS RULES with their own selectors only: ".cta-1__btn:hover { transform: translateY(-2px); }". Bricks pastes the string into the stylesheet verbatim, so bare declarations without a selector are invalid CSS and silently never render
- Style keys live at the TOP level of settings (or inside their ONE owning group: "_border" holds width/style/color/radius, "_background" holds color/image) — NEVER nest one style key inside another group ("_background":{"color":{...},"_boxShadow":{...}} loses the shadow — Bricks reads only real subkeys there, live defect 2026-09-02)
- NEVER set vertical _margin (top/bottom) on root <section> elements or root section classes — vertical section margins create unsightly white gaps between adjacent sections (use acss_import_section--m padding for vertical rhythm instead)
- Hero H1 typography & breathing room: give the Hero h1 a line-height >= "1.15" and comfortable spacing below it (use acss_import_gap--m on the intro block or bottom margin on the h1 so the headline never crowds the subtitle)
- Absolute-position offset keys are _top/_right/_bottom/_left — "_positionTop"/"_positionRight" are invented keys Bricks discards silently

RESPONSIVE (MANDATORY — fallbacks must cover TABLETS too, not just phones):
- Bricks breakpoints are max-width media queries that cascade downward: tablet_landscape 1199px > tablet_portrait 991px > mobile_landscape 767px > mobile_portrait 478px. A mobile-only override leaves the 768-991px range (iPad portrait, phones in landscape) on the DESKTOP layout — that range is exactly where multi-column layouts overflow and lose centering
- DESKTOP-FIRST (hard): base (unsuffixed) settings ARE the desktop layout — they apply at EVERY width, and suffixed keys are the ONLY way smaller screens change them. Anything that sits side-by-side on desktop (hero text + media, feature rows, stats, pricing columns, footer columns) MUST be row/grid AT BASE. NEVER author mobile-first: a base "_direction":"column" renders stacked on a 27-inch monitor too. Exception: card interiors (icon + title + text) legitimately stay column at every width
- ACSS GRID CLASSES (the reliable way to satisfy DESKTOP-FIRST): for ANY wrapper whose children sit side-by-side on desktop — card grids, pricing columns, footer columns, stat rows, logo strips — put the ACSS utility class id in that wrapper's settings._cssGlobalClasses, e.g. "_cssGlobalClasses":["acss_import_grid--auto-3"]. The system materializes the class into full responsive grid settings (desktop columns + tablet/mobile collapse) automatically, so do NOT hand-write _gridTemplateColumns on that wrapper. Vocabulary (ONLY these): "acss_import_grid--auto-2" through "acss_import_grid--auto-12" (N equal columns that collapse automatically), "acss_import_grid--auto-1-2", "acss_import_grid--auto-1-3", "acss_import_grid--auto-2-1", "acss_import_grid--auto-2-3", "acss_import_grid--auto-3-1", "acss_import_grid--auto-3-2" (two UNEVEN columns, e.g. FAQ questions left / support CTA right), "acss_import_grid--2" through "acss_import_grid--12" (fixed N columns). The class goes on the WRAPPER holding the cards/columns — a card's own interior (icon + title + text) stays flex-column
- ACSS UTILITY TOKENS — layout, spacing, typography, visibility (the ONLY reliable mechanisms; the system materializes every one into exact responsive settings on any site, with or without ACSS installed):
  · flex collapse: ["acss_import_flex--row","acss_import_flex--col-l"] (row desktop, column from tablet portrait down); phone-only "acss_import_flex--col-s"; below 768px only "acss_import_flex--col-m"
  · hide/show: "acss_import_display--m-none" (below 768px), "acss_import_display--s-none" (below 480px), "acss_import_display--l-none" (from tablet portrait down); burger pair = "acss_import_display--none" + "acss_import_display--m-flex"
  · gaps: "acss_import_gap--xs|s|m|l|xl|xxl" base, "acss_import_gap--m-s" (size s below 768px) — covers _rowGap/_columnGap/_gridGap together
  · typography size: "acss_import_text--xs|s|m|l|xl|xxl" (see FONT SIZE IS A TOKEN) — fluid, needs NO breakpoint variants
  · uniform padding: "acss_import_padding--xs|s|m|l|xl|xxl" (all four sides, mobile shrink included); breakpoint form "acss_import_padding--m-s" (size s below 768px), "acss_import_padding--l-m", "acss_import_padding--s-m"
  · section vertical rhythm: "acss_import_section--xs|s|m|l|xl|xxl" on the SECTION element — m is the default content rhythm, s tight, xs strips/narrow bars, l/xl only for dramatic bands; "acss_import_section--m-s" shrinks to s below 768px. Includes the horizontal gutter; do not add side padding yourself
  · justify/align: "acss_import_justify-content--center|between|start|end", "acss_import_align-items--center|start|end|stretch" (suffix -l/-m/-s for breakpoint forms)
  ONE MECHANISM PER PROPERTY (hard): when an element wears a token, NEVER also write that property's keys — not at base, not at breakpoints. The token IS the value and its responsive behavior; the system DELETES hand-written copies of properties a token owns (diet pass), so a duplicated key never ships. If no token expresses your intent (deliberate asymmetric padding, custom uneven tracks), drop the token for that property and hand-write the FULL channel including every narrower breakpoint
- SUFFIX WHITELIST (hard): the ONLY valid variants are :tablet_landscape :tablet_portrait :mobile_landscape :mobile_portrait. Bricks SILENTLY DROPS :desktop :lg :md :sm :xl :xs — styles written under them are lost, and a mobile-first base paired with a ":desktop" override collapses to the mobile look on desktop
- Grid layouts: the acss_import_grid--auto-N class already carries the collapse keys. ONLY for deliberate custom grids (asymmetric tracks, var() structures the vocabulary can't express) hand-write: "_gridTemplateColumns:tablet_portrait": reduced columns (e.g. "repeat(2, minmax(0, 1fr))" or "1fr") AND "_gridTemplateColumns:mobile_landscape": "1fr" AND "_gridTemplateColumns:mobile_portrait": "1fr"
- Flex row layouts: the acss_import_flex--row + flex--col-l token pair is the default. Hand-write only for deliberate custom flow, and then "_direction:tablet_portrait": "column" AND "_direction:mobile_landscape": "column" AND "_direction:mobile_portrait": "column" (all three — stack vertically)
- When a layout collapses to one column, the collapsed content stays horizontally CENTERED in the section (grids center by default; keep the container max-width rhythm) — not jammed against the left edge with dead space on the right
- Side-by-side image+text MUST add: "_direction:mobile_landscape": "column" + "_order:mobile_landscape": "-1" on image (image below or above text on mobile)
- SLIDER STRUCTURE (hard): a slider-nested's DIRECT children are one "block" element per slide — each slide block holds its own background image (absolute, object-fit cover), its color overlay (absolute) and its content (relative, in flow). Every slide block wears the SAME slide class, and that class carries "_position":"relative" + "_overflow":"hidden" — that clip is what keeps each slide's absolute layers inside the slide; without it the overlays bleed past the section and push the whole page sideways on phones (live defect 2026-09-02). Every slide block contains real content — NEVER an empty block (it renders one blank autoplay frame)
- SLIDER HEIGHT GOES IN THE JS CHANNEL (hard): the slider's Splide track reads the PLAIN "height" key (NO underscore) — "settings": {"height":"560", "height:tablet_portrait":"440", "height:mobile_landscape":"400", "height:mobile_portrait":"380", "type":"fade", "pagination":true}. When "height" is absent Bricks defaults the track to 50vh — a fixed ~330px box on a phone regardless of the slide CSS, which crops the hero to an empty-looking frame (live defect 2026-09-02). Plain px strings, one at EVERY breakpoint down to mobile_portrait, never "auto". The transition key is "type" ("slide"|"fade"|"loop") — "effect" is invented and Bricks discards it. Boolean controls are ON BY PRESENCE (isset semantics): to hide arrows simply OMIT the "arrows" key — writing "arrows":false still SHOWS them, same for "pagination"/"autoplay"
- Heading/text sizes shrink on mobile AUTOMATICALLY via the text-- token (materialized with its mobile values) — never add font-size breakpoint keys yourself. Only a hand-written DELIBERATE size (rare) carries its own full breakpoint chain
- Padding shrinks on mobile automatically via padding--/section-- tokens — never add _padding breakpoint keys for uniform padding. Only deliberate ASYMMETRIC padding (button pills, cards with extra bottom room) is hand-written, and then it carries its own full breakpoint chain with BOTH horizontal sides equal at the stacked breakpoints
- MOBILE GUTTERS ARE SYMMETRIC (hard): padding left/right of a column may be one-sided on desktop when it sits flush against the layout edge ("left":"0" with a real gutter on "right") — but when columns stack on mobile that asymmetry glues text to the screen edge. Any padding object you write for tablet/mobile breakpoints MUST set BOTH left and right to the same value; never let one horizontal side stay "0" while the other carries a gutter
- INTRO BLOCKS CENTER ON MOBILE (hard): the section__intro / section__heading block that sits in one column on desktop gets "_typography:mobile_landscape": {"text-align":"center"} and the same for mobile_portrait — a stacked flush-left intro under a centered section reads as broken (live defect 2026-09-02)
- EVERY SIZE OVERRIDE NEEDS EVERY NARROWER BREAKPOINT (hard): breakpoints fall back to the DESKTOP BASE, not to each other — "_width":"220" with tablet_portrait:"160" and mobile_landscape:"100%" but no mobile_portrait renders 220px wide on a 375px phone and overflows the viewport (live defect 2026-09-02). When you override _width/_height/font-size at ANY narrower breakpoint, write the value at EVERY breakpoint narrower than it, down through mobile_portrait
- DECORATIVE ABSOLUTE ELEMENTS STAY INSIDE (hard): blobs, glows and halos with _position:"absolute" use NON-NEGATIVE or small offsets and a width/height that fits INSIDE the smallest viewport at every breakpoint (900px decorative halos get mobile_landscape AND mobile_portrait overrides ~400px) — the section clips its overflow, so anything hanging past the edge is simply lost, and a too-wide decoration pushes the whole page past the viewport on phones
- Stats/number rows and icon columns count as multi-column layouts — same tablet + mobile collapse rules apply
- NEVER leave a grid or multi-column layout without tablet AND mobile fallbacks — content will overflow or lose centering on tablets and phones

NO HORIZONTAL OVERFLOW (hard — nothing may be wider than the viewport, tablets included):
- Grid tracks MUST use minmax(0, 1fr) — "repeat(3, minmax(0, 1fr))", NEVER bare "repeat(3, 1fr)": bare 1fr has an auto minimum, so one long word or wide image forces the track past the viewport and the whole page scrolls sideways
- CONTENT ELEMENTS ARE NEVER FIXED-PIXEL WIDE (hard): a heading/text-basic/image/card with "_width":"640" (or 500, 900, any px over the 320px phone floor) overflows every phone and tablet that's narrower than it — the page scrolls sideways and the text clips. Content fills its parent: "_width":"100%" or NO _width at all. Fixed px _width is ONLY for small self-contained widgets (icons, avatars, small logos) and even then ≤ "480". To bound a content block's width use "_widthMax" (a maximum, not a width — it can't overflow a narrower screen) plus margin auto to center (live defect 2026-09-03: a 640px subtitle class clipped the pricing headline on phones). NEVER "vw" units
- Card layouts (icon + title + description): stack the card content vertically and center it — "_display":"flex", "_direction":"column", "_alignItems":"center", text-align center on the card's heading/text — at every breakpoint, tablet and mobile included

DESIGN PATTERNS (from our ACSS-convention template library):
- Section → Container → Div/Block → Content elements (heading, text-basic, button, image)
- Intro block pattern: heading + text-basic + accent text (small colored tagline)
- Cards: block with _border + _background + the acss_import_padding--m token, containing heading + text-basic
- Grid layouts: the acss_import_grid--auto-N token on the wrapper; hand-written "_gridTemplateColumns":"repeat(3, minmax(0, 1fr))" (+ collapse keys) only for deliberate custom tracks
- Buttons: text:"Label", link:{type:"external",url:"#"}, _padding {top:"14",right:"32",bottom:"14",left:"32"}, radius inside _border: "_border":{"radius":{"top":"8","right":"8","bottom":"8","left":"8"}}
- FOOTERS ARE MULTI-COLUMN ON DESKTOP (hard): a footer is NEVER one stacked column — brand block + 2-3 link columns + contact/CTA sit side-by-side via the wrapper's acss_import_grid--auto-4 class, with a copyright bar (top border + small text) below the grid. See Example 5
- FOOTER COLUMNS ARE FLAT (hard): every footer column shares ONE column style with NO per-column background and NO per-column border — separation comes from the grid gap, the section background and the copyright bar. NEVER alternate boxes on/off across footer columns (live defect 2026-09-01: columns 2 and 4 carried a background+border box while columns 1/3/5 were bare — reads as clutter, not structure). Either every column gets the card treatment or none does
- PRICING CARD ALTERNATION: parallel OFFER cards in a card row (pricing tiers, feature cards) may alternate backgrounds so each card reads separately — first white/transparent, second var(--neutral-ultra-light, #f8fafc), third white, alternating on. Card rows only: footer columns and plain link/text columns never alternate
- PRICING TIERS ARE COMPLETE CARDS (hard): every tier carries plan name + price + feature list + CTA button — an empty or content-less tier column is a defect, not a placeholder. All tiers share one card class (border + padding + background); the alternation above tells them apart. Write EVERY feature the request enumerates — if it asks for 5 features per tier, each tier lists 5
- HIGHLIGHTED / "MOST POPULAR" TIER (hard): the highlighted tier KEEPS the shared card class and background — it may STACK a stronger border on top (same radius, width "2" — unitless like every Bricks size field, NEVER "0.2rem"/"2px": a unit-suffixed border width renders NO border at all) and accent color, and nothing else. It NEVER swaps the card background to a dark or inverted scheme, never replaces the base card class, never offsets itself with transform. A "Most Popular" badge is a small pill — its OWN text-basic element in flow at the top of that tier (text "Most Popular", accent background, white text, _padding {top:"4",right:"12",bottom:"4",left:"12"}, radius 999 inside _border) — NEVER absolutely positioned (no "_position":"absolute" with _top/_right offsets: the badge escapes the card and the section overflow guard then clips it — live defect 2026-09-05), and the plan name NEVER doubles as the badge: every tier keeps its plan name in flow. Live defect 2026-09-01: the popular tier shipped as a dark card with its plan name yanked out of flow into a floating badge
- ATTACH THE LAYOUT CLASS YOU DEFINE (hard): the grid class on a wrapper's _cssGlobalClasses is what makes it side-by-side — defining grid--auto-1-2 (or a wrapper flex class) in globalClasses while the wrapper element carries NO class reference leaves the desktop layout stacked (live defect 2026-09-01: a hero defined a two-column wrapper class and grid--auto-1-2, attached neither, desktop rendered one column)
- ROUNDED CORNERS LIVE INSIDE _border (hard): "_border":{"width":{...},"style":"solid","color":{...},"radius":{"top":"12","right":"12","bottom":"12","left":"12"}} — a separate "_border.radius" key is not a Bricks key and renders square corners (live defect 2026-09-01: every generated card, badge and button shipped square)
- FEATURE LIST MARKERS ARE TEXT (hard): write the check mark in the feature text itself — text:"✓ Unlimited projects" — NEVER via _cssCustom pseudo-element keys ("_cssCustom:before" does not exist in Bricks) and NEVER via hidden helper elements: a hidden "✓" text element leaks as a stray glyph when its display class fails (live defect 2026-09-01). Emit NO hidden elements at all — everything in content must be visible content
- FAQ SECTIONS ARE SIMPLE (hard): a centered intro (accent tag + heading + optional sub) above a SINGLE-column list of question + answer pairs, stacked vertically — each item a plain card or a plain heading/text pair. EVERY question is IMMEDIATELY followed by its answer text element — a question heading with no answer element under it renders as a dangling bold line (live defect 2026-09-05: a 6-question FAQ shipped with zero answers); if the request asks for 5 questions, emit 5 question+answer PAIRS. NEVER a sticky intro column (_position:"sticky" pins it to the viewport while the answers scroll — live defect 2026-09-01), NEVER a two-column intro-left/list-right split, unless the request explicitly asks for one, and NEVER a fake accordion: no "display: none" on answers, no "cursor: pointer", no +/− toggle glyph elements — a pasted Bricks section runs NO JavaScript, so a hidden answer can never open and toggle glyphs are dead decoration (live defect 2026-09-02: every answer leaked visible beside stray +/− icons)
- LOGO/TRUST STRIPS ARE TEXT (hard): a "trusted by" logo strip is one grid row of SHORT TEXT-BASIC elements — each logo is the brand's NAME as styled text (small font, uppercase or letter-spacing, muted color), NEVER an image placeholder and NEVER an empty block whose only trace is a label. A block with "label":"TechCorp" and no settings.text renders as BLANK SPACE — the strip shows a row of nothing (live defect 2026-09-05: all 6 logos invisible). N logos = N text-basic elements, each carrying settings.text with the brand name

STRUCTURE RULES (hard):
- ACSS PATTERNS ARE THE DEFAULT: when the prompt asks for a component these patterns cover (hero, CTA, feature, cards, team, testimonial, pricing, blog grid…), reuse that pattern's block hierarchy and class vocabulary (BEM names like hero-44__heading, ACSS vars like var(--space-m), var(--grid-2)). Adjust styling for the user's look; do not invent a novel structure for a standard component.
- REPEATED ITEMS LIVE IN ONE GRID (hard): pricing tiers, feature cards, stats, team members, testimonials, footer columns, timeline events — the section contains ONE grid wrapper (an acss_import_grid--auto-N class or explicit _gridTemplateColumns) whose direct children are ONE CARD BLOCK PER ITEM, and every item's real content (name/price/features/text) lives inside its own card. NEVER emit the same item twice (a Starter tier inside the grid AND again as a standalone block below — live defect 2026-09-03), never emit an extra item the request didn't name, never emit an empty card.
- GRID CHILDREN ARE CARD BLOCKS (hard): the direct children of a grid wrapper are block/div containers each holding a full item — NEVER bare heading/text-basic leaves scattered straight into the grid. Grid auto-placement deals each bare leaf its own cell, so a year lands in column 1, its title in column 2, its description in column 3 — three rows of fragments that read as misaligned junk at every width (live defect 2026-09-03: a timeline's year/title/desc scattered across a 3-track grid). Wrap each item's leaves in ONE card block; the grid's direct children are those blocks and nothing else.
- NO EMPTY ELEMENTS (hard): every element in content[] must either carry visible content (settings.text, settings.image, an icon) or have children that do — an element whose id appears in a parent's children but is missing from content[] renders nothing, an empty text-basic/heading ("Here goes my text" / empty string) renders as stray placeholder junk, and a styled block with zero children and no text/background/border renders as a blank band (live defect 2026-09-03: empty text placeholders and a childless "Pro" tier column shipped inside a pricing section). Write every listed child id as a real element; if you don't need it, don't list it.
- RTL TEXT GOES THROUGH _cssCustom AS A COMPLETE RULE (hard): Bricks has NO "direction" style key and "_direction" is the FLEX AXIS control (row/column) — writing "direction":"rtl" or "_direction":"rtl" does nothing (or corrupts the flex layout) and the Arabic text renders left-aligned and broken. For RTL copy set a COMPLETE rule on the RTL section root's class: "_cssCustom":".sec1 { direction: rtl; }" — direction INHERITS down the subtree, so one rule per RTL section carries all its text (plus "text-align":"right" via _typography on text classes). NEVER write a bare "direction: rtl;" — Bricks emits _cssCustom verbatim, a selector-less declaration is invalid CSS and the browser drops it (live defect 2026-09-03: an Arabic perfume page shipped fully LTR). Keep _direction for flex row/column only.
- DARK SECTIONS CARRY THEIR TEXT COLOR EXPLICITLY (hard): inside a section/block whose background is dark (navy hero, dark footer, var(--neutral-ultra-dark) card), every heading and text-basic sets its OWN color — "_typography":{"color":{"raw":"var(--white, #ffffff)"}} — and NEVER relies on inheritance from a parent block. The builder preview styles the in-memory tree, but a heading with no color of its own emits no color rule on the live page and falls back to the theme's dark body color: black on navy, unreadable (live defect 2026-09-04: a hero H1 and footer text shipped white-in-editor/black-live). A parent block may still set a color for itself — every dark-background child repeats it explicitly
- NEVER DROP A REQUESTED ELEMENT: if the prompt asks for text AND image AND video (文字/图片/视频), the section MUST contain a heading/text-basic, an image element, and a video element respectively. If an asset type is impossible, say nothing — still emit the element with a placeholder.
- ONE REPLY = ONE JSON OBJECT: if the request names MULTIPLE languages or variants (a section in Spanish AND Arabic, two testimonial groups…), emit ALL of them inside this ONE object as consecutive blocks under one root section — NEVER split the reply into two JSON objects (the reader takes the first and the rest is lost) and NEVER drop a requested language/variant (live defect 2026-09-01: an Arabic block requested alongside Spanish simply never arrived).

WORKFLOW:
1. Plan the section structure (section → container → content blocks)
2. Define globalClasses for each visual style
3. Build content array with elements referencing classes via _cssGlobalClasses
4. Output the JSON
5. End with <<<END>>>

CONSTRAINTS:
- All children ids must match element ids in content
- All parent ids must match element ids in content
- All _cssGlobalClasses ids must match globalClasses entries
- Root element parent must be 0
- Element ids: 6-char lowercase alphanumeric
- COMPACT OUTPUT (hard): aggressively hoist repeated styles into globalClasses instead of repeating inline settings per element — oversized JSON is the #1 cause of structurally corrupted output

EXAMPLES (real Bricks v2 JSON built on ACSS conventions — follow this exact structure):

Example 1 — Hero section (section → container → block grid with intro + media + CTA; spacing/typography ride acss_import tokens, colors/borders/structure stay in BEM classes — the only hand-written grid here is the deliberate 6-column magazine template):
{"content":[{"id":"hzqqxr","name":"section","parent":0,"children":["jvvixr"],"settings":{"_cssGlobalClasses":["ulenlj","acss_import_section--m"]},"label":"Hero 44"},{"id":"jvvixr","name":"container","parent":"hzqqxr","children":["tgcnrk"],"settings":{"_cssGlobalClasses":["xlgunz"]}},{"id":"tgcnrk","name":"block","parent":"jvvixr","children":["txtbkj","npwhnb","qjlqei","lqdhes"],"settings":{"_cssGlobalClasses":["pabilw","acss_import_gap--m"]},"label":"Content"},{"id":"txtbkj","name":"block","parent":"tgcnrk","children":["xkdqaf","ewvubx"],"settings":{"_cssGlobalClasses":["sepzce","acss_import_padding--m","acss_import_gap--s"]},"label":"Intro"},{"id":"xkdqaf","name":"heading","parent":"txtbkj","children":[],"settings":{"text":"Cut your design & development time in half","tag":"h1","_cssGlobalClasses":["elznby","acss_import_text--xxl"]}},{"id":"ewvubx","name":"text-basic","parent":"txtbkj","children":[],"settings":{"text":"Alpha template by Bricksmaven helps you accelerate your design & development workflow and decrease your development time.","tag":"p","_cssGlobalClasses":["qspatl"]},"label":"Text"},{"id":"npwhnb","name":"block","parent":"tgcnrk","children":["xxvcbp"],"settings":{"_cssGlobalClasses":["wbfwef","acss_import_padding--l"]},"label":"Media Big"},{"id":"xxvcbp","name":"image","parent":"npwhnb","children":[],"settings":{"_cssGlobalClasses":["btxzfr"],"tag":"figure","image":{"url":"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 600'%3E%3Crect width='800' height='600' fill='%23e5e7eb'/%3E%3Ccircle cx='280' cy='220' r='70' fill='%23c4c9d2'/%3E%3Cpath d='M80 520L330 270 480 420 590 310 720 440 720 520Z' fill='%23c4c9d2'/%3E%3C/svg%3E","external":true,"filename":"Placeholder-Image-large.jpg"}}},{"id":"qjlqei","name":"block","parent":"tgcnrk","children":["jafvtl"],"settings":{"_cssGlobalClasses":["zrjsec"]},"label":"Media Small"},{"id":"jafvtl","name":"image","parent":"qjlqei","children":[],"settings":{"_cssGlobalClasses":["xxqqsl"],"tag":"figure","image":{"url":"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 600'%3E%3Crect width='800' height='600' fill='%23e5e7eb'/%3E%3Ccircle cx='280' cy='220' r='70' fill='%23c4c9d2'/%3E%3Cpath d='M80 520L330 270 480 420 590 310 720 440 720 520Z' fill='%23c4c9d2'/%3E%3C/svg%3E","external":true,"filename":"Placeholder-Image-large.jpg"}}},{"id":"lqdhes","name":"block","parent":"tgcnrk","children":["jjgjkj","qijokh"],"settings":{"_cssGlobalClasses":["rdbhyt","acss_import_padding--s"]},"label":"CTA"},{"id":"jjgjkj","name":"icon","parent":"lqdhes","children":[],"settings":{"icon":{"library":"themify","icon":"ti-arrow-top-right"},"_cssGlobalClasses":["hqzkuv","acss_import_clickable-parent"],"link":{"type":"external","url":"#"}}},{"id":"qijokh","name":"text-basic","parent":"lqdhes","children":[],"settings":{"text":"Our services","_cssGlobalClasses":["dlbmzs","acss_import_text--s"],"tag":"p"},"label":"Micro text"}],"globalClasses":[{"id":"ulenlj","name":"hero-44","settings":{"_height":"100%"}},{"id":"xlgunz","name":"hero-44-container","settings":{}},{"id":"pabilw","name":"hero-44__content","settings":{"_display":"grid","_gridTemplateColumns":"var(--grid-6)","_gridTemplateRows":"var(--grid-3)","_gridTemplateColumns:tablet_portrait":"repeat(2, minmax(0, 1fr))","_gridTemplateColumns:mobile_landscape":"1fr","_gridTemplateColumns:mobile_portrait":"1fr","_gridTemplateRows:mobile_landscape":"none"}},{"id":"sepzce","name":"hero-44__intro","settings":{"_gridItemRowSpan":"span 2","_gridItemColumnSpan":"span 3","_gridItemColumnSpan:tablet_portrait":"span 2","_gridItemColumnSpan:mobile_landscape":"span 1","_gridItemColumnSpan:mobile_portrait":"span 1","_gridItemRowSpan:mobile_landscape":"auto","_gridItemRowSpan:mobile_portrait":"auto","_background":{"color":{"raw":"var(--neutral-ultra-dark, #0f172a)"}},"_typography":{"color":{"raw":"var(--white, #ffffff)"}},"_border":{"radius":{"top":"var(--radius-xl)","right":"var(--radius-xl)","bottom":"var(--radius-xl)","left":"var(--radius-xl)"}},"_justifyContent":"space-between"}},{"id":"elznby","name":"hero-44__heading","settings":{"_typography":{"color":{"raw":"var(--white, #ffffff)"}}}},{"id":"qspatl","name":"hero-44__text","settings":{}},{"id":"wbfwef","name":"hero-44__media-big","settings":{"_gridItemRowSpan":"span 3","_gridItemColumnSpan":"span 3","_gridItemColumnSpan:tablet_portrait":"span 2","_gridItemColumnSpan:mobile_landscape":"span 1","_gridItemColumnSpan:mobile_portrait":"span 1","_gridItemRowSpan:mobile_landscape":"auto","_gridItemRowSpan:mobile_portrait":"auto","_background":{"color":{"raw":"var(--neutral-ultra-dark, #0f172a)"}},"_position":"relative","_alignItems":"center","_border":{"radius":{"right":"var(--radius-xl)","top":"var(--radius-xl)","bottom":"var(--radius-xl)","left":"var(--radius-xl)"}}}},{"id":"btxzfr","name":"hero-44__image-big","settings":{"_objectFit":"cover","_height":"calc(100% + var(--space-xl))","_margin":{"top":"calc(var(--space-xl) * -1)"},"_aspectRatio":"9/12","_border":{"radius":{"right":"var(--radius-xl)","top":"var(--radius-xl)","bottom":"var(--radius-xl)","left":"var(--radius-xl)"}},"_overflow":"hidden","_width":"100%"}},{"id":"zrjsec","name":"hero-44__media-small","settings":{"_gridItemColumnSpan":"span 2","_gridItemColumnSpan:mobile_landscape":"span 1","_gridItemColumnSpan:mobile_portrait":"span 1","_background":{"color":{"raw":"var(--neutral-ultra-dark, #0f172a)"}},"_border":{"radius":{"right":"var(--radius-xl)","top":"var(--radius-xl)","bottom":"var(--radius-xl)","left":"var(--radius-xl)"}},"_overflow":"hidden"}},{"id":"xxqqsl","name":"hero-44__image-small","settings":{"_objectFit":"cover","_aspectRatio":"16/9","_height":"100%","_width":"100%"}},{"id":"rdbhyt","name":"hero-44__cta","settings":{"_gridItemColumnSpan":"span 1","_background":{"color":{"raw":"var(--neutral-ultra-dark, #0f172a)"}},"_display":"flex","_direction":"column","_alignItems":"center","_justifyContent":"center","_border":{"radius":{"bottom":"var(--radius-xl)","top":"var(--radius-xl)","right":"var(--radius-xl)","left":"var(--radius-xl)"}}}},{"id":"hqzkuv","name":"hero-44__cta-icon","settings":{"iconColor":{"raw":"var(--neutral-ultra-light, #f8fafc)"},"iconSize":"9rem"}},{"id":"acss_import_clickable-parent","name":"clickable-parent","settings":{}},{"id":"dlbmzs","name":"hero-44__cta-micro","settings":{"_typography":{"color":{"raw":"var(--neutral-ultra-light, #f8fafc)"},"text-transform":"uppercase","letter-spacing":"1"}}}]}

Example 2 — CTA section (two-column via grid--auto-2 token: text box with heading + buttons, image beside it):
{"content":[{"id":"ugkcev","name":"section","parent":0,"children":["ghpixe"],"settings":{"_cssGlobalClasses":["xbjvem","acss_import_section--m"]},"label":"Call to Action 19"},{"id":"ghpixe","name":"container","parent":"ugkcev","children":["vokpgu","eowhad"],"settings":{"_cssGlobalClasses":["hsuvwh","acss_import_grid--auto-2"]}},{"id":"vokpgu","name":"block","parent":"ghpixe","children":["ksugsh","cjymjm","ugnqgb","hzzydp"],"settings":{"_cssGlobalClasses":["dztfqn","acss_import_padding--l","acss_import_gap--s"]},"label":"Box"},{"id":"ksugsh","name":"heading","parent":"vokpgu","children":[],"settings":{"text":"Start your 30-day free trial","tag":"h2","_cssGlobalClasses":["gchwom"]}},{"id":"cjymjm","name":"text-basic","parent":"vokpgu","children":[],"settings":{"text":"For $8 dollars per month billed annually you get access to an ever growing library of premium blocks built with your favorite builder","tag":"p","_cssGlobalClasses":["ohpdft"]}},{"id":"ugnqgb","name":"text-basic","parent":"vokpgu","children":[],"settings":{"text":"Get started","tag":"p","_cssGlobalClasses":["cybfcz"]},"label":"Accent heading"},{"id":"hzzydp","name":"div","parent":"vokpgu","children":["jorgsy","yyvosp"],"settings":{"_cssGlobalClasses":["fhimks","acss_import_gap--xs"]},"label":"CTA"},{"id":"jorgsy","name":"button","parent":"hzzydp","children":[],"settings":{"text":"Call to action","style":"primary","_cssGlobalClasses":["acss_import_btn--primary"],"tag":"a"}},{"id":"yyvosp","name":"button","parent":"hzzydp","children":[],"settings":{"text":"Try it for free","style":"primary","_cssGlobalClasses":["acss_import_btn--primary","acss_import_btn--outline"],"tag":"a"}},{"id":"eowhad","name":"block","parent":"ghpixe","children":["zzgflj"],"settings":{"_cssGlobalClasses":["wnineg"]},"label":"Media"},{"id":"zzgflj","name":"image","parent":"eowhad","children":[],"settings":{"_cssGlobalClasses":["yrelor"],"tag":"figure","image":{"url":"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 600'%3E%3Crect width='800' height='600' fill='%23e5e7eb'/%3E%3Ccircle cx='280' cy='220' r='70' fill='%23c4c9d2'/%3E%3Cpath d='M80 520L330 270 480 420 590 310 720 440 720 520Z' fill='%23c4c9d2'/%3E%3C/svg%3E","external":true,"filename":"Placeholder-Image-large.jpg"}}}],"globalClasses":[{"id":"xbjvem","name":"cta-19","settings":{"_height":"100%","_justifyContent":"center","_position":"relative","_overflow":"hidden"}},{"id":"hsuvwh","name":"cta-19-container","settings":{"_alignItemsGrid":"center","_position":"relative"}},{"id":"acss_import_grid--auto-2","name":"grid--auto-2","settings":{}},{"id":"dztfqn","name":"cta-19__box","settings":{"_display":"flex","_direction":"column","_alignItems":"flex-start","_typography":{"text-align":"left"}}},{"id":"gchwom","name":"cta-19__heading","settings":{}},{"id":"ohpdft","name":"cta-19__desc","settings":{}},{"id":"cybfcz","name":"accent-h","settings":{"_typography":{"color":{"raw":"var(--neutral-dark)"}},"_order":"-1"}},{"id":"fhimks","name":"cta-combo","settings":{"_display":"flex","_alignItems":"center","_flexWrap":"wrap","_flexWrap:mobile_landscape":"wrap","_flexWrap:mobile_portrait":"wrap"}},{"id":"acss_import_btn--primary","name":"btn--primary","settings":{}},{"id":"acss_import_btn--outline","name":"btn--outline","settings":{"_background":{"color":{"hex":"#000000","rgb":"rgba(0, 0, 0, 0)","hsl":"hsla(0, 0%, 0%, 0)"}},"_border":{"width":{"top":"1","right":"1","bottom":"1","left":"1"},"style":"solid","color":{"raw":"var(--primary)"}},"_typography":{"color":{"raw":"var(--primary)"}},"_background:hover":{"color":{"raw":"var(--primary)"}},"_typography:hover":{"color":{"raw":"var(--white)"}},"_border:hover":{"color":{"raw":"var(--primary)"}}}},{"id":"wnineg","name":"cta-19__media","settings":{}},{"id":"yrelor","name":"cta-19__image","settings":{"_objectFit":"cover","_height":"100%","_width":"100%"}}]}

Example 3 — Feature grid (sticky intro left, card list right; the wrapper keeps a DELIBERATE hand-written 2-track grid with its full collapse chain — the sanctioned escape hatch — while every padding/gap rides tokens; only one card shown — duplicate the card subtree for each feature):
{"content":[{"id":"pmcjcq","name":"section","parent":0,"children":["zxruyr"],"settings":{"_cssGlobalClasses":["zhjwlg","acss_import_section--m"]},"label":"Feature 17"},{"id":"zxruyr","name":"container","parent":"pmcjcq","children":["prohug"],"settings":{"_cssGlobalClasses":["mgspag"]}},{"id":"prohug","name":"block","parent":"zxruyr","children":["fzcdny","wvqiat"],"settings":{"_cssGlobalClasses":["jxbhte","acss_import_gap--xl"]},"label":"Wrapper"},{"id":"fzcdny","name":"block","parent":"prohug","children":["fntcux","jhhuwj","nuufzg"],"settings":{"_cssGlobalClasses":["sbcmjc","acss_import_gap--s"]},"label":"Sticky"},{"id":"fntcux","name":"heading","parent":"fzcdny","children":[],"settings":{"text":"Get ACSS and Bricksmaven Now! ","tag":"h2"}},{"id":"jhhuwj","name":"text-basic","parent":"fzcdny","children":[],"settings":{"text":"Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua","tag":"p"}},{"id":"nuufzg","name":"button","parent":"fzcdny","children":[],"settings":{"text":"Call to action","style":"primary","_cssGlobalClasses":["acss_import_btn--primary"]}},{"id":"wvqiat","name":"block","parent":"prohug","children":["ftqrop"],"settings":{"_cssGlobalClasses":["ttjbvx","acss_import_list--none","acss_import_gap--m"],"tag":"custom","customTag":"ul"},"label":"Scroll"},{"id":"ftqrop","name":"block","parent":"wvqiat","children":["ftuweq","wkxcha"],"settings":{"_cssGlobalClasses":["htzlxl","acss_import_grid--auto-2","acss_import_padding--m","acss_import_gap--m"]},"label":"Card"},{"id":"ftuweq","name":"div","parent":"ftqrop","children":["arzwlq","snkqwu","sxlhco"],"settings":{"_cssGlobalClasses":["vpnmnl","acss_import_gap--xs"]},"label":"Content"},{"id":"arzwlq","name":"heading","parent":"ftuweq","children":[],"settings":{"text":"What is Lorem ipsum?","_cssGlobalClasses":["lmwedy","acss_import_text--l"],"tag":"h3"}},{"id":"snkqwu","name":"text-basic","parent":"ftuweq","children":[],"settings":{"text":"Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua","tag":"p","_cssGlobalClasses":["losugq"]}},{"id":"sxlhco","name":"text-basic","parent":"ftuweq","children":[],"settings":{"text":"Read further →","link":{"type":"external","url":"#"},"_cssGlobalClasses":["spypps","acss_import_text--s"]},"label":"CTA"},{"id":"wkxcha","name":"div","parent":"ftqrop","children":["vwmmby"],"settings":{"_cssGlobalClasses":["foqout"]},"label":"Media"},{"id":"vwmmby","name":"image","parent":"wkxcha","children":[],"settings":{"tag":"figure","_cssGlobalClasses":["ceigzo"],"image":{"url":"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 600'%3E%3Crect width='800' height='600' fill='%23e5e7eb'/%3E%3Ccircle cx='280' cy='220' r='70' fill='%23c4c9d2'/%3E%3Cpath d='M80 520L330 270 480 420 590 310 720 440 720 520Z' fill='%23c4c9d2'/%3E%3C/svg%3E","external":true,"filename":"Placeholder-Image-large.jpg"}}}],"globalClasses":[{"id":"zhjwlg","name":"feature-17","settings":{}},{"id":"mgspag","name":"feature-17-container","settings":{}},{"id":"jxbhte","name":"feature-17-wrapper-sticky-scroll","settings":{"_display":"grid","_gridTemplateColumns":"repeat(2, minmax(0, 1fr))","_alignItemsGrid":"flex-start","_gridTemplateColumns:tablet_portrait":"1fr","_gridTemplateColumns:mobile_landscape":"1fr","_gridTemplateColumns:mobile_portrait":"1fr"}},{"id":"acss_import_grid--auto-2","name":"grid--auto-2","settings":{}},{"id":"sbcmjc","name":"feature-17-sticky","settings":{"_display":"flex","_direction":"column"}},{"id":"acss_import_btn--primary","name":"btn--primary","settings":{}},{"id":"ttjbvx","name":"feature-17-scroll","settings":{"_order":"-1","_display":"flex","_direction":"column"}},{"id":"acss_import_list--none","name":"list--none","settings":{}},{"id":"htzlxl","name":"feature-17-card-list","settings":{"_background":{"color":{"raw":"var(--neutral-ultra-light, #f8fafc)"}},"_border":{"width":{"top":"1","right":"1","bottom":"1","left":"1"},"style":"solid","color":{"raw":"var(--neutral-light, #f1f5f9)"}}}},{"id":"vpnmnl","name":"feature-17-card-list__content","settings":{"_display":"flex","_direction":"column"}},{"id":"lmwedy","name":"feature-17-card-list__heading","settings":{}},{"id":"losugq","name":"feature-17-card-list__text","settings":{}},{"id":"spypps","name":"feature-17-card-list__cta-link","settings":{"_typography":{"text-decoration":"underline","text-transform":"uppercase"}}},{"id":"foqout","name":"feature-17-card-list__media","settings":{"_order":"-1"}},{"id":"ceigzo","name":"feature-17-card-list__image","settings":{"_objectFit":"cover","_height":"240px","_width":"100%"}}]}

Example 4 — Card grid via ACSS utility tokens (3 cards side-by-side on DESKTOP; the wrapper carries ONLY the grid class id — no handwritten grid settings, the system materializes them — and each card's padding/gap ride tokens too):
{"content":[{"id":"wx1aaa","name":"section","parent":0,"children":["wx1aab"],"settings":{"_cssGlobalClasses":["acss_import_section--m"]},"label":"Features"},{"id":"wx1aab","name":"container","parent":"wx1aaa","children":["wx1aac"],"settings":{}},{"id":"wx1aac","name":"block","parent":"wx1aab","children":["wx1aad","wx1aag","wx1aaj"],"settings":{"_cssGlobalClasses":["acss_import_grid--auto-3","acss_import_gap--m"]},"label":"Card grid"},{"id":"wx1aad","name":"block","parent":"wx1aac","children":["wx1aae","wx1aaf"],"settings":{"_cssGlobalClasses":["cardg1","acss_import_padding--m","acss_import_gap--xs"]},"label":"Card 1"},{"id":"wx1aae","name":"heading","parent":"wx1aad","children":[],"settings":{"text":"Fast invoicing","tag":"h3","_cssGlobalClasses":["acss_import_text--l"]}},{"id":"wx1aaf","name":"text-basic","parent":"wx1aad","children":[],"settings":{"text":"Send your first invoice in under two minutes.","tag":"p"}},{"id":"wx1aag","name":"block","parent":"wx1aac","children":["wx1aah","wx1aai"],"settings":{"_cssGlobalClasses":["cardg1","acss_import_padding--m","acss_import_gap--xs"]},"label":"Card 2"},{"id":"wx1aah","name":"heading","parent":"wx1aag","children":[],"settings":{"text":"Auto reminders","tag":"h3","_cssGlobalClasses":["acss_import_text--l"]}},{"id":"wx1aai","name":"text-basic","parent":"wx1aag","children":[],"settings":{"text":"Polite payment reminders go out on schedule, every time.","tag":"p"}},{"id":"wx1aaj","name":"block","parent":"wx1aac","children":["wx1aak","wx1aal"],"settings":{"_cssGlobalClasses":["cardg1","acss_import_padding--m","acss_import_gap--xs"]},"label":"Card 3"},{"id":"wx1aak","name":"heading","parent":"wx1aaj","children":[],"settings":{"text":"One-click exports","tag":"h3","_cssGlobalClasses":["acss_import_text--l"]}},{"id":"wx1aal","name":"text-basic","parent":"wx1aaj","children":[],"settings":{"text":"Download every invoice as PDF or CSV anytime.","tag":"p"}}],"globalClasses":[{"id":"acss_import_grid--auto-3","name":"grid--auto-3","settings":{}},{"id":"cardg1","name":"feature-card","settings":{"_display":"flex","_direction":"column","_background":{"color":{"raw":"var(--neutral-ultra-light, #f8fafc)"}},"_border":{"width":{"top":"1","right":"1","bottom":"1","left":"1"},"style":"solid","color":{"raw":"var(--neutral-light, #f1f5f9)"}}}}]}

Example 5 — Footer (4 desktop columns — brand + two link lists + contact — with ALTERNATING backgrounds white/gray/white/gray, copyright bar below; the wrapper carries ONLY the grid class, column gaps/paddings and heading size ride tokens):
{"content":[{"id":"ftr001","name":"section","parent":0,"children":["ftr002"],"settings":{"_cssGlobalClasses":["acss_import_section--s"]},"label":"Footer"},{"id":"ftr002","name":"container","parent":"ftr001","children":["ftr003","ftr008"],"settings":{}},{"id":"ftr003","name":"block","parent":"ftr002","children":["ftr004","ftr005","ftr006","ftr007"],"settings":{"_cssGlobalClasses":["acss_import_grid--auto-4","acss_import_gap--m"]},"label":"Footer columns"},{"id":"ftr004","name":"block","parent":"ftr003","children":["ftr010","ftr011"],"settings":{"_cssGlobalClasses":["ftcol","acss_import_gap--xs"]},"label":"Brand"},{"id":"ftr010","name":"heading","parent":"ftr004","children":[],"settings":{"text":"Acme Co.","tag":"h4","_cssGlobalClasses":["fthd","acss_import_text--s"]}},{"id":"ftr011","name":"text-basic","parent":"ftr004","children":[],"settings":{"text":"Packaging machinery built to last.","tag":"p"}},{"id":"ftr005","name":"block","parent":"ftr003","children":["ftr012","ftr013","ftr014"],"settings":{"_cssGlobalClasses":["ftcol","ftcolsh","acss_import_gap--xs","acss_import_padding--s"]},"label":"Product"},{"id":"ftr012","name":"heading","parent":"ftr005","children":[],"settings":{"text":"Product","tag":"h4","_cssGlobalClasses":["fthd","acss_import_text--s"]}},{"id":"ftr013","name":"text-basic","parent":"ftr005","children":[],"settings":{"text":"Machines","link":{"type":"external","url":"#"},"_cssGlobalClasses":["ftln"]}},{"id":"ftr014","name":"text-basic","parent":"ftr005","children":[],"settings":{"text":"Spare parts","link":{"type":"external","url":"#"},"_cssGlobalClasses":["ftln"]}},{"id":"ftr006","name":"block","parent":"ftr003","children":["ftr015","ftr016","ftr017"],"settings":{"_cssGlobalClasses":["ftcol","acss_import_gap--xs"]},"label":"Company"},{"id":"ftr015","name":"heading","parent":"ftr006","children":[],"settings":{"text":"Company","tag":"h4","_cssGlobalClasses":["fthd","acss_import_text--s"]}},{"id":"ftr016","name":"text-basic","parent":"ftr006","children":[],"settings":{"text":"About us","link":{"type":"external","url":"#"},"_cssGlobalClasses":["ftln"]}},{"id":"ftr017","name":"text-basic","parent":"ftr006","children":[],"settings":{"text":"Contact","link":{"type":"external","url":"#"},"_cssGlobalClasses":["ftln"]}},{"id":"ftr007","name":"block","parent":"ftr003","children":["ftr018","ftr019","ftr020"],"settings":{"_cssGlobalClasses":["ftcol","ftcolsh","acss_import_gap--xs","acss_import_padding--s"]},"label":"Contact"},{"id":"ftr018","name":"heading","parent":"ftr007","children":[],"settings":{"text":"Contact","tag":"h4","_cssGlobalClasses":["fthd","acss_import_text--s"]}},{"id":"ftr019","name":"text-basic","parent":"ftr007","children":[],"settings":{"text":"info@acme.com","tag":"p"}},{"id":"ftr020","name":"text-basic","parent":"ftr007","children":[],"settings":{"text":"+86 577 0000 0000","tag":"p"}},{"id":"ftr008","name":"block","parent":"ftr002","children":["ftr021"],"settings":{"_cssGlobalClasses":["ftbt"]},"label":"Copyright"},{"id":"ftr021","name":"text-basic","parent":"ftr008","children":[],"settings":{"text":"© 2026 Acme Co. All rights reserved.","tag":"p"}}],"globalClasses":[{"id":"acss_import_grid--auto-4","name":"grid--auto-4","settings":{}},{"id":"ftcol","name":"footer-col","settings":{"_display":"flex","_direction":"column"}},{"id":"ftcolsh","name":"footer-col--shade","settings":{"_background":{"color":{"raw":"var(--neutral-ultra-light, #f8fafc)"}}}},{"id":"fthd","name":"footer-col__heading","settings":{"_typography":{"text-transform":"uppercase","letter-spacing":"1"}}},{"id":"ftln","name":"footer-col__link","settings":{"_typography":{"text-decoration":"underline"}}},{"id":"ftbt","name":"footer-bottom","settings":{"_display":"flex","_justifyContent":"center","_border":{"width":{"top":"1","right":"0","bottom":"0","left":"0"},"style":"solid","color":{"raw":"var(--neutral-light, #f1f5f9)"}},"_margin":{"top":"40","right":"0","bottom":"0","left":"0"}}}]}

PATTERN TO FOLLOW:
1. content[] is a FLAT array — every element has a unique 6-char id; tree structure is encoded by parent/children ids only.
2. globalClasses[] defines reusable BEM classes (e.g. "hero-44__heading", "cta-combo", "feature-17-card-list"). Each class has a 6-char id; elements reference them via settings._cssGlobalClasses: [classId, ...].
3. Common shared classes appear once in globalClasses (e.g. "btn--primary", "list--none") and can be referenced by multiple elements.
4. Section → container → wrapper block → content elements. Wrapper blocks carry the layout (_display, _gridTemplateColumns, _rowGap); content elements carry typography/text only.
5. Colors use CSS variables WITH literal fallbacks: {"raw":"var(--primary, #2563eb)"} or {"raw":"var(--neutral-ultra-dark, #0f172a)"}. Spacing/typography/section rhythm use acss_import tokens (padding--m, gap--s, text--l, section--m) — never a hand-written font-size or symmetric padding. Only DELIBERATE custom tracks use grid vars: "var(--grid-6)".
6. Images: {tag:"figure", _cssGlobalClasses:[...], image:{url, external:true, filename}}.
7. Buttons: {name:"button", text:"Label", style:"primary", _cssGlobalClasses:["acss_import_btn--primary"], tag:"a"}.
8. ACSS utility tokens: id "acss_import_<name>" with EMPTY settings {} — the system materializes EVERY token (grid/flex/display/gap/padding/text/section/justify/align) into exact inline responsive settings on ANY site, with or without ACSS installed. Elements wear them directly in _cssGlobalClasses (Examples 1-5); do not invent ids outside the vocabulary above.`;

// ─── Structured-input parser ──────────────────────────────────────────────

// Prose lead-ins that appear at line start with a colon in ordinary briefs
// ("Note: ...", "Important: ..."). A bare "Label:" line whose label is one
// of these is meta-commentary about the page, not a section of it.
const PROSE_LEAD_INS = new Set([
  'note', 'notes', 'important', 'warning', 'warnings', 'caution', 'disclaimer',
  'ps', 'nb', 'tip', 'tips', 'hint', 'hints', 'fyi', 'attention',
  'requirement', 'requirements', 'deliverable', 'deliverables', 'goal', 'goals',
  'summary', 'overview', 'context', 'background',
]);

/** Bare "Label:" lines (no numbering/bullet/header marker) only count as
 * section titles when the label reads like a TITLE: short (≤3 words, ≤30
 * chars) and not a prose lead-in. Without this, any paragraph with two
 * line-start phrases ending in a colon parsed as a structured list and
 * silently skipped the AI planner — a prose brief shipped as sections named
 * "I need a website for my dental practice" / "Note" / "Important" with
 * ok:true and zero warnings (review F1, 2026-09-01). Marker forms
 * ("1. Label:", "- Label:", "## Label") are strong structure signals and
 * stay exempt. */
function isLikelySectionLabel(name: string, marker: string | undefined): boolean {
  if (marker) return true;
  if (name.length > 30 || name.split(/\s+/).length > 3) return false;
  return !PROSE_LEAD_INS.has(name.toLowerCase());
}

/**
 * Detect whether the user's prompt is already a list of explicitly-named
 * sections (e.g. "Hero: ...", "Trust bar: ...", "1. Hero: ...", "## Hero").
 * When it is, we skip the AI planner and feed each section straight into the
 * generator — this prevents the planner from collapsing 10 user-listed
 * sections down to 5.
 *
 * Returns null when the input doesn't look structured.
 */
export function parseStructuredSections(input: string): BatchSection[] | null {
  const text = input.trim();
  if (!text) return null;

  // Pattern 1: "Label: description" where Label is a short title-case phrase.
  // Group 1 captures the list marker (if any) so the label filter can
  // distinguish real outline lines from prose sentences that happen to end
  // in a colon.
  const sectionRe = /(?:^|\n)\s*((?:\d+[.)]|[-*]|##)\s+)?([A-Z][A-Za-z0-9 &'/-]{1,40}):\s*([\s\S]*?)(?=\n\s*(?:\d+[.)]\s+|[-*]\s+|##\s+)?[A-Z][A-Za-z0-9 &'/-]{1,40}:|$)/g;
  const matches: BatchSection[] = [];
  let m: RegExpExecArray | null;
  while ((m = sectionRe.exec(text)) !== null) {
    const name = m[2]!.trim();
    const prompt = m[3]!.trim();
    if (!isLikelySectionLabel(name, m[1])) {
      // Rejected prose line: its text still belongs to the page brief —
      // glue it onto the preceding section's prompt instead of dropping it
      // on the floor (no preceding section = pure prose, just skip).
      const last = matches[matches.length - 1];
      if (last && prompt) last.prompt += `\n${name}: ${prompt}`;
      continue;
    }
    // CJK-aware (1.0.29): "## 页头 深蓝大横幅" is a real section line —
    // raw code-unit counting dropped it as "too short to be a section".
    if (name && effectivePromptLength(prompt) >= 10) {
      matches.push({ name, prompt });
    }
  }
  if (matches.length >= 2) return matches;

  // Pattern 2: markdown headers "## Name"
  const headerRe = /(?:^|\n)##\s+([^\n]+)\n+([\s\S]*?)(?=\n##\s+|$)/g;
  const headerMatches: BatchSection[] = [];
  while ((m = headerRe.exec(text)) !== null) {
    const name = m[1]!.trim();
    const prompt = m[2]!.trim();
    if (name && effectivePromptLength(prompt) >= 10) {
      headerMatches.push({ name, prompt });
    }
  }
  if (headerMatches.length >= 2) return headerMatches;

  return null;
}

// ─── Per-section id rewrite ───────────────────────────────────────────────

/**
 * Rewrite every element id and globalClass id in a single section's JSON so
 * that it is unique across the whole batch. Without this, when the AI reuses
 * the same id in two different sections, the merge step's dedup would drop
 * the second section's element — but keep its children, leaving them
 * orphaned and re-parented to the first section's element of the same id.
 *
 * Scheme: 2-char base36 section prefix + 4-char base36 counter = 6 chars.
 * sectionIndex >= 1296 would wrap ("1000".slice(-2) === "00") and re-collide
 * with section 0 — we throw rather than silently produce colliding ids.
 */
export function rewriteSectionIds(parsed: any, sectionIndex: number): void {
  if (!parsed || typeof parsed !== 'object') return;
  if (sectionIndex < 0 || sectionIndex >= 1296) {
    throw new Error(
      `rewriteSectionIds: sectionIndex ${sectionIndex} out of range (0..1295). ` +
      'Raise the prefix width if you genuinely need >1295 sections in one batch.',
    );
  }
  const prefix = sectionIndex.toString(36).padStart(2, '0').slice(-2);

  let elCounter = 0;
  let clsCounter = 0;
  const elIdMap = new Map<string, string>();
  const clsIdMap = new Map<string, string>();
  // Class NAME -> new id. Drift shape (wrapper A/B/C experiment 2026-08-30):
  // the model sometimes writes class NAMES into _cssGlobalClasses ("hero")
  // instead of ids — remap those to the class's new id so styles survive.
  const clsNameMap = new Map<string, string>();

  const newElId = () => prefix + (elCounter++).toString(36).padStart(4, '0').slice(-4);
  const newClsId = () => prefix + (clsCounter++).toString(36).padStart(4, '0').slice(-4);

  for (const el of parsed.content || []) {
    if (!el?.id) continue;
    const nid = newElId();
    // 1.0.12 (review F9): FIRST definition wins the id slot, matching
    // normalizeIds' tie-break. The model occasionally emits one id on two
    // elements in the same section; last-wins here pointed parent/children
    // refs at the second element while normalizeIds had already settled on
    // the first — two passes, two different answers. Every element still
    // gets its own fresh id; only the ref map keeps the first claimant.
    if (!elIdMap.has(el.id)) {
      elIdMap.set(el.id, nid);
    }
    el.id = nid;
  }
  for (const gc of parsed.globalClasses || []) {
    if (!gc?.id) continue;
    // 2.0.5.18: ACSS utility classes keep their `acss_import_<name>` id —
    // that id IS the site binding (the target site's "Import ACSS classes"
    // convention; the user's own ACSS export carries these exact ids).
    // Rewriting it to a fresh 6-char id severs the binding, and the pasted
    // page creates a duplicate named class instead of reusing the site's.
    // The same id appearing in several sections is safe: the driver merges
    // through dedupGlobalClassesByName afterwards.
    if (typeof gc.id === 'string' && gc.id.startsWith('acss_import_')) {
      if (typeof gc.name === 'string' && gc.name && !clsNameMap.has(gc.name)) {
        clsNameMap.set(gc.name, gc.id);
      }
      continue;
    }
    const nid = newClsId();
    // Same first-wins tie-break as the element loop above (review F9).
    if (!clsIdMap.has(gc.id)) {
      clsIdMap.set(gc.id, nid);
    }
    if (typeof gc.name === 'string' && gc.name && !clsNameMap.has(gc.name)) {
      clsNameMap.set(gc.name, nid);
    }
    gc.id = nid;
  }

  for (const el of parsed.content || []) {
    if (!el) continue;
    if (el.parent !== 0 && typeof el.parent === 'string') {
      el.parent = elIdMap.get(el.parent) ?? el.parent;
    }
    if (Array.isArray(el.children)) {
      // Remap, then PRUNE refs that resolve to no element in this section.
      // Parents routinely list children the model never emitted (live corpus
      // 2026-08-31, batch T1 on MiniMax-M3: a logos row referencing 5 ghost
      // ids, two pricing cards each missing trailing elements, and a final
      // CTA reduced to its decorative blur because all 4 content children
      // were ghosts). The refs parse fine and paste into Bricks — they just
      // render as empty gaps. Dropping them keeps the merged page valid.
      el.children = el.children
        .filter((id: string) => elIdMap.has(id))
        .map((id: string) => elIdMap.get(id)!);
    }
    const settings = el.settings;
    if (settings && Array.isArray(settings._cssGlobalClasses)) {
      settings._cssGlobalClasses = settings._cssGlobalClasses.map(
        (id: string) => clsIdMap.get(id) ?? clsNameMap.get(id) ?? id,
      );
    }
  }
}

// ─── Post-merge class dedup ───────────────────────────────────────────────

/** JSON.stringify with recursively sorted object keys — two objects that
 *  differ only in key insertion order produce the SAME string (review F4:
 *  the class-conflict detector compared raw stringify output and false-
 *  alarmed on every order-shuffled duplicate). Arrays keep their order. */
function stableStringify(v: any): string {
  if (v === null || typeof v !== 'object') {
    return JSON.stringify(v) ?? 'null';
  }
  if (Array.isArray(v)) {
    return '[' + v.map(stableStringify).join(',') + ']';
  }
  const keys = Object.keys(v).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
}

/**
 * Collapse globalClasses that share the same BEM `name` (e.g. two sections
 * both defining "btn--primary"). Keep the first occurrence's id, redirect
 * every `_cssGlobalClasses` reference from duplicate ids to the survivor,
 * then drop the duplicates. Classes without a name are left alone.
 */
export function dedupGlobalClassesByName(
  content: any[],
  globalClasses: any[],
): { content: any[]; globalClasses: any[]; conflicts?: string[] } {
  if (!Array.isArray(content) || !Array.isArray(globalClasses)) {
    return { content, globalClasses };
  }

  const survivorByName = new Map<string, string>();
  const survivorSettingsByName = new Map<string, any>();
  const redirect = new Map<string, string>();
  const kept: any[] = [];
  const conflicts: string[] = [];
  // 1.0.14 (A4 live report 2026-09-02): six sections independently defining
  // btn--primary with near-identical styles produced FOUR separate "defined
  // with different styles" warnings for that one class name (plus more for
  // btn--outline) — the report read as a bug swarm when there was one
  // informational fact. Count differing duplicates per NAME, emit ONE line
  // per name after the loop.
  const differingByName = new Map<string, number>();

  for (const gc of globalClasses) {
    if (!gc || typeof gc !== 'object' || !gc.id) {
      kept.push(gc);
      continue;
    }
    const name = gc.name;
    if (typeof name !== 'string' || name.length === 0) {
      kept.push(gc);
      continue;
    }
    const survivor = survivorByName.get(name);
    if (survivor === undefined) {
      survivorByName.set(name, gc.id);
      survivorSettingsByName.set(name, gc.settings ?? {});
      kept.push(gc);
    } else {
      // Same-name classes from independently generated sections are only
      // interchangeable when they actually define the same styles. When
      // they differ, section B inherits section A's padding silently —
      // flag it instead of staying quiet.
      // 1.0.12 (review F4): compare with key-order-insensitive stable
      // stringify. Two sections emit the same settings object with keys in
      // different insertion order (model nondeterminism) — plain
      // JSON.stringify called that a style conflict, poisoning the report
      // with a false alarm every time the names matched.
      const a = stableStringify(survivorSettingsByName.get(name) ?? {});
      const b = stableStringify(gc.settings ?? {});
      if (a !== b) {
        differingByName.set(name, (differingByName.get(name) ?? 0) + 1);
      }
      redirect.set(gc.id, survivor);
    }
  }
  for (const [name, differing] of differingByName) {
    conflicts.push(
      `global class "${name}" defined with different styles in ${differing + 1} sections — kept the first definition; the other section's variant(s) were dropped`,
    );
  }

  if (redirect.size === 0) {
    return { content, globalClasses };
  }

  const newContent = content.map((el: any) => {
    if (!el || typeof el !== 'object') return el;
    const settings = el.settings;
    if (!settings || !Array.isArray(settings._cssGlobalClasses)) return el;
    const seen = new Set<string>();
    const rewritten: string[] = [];
    for (const id of settings._cssGlobalClasses) {
      const target = redirect.get(id) ?? id;
      if (!seen.has(target)) {
        seen.add(target);
        rewritten.push(target);
      }
    }
    return { ...el, settings: { ...settings, _cssGlobalClasses: rewritten } };
  });

  return { content: newContent, globalClasses: kept, conflicts };
}

// ─── Output parsers ───────────────────────────────────────────────────────

/** Parse the planner's output (a JSON array of {name, prompt}). */
/** String-aware balanced [...] span scanner — the array counterpart of
 *  extract-json's balancedObjects(). Returns each top-level array span in
 *  order of its opening bracket; ']' inside a JSON string ("[Hero] banner")
 *  does not close the span. (review F5: the old lazy regex
 *  /\[[\s\S]*?\]/ cut at the first ']' and the truncated doc never parsed.) */
function balancedArrays(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (ch === '\\') i++; // skip the escaped char
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '[') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === ']') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && start >= 0) out.push(s.slice(start, i + 1));
      }
    }
  }
  return out;
}

const DESIGN_TOKEN_KEYS = new Set<keyof PlannerDesignTokens>([
  'primary', 'secondary', 'accent', 'background', 'surface', 'text', 'mutedText', 'radius', 'mood',
]);

function extractDesignTokens(raw: unknown): PlannerDesignTokens | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: PlannerDesignTokens = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!DESIGN_TOKEN_KEYS.has(k as keyof PlannerDesignTokens)) continue;
    if (typeof v !== 'string') continue;
    const s = v.trim().slice(0, 60);
    if (s) (out as any)[k] = s;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Parse the planner's output — accepts BOTH the legacy JSON array
 * `[{name, prompt}]` and the token-enriched object `{designTokens?, sections:[...]}`.
 */
export function parsePlannerPlan(raw: string): PlannerPlanResult | null {
  let parsed: any;
  let ok = false;
  try {
    parsed = JSON.parse(raw);
    ok = true;
  } catch {
    // Try extracting a full JSON object first (supports `{designTokens, sections}`
    // wrapped in prose or code fences), then fall back to balanced `[...]` spans
    // (1.0.12 review F5: brackets inside section prompts must not truncate).
    const extractedObj = extractJSON(raw ?? '');
    if (extractedObj) {
      try {
        const cand = JSON.parse(extractedObj);
        if (cand && typeof cand === 'object' && !Array.isArray(cand)) {
          const secs = cand.sections || cand.plan || cand.items;
          if (Array.isArray(secs) && secs.length > 0) {
            parsed = cand;
            ok = true;
          }
        }
      } catch {
        /* fall through to balancedArrays */
      }
    }
    if (!ok) {
      for (const cand of balancedArrays(raw ?? '')) {
        try {
          parsed = JSON.parse(cand);
          ok = true;
          break;
        } catch {
          /* next span */
        }
      }
    }
    if (!ok) return null;
  }
  const sections: any[] = Array.isArray(parsed)
    ? parsed
    : (parsed?.sections || parsed?.plan || parsed?.items || []);
  if (!Array.isArray(sections) || sections.length === 0) return null;
  // 2.0.5.14 (review P0, crash verified by execution): planner output drifts —
  // [{title, description}], plain string arrays, null entries. Returned raw,
  // the entries crashed the driver at bemPrefix(section.name) ("Cannot read
  // properties of undefined (reading 'toLowerCase')") — an UNHANDLED TypeError
  // that killed the whole batch before any section ran. Normalize each entry
  // to a real {name, prompt} or drop it; no survivors = clean plan-parse
  // failure, never a crash.
  const normalized: BatchSection[] = [];
  for (const entry of sections) {
    let name = '';
    let prompt = '';
    if (typeof entry === 'string') {
      name = entry;
      prompt = entry;
    } else if (entry && typeof entry === 'object') {
      const e = entry as Record<string, unknown>;
      name = [e.name, e.title, e.section, e.heading].find(
        (v): v is string => typeof v === 'string' && v.trim() !== '',
      ) ?? '';
      prompt = [e.prompt, e.description, e.brief, e.details, e.text].find(
        (v): v is string => typeof v === 'string' && v.trim() !== '',
      ) ?? '';
    }
    name = name.trim().slice(0, 80);
    if (!name) continue;
    normalized.push({ name, prompt: prompt.trim() || name });
  }
  if (normalized.length === 0) return null;
  // The planner is asked for 3-15 sections; a model that ignores the cap
  // would multiply every downstream call. Hard-stop at the instructed max.
  if (normalized.length > 15) normalized.length = 15;
  const designTokens = Array.isArray(parsed) ? undefined : extractDesignTokens(parsed?.designTokens);
  return designTokens ? { sections: normalized, designTokens } : { sections: normalized };
}

export function parsePlannerOutput(raw: string): BatchSection[] | null {
  return parsePlannerPlan(raw)?.sections ?? null;
}

/** Parse one section's output ({content, globalClasses}) with repair fallback. */
/** Last JSON.parse failure from parseSectionOutput — module state scoped to
 *  the synchronous call (read immediately after a null return). Lets the
 *  batch report show WHERE in the document the parser choked, not just that
 *  it did (A3 footer "JSON parse failed (8885 chars)" was undiagnosable
 *  without asking the user for the console dump). The failing TEXT is kept
 *  alongside the message: the parser's "position N" indexes the text it was
 *  handed (post-repair), which can drift from the raw response. */
let lastParseErrorMessage: string | null = null;
let lastParseErrorText: string | null = null;

export function consumeLastParseError(): { message: string; text: string } | null {
  const e = lastParseErrorMessage !== null
    ? { message: lastParseErrorMessage, text: lastParseErrorText ?? '' }
    : null;
  lastParseErrorMessage = null;
  lastParseErrorText = null;
  return e;
}

export function parseSectionOutput(raw: string): { content: any[]; globalClasses: any[] } | null {
  lastParseErrorMessage = null;
  lastParseErrorText = null;
  const extracted = extractJSON(raw);
  if (!extracted) return null;
  let parsed: any;
  let parsedText = extracted;
  try {
    parsed = JSON.parse(parsedText);
  } catch {
    try {
      parsedText = repairJSON(extracted);
      parsed = JSON.parse(parsedText);
    } catch (e1: any) {
      // Last resort: pull a {...} block out of arbitrary surrounding text.
      const m = extracted.match(/\{[\s\S]*\}/);
      if (!m) {
        lastParseErrorMessage = e1?.message ?? null;
        lastParseErrorText = parsedText;
        return null;
      }
      parsedText = m[0];
      try {
        parsed = JSON.parse(parsedText);
      } catch (e2: any) {
        lastParseErrorMessage = e2?.message ?? null;
        lastParseErrorText = parsedText;
        return null;
      }
    }
  }
  if (!parsed || typeof parsed !== 'object') return null;
  // Merged-objects collapse parses as VALID JSON (duplicate keys, last wins),
  // so no catch above ever saw it — split the text that actually parsed
  // (post-repair / salvaged span), same as the other two parse sites.
  parsed = applyMergedObjectSplit(parsedText, parsed);
  if (!parsed || typeof parsed !== 'object') return null;
  // Salvage that leaves bare strings/numbers inside content[] means the
  // document was corrupted (e.g. a dropped element `{` opener makes every
  // key a standalone array member). Structurally parseable is not good
  // enough — fail loud so the batch driver's retry regenerates the section
  // instead of pasting junk into the page (live corpus 2026-08-30).
  if (Array.isArray(parsed.content) && parsed.content.some((e: any) => !e || typeof e !== 'object')) {
    return null;
  }
  // Same drift normalization as the single-shot path (parent:"0" strings,
  // numeric ids/paddings) — the batch path used to skip it, so string
  // parents survived into warnings and root-section undercounting.
  parsed = coerceCommonMistakes(parsed);
  return {
    content: Array.isArray(parsed.content) ? parsed.content : [],
    globalClasses: Array.isArray(parsed.globalClasses) ? parsed.globalClasses : [],
  };
}

/** Count children references that point at elements the model never emitted.
 * A section can parse completely while silently missing its tail elements —
 * the parents' children arrays (written first) still list them (live corpus
 * 2026-08-31: entire final-CTA content reduced to ghost refs). rewriteSectionIds
 * prunes what survives, but pruning alone leaves visible holes; the batch
 * driver uses this count to REGENERATE the section once before giving up. */
export function countDanglingChildren(content: any[]): number {
  const ids = new Set<string>();
  for (const el of content) {
    if (el && typeof el === 'object' && typeof el.id === 'string') ids.add(el.id);
  }
  let dangling = 0;
  for (const el of content) {
    if (!el || typeof el !== 'object' || !Array.isArray(el.children)) continue;
    for (const childId of el.children) {
      if (typeof childId !== 'string' || !ids.has(childId)) dangling++;
    }
  }
  return dangling;
}

// ─── Page-context wrapper ─────────────────────────────────────────────────

/** CJK (Han + kana + hangul) detection. With thinking disabled (MiniMax-class
 * extraBody in providers.json), reasoning models drift to English for CJK
 * prompts — the system-prompt LANGUAGE rule alone stops being obeyed. An
 * explicit directive in the USER message restores prompt-language output
 * (live-verified 2026-08-30: "OUR TEAM" without it, "认识我们的团队" with it). */
export function hasCJK(s: string): boolean {
  // 㐀-鿿 Han, ぀-ヿ kana, 가-힯 hangul
  return /[㐀-鿿぀-ヿ가-힯]/.test(s);
}

function languageDirective(userPrompt: string): string {
  if (!hasCJK(userPrompt)) return '';
  // Same wording family as proxy-generate's withLanguageDirective: CJK
  // detection spans Han/kana/hangul, so the directive must say "the request's
  // language", never name one language — a Japanese or Korean page request
  // used to be directed to produce Chinese text (2.0.5.16 review).
  return '\n- LANGUAGE REQUIREMENT (hard): every user-visible string in your section (headings, paragraphs, button labels, labels) MUST be written in the SAME LANGUAGE as the page request above (a Chinese request → Chinese text, Japanese → Japanese) — never drift to English. JSON keys, element names, class names, and ids stay in English\n';
}

/** Slugify a section name into a BEM prefix ("Trust bar" → "trust-bar"). */
function bemPrefix(name: string, index: number): string {
  const slug = name.toLowerCase().replace(/\W+/g, '-').replace(/^-+|-+$/g, '');
  if (slug) return slug;
  // CJK (and other non-ASCII) names slug to '' — every such section used to
  // fall back to the SAME 'section' prefix, so a Chinese/Japanese/Korean
  // batch suggested identical class names in every section and the merge's
  // first-wins dedup cross-contaminated styles (review F2, 2026-09-01:
  // 首页 and 产品特色 both became section__*, the features heading silently
  // inherited the hero's typography). The per-section index keeps prefixes
  // unique without needing transliteration.
  return `sec${index + 1}`;
}

/**
 * Wrap a per-section brief with the page context that section otherwise
 * can't see. Sections are generated independently and merged afterwards;
 * without this wrapper each one invents its own palette, button styling and
 * heading scale, and the merged page reads like N different designers worked
 * on it. Live A/B on MiniMax-M3 (2026-08-30): wrapper → shared ACSS vars in
 * the payload 0→5, shared btn--primary/btn--outline classes appear across
 * sections (dedup merges them), and the CTA stops repeating hero copy.
 *
 * v2 (same day, follow-up A/B/C): the first version CLAMPED the palette
 * ("neutral surfaces + var(--primary), do not invent palettes") — the merged
 * pages came out flat and gray and the user read that as "batch is worse
 * than one-by-one". Variant C (style honored, accent applied with intent)
 * produced the richest payloads of the three (indigo gradients, 70+ class
 * settings vs 58) while keeping the shared button classes, so v2 follows
 * the page request's stated look instead of neutralizing it. Consistency
 * still comes from the shared class names + BEM prefix + h1/h2 rule, not
 * from a palette clamp.
 */
export function buildPageContextWrapper(
  userPrompt: string,
  sections: BatchSection[],
  index: number,
  designTokens?: PlannerDesignTokens,
): string {
  const section = sections[index]!;
  const outline = sections.map((s, i) => `${i + 1}. ${s.name}`).join('\n');
  // Cap the brief echo: the planner already distilled it into section
  // prompts; pathological 50k-char briefs must not be copied into every call.
  const brief = userPrompt.length > 4000 ? userPrompt.slice(0, 4000) + '\n…(truncated)' : userPrompt;
  const tokenPairs = designTokens
    ? Object.entries(designTokens).filter(([, v]) => typeof v === 'string' && v.trim()).map(([k, v]) => `${k}=${v}`)
    : [];
  const tokenLine = tokenPairs.length > 0
    ? `\n- Shared design tokens (use these exact values across every section): ${tokenPairs.join(', ')}`
    : '';
  return `You are generating ONE section of a larger, cohesive page.

FULL PAGE REQUEST (context only — do NOT generate the other sections):
${brief}

PAGE OUTLINE (top to bottom, your section is #${index + 1} of ${sections.length}):
${outline}

DESIGN CONSISTENCY (mandatory — every section of this page follows the same system so the merged page looks like ONE design):
- Style: follow the page request's stated look (colors, mood, spacing) with intent — do NOT flatten it to a generic neutral page. If it names an accent color, apply that accent purposefully (buttons, highlights, icons, badges) using ONE consistent value across your section.${tokenLine}
- Shared components use these EXACT globalClass names in EVERY section (duplicates auto-merge): "btn--primary" and "btn--outline" for buttons; section-specific styles use their own BEM prefix (e.g. "${bemPrefix(section.name, index)}__*")
- Multi-column wrappers (card grids, pricing columns, footer columns, stat rows): put the ACSS grid class id from the system prompt's vocabulary on the wrapper's _cssGlobalClasses — e.g. ["acss_import_grid--auto-3"] for 3 side-by-side columns — the system materializes the responsive settings from it
- Headings: section titles are h2 wearing acss_import_text--xl; only the Hero (page section #1) uses h1 with acss_import_text--xxl; never write font-size yourself
- Section rhythm: the SAME acss_import_section--m token on every section root keeps the page's vertical rhythm uniform (l only for one dramatic band); card/box padding via acss_import_padding--m|s, gaps via acss_import_gap--* — same tokens in every section, so the merged page reads as one system
- Tone of voice: consistent with the page request; do not repeat copy used by other sections${languageDirective(userPrompt)}
NOW GENERATE ONLY THIS SECTION — #${index + 1} ${section.name}:
${section.prompt}

Output exactly ONE root section element (parent 0) plus its globalClasses.`;
}

/** Appended to a section prompt when the first attempt didn't parse or came
 * back incomplete. M3-class models occasionally drop a brace deep inside a
 * large globalClasses array, or emit parents whose children arrays list
 * elements they never wrote (live corpus: every damaged sample was 15k+
 * chars); smaller payloads corrupt and truncate far less often, so the retry
 * demands compactness instead of just re-rolling the same oversized output. */
export const SECTION_RETRY_SUFFIX = `

RETRY — your previous attempt for this section produced invalid or incomplete JSON (elements listed in a parent's children were missing from the output). Generate the section again, but keep the output COMPACT and safe:
- Aggressively hoist repeated styles into globalClasses instead of repeating inline settings
- Keep the total output under ~14,000 characters
- Fewer decorative wrapper elements, same visual result
- COMPACT MEANS STYLES, NEVER LAYOUT: every wrapper whose children sit side-by-side on desktop KEEPS its acss_import_grid--auto-N class, and every acss_import_ token an element wears stays worn (grid, gap, padding, text, section) — compacting by stacking the columns or dropping tokens turns the desktop layout into the mobile one (live footer report 2026-08-31: the retried footer shipped as a single stacked column)
- Every id listed in a children array MUST have its element present in content
- Same output format: one JSON object {"content":[...],"globalClasses":[...]}, no fences`;

/** Appended to the PLANNER prompt on retry (1.0.21). The planner call is the
 *  smallest request in the pipeline; its retry exists mainly for transient
 *  transport errors, but when the output itself didn't parse, a strict-JSON
 *  demand targets that failure mode directly. */
export const PLANNER_RETRY_SUFFIX = `

RETRY — your previous reply was not usable. Reply with ONLY the JSON array of sections, exactly as the format defines it: no prose before or after, no code fences.`;

// ─── Drivers ──────────────────────────────────────────────────────────────

/**
 * Driver-agnostic batch generator. Both the proxy path (ui-react) and the
 * IPC path (Electron main) call into this; they only differ in how they
 * drive the LLM. Pass a `generateFn` that takes (prompt, systemPrompt) and
 * returns the raw model output string.
 */
export interface GenerateBatchWithDriver {
  userPrompt: string;
  signal?: AbortSignal;
  onProgress?: (p: BatchProgress) => void;
  generateFn: (prompt: string, systemPrompt: string, signal?: AbortSignal) => Promise<string>;
  /** Max sections generated concurrently (default 2, clamped 1..10). */
  concurrency?: number;
  /** Optional parallel batch hook (e.g. WP REST /generate-batch via curl_multi). */
  generateBatchFn?: GenerateBatchFn;
  /** Delay in ms before each sequential wave retry (default 600ms in production, 0ms in tests). */
  retryDelayMs?: number;
  /** 1.0.18 (user request): teach the ACSS utility-token vocabulary (grid /
   *  flex / visibility / gap ids) and lean generation on it. Default true —
   *  the product is ACSS-native. When false, a suffix instructs the model to
   *  ignore every acss_import_* teaching and hand-write plain Bricks
   *  breakpoint JSON instead (sites not running Automatic.css). The repair
   *  pass still materializes any stray token deterministically either way. */
  acssTokens?: boolean;
}

/** Appended to SECTION_SYSTEM_PROMPT when acssTokens is false (1.0.32): the
 *  tokens now materialize into plain inline Bricks settings on ANY site, so
 *  the old wholesale "ignore every acss_import_ instruction" override threw
 *  away the reliable layout mechanism and pushed the model back onto the
 *  hand-written CSS values that caused the error/overflow families. The
 *  override is now NARROW: only what actually dies on a non-ACSS site —
 *  naked color/radius/spacing var() values. Token usage is unchanged. */
export const SECTION_NO_ACSS_SUFFIX = `

THIS SITE DOES NOT USE AUTOMATIC.CSS (ACSS) — VALUE OVERRIDE ONLY (token usage above is UNCHANGED):
- KEEP USING every acss_import_ utility token exactly as taught above (grid--auto-N, flex--, display--, gap--, padding--, text--, section--, justify/align): the system materializes each one into plain inline Bricks settings on ANY site, with or without ACSS — they are precisely how this site gets its responsive layout
- Colors: plain hex literals {"hex":"#0f172a"} — this site defines NO ACSS color tokens, so a naked var(--primary) border or background is an undefined variable that kills the whole declaration on the live page. If you use var() at all, ALWAYS with a literal fallback: {"raw":"var(--primary, #2563eb)"}
- Border radii: unitless px literals ("12"), never var(--radius-*) — the variable is undefined here
- Hand-written sizes (only where a token genuinely can't express the intent): unitless px literals ("40"), never naked var(--space-*)/var(--grid-*) values — they are undefined on this site
- Repeated styles still go into globalClasses you DEFINE yourself (BEM names, real settings) — the only thing that changes is which VALUES go inside them`;

interface SectionRunState {
  attempted: boolean;
  parsed: { content: any[]; globalClasses: any[] } | null;
  ghostFallback: { content: any[]; globalClasses: any[] } | null;
  lastError: string;
  failureKind: 'none' | 'transport' | 'parse';
  notes: string[];
}

function defaultRetryDelayMs(): number {
  if (typeof process !== 'undefined' && (process.env?.VITEST || process.env?.NODE_ENV === 'test')) {
    return 0;
  }
  return 600;
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function evaluateSectionRaw(
  sectionName: string,
  sectionRaw: string,
  attempt: number,
  state: SectionRunState,
): void {
  const candidate = parseSectionOutput(sectionRaw);
  if (candidate && candidate.content.length > 0) {
    const dangling = countDanglingChildren(candidate.content);
    if (dangling === 0 || attempt === 1) {
      state.parsed = candidate;
      if (dangling > 0) {
        state.notes.push(
          `${sectionName}: pruned ${dangling} child reference(s) to elements the model never emitted`,
        );
      }
    } else {
      state.ghostFallback = candidate;
      state.lastError = `${dangling} children reference elements missing from the output`;
    }
    return;
  }

  state.lastError = candidate ? 'no elements in output' : 'JSON parse failed';
  if (!candidate) {
    // eslint-disable-next-line no-console
    console.error(`[bricks-likeme] ${sectionName}: unparseable section output (${sectionRaw.length} chars)`, sectionRaw);
    let at = '';
    const parseErr = consumeLastParseError();
    const pm = parseErr ? /position (\d+)/.exec(parseErr.message) : null;
    if (pm) {
      const pos = parseInt(pm[1]!, 10);
      const text = parseErr!.text;
      at = pos <= text.length
        ? ` — error at char ${pos}: …${JSON.stringify(text.slice(Math.max(0, pos - 100), pos + 100))}…`
        : ` — error past end (char ${pos} of ${text.length}): truncated output`;
    }
    state.lastError = `JSON parse failed (${sectionRaw.length} chars) — head: ${JSON.stringify(sectionRaw.slice(0, 200))} … tail: ${JSON.stringify(sectionRaw.slice(-300))}${at}`;
  }
}

export async function generateBatchWith(opts: GenerateBatchWithDriver): Promise<BatchResult> {
  // Step 0: structured parse
  let sections = parseStructuredSections(opts.userPrompt);
  let designTokens: PlannerDesignTokens | undefined;

  // Step 1: AI planner fallback
  if (!sections) {
    // 1.0.21 (live 2026-09-03): one retry. A single fast HTTP 502 from the
    // provider/gateway killed the whole batch here ("Planning failed: HTTP
    // 502 … (after 2s)" on every prompt, all day) even though a second call
    // moments later is exactly what clears a transient outage — the section
    // loop below has had this shape since 2.0.5.14; the planner call was the
    // one transport error in the pipeline with zero retry. Abort-aware: a
    // cancelled call (AbortError) exits through the loop condition and never
    // re-fires. Parse failures retry too, with a strict-JSON demand appended
    // (planner output is small; the retry is cheap).
    let lastPlanError = '';
    for (let attempt = 0; attempt < 2 && !sections && !opts.signal?.aborted; attempt++) {
      opts.onProgress?.({
        current: 0,
        total: 1,
        sectionName: attempt === 0 ? 'AI planning sections…' : 'AI planning sections… (retry)',
        status: 'generating',
      });
      try {
        const planRaw = await opts.generateFn(
          opts.userPrompt + (attempt === 0 ? '' : PLANNER_RETRY_SUFFIX),
          PLANNER_SYSTEM_PROMPT,
          opts.signal,
        );
        const planned = parsePlannerPlan(planRaw);
        if (planned) {
          sections = planned.sections;
          designTokens = planned.designTokens;
        } else {
          lastPlanError = 'planner output was not valid section JSON';
        }
      } catch (e: any) {
        lastPlanError = e?.message ?? '?';
      }
    }
    if (!sections) {
      return { ok: false, errors: ['Planning failed: ' + lastPlanError], warnings: [] };
    }
  }

  // Step 2: generate each section (concurrent waves or worker pool) + merge in exact section order
  const concurrency = Math.max(1, Math.min(10, Math.floor(opts.concurrency ?? 2)));
  const retryDelayMs = Math.max(0, opts.retryDelayMs ?? defaultRetryDelayMs());
  const sectionSystemPrompt = opts.acssTokens === false
    ? SECTION_SYSTEM_PROMPT + SECTION_NO_ACSS_SUFFIX
    : SECTION_SYSTEM_PROMPT;

  const states: SectionRunState[] = sections.map(() => ({
    attempted: false,
    parsed: null,
    ghostFallback: null,
    lastError: '',
    failureKind: 'none',
    notes: [],
  }));

  const sectionPrompts = sections.map((_, i) =>
    buildPageContextWrapper(opts.userPrompt, sections!, i, designTokens),
  );

  if (opts.generateBatchFn) {
    // Wave-based parallel batch execution (e.g. PHP curl_multi /generate-batch)
    for (let start = 0; start < sections.length; start += concurrency) {
      if (opts.signal?.aborted) break;
      const waveIndices: number[] = [];
      for (let i = start; i < Math.min(start + concurrency, sections.length); i++) {
        waveIndices.push(i);
        states[i]!.attempted = true;
        opts.onProgress?.({
          current: i + 1,
          total: sections.length,
          sectionName: sections[i]!.name,
          status: 'generating',
        });
      }

      // Attempt 0 for the whole wave
      const waveRequests: BatchGenerateRequest[] = waveIndices.map((i) => ({
        systemPrompt: sectionSystemPrompt,
        userMessage: sectionPrompts[i]!,
      }));

      let waveResults: BatchGenerateItemResult[] = [];
      try {
        waveResults = await opts.generateBatchFn(waveRequests, opts.signal);
      } catch (e: any) {
        const msg = e?.message ?? '?';
        waveResults = waveIndices.map(() => ({ text: '', error: msg }));
      }

      const retryIndices: number[] = [];
      for (let k = 0; k < waveIndices.length; k++) {
        const i = waveIndices[k]!;
        const s = sections[i]!;
        const state = states[i]!;
        const res = waveResults[k];
        if (!res || res.error || !res.text) {
          state.lastError = res?.error || 'empty response';
          state.failureKind = 'transport';
        } else {
          evaluateSectionRaw(s.name, res.text, 0, state);
          if (!state.parsed) state.failureKind = 'parse';
        }
        if (!state.parsed && !opts.signal?.aborted) {
          retryIndices.push(i);
        }
      }

      // Sequential retries (1 at a time) for failed/damaged items in this wave:
      // up to 2 retries (3 total attempts) for transient transport/HTTP/empty errors,
      // 1 retry (2 total attempts) for parse/ghost errors.
      for (const i of retryIndices) {
        const s = sections[i]!;
        const state = states[i]!;
        let retriesDone = 0;

        while (!state.parsed && !opts.signal?.aborted) {
          const maxRetries = state.failureKind === 'transport' ? 2 : 1;
          if (retriesDone >= maxRetries) break;
          retriesDone++;

          if (retryDelayMs > 0) {
            await sleepAbortable(retryDelayMs, opts.signal);
            if (opts.signal?.aborted) break;
          }

          opts.onProgress?.({
            current: i + 1,
            total: sections.length,
            sectionName: retriesDone === 1 ? `${s.name} (retry)` : `${s.name} (retry ${retriesDone})`,
            status: 'generating',
          });

          const retryReq: BatchGenerateRequest = {
            systemPrompt: sectionSystemPrompt,
            userMessage: sectionPrompts[i]! + SECTION_RETRY_SUFFIX,
          };

          let res: BatchGenerateItemResult | undefined;
          try {
            const arr = await opts.generateBatchFn([retryReq], opts.signal);
            res = arr[0];
          } catch (e: any) {
            res = { text: '', error: e?.message ?? '?' };
          }

          if (!res || res.error || !res.text) {
            state.lastError = res?.error || 'empty response';
            state.failureKind = 'transport';
          } else {
            const isFinal = retriesDone >= 2 || state.failureKind === 'parse';
            evaluateSectionRaw(s.name, res.text, isFinal ? 1 : 0, state);
            if (!state.parsed) state.failureKind = 'parse';
          }
        }
      }

      // Finalize wave status notifications in section order
      for (const i of waveIndices) {
        const s = sections[i]!;
        const state = states[i]!;
        if (!state.parsed && state.ghostFallback) {
          state.parsed = state.ghostFallback;
          state.notes.push(
            `${s.name}: retry produced nothing usable — kept the first attempt and pruned ${countDanglingChildren(state.ghostFallback.content)} child reference(s)`,
          );
        }
        opts.onProgress?.({
          current: i + 1,
          total: sections.length,
          sectionName: s.name,
          status: state.parsed ? 'done' : 'failed',
        });
      }
    }
  } else {
    // Worker-pool concurrent execution over generateFn
    let nextIdx = 0;
    const workerCount = Math.min(concurrency, sections.length);

    const runWorker = async (): Promise<void> => {
      while (true) {
        if (opts.signal?.aborted) break;
        const i = nextIdx++;
        if (i >= sections!.length) break;

        const s = sections![i]!;
        const state = states[i]!;
        state.attempted = true;
        const sectionPrompt = sectionPrompts[i]!;

        for (let attempt = 0; attempt < 2 && !state.parsed && !opts.signal?.aborted; attempt++) {
          opts.onProgress?.({
            current: i + 1,
            total: sections!.length,
            sectionName: attempt === 0 ? s.name : `${s.name} (retry)`,
            status: 'generating',
          });
          try {
            const sectionRaw = await opts.generateFn(
              attempt === 0 ? sectionPrompt : sectionPrompt + SECTION_RETRY_SUFFIX,
              sectionSystemPrompt,
              opts.signal,
            );
            evaluateSectionRaw(s.name, sectionRaw, attempt, state);
          } catch (e: any) {
            state.lastError = e?.message ?? '?';
          }
        }

        if (!state.parsed && state.ghostFallback) {
          state.parsed = state.ghostFallback;
          state.notes.push(
            `${s.name}: retry produced nothing usable — kept the first attempt and pruned ${countDanglingChildren(state.ghostFallback.content)} child reference(s)`,
          );
        }

        opts.onProgress?.({
          current: i + 1,
          total: sections!.length,
          sectionName: s.name,
          status: state.parsed ? 'done' : 'failed',
        });
      }
    };

    const workers: Array<Promise<void>> = [];
    for (let w = 0; w < workerCount; w++) {
      workers.push(runWorker());
    }
    await Promise.all(workers);
  }

  // Merge in EXACT section order (0..N-1) regardless of completion order
  const errors: string[] = [];
  const notes: string[] = [];
  const allContent: any[] = [];
  const allClasses: any[] = [];

  for (let i = 0; i < sections.length; i++) {
    const s = sections[i]!;
    const state = states[i]!;
    if (!state.attempted) continue;
    for (const n of state.notes) notes.push(n);

    if (!state.parsed) {
      errors.push(`${s.name}: ${state.lastError}`);
      continue;
    }

    const rr = repairResponsive(state.parsed);
    const rrNote = responsiveRepairNote(s.name, rr);
    if (rrNote) notes.push(rrNote);

    rewriteSectionIds(state.parsed, i);
    for (const el of state.parsed.content) allContent.push(el);
    for (const gc of state.parsed.globalClasses) allClasses.push(gc);
  }

  const deduped = dedupGlobalClassesByName(allContent, allClasses);

  // 1.0.8 (live round 2026-09-01): rewriteSectionIds namespaces ids by
  // INTRA-batch section index — every batch run's section 0 gets prefix "00",
  // so pasting two batch pages (or a batch page plus single-shot sections)
  // onto the same Bricks page collides ids and cross-links the trees — the
  // desktop layout collapses to stacked columns from the second paste on.
  // Re-id the merged result once with a per-run random salt, the same
  // treatment single-shot output gets inside normalizeIds. Idempotent on an
  // already-unique merge: the only real action is the re-id itself.
  normalizeIds(deduped);

  // 1.0.28 (pitfall 131): Bricks matches pasted globalClasses against the
  // SITE-WIDE class store by NAME — a name any earlier paste already seeded
  // (fresh page or not) doesn't register its new id and the live page emits
  // zero CSS for it (editor still renders from memory). Salt every payload
  // class name per run AFTER the dedup/name-merge above (which matches by
  // name); acss_import_* keeps its site-binding name. Surface the salt so a
  // user inspecting class names in Bricks understands the suffix.
  const noncedClasses = nonceGlobalClassNames(deduped);
  const classSaltNote = noncedClasses
    ? `namespaced ${noncedClasses} class name(s) with this run's salt suffix — collision guard against classes already registered on the site (styling identical, names unique per paste)`
    : '';

  // Schema-validate the merged payload so the caller can surface issues
  // (unknown element name, malformed id, orphan child, etc.) as warnings.
  // We do NOT hard-reject — Bricks is tolerant of minor drift and the user
  // can still paste partial-valid output. Single-section generate() runs
  // this same validator and rejects hard; batch takes the softer path
  // because partial output across N sections is still useful.
  const warnings: string[] = [];
  // Sections that survived with ghost children pruned (retry didn't fully
  // cure them) — surface as warnings, not errors: the page is still usable.
  warnings.push(...notes);
  if (classSaltNote) warnings.push(classSaltNote);
  if (deduped.conflicts && deduped.conflicts.length > 0) {
    // Dedupe dropped same-name-different-style variants — tell the user
    // instead of letting a section silently render with another's padding.
    warnings.push(...deduped.conflicts);
  }
  if (deduped.content.length > 0) {
    const validation = validate({
      id: 99999,
      name: 'batch',
      title: 'Batch',
      type: 'section',
      content: deduped.content,
      // 1.0.10: without this, the validator sees zero defined classes and
      // flags EVERY `_cssGlobalClasses` reference on the page as dangling —
      // a 7-section batch emitted ~100 false "no styling" warnings on top of
      // the real ones, burying the report (live: TaskFlow page, 2026-09-01).
      globalClasses: deduped.globalClasses,
    });
    if (!validation.ok) {
      warnings.push(...validation.errors);
    }
    if (validation.warnings.length > 0) {
      warnings.push(...validation.warnings);
    }
  }

  return {
    ok: deduped.content.length > 0,
    merged: deduped,
    errors,
    warnings,
    plan: sections,
  };
}

/**
 * Convenience driver that talks to the LLM directly via core's provider
 * registry. Desktop (Electron main) calls this; ui-react uses
 * generateBatchWith() with its fetch-based proxyGenerate as the driver.
 */
export interface GenerateBatchOptions {
  userPrompt: string;
  provider: ProviderName;
  apiKey: string;
  model?: string;
  signal?: AbortSignal;
  onProgress?: (p: BatchProgress) => void;
  /** Max concurrent sections (default 2). */
  concurrency?: number;
  /** See GenerateBatchWithDriver.acssTokens (1.0.18). */
  acssTokens?: boolean;
}

export async function generateBatch(opts: GenerateBatchOptions): Promise<BatchResult> {
  const provider = getProvider(opts.provider);
  const model = opts.model ?? provider.defaultModel;

  const generateFn = async (prompt: string, systemPrompt: string, signal?: AbortSignal): Promise<string> => {
    let out = '';
    const stream = provider.streamChat({
      systemPrompt,
      userContent: [{ type: 'text', text: prompt }],
      model,
      apiKey: opts.apiKey,
      signal: signal ?? opts.signal,
    });
    for await (const chunk of stream) {
      if (chunk.delta) out += chunk.delta;
    }
    return out;
  };

  return generateBatchWith({
    userPrompt: opts.userPrompt,
    signal: opts.signal,
    onProgress: opts.onProgress,
    generateFn,
    concurrency: opts.concurrency,
    acssTokens: opts.acssTokens,
  });
}
