// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
//
// Deterministic responsive repair (2.0.5.15): the model keeps drifting on
// Bricks' responsive model no matter how loud the prompt rules are (live T1
// corpus 2026-08-31: 19 of 23 base `_direction`s were "column" — mobile-first
// authoring that stacks the DESKTOP layout too, which is exactly the
// "desktop renders the mobile layout" report; earlier corpora showed bare
// `1fr` tracks and missing tablet keys — pitfall 2.0.5.9/.10 twice). Rules
// teach, examples demonstrate, but the belt-and-suspenders for this class of
// drift is a post-pass that walks the finished settings objects and:
//
//   0. materializes ACSS grid utility classes (acss_import_grid--auto-N and
//      friends, named by the generator on the wrapper's _cssGlobalClasses)
//      into deterministic inline desktop columns — the 2.0.5.17 fix for the
//      T2 corpus where card/pricing/footer wrappers shipped with NO grid at
//      all: repair can collapse existing columns, but cannot invent desktop
//      multi-column that was never written. Track lists are transcribed from
//      the real automatic.css 3.3.5 SCSS maps, not guessed;
//   1. merges `:desktop` overrides into base (that's what the model meant —
//      base IS the desktop layout in Bricks) and drops the KNOWN bogus
//      responsive aliases (:lg/:md/:sm/:xl/:xs) — Bricks silently discards
//      those keys. Interaction-state suffixes (:hover/:active/:focus — real
//      Bricks keys our own prompt Example 2 ships on btn--outline) are NOT
//      touched: pass 1 acts on an explicit deny-list, never on "anything
//      colon-shaped I don't recognize" (2.0.5.16 review: that deleted every
//      hover style from generated pages);
//   2. injects MISSING collapse keys for multi-column grids and flex rows
//      (tablet_portrait / mobile_landscape / mobile_portrait) — never
//      overwrites a key the model wrote;
//   3. hardens bare `1fr` tracks to `minmax(0, 1fr)` (2.0.5.9: the auto
//      minimum of a bare 1fr lets one long word push a track past the
//      viewport) — values containing var()/minmax() are left alone.
//
// It runs on every element.settings AND every globalClasses[].settings —
// layout lives in both places. Wired into the batch driver (single source:
// proxy and desktop paths share generateBatchWith) and the single-shot
// post-processing chain in useGenerate.

/** Responsive aliases models hallucinate that Bricks silently discards.
 *  Deny-list on purpose: the colon namespace is shared with Bricks'
 *  interaction states (:hover/:active/:focus) and the four valid variants
 *  (mobile_portrait/mobile_landscape/tablet_portrait/tablet_landscape),
 *  none of which may be touched here. */
const BOGUS_RESPONSIVE = new Set(['lg', 'md', 'sm', 'xl', 'xs']);

export interface ResponsiveRepairReport {
  /** ACSS grid class names materialized into element settings (see
   *  `acssGridTracks` below — the 2.0.5.17 fix for "desktop renders stacked:
   *  the model never wrote any grid at all"). */
  materializedGrids: number;
  /** ACSS utility tokens (flex--col-l / display--m-none / gap--m-s …)
   *  transcribed into element settings (1.0.18 — the model names the token,
   *  the breakpoints become deterministic; no-ACSS sites get the inline
   *  fallback, ACSS sites get both agreeing). */
  materializedUtilities: number;
  /** Hand-written settings keys/properties deleted because a worn token owns
   *  the property (1.0.32 — ONE MECHANISM PER PROPERTY made deterministic;
   *  the token's transcribed values win over model-written ones). */
  dietStrips: number;
  /** `:desktop` values merged into their base key. */
  mergedDesktop: number;
  /** Known bogus responsive aliases (":lg" etc.) dropped — Bricks discards
   *  these silently. Interaction-state suffixes never count here. */
  droppedSuffixes: number;
  /** Collapse keys injected for multi-column grids / flex rows. */
  injectedFallbacks: number;
  /** Multi-column grids whose BASE `_direction` was "column" — Bricks maps
   *  container direction to grid-auto-flow, so column flow stacks every item
   *  in track 1 even with a repeat(3, …) template (the "pricing renders 3
   *  vertical rows on desktop" live report, 2026-08-31 1.0.1 retest). */
  straightenedFlows: number;
  /** Bare `1fr` tracks rewritten to `minmax(0, 1fr)`. */
  hardenedTracks: number;
  /** One-sided-zero base paddings given a symmetric value at the stacked
   *  breakpoints (mobile gutter equalization). */
  equalizedGutters: number;
  /** Missing narrower-breakpoint `_width`/`_height` overrides filled from the
   *  nearest wider defined value (Bricks breakpoints fall back to BASE, not
   *  to each other). */
  cascadedSizes: number;
  /** `__intro`/`__heading`/`__title` classes given centered text at the
   *  mobile breakpoints. */
  centeredIntros: number;
  /** Sections containing absolutely-positioned descendants given an
   *  element-level `_position:relative` + `_overflow:hidden` clip. */
  clippedSections: number;
  /** Missing mobile_portrait keys (and group-object properties) filled from
   *  the effective mobile_landscape value (Bricks falls back to the desktop
   *  BASE at mobile_portrait, not to the adjacent breakpoint). */
  completedPhonePortrait: number;
  /** Slider breakpoint heights of "auto" removed (a slider's slides size from
   *  the slider's own height — auto collapses the slide track). */
  sliderHeights: number;
  /** Slider elements given runtime fixes: isset-trap boolean controls deleted
   *  (in Bricks PRESENCE of `pagination`/`arrows`/… means ON, so a
   *  model-written `arrows:false` still shows arrows), the invented `effect`
   *  key renamed to Bricks' `type`, and/or CSS-channel heights mirrored into
   *  the JS `height` channel that actually drives the Splide track (Bricks
   *  defaults that channel to 50vh when absent). */
  hardenedSliders: number;
  /** Blank slider slides (no children, no text, no background) dropped — and
   *  sliders left with nothing to show dropped with them. */
  droppedEmptySlides: number;
  /** Slides stamped with element-level `_position:relative` +
   *  `_overflow:hidden` when neither the slide nor a class it wears provides
   *  them — the clip that keeps absolute overlays inside the slide (the A1
   *  live hero's unattached slide class let overlays escape the slide and
   *  push the whole page sideways). */
  insuredSlides: number;
  /** GlobalClasses stamped with a BASE `_display:"none"` (and no show key at
   *  any breakpoint) worn by content elements — the hide key removed: a
   *  pasted section runs no JavaScript, so the content was permanently
   *  invisible (the A1 fake-accordion's answer class). */
  unhidClassContent: number;
  /** Empty nav-menu elements dropped (no menu assigned, no children, no
   *  text) — a junk <nav> that promised a mobile menu and rendered nothing. */
  droppedEmptyNavs: number;
  /** Button-only wrappers hoisted out of card grids into the nearest
   *  preceding card that lacks a button of its own (the A6 Pro tier's CTA
   *  shipping as its own grid cell outside the card). */
  hoistedGridButtons: number;
  /** Mobile-hidden navigation clusters un-hidden when their section has no
   *  burger element to bring them back — phones lost the menu entirely. */
  unhiddenMobileClusters: number;
  /** Class references the payload never defines, stripped — they render
   *  unstyled live and flag `_exists:false` in the Bricks class manager
   *  (the A7 footer copyright bar's cbr* classes). */
  strippedDanglingRefs: number;
  /** RTL reading direction transcribed from dead channels (`direction` plain
   *  key / `_direction` holding "rtl"/"ltr" — the flex-axis control) into a
   *  COMPLETE `.class { direction: rtl; }` rule in `_cssCustom` (1.0.20
   *  introduced the transcription, 1.0.23 made it a real rule: Bricks emits
   *  `_cssCustom` verbatim, so the bare form never rendered and the live C5
   *  Arabic page shipped LTR reading order on 2026-09-03). */
  rtlTranscribed: number;
  /** BARE `_cssCustom` bodies (declarations with no selector — model output
   *  taught bare before 1.0.23, plus the 1.0.14 gradient lift's transport
   *  form) wrapped into complete CSS rules, the only shape Bricks' verbatim
   *  stylesheet emission renders (1.0.23, C5 live corpus: the section
   *  gradient in the same bare string died with the dead direction). */
  cssRulesWrapped: number;
  /** Fixed-px `_width` values clamped to "100%" at the breakpoints they can
   *  overflow (width ≥ the breakpoint's narrowest viewport). A fixed width
   *  applies at EVERY breakpoint down to a 320px phone (1.0.20, C10 live
   *  corpus 2026-09-03: a 640px subtitle class scrolled the pricing page to
   *  660px on a 375px phone). */
  clampedWidths: number;
  /** Empty text elements (heading/text-basic with no text and no class)
   *  dropped — they render nothing but pollute the builder with "Here goes
   *  my text" placeholders (1.0.20, C10 live corpus). */
  droppedEmptyTexts: number;
  /** Childless containers whose merged settings (own + worn classes) carry
   *  no content and no visual styling dropped — an invisible box that still
   *  occupies a grid/flex slot (1.0.20, C6 hero intro / C10 empty Pro row;
   *  subsumes the 1.0.19 zero-key block drop). Spacers keep surviving via
   *  a fixed _height. */
  droppedJunkBlocks: number;
  /** Sections whose entire subtree carries no text/image/button/nav/icon
   *  dropped — a whole blank band on the page (1.0.20, C10's Pro section
   *  after its empty grid row dropped). */
  droppedEmptySections: number;
  /** Multi-track grids with ≥2 bare text leaves as direct children collapsed
   *  to a single track at every width — auto-placement scatters flat leaves
   *  across tracks (year→r1c1, title→r1c2, description→r2c1) and on a phone
   *  squeezes the first text into a 48px column (1.0.20, C6 timeline events
   *  + C10's flat card interiors). */
  collapsedScatterGrids: number;
  /** Content-rich clusters (≥3 text leaves) un-hidden at mobile breakpoints
   *  in a section with no burger — extends the interactive-cluster reveal to
   *  text content a phone must not lose (1.0.20, C3's blank phone page). */
  unhiddenMobileContent: number;
  /** Naked heading/text-basic elements inside a verifiably dark background
   *  stamped with an explicit `_typography.color` of their own — the taught
   *  hero pattern puts the section color on the intro block and lets headings
   *  inherit, but when the model drops that source the builder canvas still
   *  renders light (it styles from the in-memory tree) while the live page
   *  emits no color rule at all and the text falls back to the theme's dark
   *  body color: black on navy, unreadable (1.0.26, live 2026-09-04
   *  path-pack.com hero H1 + footer, white-in-editor/black-live family). */
  insuredDarkTexts: number;
  /** Colon-form style keys whose suffix is a GROUP SUBKEY (`_border:radius`,
   *  `_border:width`) folded into the nested group Bricks actually reads —
   *  the colon namespace belongs to breakpoints/states, so the value was
   *  dead (1.0.27, live benefits payload: btn--outline's `_border:radius`
   *  shipped square corners, hero__tagline's `_border:width` no border). */
  foldedColonStyleKeys: number;
  /** Model-stranded group-level hexes (`_background:{color:{raw:"var(--x)"},
   *  hex:"#f5f7fa"}` — Bricks never reads a hex at that level) lifted into
   *  the var() as its literal fallback / into `color` when absent (1.0.27). */
  liftedStrandedHexes: number;
  /** Naked var() colors given a literal fallback (`var(--x, #hex)`): an
   *  undefined custom property inside a border/background declaration
   *  invalidates the WHOLE declaration — borders vanish, cards go
   *  transparent on the live page while the builder still previews them
   *  (1.0.27, live 2026-09-04 path-pack.com: benefit cards borderless). */
  insuredVarColors: number;
  /** Naked var() occurrences inside CSS TEXT — _cssCustom rules and
   *  gradient transport strings in a background color channel — given a
   *  literal fallback. Same declaration-killer semantics as above (an
   *  undefined var kills the whole gradient/rule), different channel: free
   *  CSS text, not a structured color object (1.0.27). */
  insuredCustomCssVars: number;
  /** `_padding`/`_margin` side values carrying a trailing `!important`
   *  stripped (1.0.28, pitfall 133 — the shape our own batch examples
   *  taught; dead weight in a self-contained paste). Units deliberately
   *  preserved: they come from real ACSS exports and rem→px is root-size
   *  ambiguous. */
  cleanedSpacings: number;
  /** Dark-background leaves whose only color source is a WORN CLASS given an
   *  element-level copy of that same color (1.0.28, live ③: the heading's
   *  class failed to register → no color reached the live page → black on
   *  navy; the builder canvas still rendered it light). Same value, higher-
   *  availability channel — nothing changes while the class binds. */
  doubledClassColors: number;
  /** Text-bearing headings wearing the shared minted `text-wrap: balance`
   *  class (1.0.28 — ACSS behavior a paste doesn't inherit; kills the
   *  lone-last-word line the fluid font sizes produce). */
  balancedHeadings: number;
  /** Short absolutely-positioned badge text-basic elements demoted back
   *  into flow (position/offset keys stripped) — the 1.0.8 badge law's
   *  repair-side backstop (1.0.28, ⑥ live batch). */
  inlinedBadges: number;
  /** Invented `cursor` subkeys deleted from `_typography` groups — not a
   *  Bricks typography key; inert junk from the fake-accordion family
   *  (1.0.28, ⑥; the 1.0.16 strip already covered the _cssCustom channel). */
  strippedCursorKeys: number;
  /** Label-only placeholder row cells dropped — the ≥3 childless text-less
   *  block children of a grid/flex wrapper (the logo-strip shape, ⑥ live
   *  2026-09-05: six blank pills whose brand names lived only in `label`
   *  fields). */
  droppedPlaceholderRows: number;
}

/** ACSS grid utility classes the generator may put on a wrapper's
 *  `_cssGlobalClasses` (id convention `acss_import_<name>` — the site's
 *  "Import ACSS classes" binding, the same convention prompt Example 3
 *  already uses for btn--primary). Returns the exact track list the real
 *  ACSS stylesheet generates for that class, transcribed from
 *  automatic.css 3.3.5 SCSS (`$grids` standard + premade maps): every track
 *  is `minmax(0, 1fr)`-based — the same philosophy as our bare-1fr
 *  hardening, so inline materialization and the plugin stylesheet agree.
 *
 *  Deliberately NOT materialized: grid--1 / grid--auto-1 (explicit stack),
 *  grid--{s,m,l,xl,xxl}-N (modifier-only classes, no base grid),
 *  grid--auto-fill / -fit / -rows / grid--stack-* (behavior flags),
 *  grid--gap / grid--alternate-*. A wrong null is a no-op; a wrong track
 *  list would fabricate columns the layout never asked for. */
function acssGridTracks(id: string): string | null {
  let m = /^acss_import_grid--auto-(\d{1,2})$/.exec(id)
    || /^acss_import_grid--(\d{1,2})$/.exec(id);
  if (m) {
    const n = parseInt(m[1]!, 10);
    return n >= 2 && n <= 12 ? `repeat(${n}, minmax(0, 1fr))` : null;
  }
  m = /^acss_import_grid--auto-([123])-([123])$/.exec(id)
    || /^acss_import_grid--([123])-([123])$/.exec(id);
  if (m) {
    const a = m[1]!;
    const b = m[2]!;
    return a !== b ? `minmax(0, ${a}fr) minmax(0, ${b}fr)` : null;
  }
  return null;
}

/** Track count an ACSS grid utility class id materializes to — exported for
 *  the orphan-class adoption pass in coerce (1.0.8) so both sides share one
 *  regex source instead of drifting.
 *
 *  R17 fix: this used to count `minmax(` occurrences, which is 1 for every
 *  `repeat(N, …)` string — grid--auto-N always reported 1 track, so the
 *  adoption pass could never match an N-child wrapper and the whole auto-N
 *  orphan family was dead (only the ratio classes counted correctly). Parse
 *  the repeat() form first, same as countTracks. */
export function acssGridTrackCount(id: string): number | null {
  const tracks = acssGridTracks(id);
  if (!tracks) return null;
  const repeat = /repeat\(\s*(\d+)\s*,/.exec(tracks);
  if (repeat) return parseInt(repeat[1]!, 10);
  return (tracks.match(/minmax\(/g) ?? []).length;
}

/** ACSS → Bricks breakpoint mapping for the utility token families
 *  (transcribed from the real automatic.css 3.3.5 — E:\temp\acss-study\
 *  build\automatic.css). ACSS breakpoints are max-width l 992 / m 768 /
 *  s 480; Bricks' are tablet_portrait 991 / mobile_landscape 767 /
 *  mobile_portrait 478. The 1px offsets are sub-visual; xl 1366 has NO
 *  Bricks equivalent (tablet_landscape is 1199) and is deliberately not
 *  taught. Downward cascade: each ACSS bp covers itself plus every Bricks
 *  breakpoint narrower than it. */
const ACSS_BP_TO_BRICKS: Record<string, readonly string[]> = {
  l: ['tablet_portrait', 'mobile_landscape', 'mobile_portrait'],
  m: ['mobile_landscape', 'mobile_portrait'],
  s: ['mobile_portrait'],
};

/** --space-* utility values as concrete px for the no-ACSS fallback
 *  (compiled automatic.css: 1.896 / 2.133 / 2.4 / 2.7 / 3.038 / 3.42 rem,
 *  rem = 10px — rounded to whole px). Shared by the gap-- and padding--
 *  families: on ACSS sites both read the same fluid --space-* var, so their
 *  inline fallbacks must agree with each other too. */
const ACSS_SPACE_PX: Record<string, string> = { xs: '19', s: '21', m: '24', l: '27', xl: '30', xxl: '34' };

/** Fluid utility endpoints transcribed from the compiled automatic.css
 *  (root font-size 62.5% → 1rem = 10px): [floor@360px, ceiling@1366px],
 *  rounded to whole px. ACSS typography/section spacing scale FLUIDLY via
 *  clamp() — no responsive class variants exist for them, which is exactly
 *  why they transcribe so well: one token, deterministic at every width.
 *  text--xs is degenerate (floor above ceiling in ACSS's own math) and
 *  collapses to the static pure value. */
const ACSS_TEXT_PX: Record<string, [string, string]> = {
  xs: ['13', '13'],
  s: ['13', '14'],
  m: ['16', '18'],
  l: ['19', '24'],
  xl: ['23', '32'],
  xxl: ['28', '43'],
};

/** --section-space-* endpoints (section--{size} vertical padding). The xl/xxl
 *  ceilings look huge because they ARE — ACSS reserves them for full-screen
 *  bands; ordinary content sections sit on xs/s/m. Transcribed faithfully
 *  anyway; the prompt steers the model to the sane end of the scale. */
const ACSS_SECTION_PX: Record<string, [string, string]> = {
  xs: ['43', '53'],
  s: ['55', '80'],
  m: ['72', '120'],
  l: ['94', '180'],
  xl: ['122', '270'],
  xxl: ['158', '405'],
};

/** --gutter endpoints (the horizontal half of section--* utilities). */
const ACSS_GUTTER_PX: [string, string] = ['24', '30'];

/** --space-* FLUID endpoints — what padding--{size} actually reads on an
 *  ACSS site (floor@360 → ceiling@1366, compiled automatic.css). The gap--
 *  family keeps the flat pure-scale table above (shipped 1.0.18, pinned by
 *  tests, conservative at the floor); padding-- transcribes the real fluid
 *  pair exactly like text--/section-- do. */
const ACSS_SPACE_FLUID_PX: Record<string, [string, string]> = {
  xs: ['13', '19'],
  s: ['18', '20'],
  m: ['24', '30'],
  l: ['31', '45'],
  xl: ['41', '68'],
  xxl: ['53', '101'],
};

/** Stepped approximation of ACSS's fluid clamp(): ceiling at base (desktop),
 *  a quarter-step down at mobile_landscape, floor at mobile_portrait. The
 *  inline fallback cannot carry clamp() (Bricks numeric fields take px; a
 *  calc() font value is the suspect 坑132 class) — three flat steps track the
 *  curve closely enough that the audit's 375px measurement sees the floor,
 *  exactly where the real class sits at phone widths. */
function fluidSteps(pair: readonly [string, string]): [string, string, string] {
  const min = parseInt(pair[0]!, 10);
  const max = parseInt(pair[1]!, 10);
  return [String(max), String(Math.round(min + 0.25 * (max - min))), String(min)];
}

/** All four padding sides at one step value. */
const padAll = (v: string) => ({ top: v, right: v, bottom: v, left: v });

/** Literal fallbacks for CSS custom-property color names (var(--x, fallback)
 *  semantics — the fallback renders ONLY on sites that don't define the var,
 *  so a proper ACSS install is untouched). The neutral ladder follows ACSS's
 *  own default neutral palette (Tailwind slate), i.e. the insurance value is
 *  what the name already means where it IS defined. The shade-* family
 *  beyond shade-black/-shade-white, plus neutral-medium, exist on NO ACSS
 *  install — they are generator hallucinations our own pre-1.0.27 prompt
 *  examples taught (live defect 2026-09-04 path-pack.com: benefit cards had
 *  borders in the Bricks editor and none on the live page — an undefined var
 *  inside a border shorthand invalidates the whole declaration). */
const CSS_VAR_COLOR_FALLBACKS: Record<string, string> = {
  white: '#ffffff',
  black: '#000000',
  'shade-white': '#ffffff',
  'shade-black': '#000000',
  'neutral-ultra-light': '#f8fafc',
  'neutral-light': '#f1f5f9',
  'neutral-semi-light': '#e2e8f0',
  neutral: '#64748b',
  'neutral-medium': '#94a3b8',
  'neutral-semi-dark': '#475569',
  'neutral-dark': '#334155',
  'neutral-ultra-dark': '#0f172a',
  'neutral-hover': '#475569',
  'shade-ultra-light': '#f8fafc',
  'shade-light': '#e2e8f0',
  'shade-medium': '#94a3b8',
  shade: '#64748b',
  'shade-dark': '#334155',
  'shade-ultra-dark': '#0f172a',
  'text-dark': '#1e293b',
  'text-light': '#f1f5f9',
  'text-dark-muted': '#475569',
  'text-light-muted': '#cbd5e1',
  'text-black': '#0f172a',
  'bg-light': '#ffffff',
  'bg-dark': '#0f172a',
  'bg-ultra-light': '#f8fafc',
  'bg-ultra-dark': '#0f172a',
  'border-light': '#e2e8f0',
  'border-dark': '#334155',
};

/** Zero-breakpoint self-safe Auto-Grid formula: scales cleanly down to 1 column
 *  on narrow viewports without any media query or horizontal overflow. */
const autoGridFallback = (n: number): string =>
  `repeat(auto-fit, minmax(min(100%, max(calc((var(--content-width, 1200px) - ${n - 1} * var(--grid-gap, 24px)) / ${n} * 0.7), (100% - ${n - 1} * var(--grid-gap, 24px)) / ${n})), 1fr))`;

/** Fluid design-system fallbacks for non-color layout/spacing/grid/radius/typography
 *  CSS variables (upgraded to fluid `clamp()` in 1.0.41 — scales smoothly from
 *  320px → 1280px, compatible with both ACSS-installed and non-ACSS sites, and
 *  natively evaluated by Chromium). Injecting a fallback preserves ACSS sites
 *  100% (where the var is defined) while keeping non-ACSS sites fluidly styled. */
const ACSS_LAYOUT_VAR_FALLBACKS: Record<string, string> = {
  'space-3xs': 'clamp(0.4rem, 0.35rem + 0.2vw, 0.55rem)',
  'space-2xs': 'clamp(0.6rem, 0.54rem + 0.28vw, 0.8rem)',
  'space-xs': 'clamp(0.85rem, 0.78rem + 0.35vw, 1.125rem)',
  'space-s': 'clamp(1.05rem, 0.95rem + 0.5vw, 1.4rem)',
  'space-m': 'clamp(1.35rem, 1.15rem + 0.9vw, 2rem)',
  'space-l': 'clamp(1.75rem, 1.4rem + 1.6vw, 2.85rem)',
  'space-xl': 'clamp(2.25rem, 1.7rem + 2.5vw, 4rem)',
  'space-xxl': 'clamp(2.75rem, 2rem + 3.5vw, 5.25rem)',
  'section-space-xs': 'clamp(1.75rem, 1.4rem + 1.6vw, 2.75rem)',
  'section-space-s': 'clamp(2.5rem, 2rem + 2.4vw, 4rem)',
  'section-space-m': 'clamp(3.25rem, 2.5rem + 3.5vw, 5.5rem)',
  'section-space-l': 'clamp(4rem, 3rem + 4.8vw, 7rem)',
  'section-space-xl': 'clamp(5rem, 3.6rem + 6.2vw, 8.75rem)',
  'section-space-xxl': 'clamp(6rem, 4.2rem + 7.5vw, 10.5rem)',
  gutter: 'clamp(1.25rem, 1rem + 1vw, 2rem)',
  'grid-gap': 'clamp(1.25rem, 1rem + 1vw, 2rem)',
  'content-gap': 'clamp(1.25rem, 1rem + 1vw, 2rem)',
  'container-gap': 'clamp(1.25rem, 1rem + 1vw, 2rem)',
  'grid-1': 'minmax(0, 1fr)',
  'grid-2': 'repeat(2, minmax(0, 1fr))',
  'grid-3': 'repeat(3, minmax(0, 1fr))',
  'grid-4': 'repeat(4, minmax(0, 1fr))',
  'grid-5': 'repeat(5, minmax(0, 1fr))',
  'grid-6': 'repeat(6, minmax(0, 1fr))',
  'grid-auto-2': autoGridFallback(2),
  'grid-auto-3': autoGridFallback(3),
  'grid-auto-4': autoGridFallback(4),
  'grid-auto-5': autoGridFallback(5),
  'grid-auto-6': autoGridFallback(6),
  'width-s': '640px',
  'width-m': '960px',
  'width-l': '1200px',
  'width-xl': '1366px',
  'content-width': '1200px',
  'radius-xs': '4px',
  'radius-s': '6px',
  'radius-m': '8px',
  'radius-l': '12px',
  'radius-xl': '16px',
  radius: '8px',
  'text-xs': 'clamp(0.75rem, 0.72rem + 0.12vw, 0.85rem)',
  'text-s': 'clamp(0.85rem, 0.82rem + 0.16vw, 0.95rem)',
  'text-m': 'clamp(0.95rem, 0.9rem + 0.22vw, 1.1rem)',
  'text-l': 'clamp(1.125rem, 1rem + 0.5vw, 1.45rem)',
  'text-xl': 'clamp(1.35rem, 1.15rem + 0.9vw, 1.9rem)',
  'text-xxl': 'clamp(1.65rem, 1.3rem + 1.5vw, 2.6rem)',
  h1: 'clamp(1.85rem, 1.4rem + 2.1vw, 3.1rem)',
  h2: 'clamp(1.5rem, 1.2rem + 1.3vw, 2.35rem)',
  h3: 'clamp(1.25rem, 1.05rem + 0.85vw, 1.8rem)',
  h4: 'clamp(1.1rem, 0.98rem + 0.5vw, 1.4rem)',
  h5: 'clamp(1rem, 0.94rem + 0.28vw, 1.2rem)',
  h6: 'clamp(0.9rem, 0.86rem + 0.18vw, 1.05rem)',
};

/** Keys whose string values are user content / metadata rather than CSS
 *  values — never rewrite `var(--...)` inside these. */
const NON_STYLE_SETTING_KEYS = new Set([
  'text', 'label', 'code', 'url', 'filename', 'alt', 'tag', 'customTag', 'link', 'menu', 'video', 'source',
]);

/** Replace naked `var(--<name>)` (no `, fallback`) for known ACSS layout/spacing/
 *  grid/radius/typography vars inside a CSS string, preserving any `var(--x, ...)`
 *  that already carries a fallback. */
function injectAcssVarFallbacksInString(s: string): string {
  if (!s.includes('var(')) return s;
  return s.replace(CSS_TEXT_NAKED_VAR_RE, (full, name: string) => {
    const fb = ACSS_LAYOUT_VAR_FALLBACKS[name.slice(2)];
    return fb !== undefined ? `var(${name}, ${fb})` : full;
  });
}

/** Recursively walk a Bricks settings object (elements or globalClasses,
 *  including `_padding`/`_margin`/`_border`/`_background`/`_typography` and
 *  `_cssCustom`) and inject fallbacks for naked ACSS layout vars. */
function fallbackNakedAcssVars(obj: any, depth = 0): void {
  if (!obj || typeof obj !== 'object' || depth > 6) return;
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      const v = obj[i];
      if (typeof v === 'string') obj[i] = injectAcssVarFallbacksInString(v);
      else if (v && typeof v === 'object') fallbackNakedAcssVars(v, depth + 1);
    }
    return;
  }
  for (const key of Object.keys(obj)) {
    if (depth === 0 && NON_STYLE_SETTING_KEYS.has(key)) continue;
    if (key === '_cssGlobalClasses') continue;
    const v = obj[key];
    if (typeof v === 'string') {
      const next = injectAcssVarFallbacksInString(v);
      if (next !== v) obj[key] = next;
    } else if (v && typeof v === 'object') {
      fallbackNakedAcssVars(v, depth + 1);
    }
  }
}

/** Coerce a unit-suffixed `_border.width` value to Bricks' unitless px string:
 *  `0.1rem` → `"1"`, `0.2rem` → `"2"` (ACSS 62.5% root = 10px), `1px` → `"1"`,
 *  `2px` → `"2"`, `0rem`/`0px` → `"0"`. */
function normalizeBorderWidthPx(v: unknown): unknown {
  if (typeof v !== 'string') return v;
  const t = v.trim();
  let m = /^(\d+(?:\.\d+)?)px$/i.exec(t);
  if (m) {
    const n = parseFloat(m[1]!);
    return n === 0 ? '0' : String(Math.round(n * 10) / 10);
  }
  m = /^(\d+(?:\.\d+)?)rem$/i.exec(t);
  if (m) {
    const n = parseFloat(m[1]!);
    return n === 0 ? '0' : String(Math.max(1, Math.round(n * 10)));
  }
  return v;
}

/** A var() reference with NO fallback — the shape that kills its whole
 *  declaration when the custom property is undefined. */
const NAKED_VAR_RE = /^var\(\s*(--[\w-]+)\s*\)$/;

/** Single-arg var() occurrences inside a LARGER CSS string (gradients,
 *  _cssCustom rules). Only the no-comma form matches, so a var that already
 *  carries a fallback is never re-touched, and in `var(--a, var(--b))` only
 *  the inner naked var qualifies — injecting there is semantically safe. */
const CSS_TEXT_NAKED_VAR_RE = /var\(\s*(--[\w-]+)\s*\)/g;

/** Insurance color for an unknown palette var on a declaration-killer
 *  channel (border/background — there "something visible" strictly beats
 *  "declaration dead"). Name-guided so the guess lands in the right
 *  lightness family; the neutral default keeps a border/card visible. */
function guessVarFallback(name: string): string {
  const tm = /trans-(\d{1,2})$/.exec(name);
  if (tm) return `rgba(107, 114, 128, ${parseInt(tm[1]!, 10) / 100})`;
  if (/dark/.test(name)) return '#1f2937';
  if (/white/.test(name)) return '#ffffff';
  if (/black/.test(name)) return '#000000';
  if (/semi-light/.test(name)) return '#e2e8f0';
  if (/light/.test(name)) return '#f1f5f9';
  return '#9ca3af';
}

/** Valid subkeys of the three color-carrying style groups — a colon suffix
 *  matching one of these is a dead key to fold (`_border:radius`); anything
 *  else after the colon is a breakpoint or interaction state and stays. */
const GROUP_SUBKEYS: Record<string, ReadonlySet<string>> = {
  _border: new Set(['width', 'style', 'color', 'radius']),
  _background: new Set(['color', 'image', 'position', 'size', 'repeat', 'attachment', 'clip', 'origin']),
  _typography: new Set([
    'color', 'font-family', 'font-size', 'font-weight', 'font-style',
    'line-height', 'letter-spacing', 'text-align', 'text-transform', 'text-decoration',
  ]),
};

/** Inline Bricks settings an ACSS utility class id stands for (1.0.18, the
 *  flex-collapse / hide-show / gap families — the three whose hand-written
 *  breakpoint JSON kept breaking: A2's missing mobile_portrait direction,
 *  A4's navbar display keys). The model NAMES the token; this transcriber
 *  makes it deterministic. Injection-only at the call site — an explicit
 *  element key always beats the derived one. Returns null for anything not
 *  in the taught vocabulary (unknown tokens stay inert markers at most).
 *
 *  Breakpoint positions differ per ACSS module and are transcribed from the
 *  compiled CSS, not guessed: flex direction puts the bp LAST
 *  (flex--col-m), display/gap put it FIRST (display--m-none, gap--m-s). */
export function acssUtilitySettings(id: string): Record<string, any> | null {
  const cls = id.replace(/^acss_import_/, '');

  // Flex direction: flex--{row|col|row-reverse|col-reverse}[-{l|m|s}]
  // (bp at the END — flex/_flex.scss:15).
  let m = /^flex--(row-reverse|col-reverse|row|col)(?:-(l|m|s))?$/.exec(cls);
  if (m) {
    const dir = { row: 'row', col: 'column', 'row-reverse': 'row-reverse', 'col-reverse': 'column-reverse' }[m[1]!]!;
    const out: Record<string, any> = { _display: 'flex' };
    if (m[2]) {
      for (const bp of ACSS_BP_TO_BRICKS[m[2]]!) out[`_direction:${bp}`] = dir;
    } else {
      out._direction = dir;
    }
    return out;
  }

  // Display: display--{none|block|flex} and display--{l|m|s}-{none|block|flex}
  // (bp FIRST — display/_classes.scss:11; responsive variants exist for
  // none/block/flex only, same restriction as ACSS itself).
  m = /^display--(?:(l|m|s)-)?(none|block|flex)$/.exec(cls);
  if (m) {
    const out: Record<string, any> = {};
    if (m[1]) {
      for (const bp of ACSS_BP_TO_BRICKS[m[1]!]!) out[`_display:${bp}`] = m[2]!;
    } else {
      out._display = m[2]!;
    }
    return out;
  }

  // Gap: gap--{size} and gap--{bp}-{size} (bp FIRST — gap/_gap-mixins.scss).
  // ACSS `gap` sets row/col/grid gaps together; so does the transcription
  // (each Bricks key only applies in its own display context).
  m = /^gap--(?:(l|m|s)-)?(none|xs|s|m|l|xl|xxl)$/.exec(cls);
  if (m) {
    const px = m[2] === 'none' ? '0' : ACSS_SPACE_PX[m[2]!]!;
    const out: Record<string, any> = {};
    const keys = ['_rowGap', '_columnGap', '_gridGap'];
    if (m[1]) {
      for (const bp of ACSS_BP_TO_BRICKS[m[1]!]!) {
        for (const k of keys) out[`${k}:${bp}`] = px;
      }
    } else {
      for (const k of keys) out[k] = px;
    }
    return out;
  }

  // Justify / align (1.0.19, A5 live corpus 2026-09-02): the model kept
  // naming `flex--justify-between` / `flex--align-center` — blends of the
  // flex-- prefix with ACSS' real justify-content--*/align-items--* families
  // (automatic.css 3.3.5, bp at the END like flex--). The blend binds no real
  // ACSS class on any site, so inline materialization is the only channel
  // that can honor it; both spellings are transcribed.
  m = /^(?:justify-content--|flex--justify-)(start|center|end|between|around|stretch)(?:-(l|m|s))?$/.exec(cls);
  if (m) {
    const v = { start: 'flex-start', center: 'center', end: 'flex-end', between: 'space-between', around: 'space-around', stretch: 'stretch' }[m[1]!]!;
    const out: Record<string, any> = {};
    if (m[2]) for (const bp of ACSS_BP_TO_BRICKS[m[2]]!) out[`_justifyContent:${bp}`] = v;
    else out._justifyContent = v;
    return out;
  }
  m = /^(?:align-items--|flex--align-)(start|center|end|stretch|baseline)(?:-(l|m|s))?$/.exec(cls);
  if (m) {
    const v = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch', baseline: 'baseline' }[m[1]!]!;
    const out: Record<string, any> = {};
    if (m[2]) for (const bp of ACSS_BP_TO_BRICKS[m[2]]!) out[`_alignItems:${bp}`] = v;
    else out._alignItems = v;
    return out;
  }

  // Typography size (1.0.32 token-first hardening): text--{size} — FLUID on
  // ACSS via clamp() (no responsive variants exist for it, which is why it
  // transcribes so cleanly), stepped px inline everywhere else. This token
  // owns font-size; hand-written px/calc font sizes were the single richest
  // defect source in the live corpus (missing portrait keys shipping desktop
  // sizes to phones — 坑108 family).
  m = /^text--(xs|s|m|l|xl|xxl)$/.exec(cls);
  if (m) {
    const [ceil, mid, floor] = fluidSteps(ACSS_TEXT_PX[m[1]!]!);
    if (ceil === mid && mid === floor) return { _typography: { 'font-size': ceil } };
    return {
      _typography: { 'font-size': ceil },
      '_typography:mobile_landscape': { 'font-size': mid },
      '_typography:mobile_portrait': { 'font-size': floor },
    };
  }

  // Padding (1.0.32): padding--{size} / padding--{bp}-{size} — ACSS's own
  // `padding:` shorthand (all four sides, fluid --space-* underneath), bp
  // FIRST like every spacing module. Asymmetry is a design decision the
  // model makes by NOT wearing this token (a one-sided gutter glued text to
  // the screen edge — mobile gutter equalization's whole reason).
  m = /^padding--(?:(l|m|s)-)?(none|xs|s|m|l|xl|xxl)$/.exec(cls);
  if (m) {
    const size = m[2]!;
    const out: Record<string, any> = {};
    if (size === 'none') {
      if (m[1]) for (const bp of ACSS_BP_TO_BRICKS[m[1]]!) out[`_padding:${bp}`] = padAll('0');
      else out._padding = padAll('0');
      return out;
    }
    const [ceil, mid, floor] = fluidSteps(ACSS_SPACE_FLUID_PX[size]!);
    if (m[1]) {
      for (const bp of ACSS_BP_TO_BRICKS[m[1]]!) {
        out[`_padding:${bp}`] = padAll(bp === 'mobile_portrait' ? floor : mid);
      }
    } else {
      out._padding = padAll(ceil);
      out['_padding:mobile_landscape'] = padAll(mid);
      out['_padding:mobile_portrait'] = padAll(floor);
    }
    return out;
  }

  // Section spacing (1.0.32): section--{size} / section--{bp}-{size} — the
  // vertical rhythm utility (padding-block from --section-space-*) plus the
  // horizontal --gutter, exactly what ACSS emits (sections/_utilities.scss).
  // Kills the hand-written "top:80 right:32 …" objects the model kept
  // getting wrong at breakpoints. section--none zeroes the block axis and
  // keeps the gutter (ACSS's bp-form asymmetry there is a source quirk, not
  // a feature worth copying).
  m = /^section--(?:(l|m|s)-)?(none|xs|s|m|l|xl|xxl)$/.exec(cls);
  if (m) {
    const [gc, gm, gf] = fluidSteps(ACSS_GUTTER_PX);
    const size = m[2]!;
    const withGutter = (b: string, g: string) => ({ top: b, right: g, bottom: b, left: g });
    if (size === 'none') {
      if (m[1]) {
        const out: Record<string, any> = {};
        for (const bp of ACSS_BP_TO_BRICKS[m[1]]!) out[`_padding:${bp}`] = withGutter('0', bp === 'mobile_portrait' ? gf : gm);
        return out;
      }
      return { _padding: withGutter('0', gc), '_padding:mobile_landscape': withGutter('0', gm), '_padding:mobile_portrait': withGutter('0', gf) };
    }
    const [sc, sm, sf] = fluidSteps(ACSS_SECTION_PX[size]!);
    if (m[1]) {
      const out: Record<string, any> = {};
      for (const bp of ACSS_BP_TO_BRICKS[m[1]]!) {
        out[`_padding:${bp}`] = bp === 'mobile_portrait' ? withGutter(sf, gf) : withGutter(sm, gm);
      }
      return out;
    }
    return {
      _padding: withGutter(sc, gc),
      '_padding:mobile_landscape': withGutter(sm, gm),
      '_padding:mobile_portrait': withGutter(sf, gf),
    };
  }

  return null;
}

/** What a worn ACSS utility token OWNS (1.0.32 diet pass). When an element
 *  wears a token, every hand-written settings key covering the same property
 *  is a second mechanism fighting the first over 1px-off breakpoint edges —
 *  the prompt has forbidden the pair since 1.0.18 ("ONE MECHANISM PER
 *  PROPERTY"); this makes it deterministic. The token wins: its values are
 *  transcribed from the compiled ACSS, the hand-written ones were the live
 *  defect source (user insight 2026-09-17: model-written CSS style values
 *  are where generation errors concentrate — layout/spacing/typography via
 *  tokens only). */
export interface AcssTokenOwned {
  /** Whole settings keys the token owns (delete hand-written copies). */
  keys: string[];
  /** Style-group families whose inner PROPERTY the token owns — delete that
   *  property from the base object and every breakpoint overlay of the
   *  family, keeping the group's other properties (color, weight …). */
  groupProperties?: Array<{ family: string; property: string }>;
}

const ALL_BRICKS_BPS = ['tablet_landscape', 'tablet_portrait', 'mobile_landscape', 'mobile_portrait'] as const;

/** Ownership map for every token acssUtilitySettings transcribes (the two
 *  functions must never drift — the tests pin them together). Grid tokens
 *  are handled where their materialization lives (they respect a hand-
 *  written multi-track base before deciding ownership). */
export function acssTokenOwnership(id: string): AcssTokenOwned | null {
  const cls = id.replace(/^acss_import_/, '');
  const at = (base: string, bp?: string) => (bp ? ACSS_BP_TO_BRICKS[bp]!.map((t) => `${base}:${t}`) : [base, ...ALL_BRICKS_BPS.map((t) => `${base}:${t}`)]);

  let m = /^text--(xs|s|m|l|xl|xxl)$/.exec(cls);
  if (m) return { keys: [], groupProperties: [{ family: '_typography', property: 'font-size' }] };

  m = /^(?:padding|section)--(?:(l|m|s)-)?(none|xs|s|m|l|xl|xxl)$/.exec(cls);
  if (m) return { keys: at('_padding', m[1] ?? undefined) };

  m = /^flex--(row-reverse|col-reverse|row|col)(?:-(l|m|s))?$/.exec(cls);
  // bp form: the materializer still writes base _display:'flex' (every flex
  // variant is a flex container at base — same unconditional-display stance
  // as the grid branch), so ownership must cover it or a hand-written
  // _display survives and fights the token (R2 drift found by the
  // vocabulary invariant test).
  if (m) return m[2] ? { keys: ['_display', ...at('_direction', m[2])] } : { keys: ['_display', '_direction'] };

  m = /^display--(?:(l|m|s)-)?(none|block|flex)$/.exec(cls);
  if (m) return { keys: at('_display', m[1] ?? undefined) };

  m = /^gap--(?:(l|m|s)-)?(none|xs|s|m|l|xl|xxl)$/.exec(cls);
  if (m) {
    const keys: string[] = [];
    for (const k of ['_rowGap', '_columnGap', '_gridGap']) keys.push(...at(k, m[1] ?? undefined));
    return { keys };
  }

  // NOTE: in these two regexes the FIRST capture group is the bp suffix (the
  // value alternation is non-capturing) — reading m[2] silently degraded
  // every bp-tier justify/align token to base+ALL-breakpoints ownership and
  // the diet pass then ate a sibling token's base value (justify blend +
  // justify--center-l on one wrapper, found by the 1.0.32 test round).
  m = /^(?:justify-content--|flex--justify-)(?:start|center|end|between|around|stretch)(?:-(l|m|s))?$/.exec(cls);
  if (m) return { keys: at('_justifyContent', m[1] ?? undefined) };
  m = /^(?:align-items--|flex--align-)(?:start|center|end|stretch|baseline)(?:-(l|m|s))?$/.exec(cls);
  if (m) return { keys: at('_alignItems', m[1] ?? undefined) };

  return null;
}

/** Delete hand-written keys a worn token owns. Empty groups left behind are
 *  removed so no dead `{}` rides into Bricks. Returns how many keys/properties
 *  were stripped (0 = nothing to diet). */
function stripTokenOwned(settings: Record<string, any>, owned: AcssTokenOwned): number {
  let stripped = 0;
  for (const k of owned.keys) {
    if (settings[k] !== undefined) {
      delete settings[k];
      stripped++;
    }
  }
  for (const { family, property } of owned.groupProperties ?? []) {
    for (const key of Object.keys(settings)) {
      if (key !== family && !key.startsWith(`${family}:`)) continue;
      const grp = settings[key];
      if (grp && typeof grp === 'object' && !Array.isArray(grp) && grp[property] !== undefined) {
        delete grp[property];
        stripped++;
        if (Object.keys(grp).length === 0) delete settings[key];
      }
    }
  }
  return stripped;
}

/** Token-settings injection, property-aware for style groups: a hand-written
 *  `_typography` holding color/weight no longer blocks the font-size a
 *  text-- token owns (the diet pass just stripped the competing property, so
 *  "still missing here" means the group existed for other properties).
 *  Scalar keys behave exactly like the 1.0.18 per-key injection. */
function injectTokenSettings(settings: Record<string, any>, util: Record<string, any>): boolean {
  let applied = false;
  for (const [k, v] of Object.entries(util)) {
    const existing = settings[k];
    if (existing === undefined) {
      settings[k] = v;
      applied = true;
      continue;
    }
    if (existing && typeof existing === 'object' && !Array.isArray(existing)
      && v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [pk, pv] of Object.entries(v)) {
        if (existing[pk] === undefined) {
          existing[pk] = pv;
          applied = true;
        }
      }
    }
  }
  return applied;
}

/** Parse a `repeat(auto-fit|auto-fill, minmax(N(px|rem), ...))` minimum track
 *  width in px, or null when the template is not that shape. */
function autoGridMinTrackPx(v: string): number | null {
  const m = /repeat\(\s*auto-(?:fit|fill)\s*,\s*minmax\(\s*(\d+(?:\.\d+)?)(px|rem)\s*,/i.exec(v);
  if (!m) return null;
  const n = parseFloat(m[1]!);
  return m[2]!.toLowerCase() === 'rem' ? n * 16 : n;
}

/** Count grid tracks in a `_gridTemplateColumns` value, best effort:
 *  "repeat(3, …)" → 3, "var(--grid-4)" → 4, "240px minmax(0, 1fr) 280px" → 3,
 *  "repeat(auto-fit, minmax(380px, 1fr))" → 2 (overflowing min-track > 280px).
 *  Returns 0 (no multi-column detected → nothing to collapse) when the value
 *  can't be parsed — a wrong 0 is a no-op, a wrong N would inject bogus keys. */
function countTracks(v: string): number {
  const repeat = /repeat\(\s*(\d+)\s*,/.exec(v);
  if (repeat) return parseInt(repeat[1]!, 10);
  const autoMin = autoGridMinTrackPx(v);
  if (autoMin !== null) return autoMin > 280 ? 2 : 1;
  const gridVar = /var\(--grid-(\d+)\)/.exec(v);
  if (gridVar) return parseInt(gridVar[1]!, 10);
  if (v.includes('var(') || v.includes('calc(')) return 0;
  // Top-level, whitespace-separated track count ("1fr 1fr" → 2).
  let depth = 0;
  let tracks = 0;
  let sawToken = false;
  for (const ch of v) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && /\S/.test(ch)) sawToken = true;
    else if (depth === 0 && /\s/.test(ch) && sawToken) {
      tracks++;
      sawToken = false;
    }
  }
  if (sawToken) tracks++;
  return tracks;
}

/** Clean, valid placeholder SVG data URI (matching Example 1) used to replace
 *  malformed inline `data:image/svg+xml` payloads (live 1.0.38 CNC JSON
 *  `bmn02o`: model wrote `%3C/svg%3E` instead of `%3C/defs%3E` mid-SVG). */
const PLACEHOLDER_SVG_URL =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 600'%3E%3Crect width='800' height='600' fill='%23e5e7eb'/%3E%3Ccircle cx='280' cy='220' r='70' fill='%23c4c9d2'/%3E%3Cpath d='M80 520L330 270 480 420 590 310 720 440 720 520Z' fill='%23c4c9d2'/%3E%3C/svg%3E";

/** Validate an inline `data:image/svg+xml` URL. Returns true when malformed
 *  (invalid encoding/base64, raw `#` fragment truncation, missing `<svg` /
 *  `</svg>`, multiple `</svg>` tags such as `%3C/svg%3E` replacing `%3C/defs%3E`,
 *  or mismatched `<defs>`/`</defs>` / `<linearGradient>` / `<radialGradient>`
 *  / `<g>` tag counts). */
function isBrokenSvgDataUrl(url: string): boolean {
  const trimmedUrl = url.trim();
  if (!/^data:image\/svg\+xml/i.test(trimmedUrl)) return false;
  const comma = trimmedUrl.indexOf(',');
  if (comma < 0) return true;
  const meta = trimmedUrl.slice(0, comma).toLowerCase();
  const rawPayload = trimmedUrl.slice(comma + 1);
  if (!rawPayload.trim()) return true;

  let decoded = '';
  if (meta.includes(';base64')) {
    try {
      if (typeof atob === 'function') decoded = atob(rawPayload.replace(/\s+/g, ''));
      else if (typeof Buffer !== 'undefined') decoded = Buffer.from(rawPayload, 'base64').toString('utf8');
      else return false;
    } catch {
      return true;
    }
  } else {
    // Unencoded `#` inside a non-base64 SVG data URI truncates the payload in
    // every browser URL parser (fragment delimiter).
    if (rawPayload.includes('#')) return true;
    try {
      decoded = decodeURIComponent(rawPayload);
    } catch {
      return true;
    }
  }

  const svg = decoded.trim();
  if (!/^(?:<\?xml[^?]*\?>\s*)?<svg[\s>]/i.test(svg)) return true;
  if (!/<\/svg>\s*$/i.test(svg)) return true;

  const openSvg = (svg.match(/<svg(?=[\s>])/gi) ?? []).length;
  const closeSvg = (svg.match(/<\/svg\s*>/gi) ?? []).length;
  if (openSvg !== 1 || closeSvg !== 1) return true;

  const countNonSelfClosing = (tag: string): number => {
    const matches = svg.match(new RegExp(`<${tag}(?:\\s[^>]*)?>`, 'gi')) ?? [];
    return matches.filter((m) => !m.endsWith('/>')).length;
  };
  for (const tag of ['defs', 'linearGradient', 'radialGradient', 'g']) {
    const opens = countNonSelfClosing(tag);
    const closes = (svg.match(new RegExp(`</${tag}\\s*>`, 'gi')) ?? []).length;
    if (opens !== closes) return true;
  }
  return false;
}

/** Normalize missing `#` on 3/4/6/8-char hex strings in color objects. */
function fixBareHexColors(node: any, depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 5) return;
  if (Array.isArray(node)) {
    for (const item of node) fixBareHexColors(item, depth + 1);
    return;
  }
  if (typeof node.hex === 'string') {
    const t = node.hex.trim();
    if (/^(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(t)) {
      node.hex = `#${t}`;
    }
  }
  for (const v of Object.values(node)) {
    if (v && typeof v === 'object') fixBareHexColors(v, depth + 1);
  }
}

/** Normalize dead/malformed Bricks v2 keys inside a settings object (mirrored
 *  with `coerceCommonMistakes` so direct `repairResponsive()` callers also
 *  recover live CNC JSON defects: `_minHeight`, bare offsets, flat
 *  `_boxShadow`, and `#`-less hex colors). */
function coerceDeadKeysInSettings(settings: Record<string, any>, inheritedPosition = false): void {
  const hasPositionOrOffset = inheritedPosition
    || Object.keys(settings).some((ok) => /^_(?:position|top|right|bottom|left)(?::|$)/.test(ok));
  for (const k of Object.keys(settings)) {
    const mh = /^_minHeight(?::([a-z_]+))?$/.exec(k);
    if (mh) {
      const target = mh[1] ? `_heightMin:${mh[1]}` : '_heightMin';
      if (settings[target] === undefined) settings[target] = settings[k];
      delete settings[k];
      continue;
    }
    const bareOff = /^(top|right|bottom|left)(?::(tablet_landscape|tablet_portrait|mobile_landscape|mobile_portrait))?$/.exec(k);
    if (bareOff && hasPositionOrOffset && (typeof settings[k] === 'string' || typeof settings[k] === 'number')) {
      const target = bareOff[2] ? `_${bareOff[1]}:${bareOff[2]}` : `_${bareOff[1]}`;
      if (settings[target] === undefined) settings[target] = String(settings[k]);
      delete settings[k];
      continue;
    }
    if (/^_boxShadow(?::[a-z_]+)?$/.test(k)) {
      const g = settings[k];
      if (g && typeof g === 'object' && !Array.isArray(g) && !('values' in g)
        && ('x' in g || 'y' in g || 'offsetX' in g || 'offsetY' in g || 'blur' in g || 'spread' in g)) {
        const stripPx = (v: unknown) => String(v).trim().replace(/px$/i, '');
        const vals: Record<string, string> = {};
        const ox = g.offsetX ?? g.x;
        const oy = g.offsetY ?? g.y;
        if (ox !== undefined) vals.offsetX = stripPx(ox);
        if (oy !== undefined) vals.offsetY = stripPx(oy);
        if (g.blur !== undefined) vals.blur = stripPx(g.blur);
        if (g.spread !== undefined) vals.spread = stripPx(g.spread);
        const next: Record<string, any> = { values: vals };
        if (g.color !== undefined) next.color = g.color;
        if (g.inset !== undefined) next.inset = g.inset;
        settings[k] = next;
      }
    }
  }
  fixBareHexColors(settings);
}

/** Escape regex metacharacters for a literal search (CSS selector names). */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Ensure a declaration body ends with ";" so further declarations (or a
 *  closing brace) can follow it. */
function terminateDecls(body: string): string {
  const t = body.trim();
  return /;\s*$/.test(t) ? t : t + ';';
}

/** Short content hash (djb2 → base36) for minted class NAMES: a batch's
 *  sections that mint the same rule body merge under one name in
 *  dedupGlobalClassesByName, and different rule bodies never collide —
 *  a name collision there would bleed one section's CSS onto another's. */
function cssNameHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36).slice(0, 6);
}

/**
 * Append one declaration (e.g. `direction: rtl;`) to the rule for
 * `selector` inside a `_cssCustom` string, creating or completing the rule
 * as needed. Bricks appends the WHOLE `_cssCustom` string to the page
 * stylesheet VERBATIM — assets.php `generate_inline_css_from_element`
 * pipes it through parse_css with NO selector wrapping (verified against
 * the Bricks source on disk) — so a declaration outside any rule is
 * invalid CSS at the top level and the browser silently drops it. Every
 * declaration we emit must live inside a `.selector { … }` rule, and a
 * still-BARE body (model-written pre-1.0.23 output, or our own 1.0.14+
 * bare transcriptions) gets wrapped whole. An existing `direction`
 * declaration is never duplicated (property-boundary match —
 * `flex-direction:` is a different property).
 */
function declareInRule(css: string, selector: string, decl: string): string {
  const body = css.trim();
  if (!body) return `${selector} {\n  ${decl}\n}`;
  if (!body.includes('{')) {
    return `${selector} {\n  ${terminateDecls(body)}\n  ${decl}\n}`;
  }
  const re = new RegExp(`(${escapeRegExp(selector)}\\s*\\{)([^{}]*)\\}`);
  const m = re.exec(body);
  if (m) {
    if (/(^|\n|;|\{)\s*direction\s*:/.test(m[2]!)) return body;
    const inner = m[2]!.replace(/\s+$/, '');
    const prefix = m.index! > 0 ? body.slice(0, m.index!) : '';
    return `${prefix}${m[1]}${inner ? terminateDecls(inner) + ' ' : ''}${decl}${body.slice(m.index! + m[0].length)}`;
  }
  return `${body}\n${selector} {\n  ${decl}\n}`;
}

function repairSettings(settings: Record<string, any>, report: ResponsiveRepairReport, inheritedPosition = false): void {
  // 0.9. Coerce live malformed Bricks v2 keys (_minHeight → _heightMin,
  //      bare top/right/bottom/left → _top/_right/_bottom/_left, flat
  //      _boxShadow → { values, color }, missing `#` on hex colors).
  coerceDeadKeysInSettings(settings, inheritedPosition);

  // 1. Suffix triage — merge `:desktop` into base, drop the deny-listed
  //    bogus aliases, leave EVERYTHING else colon-shaped alone (interaction
  //    states are real keys; valid variants are guarded in pass 2). Must run
  //    BEFORE the fallback injection so a mobile-first base paired with a
  //    ":desktop" override collapses correctly afterwards.
  for (const key of Object.keys(settings)) {
    const m = /^(_[A-Za-z0-9]+):([A-Za-z0-9_]+)$/.exec(key);
    if (!m) continue;
    if (m[2] === 'desktop') {
      // The model wrote the DESKTOP value under an :desktop suffix — in
      // Bricks that place IS the base key. The desktop value wins over a
      // mobile-first base (that pairing is precisely the drift this fixes).
      settings[m[1]!] = settings[key];
      delete settings[key];
      report.mergedDesktop++;
    } else if (BOGUS_RESPONSIVE.has(m[2]!)) {
      delete settings[key];
      report.droppedSuffixes++;
    }
  }

  // 1.2. Spacing `!important` strip (1.0.28, pitfall 133). Live corpus
  //     2026-09-05 (② hero + ⑥ batch footer-cta, both paths): `_padding`
  //     values shipped as "1.25rem !important" — a shape our own batch
  //     Example 2/3 taught (real ACSS template export data). Bricks accepts
  //     the string verbatim, so it renders — but the flag is dead weight in
  //     a self-contained paste (nothing inside the payload competes with
  //     these declarations) and teaches the model a format the spec forbids.
  //     UNITS stay untouched on purpose: these values come from real ACSS
  //     exports, and converting rem→unitless px is ambiguous between ACSS's
  //     62.5% root (1rem=10px) and the standard 16px root — a wrong guess
  //     shifts button padding by 60%.
  for (const key of Object.keys(settings)) {
    if (!key.startsWith('_padding') && !key.startsWith('_margin')) continue;
    const sides = settings[key];
    if (!sides || typeof sides !== 'object' || Array.isArray(sides)) continue;
    for (const side of Object.keys(sides)) {
      const v = sides[side];
      if (typeof v === 'string' && /!important/i.test(v)) {
        sides[side] = v.replace(/\s*!important\s*$/i, '').trim();
        report.cleanedSpacings++;
      }
    }
  }

  // 1.3. Invented `cursor` subkey in _typography groups (1.0.28, ⑥ live
  //      batch 2026-09-05: faq__question carried "cursor":"pointer" inside
  //      _typography — not a Bricks typography key, inert junk from the
  //      fake-accordion family the 1.0.16 _cssCustom stripper covers on the
  //      CSS channel). Deleting it is always safe: Bricks never reads it.
  for (const key of Object.keys(settings)) {
    if (key !== '_typography' && !key.startsWith('_typography:')) continue;
    const t = settings[key];
    if (t && typeof t === 'object' && !Array.isArray(t) && 'cursor' in t) {
      delete (t as Record<string, any>).cursor;
      report.strippedCursorKeys++;
    }
  }

  // 1.5. RTL channel transcription moved to the PAGE-level pass (h) at the
  //     end of repairResponsive (1.0.23): the 1.0.20 form appended a BARE
  //     `direction: rtl;` declaration to _cssCustom, but Bricks pastes that
  //     string into the stylesheet verbatim — a declaration outside any rule
  //     is invalid CSS and the browser drops it, which is exactly why the
  //     live C5 Arabic page kept rendering LTR. The transcription needs the
  //     owning class's NAME to build a real `.selector { … }` rule, and
  //     elements redirect onto minted classes, so the pass runs where the
  //     whole page is in scope.

  // 2. Missing collapse keys — injection only, never overwrite: an explicit
  //    model choice always beats our guess.
  const gtc = settings['_gridTemplateColumns'];
  if (typeof gtc === 'string') {
    const cols = countTracks(gtc);
    if (cols >= 2) {
      if (!('_gridTemplateColumns:tablet_portrait' in settings)) {
        settings['_gridTemplateColumns:tablet_portrait'] = cols >= 3 ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)';
        report.injectedFallbacks++;
      }
      if (!('_gridTemplateColumns:mobile_landscape' in settings)) {
        settings['_gridTemplateColumns:mobile_landscape'] = 'minmax(0, 1fr)';
        report.injectedFallbacks++;
      }
      if (!('_gridTemplateColumns:mobile_portrait' in settings)) {
        settings['_gridTemplateColumns:mobile_portrait'] = 'minmax(0, 1fr)';
        report.injectedFallbacks++;
      }
      // Column flow on a multi-column template is a contradiction: Bricks
      // maps container direction to grid-auto-flow, so `_direction:
      // "column"` fills track 1 downward and the section renders as N
      // vertical rows on DESKTOP — the mobile-first base drift again
      // (pitfall 75 family; pricing tiers are where models write it most,
      // live report 2026-08-31). The template (often itself materialized
      // from the wrapper's ACSS grid class) declared the horizontal intent;
      // row flow is what that means at base. Only the BASE key — the
      // collapse variants below must keep stacking.
      if (settings['_direction'] === 'column') {
        settings['_direction'] = 'row';
        report.straightenedFlows++;
      }
    }
  }

  if (settings['_direction'] === 'row' || settings['_direction'] === 'row-reverse') {
    if (!('_direction:tablet_portrait' in settings)) {
      settings['_direction:tablet_portrait'] = 'column';
      report.injectedFallbacks++;
    }
    if (!('_direction:mobile_landscape' in settings)) {
      settings['_direction:mobile_landscape'] = 'column';
      report.injectedFallbacks++;
    }
  } else if (
    (settings['_display'] === 'flex' || settings['_display'] === 'inline-flex')
    && settings['_direction'] === undefined
    && settings['_flexWrap'] === undefined
  ) {
    // Implicit flex row: CSS `display: flex` defaults to `flex-direction: row`
    // and `flex-wrap: nowrap`. Button/chip/CTA rows (e.g. Example 2 cta-combo)
    // overflow phones unless allowed to wrap at mobile breakpoints.
    if (settings['_display:mobile_landscape'] !== 'none' && !('_flexWrap:mobile_landscape' in settings)) {
      settings['_flexWrap:mobile_landscape'] = 'wrap';
      report.injectedFallbacks++;
    }
    if (settings['_display:mobile_portrait'] !== 'none' && !('_flexWrap:mobile_portrait' in settings)) {
      settings['_flexWrap:mobile_portrait'] = 'wrap';
      report.injectedFallbacks++;
    }
  }

  // 3. Bare-1fr & overflowing auto-fit/auto-fill hardening (2.0.5.9+):
  //    (a) `repeat(auto-fit|auto-fill, minmax(Npx|Nrem, ...))` with N > 280px
  //        overflows narrow phones — clamp its min arg to `min(100%, Npx)`.
  //    (b) Bare `1fr` tracks have an auto minimum that lets one long word
  //        push the track past the viewport → rewrite to `minmax(0, 1fr)`.
  //        Fractional tracks like `0.1fr` are anchor-guarded and untouched.
  for (const key of Object.keys(settings)) {
    if (!key.startsWith('_gridTemplateColumns')) continue;
    const val = settings[key];
    if (typeof val !== 'string') continue;
    const autoMin = autoGridMinTrackPx(val);
    if (autoMin !== null && autoMin > 280 && !val.includes('min(100%')) {
      const clampedAuto = val.replace(
        /(repeat\(\s*auto-(?:fit|fill)\s*,\s*minmax\(\s*)(\d+(?:\.\d+)?(?:px|rem))(\s*,)/i,
        '$1min(100%, $2)$3',
      );
      if (clampedAuto !== val) {
        settings[key] = clampedAuto;
        report.hardenedTracks++;
      }
      continue;
    }
    if (val.includes('var(') || val.includes('calc(') || val.includes('minmax(')) continue;
    // 1.0.19 (A8 live corpus): a bare single "1fr" at a BREAKPOINT key is the
    // collapse value — but its auto minimum lets a card's unshrinkable
    // content (a chip row, a wide flex child) push the lone track past the
    // phone viewport, exactly like the multi-track case. The BASE single-track
    // value keeps its exemption: pass 0 reads it as the mobile-first-drift
    // signal for grid materialization, and hardening it would flag every
    // legitimately-collapsed one-column layout as repaired.
    const singleTrack = countTracks(val) < 2;
    if (singleTrack && !(key.includes(':') && /^1fr$/i.test(val.trim()))) continue;
    // Anchor-guarded replacement: plain `\b1fr\b` puts a word boundary inside
    // "0.1fr" (the dot is a non-word char) and rewrote it to
    // "0.minmax(0, 1fr)" — invalid CSS shipped straight to Bricks (2.0.5.16
    // review). Requiring the char before "1fr" to be neither digit, dot, nor
    // word char keeps bare tracks ("1fr 2fr") and repeat() interiors
    // ("repeat(3, 1fr)") while leaving 0.1fr / 21fr / x1fr untouched; the
    // captured anchor is restored via $1.
    const hardened = val.replace(/(^|[^\d.\w])1fr\b/g, '$1minmax(0, 1fr)');
    if (hardened !== val) {
      settings[key] = hardened;
      report.hardenedTracks++;
    }
  }

  // 4. Mobile gutter equalization (1.0.14, A1/A2 live corpus 2026-09-02):
  //    a desktop two-column design legitimately flushes a column against the
  //    section edge — `_padding {left:"0", right:"var(--space-l)"}` on the
  //    hero intro, or the mirrored `{left:"100", right:"0"}` on the FAQ
  //    column. When the columns STACK on mobile that one-sided zero becomes
  //    "text glued to the screen edge on one side, gutter on the other" (the
  //    A1/A2 mobile screenshots). At the stacked breakpoints, a padding with
  //    EXACTLY one horizontal side zero and the other non-zero gets the zero
  //    side filled in with the other side's value — injection-only, and only
  //    when the breakpoint object doesn't already define that side.
  const pad = settings['_padding'];
  if (pad && typeof pad === 'object' && !Array.isArray(pad)) {
    const left = typeof pad.left === 'string' ? pad.left.trim() : undefined;
    const right = typeof pad.right === 'string' ? pad.right.trim() : undefined;
    const isZero = (v: string | undefined) => v !== undefined && /^0(?:\.\d+)?(?:px|rem|em|%)?$/i.test(v);
    let zeroSide: 'left' | 'right' | undefined;
    let otherSide: 'left' | 'right' | undefined;
    if (isZero(left) && right !== undefined && !isZero(right)) { zeroSide = 'left'; otherSide = 'right'; }
    else if (isZero(right) && left !== undefined && !isZero(left)) { zeroSide = 'right'; otherSide = 'left'; }
    if (zeroSide && otherSide) {
      // 1.0.17 (review P3): walk the breakpoints wide→narrow and let each
      // fill fall back to the PREVIOUS breakpoint's (already equalized)
      // other-side value, not straight to the base — the old base fallback
      // handed mobile_portrait the desktop 100 gutter while pass 6 filled
      // the other side from mobile_landscape's 60, shipping an asymmetric
      // phone gutter.
      let lastOther = pad[otherSide];
      for (const bp of ['tablet_portrait', 'mobile_landscape', 'mobile_portrait'] as const) {
        const key = `_padding:${bp}`;
        const bpPad = settings[key];
        if (bpPad === undefined) {
          settings[key] = { [zeroSide]: lastOther };
          report.equalizedGutters++;
        } else if (bpPad && typeof bpPad === 'object' && !Array.isArray(bpPad)
          && bpPad[zeroSide] === undefined) {
          // Fill from the breakpoint's own other-side when it set one, else
          // from the previous breakpoint's equalized value, else the base —
          // either way the stacked layout gets a symmetric gutter instead of
          // inheriting the flush-edge desktop asymmetry.
          const source = bpPad[otherSide] !== undefined ? bpPad[otherSide] : lastOther;
          bpPad[zeroSide] = source;
          report.equalizedGutters++;
        }
        const nowPad = settings[key];
        if (nowPad && typeof nowPad === 'object' && !Array.isArray(nowPad)
          && nowPad[otherSide] !== undefined) {
          lastOther = nowPad[otherSide];
        }
      }
    }
  }

  // 4.5. Mobile horizontal padding cap: desktop gutters (e.g. left/right 100px,
  //      or 200px total after pass 4 equalization) starve a 375px phone down to
  //      <175px of inner width and force words/buttons to overflow. Cap numeric
  //      horizontal sides at ≤32px on mobile_landscape and ≤24px on
  //      mobile_portrait (aligned with ACSS section--* / padding--m floors).
  {
    const sidePx = (v: unknown): number | null => {
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      if (typeof v !== 'string') return null;
      const t = v.trim();
      let m = /^(\d+(?:\.\d+)?)(?:px)?$/i.exec(t);
      if (m) return parseFloat(m[1]!);
      m = /^(\d+(?:\.\d+)?)rem$/i.exec(t);
      if (m) return parseFloat(m[1]!) * 16;
      return null;
    };
    const basePad = settings['_padding'];
    const baseObj = basePad && typeof basePad === 'object' && !Array.isArray(basePad) ? basePad : null;
    const tpObj = settings['_padding:tablet_portrait'] && typeof settings['_padding:tablet_portrait'] === 'object' && !Array.isArray(settings['_padding:tablet_portrait'])
      ? settings['_padding:tablet_portrait']
      : null;
    for (const [bp, maxPx] of [['mobile_landscape', 32], ['mobile_portrait', 24]] as const) {
      const key = `_padding:${bp}`;
      const curObj = settings[key] && typeof settings[key] === 'object' && !Array.isArray(settings[key])
        ? settings[key]
        : null;
      const mlObj = bp === 'mobile_portrait' && settings['_padding:mobile_landscape'] && typeof settings['_padding:mobile_landscape'] === 'object' && !Array.isArray(settings['_padding:mobile_landscape'])
        ? settings['_padding:mobile_landscape']
        : null;
      for (const side of ['left', 'right'] as const) {
        const eff = curObj?.[side] !== undefined
          ? curObj[side]
          : mlObj?.[side] !== undefined
            ? mlObj[side]
            : tpObj?.[side] !== undefined
              ? tpObj[side]
              : baseObj?.[side];
        const px = sidePx(eff);
        if (px !== null && px > maxPx) {
          if (!settings[key] || typeof settings[key] !== 'object' || Array.isArray(settings[key])) {
            settings[key] = {};
          }
          settings[key][side] = String(maxPx);
          report.equalizedGutters++;
        }
      }
    }
  }

  // 5. Size-cascade completion (1.0.14, A3 live corpus 2026-09-02): Bricks
  //    breakpoints fall back to the BASE value, NOT to the adjacent
  //    breakpoint — a `_width:"220"` with tablet_portrait:"160" and
  //    mobile_landscape:"100%" but NO mobile_portrait key renders at 220px
  //    on a 375px phone (the sound-demo waveform overflow). When the base is
  //    a fixed pixel size and the model wrote ANY narrower override, fill
  //    each missing narrower breakpoint with the nearest wider DEFINED
  //    value. A fill equal to the base is skipped — it would be dead weight
  //    with no visual effect.
  for (const base of ['_width', '_height'] as const) {
    const baseVal = settings[base];
    if (typeof baseVal !== 'string') continue;
    if (!/^\d+(?:\.\d+)?(?:px)?$/i.test(baseVal.trim())) continue;
    const bps = ['tablet_portrait', 'mobile_landscape', 'mobile_portrait'] as const;
    if (!bps.some((bp) => settings[`${base}:${bp}`] !== undefined)) continue;
    let nearestWider: string | undefined;
    for (const bp of bps) {
      const key = `${base}:${bp}`;
      const v = settings[key];
      if (v === undefined) {
        if (nearestWider !== undefined && nearestWider !== baseVal.trim()) {
          settings[key] = nearestWider;
          report.cascadedSizes++;
        }
      } else if (typeof v === 'string') {
        nearestWider = v.trim();
      }
    }
  }

  // 5.5. Fixed-width / min-width / vw / calc(100%+…) clamp (1.0.20, expanded):
  //     a fixed-px/rem `_width` or `_widthMin`, `100vw`, or `calc(100% + Npx)`
  //     applies at EVERY breakpoint and overflows narrow phones/tablets. Clamp
  //     `_width` to "100%" and `_widthMin` to "0" at every breakpoint whose
  //     narrowest viewport it can overflow. %/var()/auto pass through untouched.
  {
    const widthPx = (v: unknown): number | null => {
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      if (typeof v !== 'string') return null;
      const t = v.trim();
      let m = /^(\d+(?:\.\d+)?)(?:px)?$/i.exec(t);
      if (m) return parseFloat(m[1]!);
      m = /^(\d+(?:\.\d+)?)rem$/i.exec(t);
      if (m) return parseFloat(m[1]!) * 16;
      return null;
    };
    const isOverflowingVwOrCalc = (v: unknown): boolean => {
      if (typeof v !== 'string') return false;
      const t = v.trim();
      const vw = /^(\d+(?:\.\d+)?)vw$/i.exec(t);
      if (vw && parseFloat(vw[1]!) >= 90) return true;
      return /calc\(\s*100%\s*\+\s*\d/i.test(t);
    };
    const baseW = settings['_width'];
    for (const [bp, min] of [['tablet_landscape', 992], ['tablet_portrait', 768], ['mobile_landscape', 480], ['mobile_portrait', 320]] as const) {
      const key = `_width:${bp}`;
      const eff = settings[key] !== undefined ? settings[key] : baseW;
      const w = widthPx(eff);
      const vwOrCalc = isOverflowingVwOrCalc(eff);
      if ((w !== null && w > min) || (vwOrCalc && (bp === 'mobile_landscape' || bp === 'mobile_portrait' || bp === 'tablet_portrait'))) {
        if (settings[key] !== '100%') {
          settings[key] = '100%';
          report.clampedWidths++;
        }
      }
    }
    const baseMinW = settings['_widthMin'];
    for (const [bp, min] of [['tablet_landscape', 992], ['tablet_portrait', 768], ['mobile_landscape', 480], ['mobile_portrait', 320]] as const) {
      const key = `_widthMin:${bp}`;
      const eff = settings[key] !== undefined ? settings[key] : baseMinW;
      const w = widthPx(eff);
      const vwOrCalc = isOverflowingVwOrCalc(eff);
      if ((w !== null && w > min) || (vwOrCalc && (bp === 'mobile_landscape' || bp === 'mobile_portrait' || bp === 'tablet_portrait'))) {
        if (settings[key] !== '0') {
          settings[key] = '0';
          report.clampedWidths++;
        }
      }
    }
  }

  // 6. Phone-portrait completion (1.0.16, A2 live corpus 2026-09-02): Bricks
  //    breakpoints fall back to the DESKTOP BASE at mobile_portrait, not to
  //    the adjacent mobile_landscape. The hero topbar wrote
  //    _direction:mobile_landscape:"column" with no mobile_portrait, so
  //    ≤478px phones rendered the DESKTOP row and two long topbar texts
  //    overflowed the page sideways; the hero heading wrote its mobile
  //    font-size only at mobile_landscape, so phones got the desktop h1.
  //    Fill each missing mobile_portrait key (each missing PROPERTY of a
  //    group object) with the effective mobile_landscape value — the model's
  //    own narrower-screen intent — never overwriting, and never injecting
  //    dead weight equal to the base. Grid templates and _width/_height are
  //    owned by passes 2 and 5 above.
  const PORTRAIT_SKIP = new Set(['_gridTemplateColumns', '_width', '_height']);
  // 1.0.17 (review P3): object comparison must be key-order-insensitive —
  // the model emits {top,right,bottom,left} and {left,bottom,right,top} for
  // the SAME border width, and JSON.stringify inequality read that as a real
  // override, injecting a mobile_portrait copy identical to base (dead
  // weight). Sort keys before comparing.
  const stableStringify = (v: any): string => {
    if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
    }
    return JSON.stringify(v);
  };
  const sameAsBase = (a: any, b: any): boolean =>
    a && typeof a === 'object' && b && typeof b === 'object'
      ? stableStringify(a) === stableStringify(b)
      : a === b;
  const families = new Set<string>();
  for (const key of Object.keys(settings)) {
    const fm = /^(_[A-Za-z0-9]+)(?::[A-Za-z0-9_]+)?$/.exec(key);
    if (fm) families.add(fm[1]!);
  }
  for (const fam of families) {
    if (PORTRAIT_SKIP.has(fam)) continue;
    const tl = settings[`${fam}:tablet_landscape`];
    const tp = settings[`${fam}:tablet_portrait`];
    const ml = settings[`${fam}:mobile_landscape`];
    if (tl === undefined && tp === undefined && ml === undefined) continue;
    // Effective value at mobile_landscape (override walking up to the widest
    // defined breakpoint). Invented keys like `_typography:mobile_landscape__2`
    // never match these exact lookups — they stay inert, as Bricks leaves them.
    const effective = ml !== undefined ? ml : tp !== undefined ? tp : tl;
    const mpKey = `${fam}:mobile_portrait`;
    const mp = settings[mpKey];
    const baseVal = settings[fam];
    if (effective && typeof effective === 'object' && !Array.isArray(effective)) {
      // Style group (_typography/_padding/…): breakpoint groups are per-property
      // overlays — a property absent from the group falls back to the BASE
      // property, not to the adjacent breakpoint's. Fill only the properties
      // whose landscape value differs from base (dead weight otherwise).
      const delta: Record<string, any> = {};
      for (const [k, v] of Object.entries(effective)) {
        if (!sameAsBase(v, baseVal && typeof baseVal === 'object' ? baseVal[k] : undefined)) delta[k] = v;
      }
      if (mp === undefined) {
        if (Object.keys(delta).length) {
          settings[mpKey] = delta;
          report.completedPhonePortrait++;
        }
      } else if (mp && typeof mp === 'object' && !Array.isArray(mp)) {
        for (const k of Object.keys(delta)) {
          if (mp[k] === undefined) {
            mp[k] = delta[k];
            report.completedPhonePortrait++;
          }
        }
      }
    } else if (mp === undefined && !sameAsBase(effective, baseVal)) {
      settings[mpKey] = effective;
      report.completedPhonePortrait++;
    }
  }

  // (j) CSS variable insurance (1.0.27, live defect 2026-09-04 path-pack.com:
  //     benefit cards had thin borders + gray fills in the Bricks editor and
  //     NONE on the live page). The builder canvas styles the in-memory tree,
  //     but the live stylesheet is real CSS: an UNDEFINED var() inside the
  //     border SHORTHAND invalidates the entire declaration (border gone),
  //     and inside background-color falls to transparent. The generator
  //     hallucinated var names our own pre-1.0.27 examples taught
  //     (--shade-light/--shade-ultra-light/--neutral-medium — on no ACSS
  //     install), so this pass: (1) folds colon-form keys whose suffix is a
  //     GROUP SUBKEY (_border:radius, _border:width) into the nested group
  //     Bricks actually reads, (2) lifts a model-stranded group-level hex
  //     (_background:{color:{raw:"var(--x)"},hex:"#f5f7fa"} — Bricks never
  //     reads a hex there) into the var() as its literal fallback, (3) gives
  //     every remaining naked var() color a literal fallback. Fallbacks are
  //     appearance-preserving where the var IS defined; names are NEVER
  //     rewritten (a site may legitimately define --shade-* in global CSS).
  for (const key of Object.keys(settings)) {
    // (j1) dead-key folding. The colon namespace belongs to breakpoints and
    // interaction states; a suffix that names a subkey of the group is the
    // model mis-serializing the nested form.
    const dm = /^(_border|_background|_typography):([A-Za-z0-9_-]+)$/.exec(key);
    if (dm && GROUP_SUBKEYS[dm[1]!]!.has(dm[2]!)) {
      const group = settings[dm[1]!];
      if (group === undefined) {
        settings[dm[1]!] = { [dm[2]!]: settings[key] };
        delete settings[key];
        report.foldedColonStyleKeys++;
      } else if (group && typeof group === 'object' && !Array.isArray(group)) {
        if (group[dm[2]!] === undefined) group[dm[2]!] = settings[key];
        delete settings[key];
        report.foldedColonStyleKeys++;
      }
      // A non-object group value is junk itself — leave the pair untouched
      // rather than destroying data.
      continue;
    }
    // (j2) stranded-hex lifting on the background/border groups (and their
    // state/breakpoint variants).
    const sm = /^(_background|_border)(:[A-Za-z0-9_]+)?$/.exec(key);
    if (sm) {
      const group = settings[key];
      if (group && typeof group === 'object' && !Array.isArray(group)) {
        const hex = group.hex;
        if (typeof hex === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(hex.trim())) {
          const color = group.color;
          if (color && typeof color === 'object' && !Array.isArray(color)) {
            // Existing color wins; a naked var() raw adopts the stranded hex
            // as its literal fallback (the model's own intended value).
            if (typeof color.raw === 'string') {
              const vm = NAKED_VAR_RE.exec(color.raw.trim());
              if (vm) color.raw = `var(${vm[1]}, ${hex.trim()})`;
            }
            // Otherwise (literal/fallbacked raw, or a hex-only color) the
            // stray group-level hex is inert junk Bricks never reads.
            delete group.hex;
            report.liftedStrandedHexes++;
          } else {
            group.color = { hex: hex.trim() };
            delete group.hex;
            report.liftedStrandedHexes++;
          }
        }
      }
    }
  }
  // (j2.5) Unit-suffixed `_border.width` coercion (1.0.40, live DeepSeek
  //        `feature-17` JSON: `"0.1rem"` / `"0.2rem"` / `"1px"` / `"2px"` —
  //        Bricks v2 expects unitless px strings and drops unit-suffixed border
  //        widths). Runs after (j1) so freshly folded `_border:width` also coerces.
  for (const key of Object.keys(settings)) {
    if (!/^_border(?::[A-Za-z0-9_]+)?$/.test(key)) continue;
    const bgrp = settings[key];
    if (!bgrp || typeof bgrp !== 'object' || Array.isArray(bgrp) || bgrp.width === undefined) continue;
    if (typeof bgrp.width === 'string') {
      bgrp.width = normalizeBorderWidthPx(bgrp.width);
    } else if (bgrp.width && typeof bgrp.width === 'object' && !Array.isArray(bgrp.width)) {
      for (const side of Object.keys(bgrp.width)) {
        bgrp.width[side] = normalizeBorderWidthPx(bgrp.width[side]);
      }
    }
  }
  // (j3) fallback injection. Border/background color channels are
  //     declaration-killers — every naked var gets a fallback (known name →
  //     its literal meaning, unknown palette → a name-guided guess).
  //     Typography/icon color channels only get fallbacks for KNOWN generic
  //     tokens (white/black/neutral/shade/text/bg/border families): an
  //     unknown var there falls back to INHERITANCE, which is the sane
  //     default a hard-coded guess would break.
  for (const key of Object.keys(settings)) {
    const gm = /^(_border|_background|_typography)(:[A-Za-z0-9_]+)?$/.exec(key);
    if (gm) {
      const group = settings[key];
      if (!group || typeof group !== 'object' || Array.isArray(group)) continue;
      const color = group.color;
      if (!color || typeof color !== 'object' || Array.isArray(color)) continue;
      if (typeof color.raw !== 'string') continue;
      const vm = NAKED_VAR_RE.exec(color.raw.trim());
      if (!vm) continue;
      const name = vm[1]!.slice(2);
      const known = CSS_VAR_COLOR_FALLBACKS[name];
      if (known) {
        color.raw = `var(${vm[1]}, ${known})`;
        report.insuredVarColors++;
      } else if (gm[1] !== '_typography') {
        color.raw = `var(${vm[1]}, ${guessVarFallback(name)})`;
        report.insuredVarColors++;
      }
    } else if (key === 'iconColor') {
      const ic = settings[key];
      if (ic && typeof ic === 'object' && !Array.isArray(ic) && typeof ic.raw === 'string') {
        const vm = NAKED_VAR_RE.exec(ic.raw.trim());
        if (vm) {
          const known = CSS_VAR_COLOR_FALLBACKS[vm[1]!.slice(2)];
          if (known) {
            ic.raw = `var(${vm[1]}, ${known})`;
            report.insuredVarColors++;
          }
        }
      }
    }
  }

  // (j4) CSS-text fallback injection. The same declaration-killer semantics
  //     apply inside FREE CSS text: a naked var() in a _cssCustom rule
  //     (gradients, hover effects — Bricks pastes the string verbatim) or in
  //     a gradient transport string still sitting in a background/border
  //     color channel kills the whole declaration/rule on the live page
  //     while the builder preview renders it. In text we cannot verify the
  //     channel, so ONLY unambiguous COLOR tokens get a fallback: names the
  //     color map knows, plus the shade-* family (the exact hallucination
  //     family; no legitimate spacing/grid/radius reading exists for it).
  //     Spacing (`var(--space-m)`), grid, radius and template-local vars
  //     (e.g. `--image-height`) are left untouched.
  for (const key of Object.keys(settings)) {
    let text: string | undefined;
    let holder: 'css' | 'raw' = 'css';
    if (/^_cssCustom(:[A-Za-z0-9_]+)?$/.test(key)) {
      if (typeof settings[key] === 'string') text = settings[key];
    } else {
      const gm = /^(_border|_background)(:[A-Za-z0-9_]+)?$/.exec(key);
      if (gm) {
        const group = settings[key];
        const color =
          group && typeof group === 'object' && !Array.isArray(group) ? group.color : null;
        if (
          color && typeof color === 'object' && !Array.isArray(color) &&
          typeof color.raw === 'string' && color.raw.includes('(')
        ) {
          // Gradient/function transport forms only — the exact-naked case
          // was already insured (or knowingly left naked) by (j3).
          if (!NAKED_VAR_RE.test(color.raw.trim())) {
            text = color.raw;
            holder = 'raw';
          }
        }
      }
    }
    if (text === undefined || !text.includes('var(')) continue;
    let injected = 0;
    const patched = text.replace(CSS_TEXT_NAKED_VAR_RE, (_full, name: string) => {
      const short = name.slice(2);
      const known =
        CSS_VAR_COLOR_FALLBACKS[short] ??
        (short.startsWith('shade') ? guessVarFallback(short) : undefined);
      if (known === undefined) return _full;
      injected++;
      return `var(${name}, ${known})`;
    });
    if (injected === 0) continue;
    if (holder === 'raw') {
      const group = settings[key]!;
      group.color.raw = patched;
    } else {
      settings[key] = patched;
    }
    report.insuredCustomCssVars += injected;
  }
}

/** Walk every settings object (elements + globalClasses) and apply the
 *  responsive repairs in place. Returns the counters for the batch report. */
export function repairResponsive(parsed: {
  content: any[];
  globalClasses: any[];
}): ResponsiveRepairReport {
  const report: ResponsiveRepairReport = {
    materializedGrids: 0,
    materializedUtilities: 0,
    dietStrips: 0,
    mergedDesktop: 0,
    droppedSuffixes: 0,
    injectedFallbacks: 0,
    hardenedTracks: 0,
    straightenedFlows: 0,
    equalizedGutters: 0,
    cascadedSizes: 0,
    centeredIntros: 0,
    clippedSections: 0,
    completedPhonePortrait: 0,
    sliderHeights: 0,
    hardenedSliders: 0,
    droppedEmptySlides: 0,
    insuredSlides: 0,
    unhidClassContent: 0,
    droppedEmptyNavs: 0,
    droppedJunkBlocks: 0,
    hoistedGridButtons: 0,
    unhiddenMobileClusters: 0,
    strippedDanglingRefs: 0,
    rtlTranscribed: 0,
    cssRulesWrapped: 0,
    clampedWidths: 0,
    droppedEmptyTexts: 0,
    droppedEmptySections: 0,
    collapsedScatterGrids: 0,
    unhiddenMobileContent: 0,
    insuredDarkTexts: 0,
    foldedColonStyleKeys: 0,
    liftedStrandedHexes: 0,
    insuredVarColors: 0,
    insuredCustomCssVars: 0,
    cleanedSpacings: 0,
    doubledClassColors: 0,
    balancedHeadings: 0,
    inlinedBadges: 0,
    strippedCursorKeys: 0,
    droppedPlaceholderRows: 0,
  };
  const byId = new Map<string, any>();
  for (const el of parsed.content || []) {
    if (el && typeof el === 'object' && typeof el.id === 'string') byId.set(el.id, el);
  }
  // 0.5. Slider auto-height strip (1.0.16, A1 live corpus 2026-09-02; hoisted
  //     + extended 1.0.17): slider elements size their slides from the
  //     slider's OWN height — the hero wrote _height:"560" with
  //     mobile_landscape/mobile_portrait "auto", which collapses the slide
  //     track so the entire slide content stops rendering on phones. There is
  //     no useful "auto" for a Bricks slider. Runs BEFORE the size cascade so
  //     a deleted breakpoint auto is backfilled from the nearest SURVIVING
  //     fixed value (previously the cascade injected "auto" into
  //     mobile_portrait first and the strip then deleted it, dropping phones
  //     to the desktop base instead of the model's tablet value — review P3).
  //     1.0.17: a BASE _height of "auto" collapses the track at every width
  //     the same way (test-review blind spot) — delete it too; with no CSS
  //     slide height, Bricks' Splide runtime falls back to its own default
  //     track height.
  for (const el of parsed.content || []) {
    if (!el || typeof el !== 'object') continue;
    if (el.name !== 'slider' && el.name !== 'slider-nested') continue;
    if (!el.settings || typeof el.settings !== 'object') continue;
    const keys = [
      '_height', '_height:tablet_landscape', '_height:tablet_portrait', '_height:mobile_landscape', '_height:mobile_portrait',
      // JS channel too: `settings.height` / `height:<bp>` is what Splide
      // actually reads (1.0.7 hardening below) — 'auto' there collapses the
      // track exactly like the CSS channel.
      'height', 'height:tablet_landscape', 'height:tablet_portrait', 'height:mobile_landscape', 'height:mobile_portrait',
    ];
    for (const key of keys) {
      const v = el.settings[key];
      if (typeof v === 'string' && v.trim().toLowerCase() === 'auto') {
        delete el.settings[key];
        report.sliderHeights++;
      }
    }
  }
  // 0. ACSS grid materialization (2.0.5.17): live T2 corpus showed the model
  //    emitting NO grid at all for card/pricing/footer wrappers — repair can
  //    collapse columns downward but cannot invent desktop multi-column that
  //    was never written. Fix: the generator now names the layout intent with
  //    an ACSS utility class (`acss_import_grid--auto-3` on the wrapper's
  //    _cssGlobalClasses — a single token decision), and HERE we transcribe
  //    that class into the full responsive cascade deterministically. Inline
  //    element settings, so no shared site class is ever mutated; runs before
  //    repairSettings so pass 2 fills the tablet/mobile collapse keys for the
  //    injected base. Never fires when the model hand-wrote its own
  //    _gridTemplateColumns (explicit beats derived).
  const acssClassIds = new Set<string>();
  const positionedClassRefs = new Set<string>();
  for (const gc of parsed.globalClasses || []) {
    if (!gc || typeof gc !== 'object' || !gc.settings || typeof gc.settings !== 'object') continue;
    if (Object.keys(gc.settings).some((ok) => /^_(?:position|top|right|bottom|left)(?::|$)/.test(ok))) {
      if (typeof gc.id === 'string' && gc.id) positionedClassRefs.add(gc.id);
      if (typeof gc.name === 'string' && gc.name) positionedClassRefs.add(gc.name);
    }
  }
  for (const el of parsed.content || []) {
    if (!(el && typeof el === 'object' && el.settings && typeof el.settings === 'object')) continue;
    // Utility tokens worn by THIS element, collected across its whole class
    // array so the diet (phase 1) can union them before any injection
    // (phase 2) lands — see the R2 note at the push site.
    const wornTokens: Array<{ util: Record<string, any>; owned?: ReturnType<typeof acssTokenOwnership> }> = [];
    const ids = el.settings['_cssGlobalClasses'];
    if (Array.isArray(ids)) {
      for (const id of ids) {
        if (typeof id !== 'string') continue;
        const tracks = acssGridTracks(id);
        if (tracks) {
          // The class says grid — ACSS itself ships `display: grid !important`
          // for these, so an element-level `_display: flex` loses the same way.
          el.settings['_display'] = 'grid';
          // Explicit multi-column wins (the model hand-wrote its layout);
          // var()/calc() are deliberate structure we never second-guess (same
          // conservatism as the hardening pass). But a SINGLE-track value
          // ("1fr") is the mobile-first collapse landing in base — the same
          // drift family :desktop merges fix — and it contradicts the N-column
          // class the model itself named on this very wrapper, so the class
          // wins (live 1.0.1 retest: pricing wrappers stacking because a
          // base "1fr" silently vetoed materialization).
          const existingTracks = el.settings['_gridTemplateColumns'];
          const beatsClass = typeof existingTracks === 'string'
            && (countTracks(existingTracks) >= 2
              || existingTracks.includes('var(')
              || existingTracks.includes('calc('));
          if (!beatsClass) {
            el.settings['_gridTemplateColumns'] = tracks;
            // The token now owns the property: hand-written breakpoint
            // tracks would fight the collapse keys repair fills from the
            // injected base (1.0.32 diet — ONE MECHANISM PER PROPERTY).
            for (const k of Object.keys(el.settings)) {
              if (k.startsWith('_gridTemplateColumns:')) {
                delete el.settings[k];
                report.dietStrips++;
              }
            }
            // ACSS grids gap via var(--grid-gap); on sites without ACSS that
            // variable is undefined (gap 0 = glued columns), so fall back to a
            // fixed default — only when the model set no gap of its own.
            // 1.0.8: "24" not "1.5rem" — _gridGap is a unitless number field
            // in Bricks (same semantics as _padding); a rem-suffixed value can
            // come out as invalid CSS and silently drop the gap entirely.
            if (el.settings['_gridGap'] === undefined
              && el.settings['_rowGap'] === undefined
              && el.settings['_columnGap'] === undefined) {
              el.settings['_gridGap'] = '24';
            }
            report.materializedGrids++;
          }
          acssClassIds.add(id);
          continue; // one grid template per wrapper — utility tokens below
          //               still apply to the same wrapper
        }
        // 1.0.18: ACSS utility tokens (flex collapse / hide-show / gap;
        // 1.0.32 adds text-- / padding-- / section--). The model names the
        // token, the transcriber makes the breakpoints deterministic.
        // 1.0.32 diet: the token OWNS its property — hand-written keys for
        // it are stripped first (the prompt's ONE MECHANISM rule, now
        // enforced), then injection lands property-aware inside groups.
        // R2 review: strips run as ONE union phase over every worn token
        // BEFORE any injection lands — per-token strip→inject let a later
        // token's diet eat the keys an earlier token had just injected
        // (["flex--col-l","flex--row"] in reverse order deleted the tier
        // stacking keys; the taught order only survived by coincidence).
        const util = acssUtilitySettings(id);
        if (util) {
          const owned = acssTokenOwnership(id);
          if (owned) wornTokens.push({ util, owned });
          else wornTokens.push({ util });
          acssClassIds.add(id);
        }
      }

      // Phase 1 — diet every worn token's ownership against the HAND-WRITTEN
      // settings only; phase 2 — inject in class-array order. Sibling tokens
      // can no longer delete each other's materialized values.
      for (const { owned } of wornTokens) {
        if (owned) report.dietStrips += stripTokenOwned(el.settings, owned);
      }
      for (const { util } of wornTokens) {
        if (injectTokenSettings(el.settings, util)) report.materializedUtilities++;
      }
    }
    const classPositioned = Array.isArray(el.settings._cssGlobalClasses)
      && el.settings._cssGlobalClasses.some((ref: unknown) => typeof ref === 'string' && positionedClassRefs.has(ref));
    repairSettings(el.settings, report, classPositioned);
  }
  // Make every referenced ACSS grid class resolvable in the class manager:
  // sites that already have it (id matches) keep theirs; everyone else gets
  // the inert marker entry with empty settings — the CSS lives either in the
  // ACSS plugin stylesheet or in the inline settings we just materialized.
  for (const gc of parsed.globalClasses || []) {
    if (gc && typeof gc === 'object' && typeof gc.id === 'string') acssClassIds.delete(gc.id);
  }
  if (acssClassIds.size) {
    if (!Array.isArray(parsed.globalClasses)) parsed.globalClasses = [];
    for (const id of acssClassIds) {
      parsed.globalClasses.push({ id, name: id.replace(/^acss_import_/, ''), settings: {}, category: 'acss' });
    }
  }
  // (Slider auto-height strip moved to step 0.5 above the cascade, 1.0.17.)

  for (const gc of parsed.globalClasses || []) {
    if (gc && typeof gc === 'object' && gc.settings && typeof gc.settings === 'object') {
      repairSettings(gc.settings, report);
      // 1.0.14 (A1/A2 live corpus 2026-09-02): the `section__intro` /
      // `section__heading` block is the left (or right) column of a desktop
      // two-column layout — its text aligns flush by design at wide widths.
      // When the columns stack on phones that flush alignment reads as
      // off-center (both reports: "hero/FAQ not centered on mobile"). The
      // intro-block suffix is the generator's own taught convention, so the
      // name is a reliable hook: center its text at the stacked mobile
      // breakpoints, injection-only.
      if (typeof gc.name === 'string' && /__(intro|heading|title|copy)$/.test(gc.name)) {
        for (const bp of ['mobile_landscape', 'mobile_portrait'] as const) {
          const key = `_typography:${bp}`;
          const typo = gc.settings[key] && typeof gc.settings[key] === 'object'
            ? gc.settings[key]
            : (gc.settings[key] = {});
          if (typo['text-align'] === undefined) {
            typo['text-align'] = 'center';
            report.centeredIntros++;
          }
          // 1.0.16 (A2 live corpus 2026-09-02): text-align only centers TEXT —
          // a CTA button/link child of a flex-column intro is a flex ITEM and
          // stays glued to the left edge under perfectly centered text (the
          // hero's "Request a Wholesale Price List" + "See Our Current
          // Offerings →" both left-anchored on phones). When the block is a
          // flex column at this breakpoint, center the children themselves.
          // Injection-only, direction-checked.
          const dir = typeof gc.settings[`_direction:${bp}`] === 'string'
            ? gc.settings[`_direction:${bp}`]
            : gc.settings['_direction'];
          const alignKey = `_alignItems:${bp}`;
          if (dir === 'column' && gc.settings[alignKey] === undefined) {
            gc.settings[alignKey] = 'center';
            report.centeredIntros++;
          }
        }
      }
    }
  }

  // Section clip backstop (1.0.14, A2/A3 live corpus 2026-09-02): absolutely
  // positioned decorations (the hero's orange blob with invented offset
  // keys, the 900px synthwave halo) must be contained by their section.
  // Class-level `_overflow:hidden` + `_position:relative` proved unreliable
  // on the live page — the blob bled past the hero and the halo pushed the
  // document past the viewport, cutting every section's right edge on
  // mobile. ELEMENT settings are the primary channel in Bricks: when a
  // section tree contains an absolute-positioned descendant (element or via
  // its class), stamp the section element itself with
  // _position:relative + _overflow:hidden, injection-only. Sticky/fixed
  // descendants opt the section out — overflow:hidden on an ancestor breaks
  // position:sticky, and the prompt already forbids sticky intros.
  const classSettingsById = new Map<string, any>();
  const classSettingsByName = new Map<string, any>();
  for (const gc of parsed.globalClasses || []) {
    if (gc && typeof gc === 'object') {
      if (typeof gc.id === 'string') classSettingsById.set(gc.id, gc.settings);
      if (typeof gc.name === 'string' && gc.name) classSettingsByName.set(gc.name, gc.settings);
    }
  }

  // 0.65. Grid-item column span reset: when a multi-column grid collapses to 1
  //      column at tablet/mobile (`minmax(0, 1fr)` / `1fr` / `var(--grid-1)`),
  //      a child carrying `_gridItemColumnSpan: "span 3"` (on element or worn
  //      class — e.g. Example 1 hero-44) forces CSS Grid to synthesize extra
  //      implicit columns on phones. Reset direct children's multi-column
  //      column spans to `"span 1"` at every breakpoint where the parent grid
  //      is single-column.
  {
    const GRID_BPS = ['tablet_landscape', 'tablet_portrait', 'mobile_landscape', 'mobile_portrait'] as const;
    const effPropAt = (el: any, fam: string, upToIdx: number): any => {
      const readObj = (src: any): any => {
        if (!src || typeof src !== 'object') return undefined;
        let v = src[fam];
        for (let i = 0; i <= upToIdx; i++) {
          const bv = src[`${fam}:${GRID_BPS[i]}`];
          if (bv !== undefined) v = bv;
        }
        return v;
      };
      let val: any = undefined;
      for (const ref of Array.isArray(el?.settings?._cssGlobalClasses) ? el.settings._cssGlobalClasses : []) {
        if (typeof ref !== 'string') continue;
        const cs = classSettingsById.get(ref) ?? classSettingsByName.get(ref);
        const cv = readObj(cs);
        if (cv !== undefined) val = cv;
      }
      const own = readObj(el?.settings);
      if (own !== undefined) val = own;
      return val;
    };
    const isMultiColSpan = (v: unknown): boolean => {
      if (typeof v !== 'string') return false;
      const t = v.trim().toLowerCase();
      if (!t || t === 'auto' || t === 'span 1' || t === '1 / -1' || t === '1 / span 1' || t === '1 / 2') return false;
      const sp = /span\s+(\d+)/.exec(t);
      if (sp) return parseInt(sp[1]!, 10) >= 2;
      const slash = /^(\d+)\s*\/\s*(\d+)$/.exec(t);
      if (slash) return parseInt(slash[2]!, 10) > 2;
      return false;
    };
    const isSingleTrack = (v: unknown): boolean => {
      if (typeof v !== 'string') return false;
      const t = v.trim();
      return /^1fr$/i.test(t) || /^minmax\(\s*0\s*,\s*1fr\s*\)$/i.test(t) || /^var\(--grid-1\)$/i.test(t) || countTracks(t) === 1;
    };
    for (const el of parsed.content || []) {
      if (!el || typeof el !== 'object' || !Array.isArray(el.children) || el.children.length === 0) continue;
      const baseGtc = effPropAt(el, '_gridTemplateColumns', -1);
      if (typeof baseGtc !== 'string' || countTracks(baseGtc) < 2) continue;
      for (let bi = 1; bi < GRID_BPS.length; bi++) {
        const bp = GRID_BPS[bi]!;
        const gtcAtBp = effPropAt(el, '_gridTemplateColumns', bi);
        if (!isSingleTrack(gtcAtBp)) continue;
        const directPropAt = (node: any, fam: string, bp: string): any => {
          const readDirect = (src: any): any => {
            if (!src || typeof src !== 'object') return undefined;
            return src[`${fam}:${bp}`] !== undefined ? src[`${fam}:${bp}`] : src[fam];
          };
          let val: any = undefined;
          for (const ref of Array.isArray(node?.settings?._cssGlobalClasses) ? node.settings._cssGlobalClasses : []) {
            if (typeof ref !== 'string') continue;
            const cs = classSettingsById.get(ref) ?? classSettingsByName.get(ref);
            const cv = readDirect(cs);
            if (cv !== undefined) val = cv;
          }
          const own = readDirect(node?.settings);
          if (own !== undefined) val = own;
          return val;
        };
        for (const cid of el.children) {
          const child = byId.get(String(cid));
          if (!child || typeof child !== 'object') continue;
          const spanAtBp = directPropAt(child, '_gridItemColumnSpan', bp);
          if (!isMultiColSpan(spanAtBp)) continue;
          if (!child.settings || typeof child.settings !== 'object') child.settings = {};
          const spanKey = `_gridItemColumnSpan:${bp}`;
          if (child.settings[spanKey] !== 'span 1') {
            child.settings[spanKey] = 'span 1';
            report.injectedFallbacks++;
          }
        }
      }
    }
  }

  // 0.7. Slider hardening (1.0.17, A1 batch live corpus 2026-09-02): Bricks
  //     sliders have TWO height channels, and the model only ever writes one.
  //     The CSS channel — `_height` on the slider element (Bricks emits it
  //     against .splide__slide) or a plain height in a class the slider
  //     wears — sizes the slides. The JS channel — `settings.height` /
  //     `height:<bp>` — is what actually drives the Splide track, and Bricks
  //     defaults it to '50vh' when the key is absent (bricks 2.0.1,
  //     slider-nested.php). Every hero roll seen so far (live A1 + two local
  //     MiniMax repros, three different shapes) wrote ONLY the CSS channel:
  //     desktop mostly survived by luck while phones rendered a fixed ~50vh
  //     track under 480px+ slides — the collapsed "empty frame" hero. Also
  //     two isset() traps: boolean controls mean ON by PRESENCE in Bricks
  //     (a model-written `arrows:false` still shows arrows — the off state
  //     is an absent key), and `effect` is invented (Bricks' control is
  //     `type`). Runs after repairSettings/cascade so mirrored values
  //     include the backfilled breakpoint keys.
  {
    const SLIDER_BOOL_CONTROLS = new Set([
      'pagination', 'arrows', 'autoplay', 'loop', 'keyboard', 'drag', 'rewind',
      'pauseOnHover', 'lazyLoad', 'wheel', 'focus', 'cloneStatus', 'releaseWheel',
    ]);
    const HEIGHT_KEYS = [
      '_height', '_height:tablet_landscape', '_height:tablet_portrait', '_height:mobile_landscape', '_height:mobile_portrait',
    ] as const;
    const jsKeyFor: Record<string, string> = {
      '_height': 'height',
      '_height:tablet_landscape': 'height:tablet_landscape',
      '_height:tablet_portrait': 'height:tablet_portrait',
      '_height:mobile_landscape': 'height:mobile_landscape',
      '_height:mobile_portrait': 'height:mobile_portrait',
    };
    // Height value usable for the JS channel: unitless (px), "600px", or a
    // viewport unit. Percentages/calc/var are structure we don't second-guess.
    const heightValue = (v: unknown): string | null => {
      if (typeof v === 'number' && Number.isFinite(v)) return String(v);
      if (typeof v !== 'string') return null;
      const t = v.trim();
      if (/^\d+(?:\.\d+)?$/.test(t)) return t;
      if (/^\d+(?:\.\d+)?px$/i.test(t)) return t.replace(/px$/i, '');
      if (/^\d+(?:\.\d+)?(?:vh|vw)$/i.test(t)) return t.toLowerCase();
      return null;
    };
    const classIdsOf = (el: any): string[] =>
      (Array.isArray(el?.settings?._cssGlobalClasses) ? el.settings._cssGlobalClasses : [])
        .filter((id: unknown) => typeof id === 'string') as string[];
    const bpVariants = (key: string): string[] => [
      key, `${key}:tablet_landscape`, `${key}:tablet_portrait`, `${key}:mobile_landscape`, `${key}:mobile_portrait`,
    ];
    // Does the element itself, or any class it wears, carry `key` = `want`
    // at ANY breakpoint? (Class attach failure is exactly the live failure
    // this insurance compensates for, so classes count only when worn.)
    const provides = (el: any, key: string, want: string): boolean => {
      const s = el?.settings;
      if (s && typeof s === 'object') {
        for (const k of bpVariants(key)) {
          if (typeof s[k] === 'string' && s[k].trim().toLowerCase() === want) return true;
        }
      }
      for (const id of classIdsOf(el)) {
        const cs = classSettingsById.get(id);
        if (!cs || typeof cs !== 'object') continue;
        for (const k of bpVariants(key)) {
          if (typeof cs[k] === 'string' && cs[k].trim().toLowerCase() === want) return true;
        }
      }
      return false;
    };
    const detach = (id: string): void => {
      for (const el of parsed.content || []) {
        if (el && typeof el === 'object' && Array.isArray(el.children)) {
          el.children = el.children.filter((c: any) => (typeof c === 'string' ? c !== id : c?.id !== id));
        }
      }
      const idx = (parsed.content || []).findIndex((el: any) => el?.id === id);
      if (idx >= 0) parsed.content!.splice(idx, 1);
      byId.delete(id);
    };

    for (const el of parsed.content || []) {
      if (!el || typeof el !== 'object') continue;
      if (el.name !== 'slider' && el.name !== 'slider-nested') continue;
      if (!el.settings || typeof el.settings !== 'object') el.settings = {};
      const s = el.settings;
      let hardened = false;

      // a. isset-trap booleans: a false value the model wrote means OFF, and
      //    in Bricks OFF is the ABSENT key.
      for (const key of Object.keys(s)) {
        const isFalse = s[key] === false || (typeof s[key] === 'string' && s[key].trim().toLowerCase() === 'false');
        if (isFalse && SLIDER_BOOL_CONTROLS.has(key)) {
          delete s[key];
          hardened = true;
        }
      }
      // b. invented `effect` → Bricks `type` (loop/slide/fade).
      if (s.effect !== undefined && s.type === undefined) {
        const v = typeof s.effect === 'string' ? s.effect.trim().toLowerCase() : '';
        if (v === 'loop' || v === 'slide' || v === 'fade') s.type = v;
        delete s.effect;
        hardened = true;
      }
      // c. Height mirror, CSS channel → JS channel: gather px/viewport values
      //    from the element first, then from classes the slider wears, and
      //    fill only ABSENT JS keys. The JS channel also needs a BASE value
      //    (wide screens), so if only breakpoint values were found, backfill
      //    the base from the widest one.
      const found: Record<string, string> = {};
      for (const key of HEIGHT_KEYS) {
        const own = heightValue(s[key]);
        if (own) {
          found[key] = own;
          continue;
        }
        for (const id of classIdsOf(el)) {
          const v = heightValue(classSettingsById.get(id)?.[key]);
          if (v) {
            found[key] = v;
            break;
          }
        }
      }
      if (!found['_height']) {
        const widest = found['_height:tablet_landscape'] ?? found['_height:tablet_portrait']
          ?? found['_height:mobile_landscape'] ?? found['_height:mobile_portrait'];
        if (widest) found['_height'] = widest;
      }
      // The CSS channel cascades in Bricks (a missing _height:bp falls back
      // to the base), but the JS breakpoint options REPLACE the whole options
      // object — a missing height:bp falls back to Splide's 50vh default, not
      // to the base height. So once ANY value exists, walk wide→narrow and
      // write every narrower key, filling gaps from the nearest wider value
      // (base-equal fills are dead weight in CSS but REQUIRED here).
      let lastSeen = found['_height'] ?? null;
      for (const key of HEIGHT_KEYS) {
        const v = found[key] ?? lastSeen;
        if (!v) continue;
        found[key] = v;
        lastSeen = v;
      }
      for (const [cssKey, jsKey] of Object.entries(jsKeyFor)) {
        if (found[cssKey] && s[jsKey] === undefined) {
          s[jsKey] = found[cssKey];
          hardened = true;
        }
      }
      if (hardened) report.hardenedSliders++;

      // d. Blank-slide drop: a slide block with no children, no text and no
      //    background renders as an empty frame (the live A1 warning
      //    "Empty container renders as a blank box" — inside a slider it is
      //    worse: it becomes a whole autoplay iteration of nothing).
      const childIds = (Array.isArray(el.children) ? el.children : [])
        .map((c: any) => (typeof c === 'string' ? byId.get(c) : c))
        .filter((c: any) => !!c);
      for (const slide of childIds) {
        const ss = slide.settings ?? {};
        const bg = ss._background;
        const hasContent = (Array.isArray(slide.children) && slide.children.length > 0)
          || (typeof ss.text === 'string' && ss.text.trim())
          || (typeof ss.image === 'string' && ss.image.trim())
          || (typeof ss.code === 'string' && ss.code.trim())
          || (bg && typeof bg === 'object' && typeof bg.image === 'string' && bg.image.trim());
        if (!hasContent) {
          detach(String(slide.id));
          report.droppedEmptySlides++;
        }
      }
      // e. Slide clip insurance: keep absolute overlays inside their slide
      //    even when the slide's layout class failed to attach. Element
      //    settings are the primary channel; injection-only unless the slide
      //    itself or a worn class already carries the value.
      const survivors = (Array.isArray(el.children) ? el.children : [])
        .map((c: any) => (typeof c === 'string' ? byId.get(c) : c))
        .filter((c: any) => !!c);
      for (const slide of survivors) {
        if (!slide.settings || typeof slide.settings !== 'object') slide.settings = {};
        const ss = slide.settings;
        if (!provides(slide, '_position', 'relative') && ss._position !== 'absolute' && ss._position !== 'fixed') {
          ss._position = 'relative';
          report.insuredSlides++;
        }
        if (!provides(slide, '_overflow', 'hidden')) {
          ss._overflow = 'hidden';
          report.insuredSlides++;
        }
      }
      // f. A slider with nothing left to show (no slides, only blank slides
      //    dropped above, or only dangling child refs) is worse than no
      //    slider — it renders one empty autoplaying frame.
      if (!survivors.length) {
        detach(String(el.id));
        report.droppedEmptySlides++;
      }
    }
  }
  const positionOf = (el: any): string | undefined => {
    const s = el?.settings;
    if (!s || typeof s !== 'object') return undefined;
    // 1.0.17 (review P3): a decoration that only goes absolute AT a
    // breakpoint ("_position:mobile_portrait":"absolute") escaped the clip
    // scan — the base-only read is exactly the fallback-ignorance family the
    // completion pass fixes elsewhere. Any absolute at any width opts the
    // section into the clip.
    const keys = ['_position', '_position:tablet_landscape', '_position:tablet_portrait', '_position:mobile_landscape', '_position:mobile_portrait'];
    for (const k of keys) {
      if (s[k] === 'absolute') return 'absolute';
    }
    if (typeof s._position === 'string') return s._position;
    for (const id of Array.isArray(s._cssGlobalClasses) ? s._cssGlobalClasses : []) {
      const p = classSettingsById.get(String(id))?._position;
      if (typeof p === 'string') return p;
    }
    return undefined;
  };
  const scanDescendants = (el: any, predicate: (pos: string | undefined) => boolean): boolean => {
    for (const childId of Array.isArray(el?.children) ? el.children : []) {
      const child = byId.get(String(childId));
      if (!child) continue;
      if (predicate(positionOf(child))) return true;
      if (scanDescendants(child, predicate)) return true;
    }
    return false;
  };
  for (const el of parsed.content || []) {
    if (!el || typeof el !== 'object' || el.name !== 'section') continue;
    const hasAbsolute = scanDescendants(el, (p) => p === 'absolute');
    if (!hasAbsolute) continue;
    if (scanDescendants(el, (p) => p === 'sticky' || p === 'fixed')) continue;
    if (!el.settings || typeof el.settings !== 'object') el.settings = {};
    if (el.settings._position === undefined) el.settings._position = 'relative';
    if (el.settings._overflow === undefined) el.settings._overflow = 'hidden';
    report.clippedSections++;
  }

  // ─── 1.0.19 structural sweep (A1/A5/A6/A7 live corpus 2026-09-02) ─────────
  // The A-series JSONs are internally clean at every width (pixel-arbitrated
  // against a local Bricks-semantics renderer), but four live-only defect
  // shapes repeat: layout written through the CLASS channel the earlier
  // element-level passes never covered, junk elements consuming grid/flex
  // slots, navigation hidden on mobile with nothing to bring it back, and
  // references to classes the payload never defines. All fixed here, LAST,
  // so the sweep sees the tree after every other repair.
  const sweepDetach = (id: string): void => {
    for (const el of parsed.content || []) {
      if (el && typeof el === 'object' && Array.isArray(el.children)) {
        el.children = el.children.filter((c: any) => (typeof c === 'string' ? c !== id : c?.id !== id));
      }
    }
    const idx = (parsed.content || []).findIndex((el: any) => el?.id === id);
    if (idx >= 0) parsed.content!.splice(idx, 1);
    byId.delete(id);
  };
  const hasContent = (el: any): boolean => !!el && (
    (Array.isArray(el.children) && el.children.length > 0)
    || (typeof el?.settings?.text === 'string' && !!el.settings.text.trim())
  );
  const subtreeHasButton = (el: any, depth = 0): boolean => {
    if (!el || depth > 12) return false;
    if (el.name === 'button') return true;
    for (const c of Array.isArray(el.children) ? el.children : []) {
      const child = byId.get(String(c));
      if (child && subtreeHasButton(child, depth + 1)) return true;
    }
    return false;
  };
  const subtreeHasInteractive = (el: any, depth = 0): boolean => {
    if (!el || depth > 12) return false;
    if (el.name === 'button' || el.name === 'text-link' || el.name === 'nav' || el.name === 'nav-menu') return true;
    for (const c of Array.isArray(el.children) ? el.children : []) {
      const child = byId.get(String(c));
      if (child && subtreeHasInteractive(child, depth + 1)) return true;
    }
    return false;
  };
  // 1.0.20 (C3 live corpus 2026-09-03): a hidden cluster doesn't need to be
  // interactive to be content loss — a phone page that renders one empty box
  // and nothing else is a whole text section hidden at mobile with no burger
  // to bring it back. Text-rich = ≥3 non-empty text leaves in the subtree:
  // decorative hides (a single image band, a chip row) stay respected.
  const subtreeTextLeaves = (el: any, depth = 0): number => {
    if (!el || depth > 12) return 0;
    let n = 0;
    if (['heading', 'text-basic', 'text'].includes(String(el.name))
      && typeof el.settings?.text === 'string' && !!el.settings.text.trim()) n++;
    for (const c of Array.isArray(el.children) ? el.children : []) {
      const child = byId.get(String(c));
      if (child) n += subtreeTextLeaves(child, depth + 1);
    }
    return n;
  };
  const walkTree = (el: any, fn: (el: any) => void, depth = 0): void => {
    if (!el || depth > 24) return;
    fn(el);
    for (const c of Array.isArray(el.children) ? el.children : []) {
      const child = byId.get(String(c));
      if (child) walkTree(child, fn, depth + 1);
    }
  };
  // Effective grid track count of an element (own template first, then the
  // ACSS grid classes it wears) — shared by the placeholder-row drop (c1.5)
  // and the button-hoist scan (d).
  const trackCountOf = (el: any): number => {
    const own = el?.settings?._gridTemplateColumns;
    if (typeof own === 'string') {
      const n = countTracks(own);
      if (n) return n;
    }
    for (const id of Array.isArray(el?.settings?._cssGlobalClasses) ? el.settings._cssGlobalClasses : []) {
      const n = acssGridTrackCount(String(id));
      if (n) return n;
    }
    return 0;
  };

  // a. `_exists:false` is an EXPORT flag (Bricks writes it when a class id
  //    isn't registered); a model echoing it into its payload poisons the
  //    paste — the class manager treats every flagged definition as absent
  //    and ALL its styling is lost (A1: 13 flagged classes).
  for (const gc of parsed.globalClasses || []) {
    if (gc && typeof gc === 'object' && '_exists' in gc) delete gc._exists;
  }

  // b. Empty nav-menu drop — first (its removal is what lets the burger scan
  //    below correctly conclude "nothing can open this nav").
  for (const el of [...(parsed.content || [])]) {
    if (!el || typeof el !== 'object') continue;
    const s = el.settings || {};
    if (el.name === 'nav-menu'
      && !(Array.isArray(el.children) && el.children.length)
      && !s.menu
      && !(typeof s.text === 'string' && !!s.text.trim())) {
      sweepDetach(String(el.id));
      report.droppedEmptyNavs++;
    }
  }

  // c. Junk fixpoint (1.0.20, C5/C6/C10 live corpus 2026-09-03) — two rules
  //    looped until stable, because dropping a child can empty its parent:
  //    • EMPTY TEXT LEAVES: heading/text-basic with no text and no worn class
  //      render nothing yet ship as builder placeholders ("Here goes my
  //      text", C10's Spacer / Badge placeholders). A classed empty text
  //      element stays — the class may style it into a visible pill.
  //    • EMPTY CONTAINERS: block/div/container with no resolved children and
  //      no content/visual signal in its MERGED settings (own + worn classes;
  //      the 1.0.19 rule read the element channel only, so C10's card flex
  //      spacers and C6's classed intro survived as blank bands). Signals
  //      that keep a box alive: text/code/image/video/icon/menu/link,
  //      _background/_border/_boxShadow/_cssCustom, or a fixed _height —
  //      the spacer convention 1.0.19 deliberately kept (A6's spacer still
  //      survives). Layout-only keys (display/grid/padding/align/widthMax)
  //      style NOTHING when the box is empty: C6's hero intro wore a
  //      flex+widthMax class and rendered a blank band; C10's "Pricing row"
  //      carried repeat(3) with zero children as a phantom section.
  // Does anything in el's subtree render? Text/image/video/icon/menu/button,
  // structural elements that render by nature, or visual paint (own channel
  // AND worn classes). Layout-only boxes are invisible. Shared by the junk
  // fixpoint (spacer keep-signal context) and the contentless-section sweep.
  // `skipOwnPaint` (1.0.28): ignore the ROOT's own paint/background when
  // deciding — used by the section sweep, where a gradient section whose
  // children were all pruned (⑥ live 2026-09-05: 4 dangling child refs, zero
  // emitted elements) must read as EMPTY, not as "a painted band is content".
  // Descendants still count paint — a colored blob beside real text is real.
  const groupNonEmpty = (v: any) => !!(v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0);
  const subtreeHasVisibleContent = (el: any, depth = 0, skipOwnPaint = false): boolean => {
    if (!el || depth > 24) return false;
    const s = el.settings;
    if (s && typeof s === 'object') {
      if (typeof s.text === 'string' && !!s.text.trim()) return true;
      // code = embeds (maps, calendars, form scripts) — a section that is one
      // embed is real content, not a blank band (review r1)
      if (typeof s.code === 'string' && !!s.code.trim()) return true;
      if (typeof s.image === 'string' ? !!s.image.trim() : !!(s.image && typeof s.image === 'object' && typeof s.image.url === 'string')) return true;
      if ((typeof s.video === 'string' && !!s.video.trim()) || (s.video && typeof s.video === 'object')) return true;
      if (typeof s.menu === 'string' && !!s.menu.trim()) return true;
      if (s.icon && typeof s.icon === 'object' && typeof s.icon.icon === 'string') return true;
      // Visual paint anywhere in the subtree renders something (the A2 blob's
      // colored section) — checked on the element channel AND the classes it
      // wears. Layout-only boxes stay invisible (C10's grid-keyed phantom row).
      const paintedSrc = (src: any) => !!(groupNonEmpty(src?._background) || groupNonEmpty(src?._border) || groupNonEmpty(src?._boxShadow)
        || (typeof src?._cssCustom === 'string' && !!src._cssCustom.trim()));
      if (!skipOwnPaint) {
        if (paintedSrc(s)) return true;
        for (const id of Array.isArray(s._cssGlobalClasses) ? s._cssGlobalClasses : []) {
          if (typeof id === 'string' && paintedSrc(classSettingsById.get(id))) return true;
        }
      }
    }
    if (['form', 'logo', 'nav-menu', 'search', 'social-icons', 'counter',
      // divider renders a line; post-*/pagination/post-sharing render the
      // live post's content and UI chrome — all visible by nature (review r1/r2)
      'divider', 'post-title', 'post-content', 'post-excerpt', 'pagination', 'post-sharing'].includes(String(el.name))) return true;
    if (el.name === 'button') return true;
    for (const c of Array.isArray(el.children) ? el.children : []) {
      const child = byId.get(String(c));
      if (child && subtreeHasVisibleContent(child, depth + 1)) return true;
    }
    return false;
  };

  const mergedKeepsAlive = (el: any): boolean => {
    const s = el?.settings;
    if (!s || typeof s !== 'object') return false;
    const sources: any[] = [s];
    for (const id of Array.isArray(s._cssGlobalClasses) ? s._cssGlobalClasses : []) {
      if (typeof id !== 'string') continue;
      const cs = classSettingsById.get(id);
      if (cs && typeof cs === 'object') sources.push(cs);
    }
    const group = (v: any) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0;
    let spacerOnly = false; // height/padding: real spacer idiom OR a pruned husk — decided by context below
    for (const src of sources) {
      if (typeof src.text === 'string' && !!src.text.trim()) return true;
      if (typeof src.code === 'string' && !!src.code.trim()) return true;
      if (typeof src.image === 'string' && !!src.image.trim()) return true;
      if (group(src.image)) return true;
      if (typeof src.video === 'string' && !!src.video.trim()) return true;
      if (group(src.icon)) return true;
      if (typeof src.menu === 'string' && !!src.menu.trim()) return true;
      if (group(src.link)) return true;
      if (group(src._background)) return true;
      if (group(src._border)) return true;
      if (group(src._boxShadow)) return true;
      if (typeof src._cssCustom === 'string' && !!src._cssCustom.trim()) return true;
      if (src._height !== undefined || group(src._padding)) spacerOnly = true;
    }
    if (!spacerOnly) return false;
    // Spacer idiom — but only BESIDE real content. A childless padded box
    // that is its parent's only carrier of visible content is a husk whose
    // children were pruned away (C6's hero: section → padded container →
    // empty intro = a blank band), not deliberate breathing room; the
    // contentless-section sweep below then collects the emptied parents.
    // 1.0.19/1.0.17 spacers live in sections with other content — kept.
    // A root-level spacer (parent 0) compares against the other roots
    // (review r1) instead of losing its parent lookup and dying.
    const parentEl = byId.get(typeof el.parent === 'string' ? el.parent : el.parent?.id);
    const sibIds = Array.isArray(parentEl?.children) ? parentEl.children
      : (parsed.content || []).map((c: any) => c?.id);
    const siblings = sibIds.map((c: any) => byId.get(String(c))).filter(Boolean);
    return siblings.some((sib: any) => sib !== el && subtreeHasVisibleContent(sib));
  };

  // c1.5. Label-only placeholder rows (1.0.28, ⑥ live batch 2026-09-05): a
  //      logo/trust strip shipped as 6 childless blocks whose brand names
  //      lived ONLY in their `label` fields — the junk fixpoint kept each
  //      one alive because its worn class carried "visual" styling, but the
  //      styling was RADIUS-ONLY (pill shape): keep-alive paint that renders
  //      nothing, so the strip shipped six blank cells. Signature: a
  //      grid/flex wrapper with ≥3 direct children that are ALL childless,
  //      text-less blocks whose merged settings (own + worn classes) paint
  //      NOTHING VISIBLE — no background, no border WIDTH (radius alone
  //      renders nothing), no shadow, no custom CSS, no media. Real card
  //      rows carry text or children in every cell; painted shells (color
  //      swatches, card backgrounds) render and stay. Drop the row BEFORE
  //      the fixpoint loop so the emptied wrapper is collected by its next
  //      round.
  {
    const cellPaintsNothing = (k: any): boolean => {
      const sources: any[] = [k?.settings || {}];
      for (const id of Array.isArray(k?.settings?._cssGlobalClasses) ? k.settings._cssGlobalClasses : []) {
        if (typeof id !== 'string') continue;
        const cs = classSettingsById.get(id);
        if (cs && typeof cs === 'object') sources.push(cs);
      }
      for (const src of sources) {
        if (groupNonEmpty(src?._background)) return false;
        if (groupNonEmpty(src?._boxShadow)) return false;
        if (typeof src?._cssCustom === 'string' && !!src._cssCustom.trim()) return false;
        const bw = src?._border?.width;
        if (bw && typeof bw === 'object' && !Array.isArray(bw) && Object.keys(bw).length) return false;
        if (typeof src?.image === 'string' ? !!src.image.trim() : !!groupNonEmpty(src?.image)) return false;
        if (typeof src?.video === 'string' && !!src.video.trim()) return false;
        if (src?.icon && typeof src.icon === 'object' && typeof src.icon.icon === 'string') return false;
        if (typeof src?.code === 'string' && !!src.code.trim()) return false;
      }
      return true;
    };
    for (const parent of [...(parsed.content || [])]) {
      if (!parent || typeof parent !== 'object' || !Array.isArray(parent.children)) continue;
      const kids = parent.children
        .map((c: any) => byId.get(typeof c === 'string' ? c : c?.id))
        .filter(Boolean);
      if (kids.length < 3) continue;
      const isBoxLayout = (x: any) => ['block', 'div', 'container'].includes(String(x?.name));
      if (!kids.every(isBoxLayout)) continue;
      const allEmpty = kids.every((k: any) =>
        !(Array.isArray(k.children) && k.children.length)
        && !(typeof k.settings?.text === 'string' && !!k.settings.text.trim())
        && cellPaintsNothing(k));
      if (!allEmpty) continue;
      // Only inside a layout context (grid/flex wrapper or multi-track grid)
      // — a plain container of empties is the junk fixpoint's territory.
      const layout = parent.settings?._display === 'grid' || parent.settings?._display === 'flex'
        || trackCountOf(parent) >= 2;
      if (!layout) continue;
      for (const k of kids) {
        sweepDetach(String(k.id));
        report.droppedPlaceholderRows++;
      }
    }
  }

  for (let round = 0; round < 5; round++) {
    let dropped = false;
    for (const el of [...(parsed.content || [])]) {
      if (!el || typeof el !== 'object') continue;
      const kids = (Array.isArray(el.children) ? el.children : [])
        .map((c: any) => byId.get(typeof c === 'string' ? c : c?.id))
        .filter(Boolean);
      if (el.name === 'heading' || el.name === 'text-basic' || el.name === 'text') {
        const hasClass = Array.isArray(el.settings?._cssGlobalClasses) && el.settings._cssGlobalClasses.length > 0;
        const hasText = typeof el.settings?.text === 'string' && !!el.settings.text.trim();
        if (!hasClass && !hasText && kids.length === 0) {
          sweepDetach(String(el.id));
          report.droppedEmptyTexts++;
          dropped = true;
        }
      } else if (el.name === 'block' || el.name === 'div' || el.name === 'container') {
        if (kids.length === 0 && !mergedKeepsAlive(el)) {
          sweepDetach(String(el.id));
          report.droppedJunkBlocks++;
          dropped = true;
        }
      }
    }
    if (!dropped) break;
  }

  // c2. Contentless sections (1.0.20, C10 live corpus 2026-09-03): once the
  //     junk fixpoint has taken the empty shells, a section whose entire
  //     subtree carries no text/image/video/icon/menu/button renders as a
  //     blank band — C10's "Pro Plan Card" section was an empty grid row in
  //     disguise. Structural elements that render something by nature (form,
  //     logo, nav-menu, search, social-icons, counter) count as content;
  //     image/icon count only with a real source setting (an image element
  //     without a source renders a blank hole — it is NOT content).
  //     1.0.28 (⑥ live 2026-09-05): the section's OWN paint no longer counts
  //     — a dark gradient section whose children were all pruned away is an
  //     empty COLORED BAND, not content (skipOwnPaint).
  for (const el of [...(parsed.content || [])]) {
    if (!el || typeof el !== 'object' || el.name !== 'section') continue;
    if (subtreeHasVisibleContent(el, 0, true)) continue;
    // Never take the LAST section: a page whose every section is contentless
    // is a degenerate payload the batch report already flags — stripping the
    // final root would leave an empty paste with no anchor for diagnostics.
    const sectionsLeft = (parsed.content || []).filter((e: any) => e?.name === 'section').length;
    if (sectionsLeft <= 1) continue;
    sweepDetach(String(el.id));
    report.droppedEmptySections++;
  }

  // d. Button-only wrapper hoist. A wrapper whose ONLY child is a button,
  //    carrying nothing but class refs of its own, sitting INSIDE a
  //    multi-track grid as a sibling of the cards: it renders the CTA as its
  //    own grid cell below the row (the A6 Pro tier). Hoist the button into
  //    the nearest preceding sibling card that has no button of its own, and
  //    drop the wrapper. A wrapper AFTER the grid (a section-wide CTA band)
  //    is not a grid child — untouched. (trackCountOf lives with the sweep
  //    utilities above — c1.5 uses it too.)
  for (const parent of [...(parsed.content || [])]) {
    if (!parent || typeof parent !== 'object' || !Array.isArray(parent.children)) continue;
    if (parent.name === 'section' || trackCountOf(parent) < 2) continue;
    const kids = parent.children.map((c: any) => byId.get(String(c))).filter(Boolean);
    if (kids.length < 2) continue;
    for (let i = 0; i < kids.length; i++) {
      const x = kids[i]!;
      if (!x || !Array.isArray(x.children) || x.children.length !== 1) continue;
      if (x.settings && typeof x.settings.text === 'string' && x.settings.text.trim()) continue;
      if (Object.keys(x.settings || {}).some((k) => k !== '_cssGlobalClasses')) continue; // real own styling — not a bare wrapper
      const only = byId.get(String(x.children[0]));
      if (!only || only.name !== 'button') continue;
      for (let j = i - 1; j >= 0; j--) {
        const card = kids[j]!;
        if (!card || typeof card !== 'object') continue;
        // Only structural wrappers receive the button — a text/heading/icon
        // sibling can't take children in Bricks.
        if (card.name !== 'block' && card.name !== 'div' && card.name !== 'container') continue;
        if (!Array.isArray(card.children) || card.children.length < 1) continue;
        if (subtreeHasButton(card)) continue;
        card.children.push(only.id);
        only.parent = card.id;
        sweepDetach(String(x.id));
        report.hoistedGridButtons++;
        break;
      }
    }
  }

  // d2. Flat-leaf grid scatter (1.0.20, C6/C10 live corpus 2026-09-03): a
  //     multi-track grid whose direct children include ≥2 BARE text leaves
  //     (heading/text-basic with no children of their own) is the model
  //     shortcut that skips the per-item wrapper block — auto-placement then
  //     deals the leaves out across tracks (C6's timeline event: year→r1c1,
  //     title→r1c2, description→r2c1, and the phone template's 48px first
  //     column squeezed the description to one word per line; C10's card
  //     interiors dealt 7 flat children into repeat(3)). Real Bricks output
  //     always wraps each grid item in a block, so the template collapses to
  //     a single minmax(0, 1fr) track at every width that still carries ≥2
  //     tracks — element-level keys override the class channel (C6's events
  //     wore the template on their shared class, not inline).
  {
    const LEAF_TEXT = new Set(['heading', 'text-basic', 'text']);
    const templateOf = (el: any, key: string): string | undefined => {
      const own = el?.settings?.[key];
      if (typeof own === 'string') return own;
      for (const id of Array.isArray(el?.settings?._cssGlobalClasses) ? el.settings._cssGlobalClasses : []) {
        if (typeof id !== 'string') continue;
        const cv = classSettingsById.get(id)?.[key];
        if (typeof cv === 'string') return cv;
      }
      return undefined;
    };
    for (const el of [...(parsed.content || [])]) {
      if (!el || typeof el !== 'object') continue;
      if (el.name !== 'block' && el.name !== 'div' && el.name !== 'container') continue;
      const baseTpl = templateOf(el, '_gridTemplateColumns');
      if (!baseTpl || countTracks(baseTpl) < 2) continue;
      const kids = (Array.isArray(el.children) ? el.children : [])
        .map((c: any) => byId.get(typeof c === 'string' ? c : c?.id))
        .filter(Boolean);
      if (kids.length < 3) continue; // an item-per-track layout is legitimate at ≤2 children... plus scatter needs surplus
      const leaves = kids.filter((k: any) => LEAF_TEXT.has(String(k.name)) && !(Array.isArray(k.children) && k.children.length));
      if (leaves.length < 2) continue; // wrapped card blocks only — a healthy grid
      // Surplus ONLY: N leaves on an N-track template are item-per-track (a
      // stat band of 3 counters on repeat(3), a 2×2 label tile) — legitimate,
      // not scatter. Scatter means more leaves than tracks, so auto-placement
      // deals fragments across rows (review r1: an exact-fit band must keep
      // its desktop columns).
      if (leaves.length <= countTracks(baseTpl)) continue;
      if (!el.settings || typeof el.settings !== 'object') el.settings = {};
      el.settings['_gridTemplateColumns'] = 'minmax(0, 1fr)';
      for (const bp of ['tablet_landscape', 'tablet_portrait', 'mobile_landscape', 'mobile_portrait']) {
        const tpl = templateOf(el, `_gridTemplateColumns:${bp}`) ?? baseTpl;
        if (countTracks(tpl) >= 2) el.settings[`_gridTemplateColumns:${bp}`] = 'minmax(0, 1fr)';
      }
      report.collapsedScatterGrids++;
    }
  }

  // d3. In-flow badge demotion (1.0.28, ⑥ live 2026-09-05): the "Most
  //     Popular" pill shipped absolutely positioned (`_position:"absolute"` +
  //     `_top:"-14"`) in violation of the 1.0.8 law — it escaped the card
  //     and the section-clip fallback then cut it. A SHORT, childless,
  //     no-link text-basic marked absolute is a badge trying to escape flow:
  //     strip the position/offset keys so it sits in flow; its pill styling
  //     (background/radius/padding) still reads as a badge. Position keys on
  //     longer texts, links, or parented elements are deliberate decoration
  //     and stay.
  for (const el of [...(parsed.content || [])]) {
    if (!el || typeof el !== 'object' || el.name !== 'text-basic') continue;
    const s = el.settings;
    if (!s || typeof s !== 'object' || s._position !== 'absolute') continue;
    if (Array.isArray(el.children) && el.children.length) continue;
    if (s.link && typeof s.link === 'object') continue;
    const text = typeof s.text === 'string' ? s.text.trim() : '';
    if (!text || text.length > 24) continue;
    let stripped = false;
    for (const key of Object.keys(s)) {
      if (/^_position(:|$)/.test(key) || /^_(top|right|bottom|left)(:|$)/.test(key)) {
        delete s[key];
        stripped = true;
      }
    }
    if (stripped) report.inlinedBadges++;
  }

  // e. Unreachable mobile nav. Hiding the desktop link cluster below a
  //    breakpoint only works if something can bring it back: a burger
  //    (hidden at base, shown at mobile — the signature the prompt teaches),
  //    a nav-menu WITH content (Bricks' native toggle), or menu-ish naming.
  //    When the section contains none of those, the hide keys strand every
  //    navigation element on phones — delete the element-level mobile-hide
  //    keys and the display--*-none token refs so the cluster stays visible,
  //    stacked (A5's right cluster behind an empty nav-menu).
  const looksLikeBurger = (el: any): boolean => {
    const s = el?.settings || {};
    // Effective display per key, merging the settings of any global class the
    // element wears — a burger toggled purely by class settings (hide at base,
    // flex on mobile) is the same signature and must still exempt the section.
    const eff = (key: string): string => {
      let v = typeof s[key] === 'string' ? s[key] : '';
      for (const ref of Array.isArray(s._cssGlobalClasses) ? s._cssGlobalClasses : []) {
        if (typeof ref !== 'string') continue;
        const cv = classSettingsById.get(ref)?.[key];
        if (typeof cv === 'string' && cv) v = cv;
      }
      return v;
    };
    const baseHidden = eff('_display') === 'none';
    const mobileShown = ['tablet_landscape', 'tablet_portrait', 'mobile_landscape', 'mobile_portrait']
      .some((bp) => ['flex', 'block', 'grid'].includes(eff(`_display:${bp}`)));
    if (baseHidden && mobileShown) return true;
    if (el.name === 'nav-menu') return true;
    return /burger|hamburger|toggle|menu/i.test(`${String(el.label || '')} ${String(el.name || '')}`);
  };
  for (const sec of parsed.content || []) {
    if (!sec || typeof sec !== 'object' || sec.name !== 'section') continue;
    let hasBurger = false;
    walkTree(sec, (el: any) => { if (looksLikeBurger(el)) hasBurger = true; });
    if (hasBurger) continue;
    walkTree(sec, (el: any) => {
      const s = el?.settings;
      if (!s || typeof s !== 'object' || typeof el !== 'object') return;
      if (!Array.isArray(el.children) || el.children.length === 0) return; // only content clusters
      const interactive = subtreeHasInteractive(el);
      // nav clusters, or (1.0.20) text-rich content a phone must not lose —
      // never plain decorations
      if (!interactive && subtreeTextLeaves(el) < 3) return;
      let changed = false;
      for (const key of ['_display:tablet_landscape', '_display:tablet_portrait', '_display:mobile_landscape', '_display:mobile_portrait']) {
        if (s[key] === 'none') {
          delete s[key];
          changed = true;
        }
      }
      if (Array.isArray(s._cssGlobalClasses)) {
        const kept = s._cssGlobalClasses.filter((id: unknown) =>
          typeof id !== 'string' || !/^acss_import_display--(l|m|s)-none$/.test(id));
        if (kept.length !== s._cssGlobalClasses.length) {
          s._cssGlobalClasses = kept;
          changed = true;
        }
      }
      if (changed) {
        if (interactive) report.unhiddenMobileClusters++;
        else report.unhiddenMobileContent++;
      }
    });
    // Leaf-level variant of the same defect (review r1): every text LEAF of
    // the section hidden at a breakpoint with no burger = a text-blank phone
    // page even though no wrapper carries hide keys. Reveal only when NOTHING
    // textual would stay visible at that breakpoint — a deliberate "hide the
    // long paragraph on phones" beside visible copy is a real pattern and
    // stays untouched.
    const effDisp = (x: any, key: string): string => {
      const xs = x?.settings || {};
      let v = typeof xs[key] === 'string' ? xs[key] : '';
      for (const ref of Array.isArray(xs._cssGlobalClasses) ? xs._cssGlobalClasses : []) {
        if (typeof ref !== 'string') continue;
        const cv = classSettingsById.get(ref)?.[key];
        if (typeof cv === 'string' && cv) v = cv;
      }
      return v;
    };
    const textLeaves: any[] = [];
    walkTree(sec, (x: any) => {
      if (['heading', 'text-basic', 'text'].includes(String(x?.name))
        && typeof x.settings?.text === 'string' && !!x.settings.text.trim()
        && !(Array.isArray(x.children) && x.children.length)) textLeaves.push(x);
    });
    if (textLeaves.length > 0) {
      for (const bp of ['tablet_landscape', 'tablet_portrait', 'mobile_landscape', 'mobile_portrait']) {
        if (!textLeaves.every((l: any) => effDisp(l, `_display:${bp}`) === 'none')) continue;
        let revealed = false;
        for (const l of textLeaves) {
          if (l.settings[`_display:${bp}`] === 'none') {
            delete l.settings[`_display:${bp}`];
            revealed = true;
          }
          // Same reveal on the class channel — pass f only takes classes with
          // a BASE hide; a bp-only-hide class worn by content strands the
          // text just the same, and a mixed element/class hide must not leave
          // the report claiming a fix it half-made (review r2)
          for (const ref of Array.isArray(l.settings._cssGlobalClasses) ? l.settings._cssGlobalClasses : []) {
            if (typeof ref !== 'string') continue;
            const cs = classSettingsById.get(ref);
            if (cs && cs[`_display:${bp}`] === 'none') {
              delete cs[`_display:${bp}`];
              revealed = true;
            }
          }
        }
        if (revealed) report.unhiddenMobileContent++;
      }
    }
  }

  // f. Class-channel permanent hide. A globalClass with BASE `_display:none`
  //    and no show key at any breakpoint, worn by content elements: the
  //    1.0.16/1.0.17 dead-interaction stripper covers _cssCustom strings, but
  //    the real settings key channel sailed through (A1's answer class). A
  //    class that also SHOWS at a breakpoint is the legit mobile-only
  //    pattern — kept.
  const contentWearers = new Set<string>();
  for (const el of parsed.content || []) {
    if (!el || typeof el !== 'object' || !hasContent(el)) continue;
    for (const id of Array.isArray(el.settings?._cssGlobalClasses) ? el.settings._cssGlobalClasses : []) {
      if (typeof id === 'string') contentWearers.add(id);
    }
  }
  for (const gc of parsed.globalClasses || []) {
    if (!gc || typeof gc !== 'object') continue;
    const s = gc.settings;
    if (!s || typeof s !== 'object' || s._display !== 'none') continue;
    const showsSomewhere = ['tablet_landscape', 'tablet_portrait', 'mobile_landscape', 'mobile_portrait']
      .some((bp) => s[`_display:${bp}`] === 'flex' || s[`_display:${bp}`] === 'block' || s[`_display:${bp}`] === 'grid');
    if (showsSomewhere) continue;
    // Wearers may reference the class by id OR by name (both are supported
    // drift shapes in this pipeline) — check both before revealing.
    const wornByContent = contentWearers.has(String(gc.id))
      || (typeof gc.name === 'string' && contentWearers.has(gc.name));
    if (!wornByContent) continue;
    // showsSomewhere is false, so every breakpoint display key present here
    // restates the hide ('none') or is a non-hiding oddball — deleting only
    // the 'none' ones leaves no half-revealed class (visible on desktop,
    // still gone on phones).
    delete s._display;
    for (const bp of ['tablet_landscape', 'tablet_portrait', 'mobile_landscape', 'mobile_portrait']) {
      if (s[`_display:${bp}`] === 'none') delete s[`_display:${bp}`];
    }
    report.unhidClassContent++;
  }

  // g. Dangling class refs. A `_cssGlobalClasses` id the payload itself never
  //    defines (and that isn't an acss_import_* site-binding token) renders
  //    unstyled live and flags `_exists:false` in the class manager — the
  //    A7 copyright bar's whole cbr* set. Each generation is self-contained
  //    (rewriteSectionIds namespaces class ids per section, so a cross-section
  //    ID ref can never resolve), and refs that spell a DEFINED CLASS'S NAME
  //    survive: the id rewriters remap those to real ids (the "hero" drift
  //    shape, 2026-08-30) after this pass. Accepted narrowing: in batch mode
  //    a NAME ref whose class is defined only in ANOTHER section (not this
  //    one) also gets stripped here, though the post-merge normalizeIds could
  //    have resolved it — the shape requires the model to emit an undefined
  //    name ref that coincidentally matches another section's class name, and
  //    the failure mode is a visible-but-unstyled element, which is no worse
  //    than the dangling ref it replaces.
  const definedClassIds = new Set<string>();
  const definedClassNames = new Set<string>();
  for (const gc of parsed.globalClasses || []) {
    if (!gc || typeof gc !== 'object') continue;
    if (typeof gc.id === 'string') definedClassIds.add(gc.id);
    if (typeof gc.name === 'string' && gc.name) definedClassNames.add(gc.name);
  }
  for (const el of parsed.content || []) {
    if (!el || typeof el !== 'object' || !el.settings || !Array.isArray(el.settings._cssGlobalClasses)) continue;
    const refs = el.settings._cssGlobalClasses;
    const kept = refs.filter((id: unknown) => {
      if (typeof id !== 'string') return true;
      if (id.startsWith('acss_import_')) return true; // binds the site's real class by name
      return definedClassIds.has(id) || definedClassNames.has(id);
    });
    if (kept.length !== refs.length) {
      report.strippedDanglingRefs += refs.length - kept.length;
      if (kept.length) el.settings._cssGlobalClasses = kept;
      else delete el.settings._cssGlobalClasses;
    }
  }

  // h. RTL + full-rule _cssCustom transcription (1.0.23, C5 live corpus
  //    2026-09-03). Bricks emits every `_cssCustom` string into the page
  //    stylesheet VERBATIM — assets.php `generate_inline_css_from_element`
  //    runs it through parse_css with NO selector wrapping (verified against
  //    the Bricks plugin source on disk; all 86 `_cssCustom` uses across the
  //    352-template real-Bricks corpus are complete rules, never bare text).
  //    A BARE declaration ("direction: rtl;") is invalid CSS at the top
  //    level and the browser silently drops it — that is the C5 defect: the
  //    Arabic page's direction, AND the dark gradient sitting in the same
  //    bare class string, never reached the live phone render (LTR reading
  //    order on a light background, pixel-verified). Page-level pass, after
  //    every structural decision above so mints happen only on survivors:
  //      1. dead direction keys (plain `direction`, or `_direction` holding
  //         rtl|ltr — the flex-axis control) transcribe into a COMPLETE rule:
  //         directly on the owning class (`.name { direction: rtl; }`), or,
  //         for an element, onto a MINTED dedicated class it wears — never
  //         onto a shared worn class, which would flip its other wearers;
  //      2. any remaining BARE _cssCustom body — model-written gradients,
  //         hover effects and direction taught bare before 1.0.23, plus the
  //         1.0.14 gradient lift's bare transport form — gets wrapped into a
  //         complete rule (classes use their own name; elements move the body
  //         onto a minted class, content-hashed so batch-section merges under
  //         one name are always identical rules).
  //    Runs AFTER the dangling-ref strip (g): mint-and-wear is atomic here.
  {
    const VALID_BP = new Set(['tablet_landscape', 'tablet_portrait', 'mobile_landscape', 'mobile_portrait']);
    const DIR_KEY = /^(?:_)?direction(?::([A-Za-z0-9_]+))?$/;
    const classes = Array.isArray(parsed.globalClasses) ? parsed.globalClasses : (parsed.globalClasses = []);
    const classIds = new Set<string>();
    const classNames = new Set<string>();
    for (const gc of classes) {
      if (gc && typeof gc === 'object') {
        if (typeof gc.id === 'string') classIds.add(gc.id);
        if (typeof gc.name === 'string' && gc.name) classNames.add(gc.name);
      }
    }
    const mintClass = (name: string, buildRule: (selectorBase: string) => string): string => {
      let n = 0;
      let id = 'blmc0';
      while (classIds.has(id)) id = 'blmc' + ++n;
      let finalName = name;
      let k = 1;
      while (classNames.has(finalName)) finalName = `${name}-${k++}`;
      classIds.add(id);
      classNames.add(finalName);
      // The rule is built from the FINAL name so its selector always
      // matches the class Bricks emits (a collision-suffixed name with the
      // original selector would silently target nothing).
      classes.push({ id, name: finalName, settings: { _cssCustom: buildRule(`.${finalName}`) } });
      return id;
    };
    // 1. RTL transcription. `direction` INHERITS down the DOM, so one rule
    //    on the subtree root carries the whole Arabic section.
    const extractDirection = (settings: Record<string, any>): string | null => {
      let found: string | null = null;
      for (const key of Object.keys(settings)) {
        const m = DIR_KEY.exec(key);
        if (!m) continue;
        const v = settings[key];
        if (typeof v !== 'string') continue;
        const t = v.trim().toLowerCase();
        if (t !== 'rtl' && t !== 'ltr') continue; // row/column & friends are real flex values
        if (m[1] !== undefined) {
          // Breakpoint-suffixed rtl/ltr keys are dead in both channels
          // (there is no _cssCustom:<bp>); :hover-style suffixes aren't ours.
          if (VALID_BP.has(m[1]!)) delete settings[key];
          continue;
        }
        if (!found) found = t;
        delete settings[key];
      }
      return found;
    };
    for (const gc of classes) {
      if (!(gc && typeof gc === 'object' && gc.settings && typeof gc.settings === 'object')) continue;
      if (typeof gc.name !== 'string' || !gc.name) continue;
      const dir = extractDirection(gc.settings);
      if (!dir) continue;
      gc.settings._cssCustom = declareInRule(
        typeof gc.settings._cssCustom === 'string' ? gc.settings._cssCustom : '',
        `.${gc.name}`,
        `direction: ${dir};`,
      );
      report.rtlTranscribed++;
    }
    for (const el of parsed.content || []) {
      if (!(el && typeof el === 'object' && el.settings && typeof el.settings === 'object')) continue;
      const dir = extractDirection(el.settings);
      if (!dir) continue;
      const name = `${(typeof el.name === 'string' && el.name) || 'blm'}--rtl`;
      const id = mintClass(name, (sel) => declareInRule('', sel, `direction: ${dir};`));
      if (Array.isArray(el.settings._cssGlobalClasses)) el.settings._cssGlobalClasses.push(id);
      else el.settings._cssGlobalClasses = [id];
      report.rtlTranscribed++;
    }
    // 2. Wrap remaining bare bodies. A body that still has no "{" is bare by
    //    definition; mixed bodies (declarations AND rules) don't occur in the
    //    corpus — the prompt taught one shape at a time.
    for (const gc of classes) {
      if (!(gc && typeof gc === 'object' && gc.settings && typeof gc.settings === 'object')) continue;
      const css = gc.settings._cssCustom;
      if (typeof css !== 'string' || !css.trim() || css.includes('{')) continue;
      gc.settings._cssCustom = `.${gc.name} {\n  ${terminateDecls(css.trim())}\n}`;
      report.cssRulesWrapped++;
    }
    for (const el of parsed.content || []) {
      if (!(el && typeof el === 'object' && el.settings && typeof el.settings === 'object')) continue;
      const css = el.settings._cssCustom;
      if (typeof css !== 'string' || !css.trim() || css.includes('{')) continue;
      const base = (typeof el.name === 'string' && el.name) || 'blm';
      const name = `${base}--css${cssNameHash(css)}`;
      const id = mintClass(name, (sel) => `${sel} {\n  ${terminateDecls(css.trim())}\n}`);
      if (Array.isArray(el.settings._cssGlobalClasses)) el.settings._cssGlobalClasses.push(id);
      else el.settings._cssGlobalClasses = [id];
      delete el.settings._cssCustom;
      report.cssRulesWrapped++;
    }
  }

  // h2. Safe root-section horizontal clip & vertical rhythm backstop:
  //     `overflow-x: clip` prevents decorative pseudo-elements, transforms, or
  //     stray negative margins from creating a page-wide horizontal scrollbar
  //     WITHOUT breaking `position: sticky` (unlike `overflow: hidden`), and
  //     `margin-block: 0` stops root sections from inheriting stray vertical
  //     margins from site themes. Runs AFTER pass (h) so any bare `_cssCustom`
  //     body on the section has already been wrapped into its own rule.
  //     Complete `%root%` rule — Bricks expands `%root%` to `#brxe-{id}`
  //     verbatim so it survives id rewrites (Pitfall 127).
  for (const el of parsed.content || []) {
    if (!el || typeof el !== 'object' || el.name !== 'section') continue;
    const isRoot = el.parent === 0 || el.parent === '0' || el.parent === undefined || el.parent === null;
    if (!isRoot) continue;
    if (!el.settings || typeof el.settings !== 'object') el.settings = {};
    const ov = typeof el.settings._overflow === 'string' ? el.settings._overflow.trim().toLowerCase() : '';
    if (ov === 'hidden' || ov === 'clip') continue;
    const existingCss = typeof el.settings._cssCustom === 'string' ? el.settings._cssCustom : '';
    if (/(?:^|[;{\s])overflow(?:-x)?\s*:/i.test(existingCss)) continue;
    const clipRule = '%root% {\n  overflow-x: clip;\n  margin-block: 0;\n}';
    el.settings._cssCustom = existingCss.trim() ? `${existingCss.trim()}\n${clipRule}` : clipRule;
  }

  // i. Dark-section text color insurance (1.0.26, live defect 2026-09-04
  //    path-pack.com). The taught hero pattern puts the section's text color
  //    on the intro BLOCK and lets the heading inherit; when the model drops
  //    that source the heading ships naked — the builder canvas still renders
  //    it light (it styles the in-memory tree), but the live page emits no
  //    color rule for it at all and the text falls back to the theme's dark
  //    body color: black on navy, unreadable (the hero H1 and the footer
  //    shipped this way; curl on the defect page confirmed every sibling
  //    carrying its own raw color survives, and element-level
  //    `_typography.color` verifiably reaches the live stylesheet). Insurance
  //    runs after every structural pass, on survivors only: a heading or
  //    text-basic whose chain (itself, worn payload classes, then every
  //    ancestor up to the root — CSS color inherits down the DOM, so a
  //    colored ancestor makes the chain safe) provides NO color, inside a
  //    subtree whose background is VERIFIABLY dark (hex luminance, or a
  //    dark-named var like var(--neutral-ultra-dark)) — gets
  //    var(--white, #ffffff) directly on the element: the literal fallback
  //    keeps non-ACSS sites (no --white defined) readable too. Light
  //    sections never fire — a naked heading there inherits the body color
  //    BY DESIGN — and an existing color anywhere in the chain is never
  //    overwritten.
  {
    const classesById = new Map<string, any>();
    const classesByName = new Map<string, any>();
    for (const gc of parsed.globalClasses || []) {
      if (!gc || typeof gc !== 'object') continue;
      if (typeof gc.id === 'string') classesById.set(gc.id, gc);
      if (typeof gc.name === 'string' && gc.name) classesByName.set(gc.name, gc);
    }
    const resolveClass = (ref: unknown) =>
      typeof ref === 'string' ? (classesById.get(ref) ?? classesByName.get(ref)) : undefined;
    // Relative luminance of a #rgb/#rrggbb(#aa) hex, 0..1 (WCAG formula).
    const luminance = (hex: string): number => {
      let h = hex.replace('#', '');
      if (h.length === 3 || h.length === 4) h = [...h].map((ch) => ch + ch).join('').slice(0, 6);
      const r = parseInt(h.slice(0, 2), 16) / 255;
      const g = parseInt(h.slice(2, 4), 16) / 255;
      const b = parseInt(h.slice(4, 6), 16) / 255;
      const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    const extractLiteralHex = (s: string): string | null => {
      const t = s.trim();
      if (/^#[0-9a-fA-F]{3,8}$/.test(t)) return t;
      const vm = /^var\(\s*--[\w-]+\s*,\s*(#[0-9a-fA-F]{3,8})\s*\)$/.exec(t);
      return vm ? vm[1]! : null;
    };
    // "Verifiably dark": a hex we can luminance-check (< 0.25 — covers dark
    // sections AND dark card `block` containers such as #0f172a / #1e293b /
    // #2563eb / #3b82f6), or a dark-named CSS variable (--neutral-ultra-dark,
    // --shade-dark, --black). Anything else (light hexes, unknown vars,
    // gradients) is UNKNOWN, never dark.
    const colorIsDark = (c: unknown): boolean => {
      if (typeof c === 'string') {
        const hex = extractLiteralHex(c);
        if (hex) return luminance(hex) < 0.25;
        return /(dark|night|black)/i.test(c.trim());
      }
      if (!c || typeof c !== 'object') return false;
      if (typeof (c as any).hex === 'string') {
        const t = (c as any).hex.trim();
        if (/^#[0-9a-fA-F]{3,8}$/.test(t)) return luminance(t) < 0.25;
      }
      if (typeof (c as any).raw === 'string') {
        const raw = (c as any).raw;
        const hex = extractLiteralHex(raw);
        if (hex) return luminance(hex) < 0.25;
        return /(dark|night|black)/i.test(raw);
      }
      return false;
    };
    const colorIsLight = (c: unknown): boolean => {
      if (typeof c === 'string') {
        const hex = extractLiteralHex(c);
        return hex ? luminance(hex) >= 0.5 : false;
      }
      if (!c || typeof c !== 'object') return false;
      if (typeof (c as any).hex === 'string') {
        const t = (c as any).hex.trim();
        if (/^#[0-9a-fA-F]{3,8}$/.test(t)) return luminance(t) >= 0.5;
      }
      if (typeof (c as any).raw === 'string') {
        const hex = extractLiteralHex((c as any).raw);
        if (hex) return luminance(hex) >= 0.5;
      }
      return false;
    };
    const elHasBgMatching = (el: any, pred: (c: unknown) => boolean): boolean => {
      const s = el && el.settings;
      if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
      const bg = s['_background'];
      if (bg && typeof bg === 'object' && pred((bg as any).color)) return true;
      const refs = s['_cssGlobalClasses'];
      if (!Array.isArray(refs)) return false;
      for (const id of refs) {
        const gc = resolveClass(id);
        const gbg = gc && gc.settings && gc.settings['_background'];
        if (gbg && typeof gbg === 'object' && pred((gbg as any).color)) return true;
      }
      return false;
    };
    const elIsDarkBg = (el: any): boolean => elHasBgMatching(el, colorIsDark);
    const elIsLightBg = (el: any): boolean => elHasBgMatching(el, colorIsLight);
    // A color under _typography or any of its breakpoint variants — on the
    // ELEMENT channel only (1.0.28 split: the class channel is a separate
    // question, see wornClassTextColor below).
    const elementOwnTextColor = (el: any): boolean => {
      const s = el && el.settings;
      if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
      const typoKeys = Object.keys(s).filter((k) => k === '_typography' || k.startsWith('_typography:'));
      for (const k of typoKeys) {
        const t = s[k];
        if (t && typeof t === 'object' && !Array.isArray(t) && 'color' in (t as any)) return true;
      }
      // A complete color rule written straight on the element (valid _cssCustom
      // survives pass h untouched) is as good as a setting.
      return typeof s['_cssCustom'] === 'string' && /(^|[^-a-zA-Z])color\s*:/.test(s['_cssCustom']);
    };
    // Class-channel color state of a leaf: `base` = a color object on a worn
    // class's BASE _typography (safe to double verbatim — applies at every
    // width, so an element-level copy changes nothing while the class binds);
    // `any` = a color in ANY class channel (breakpoint variant, or a color
    // declaration inside a worn class's _cssCustom rule). Breakpoint-only
    // colors prove colored intent but doubling them onto the element BASE
    // would change desktop rendering — counted as color (leaf is not naked),
    // never stamped.
    const wornClassTextColors = (el: any): { base: any; any: boolean } => {
      const refs = el?.settings?.['_cssGlobalClasses'];
      if (!Array.isArray(refs)) return { base: null, any: false };
      for (const id of refs) {
        const gs = resolveClass(id)?.settings;
        if (!gs || typeof gs !== 'object' || Array.isArray(gs)) continue;
        for (const k of Object.keys(gs).filter((key) => key === '_typography' || key.startsWith('_typography:'))) {
          const t = gs[k];
          if (!(t && typeof t === 'object' && !Array.isArray(t) && 'color' in (t as any))) continue;
          const c = (t as any).color;
          if (k === '_typography' && c && typeof c === 'object' && !Array.isArray(c)) {
            return { base: JSON.parse(JSON.stringify(c)), any: true };
          }
          return { base: null, any: true };
        }
        const css = gs['_cssCustom'];
        if (typeof css === 'string' && /(^|[^-a-zA-Z])color\s*:/.test(css)) return { base: null, any: true };
      }
      return { base: null, any: false };
    };
    // Any color source in the element's own settings OR the classes it wears.
    const hasOwnTextColor = (el: any): boolean => {
      if (elementOwnTextColor(el)) return true;
      const refs = el?.settings?.['_cssGlobalClasses'];
      if (!Array.isArray(refs)) return false;
      for (const id of refs) {
        const gc = resolveClass(id);
        const gs = gc && gc.settings;
        if (!gs || typeof gs !== 'object' || Array.isArray(gs)) continue;
        for (const k of Object.keys(gs).filter((key) => key === '_typography' || key.startsWith('_typography:'))) {
          const t = gs[k];
          if (t && typeof t === 'object' && !Array.isArray(t) && 'color' in (t as any)) return true;
        }
        // Minted class rules (pass h) may carry their own color declarations.
        const css = gs['_cssCustom'];
        if (typeof css === 'string' && /(^|[^-a-zA-Z])color\s*:/.test(css)) return true;
      }
      return false;
    };
    for (const el of parsed.content || []) {
      if (!el || typeof el !== 'object') continue;
      if (el.name !== 'heading' && el.name !== 'text-basic' && el.name !== 'text') continue;
      if (!el.settings || typeof el.settings !== 'object' || Array.isArray(el.settings)) el.settings = {};
      if (elementOwnTextColor(el)) continue;
      let chainSafe = false;
      let darkFound = false;
      let node = byId.get(String(el.parent));
      let guard = 0;
      while (node && guard++ < 200) {
        if (hasOwnTextColor(node)) { chainSafe = true; break; }
        // Nearest painted surface wins: stop at a dark card/block/section so a
        // light outer section's dark text color does not mask a dark card, and
        // stop at a light card inside a dark section so it stays readable.
        if (elIsDarkBg(node)) { darkFound = true; break; }
        if (elIsLightBg(node)) break;
        const p: unknown = node.parent;
        if (p === 0 || p === '0' || p === undefined || p === null) break;
        node = byId.get(String(p));
      }
      // 1.0.28 widening (live ③ 2026-09-05): the leaf's ONLY color source is
      // a worn class — when that class fails to register/bind on the site
      // (pitfall 131 family), the leaf ships with no color at all and falls
      // to the theme's dark body color on a dark background. Double-write
      // the class's own BASE color at element level: same value, so nothing
      // changes while the class lives; element-level insurance when it
      // doesn't. Breakpoint-only class colors mark the leaf colored but are
      // never stamped (a base copy would repaint desktop). Light sections
      // never fire (darkFound gate).
      const clsColors = wornClassTextColors(el);
      if (clsColors.any) {
        if (clsColors.base && darkFound && !chainSafe) {
          const typo = el.settings['_typography'];
          if (typo && typeof typo === 'object' && !Array.isArray(typo)) {
            (typo as any).color = clsColors.base;
          } else {
            (el.settings as any)['_typography'] = { color: clsColors.base };
          }
          report.doubledClassColors++;
        }
        continue;
      }
      if (chainSafe || !darkFound) continue;
      const typo = el.settings['_typography'];
      if (typo && typeof typo === 'object' && !Array.isArray(typo)) {
        (typo as any).color = { raw: 'var(--white, #ffffff)' };
      } else {
        (el.settings as any)['_typography'] = { color: { raw: 'var(--white, #ffffff)' } };
      }
      report.insuredDarkTexts++;
    }
  }

  // j. Heading text-wrap balance (1.0.28, live ② 2026-09-05: a fluid-scaled
  //    hero H1 wrapped its last word alone onto a third line — "…today" got
  //    a line of its own). ACSS ships `text-wrap: balance` on headings; a
  //    pasted section doesn't inherit that, and Bricks has no _typography
  //    channel for it — the only reliable vehicle is a complete _cssCustom
  //    rule (1.0.23 law). One shared minted class, worn by every text-bearing
  //    heading; the class-name salt pass renames it per run with its selector
  //    following, so it can never collide with anything site-side.
  {
    const candidates: any[] = [];
    for (const el of parsed.content || []) {
      if (!el || typeof el !== 'object' || el.name !== 'heading') continue;
      if (!(typeof el.settings?.text === 'string' && !!el.settings.text.trim())) continue;
      candidates.push(el);
    }
    if (candidates.length) {
      const classes = Array.isArray(parsed.globalClasses) ? parsed.globalClasses : (parsed.globalClasses = []);
      // R4 idempotence: a second repair run (retry, paste-back re-import)
      // must reuse the FIRST run's mint instead of stacking another class.
      // The nonce pass renames 'heading-balance' per run, so the reuse key
      // is the rule BODY — 'text-wrap: balance' survives the selector
      // rewrite. Skip candidates already wearing the resolved id.
      const existing = classes.find((g: any) =>
        g && typeof g === 'object' && typeof g.id === 'string'
        && typeof g.settings?._cssCustom === 'string'
        && g.settings._cssCustom.includes('text-wrap: balance'));
      let id: string;
      if (existing) {
        id = existing.id;
      } else {
        const taken = new Set(classes.map((g: any) => (g && typeof g === 'object' && typeof g.id === 'string' ? g.id : '')).filter(Boolean));
        id = 'blmtwb';
        let n = 0;
        while (taken.has(id)) id = 'blmtwb' + ++n;
        classes.push({ id, name: 'heading-balance', settings: { _cssCustom: '.heading-balance {\n  text-wrap: balance;\n}' } });
      }
      let newlyWorn = 0;
      for (const el of candidates) {
        if (Array.isArray(el.settings._cssGlobalClasses)) {
          if (!el.settings._cssGlobalClasses.includes(id)) {
            el.settings._cssGlobalClasses.push(id);
            newlyWorn++;
          }
        } else {
          el.settings._cssGlobalClasses = [id];
          newlyWorn++;
        }
      }
      if (newlyWorn) report.balancedHeadings = newlyWorn;
    }
  }

  // k. 1.0.39 live CNC JSON hardening:
  //    (k1) Broken inline SVG data-URI repair (`bmn02o`: `%3C/svg%3E` written
  //         instead of `%3C/defs%3E` mid-SVG → browser XML error / broken icon).
  //    (k2) Non-absolute `image` elements (and image-only classes) carrying BOTH
  //         `_aspectRatio` AND `_height: "100%"` (`bmn00c`): strip `_height: "100%"`
  //         so the figure does not stretch vertically past its grid row.
  //    (k3) Root `<section>` vertical margin strip (and section-only classes):
  //         strip `_margin.top` / `_margin.bottom` so adjacent sections never
  //         show white gaps (keeping horizontal `auto` if any).
  //    (k4) Hero (first root `<section>`) H1 breathing room: bump tight
  //         `line-height < 1.15` (`bmn005`: `1.05`) to `'1.15'`, and ensure
  //         `_margin.bottom: '12'` when its parent intro block has `_rowGap < 20`
  //         (or unset) and the H1 has no bottom margin.
  {
    const finalClassById = new Map<string, any>();
    const finalClassByName = new Map<string, any>();
    const wearersByClass = new Map<any, any[]>();
    for (const gc of parsed.globalClasses || []) {
      if (!gc || typeof gc !== 'object') continue;
      if (typeof gc.id === 'string') finalClassById.set(gc.id, gc);
      if (typeof gc.name === 'string' && gc.name) finalClassByName.set(gc.name, gc);
      wearersByClass.set(gc, []);
    }
    const wornOf = (el: any): any[] => {
      const refs = el?.settings?._cssGlobalClasses;
      if (!Array.isArray(refs)) return [];
      const out: any[] = [];
      for (const r of refs) {
        if (typeof r !== 'string') continue;
        const gc = finalClassById.get(r) ?? finalClassByName.get(r);
        if (gc) out.push(gc);
      }
      return out;
    };
    for (const el of parsed.content || []) {
      if (!el || typeof el !== 'object') continue;
      for (const gc of wornOf(el)) wearersByClass.get(gc)?.push(el);
    }

    // (k1) Broken SVG data-URL auto-repair
    for (const el of parsed.content || []) {
      const img = el?.settings?.image;
      if (typeof img === 'string' && isBrokenSvgDataUrl(img)) {
        el.settings.image = PLACEHOLDER_SVG_URL;
      } else if (img && typeof img === 'object' && typeof img.url === 'string' && isBrokenSvgDataUrl(img.url)) {
        img.url = PLACEHOLDER_SVG_URL;
      }
    }

    // (k2) Non-absolute image `_aspectRatio` + `_height: "100%"` conflict
    const isAbsoluteOrFixed = (el: any): boolean => {
      const posVals = [el?.settings?._position, ...wornOf(el).map((g) => g.settings?._position)];
      return posVals.some((p) => p === 'absolute' || p === 'fixed');
    };
    for (const el of parsed.content || []) {
      if (!el || typeof el !== 'object' || el.name !== 'image') continue;
      if (isAbsoluteOrFixed(el)) continue;
      const worn = wornOf(el);
      const hasAspect = (typeof el.settings?._aspectRatio === 'string' && !!el.settings._aspectRatio.trim())
        || worn.some((g) => typeof g.settings?._aspectRatio === 'string' && !!g.settings._aspectRatio.trim());
      if (!hasAspect) continue;
      const isFullHeight = (v: unknown) => typeof v === 'string' && v.trim() === '100%';
      if (isFullHeight(el.settings?._height)) {
        delete el.settings._height;
      }
      for (const gc of worn) {
        if (!isFullHeight(gc.settings?._height)) continue;
        const wearers = wearersByClass.get(gc) ?? [];
        const exclusiveNonAbsImages = wearers.length > 0 && wearers.every((w) => w.name === 'image' && !isAbsoluteOrFixed(w));
        if (exclusiveNonAbsImages) {
          delete gc.settings._height;
        } else {
          if (!el.settings || typeof el.settings !== 'object') el.settings = {};
          if (el.settings._height === undefined) el.settings._height = 'auto';
        }
      }
    }

    // (k3) Root `<section>` vertical margin strip (prevents white gaps between sections)
    const isRootSection = (el: any): boolean =>
      !!el && typeof el === 'object' && el.name === 'section'
      && (el.parent === 0 || el.parent === '0' || el.parent === undefined || el.parent === null);
    const stripVerticalMargins = (s: Record<string, any> | undefined): void => {
      if (!s || typeof s !== 'object') return;
      for (const key of Object.keys(s)) {
        if (key !== '_margin' && !key.startsWith('_margin:')) continue;
        const m = s[key];
        if (!m || typeof m !== 'object' || Array.isArray(m)) continue;
        delete m.top;
        delete m.bottom;
        if (Object.keys(m).length === 0) delete s[key];
      }
    };
    for (const el of parsed.content || []) {
      if (!isRootSection(el)) continue;
      stripVerticalMargins(el.settings);
      for (const gc of wornOf(el)) {
        const wearers = wearersByClass.get(gc) ?? [];
        if (wearers.length > 0 && wearers.every(isRootSection)) {
          stripVerticalMargins(gc.settings);
        }
      }
    }

    // (k4) Hero (first root `<section>`) H1 breathing room
    const heroSec = (parsed.content || []).find(isRootSection);
    if (heroSec) {
      const heroDescendants: any[] = [];
      walkTree(heroSec, (n: any) => heroDescendants.push(n));
      const parseNumPx = (v: unknown): number | null => {
        if (typeof v === 'number' && Number.isFinite(v)) return v;
        if (typeof v !== 'string') return null;
        const m = /^(\d+(?:\.\d+)?)(?:px)?$/i.exec(v.trim());
        return m ? parseFloat(m[1]!) : null;
      };
      for (const h1 of heroDescendants) {
        if (!h1 || h1.name !== 'heading') continue;
        if (String(h1.settings?.tag ?? '').toLowerCase() !== 'h1') continue;
        if (!h1.settings || typeof h1.settings !== 'object') h1.settings = {};
        const worn = wornOf(h1);
        // Tight line-height (< 1.15) → bump to 1.15
        const ownLh = h1.settings._typography?.['line-height'];
        if (ownLh !== undefined) {
          const n = parseFloat(String(ownLh));
          if (Number.isFinite(n) && n > 0 && n < 1.15 && !/[a-z%]/i.test(String(ownLh).trim())) {
            h1.settings._typography['line-height'] = '1.15';
          }
        } else {
          for (const gc of worn) {
            const clh = gc.settings?._typography?.['line-height'];
            if (clh === undefined) continue;
            const n = parseFloat(String(clh));
            if (Number.isFinite(n) && n > 0 && n < 1.15 && !/[a-z%]/i.test(String(clh).trim())) {
              const wearers = wearersByClass.get(gc) ?? [];
              if (wearers.length === 1 && wearers[0] === h1) {
                gc.settings._typography['line-height'] = '1.15';
              } else {
                const typo = h1.settings._typography && typeof h1.settings._typography === 'object'
                  ? h1.settings._typography
                  : (h1.settings._typography = {});
                typo['line-height'] = '1.15';
              }
            }
          }
        }
        // Bottom margin breathing room when parent gap < 20 (or unset) and H1 has no bottom margin
        const parentEl = byId.get(String(h1.parent));
        const parentSiblings = Array.isArray(parentEl?.children) ? parentEl.children.length : 0;
        if (parentEl && parentSiblings > 1) {
          const parentSources = [parentEl.settings, ...wornOf(parentEl).map((g) => g.settings)];
          let parentGap: number | null = null;
          for (const ps of parentSources) {
            if (!ps || typeof ps !== 'object') continue;
            const g = parseNumPx(ps._rowGap) ?? parseNumPx(ps._gridGap);
            if (g !== null) parentGap = Math.max(parentGap ?? 0, g);
          }
          const h1Sources = [h1.settings, ...worn.map((g) => g.settings)];
          const hasBottomMargin = h1Sources.some((hs) => {
            const mb = hs?._margin?.bottom;
            return mb !== undefined && mb !== null && String(mb).trim() !== '' && !/^0(?:px|rem|em)?$/i.test(String(mb).trim());
          });
          if ((parentGap === null || parentGap < 20) && !hasBottomMargin) {
            const margin = h1.settings._margin && typeof h1.settings._margin === 'object' && !Array.isArray(h1.settings._margin)
              ? h1.settings._margin
              : (h1.settings._margin = {});
            margin.bottom = '12';
          }
        }
      }
    }
  }

  // l. 1.0.40 ACSS layout/spacing/grid/radius/typography CSS variable fallback
  //    insurance (`ltcpack.de` live DeepSeek `feature-17` test): inject ACSS
  //    default fallbacks for naked `var(--space-*)`, `var(--grid-*)`,
  //    `var(--radius-*)`, `var(--text-*)`, `var(--h1..h6)`, etc. across both
  //    `content` elements and `globalClasses` (including nested style groups
  //    and `_cssCustom`), never touching `var(--x, existingFallback)`.
  for (const el of parsed.content || []) {
    if (el && typeof el === 'object' && el.settings && typeof el.settings === 'object') {
      fallbackNakedAcssVars(el.settings);
    }
  }
  for (const gc of parsed.globalClasses || []) {
    if (gc && typeof gc === 'object' && gc.settings && typeof gc.settings === 'object') {
      fallbackNakedAcssVars(gc.settings);
    }
  }

  return report;
}

/** Human one-liner for the batch report/warnings. Empty string = untouched. */
export function responsiveRepairNote(name: string, report: ResponsiveRepairReport): string {
  const parts: string[] = [];
  if (report.materializedGrids) parts.push(`materialized ${report.materializedGrids} ACSS grid class(es) into desktop columns`);
  if (report.materializedUtilities) parts.push(`materialized ${report.materializedUtilities} ACSS utility token(s) into responsive settings`);
  if (report.dietStrips) parts.push(`removed ${report.dietStrips} hand-written style key(s) owned by ACSS tokens (one mechanism per property)`);
  if (report.mergedDesktop) parts.push(`merged ${report.mergedDesktop} ":desktop" override(s) into base`);
  if (report.droppedSuffixes) parts.push(`dropped ${report.droppedSuffixes} invalid responsive suffix(es) (Bricks ignores them)`);
  if (report.injectedFallbacks) parts.push(`injected ${report.injectedFallbacks} missing tablet/mobile fallback(s)`);
  if (report.straightenedFlows) parts.push(`straightened ${report.straightenedFlows} column-flow multi-column grid(s) back to row`);
  if (report.hardenedTracks) parts.push(`hardened ${report.hardenedTracks} bare 1fr grid track(s) to minmax(0, 1fr)`);
  if (report.equalizedGutters) parts.push(`equalized ${report.equalizedGutters} one-sided mobile gutter(s)`);
  if (report.cascadedSizes) parts.push(`filled ${report.cascadedSizes} missing narrower-breakpoint size override(s)`);
  if (report.centeredIntros) parts.push(`centered ${report.centeredIntros} intro/heading block(s) on mobile`);
  if (report.clippedSections) parts.push(`clipped ${report.clippedSections} section(s) with absolutely-positioned decorations`);
  if (report.completedPhonePortrait) parts.push(`filled ${report.completedPhonePortrait} missing phone-portrait override(s) (Bricks falls back to the desktop base)`);
  if (report.sliderHeights) parts.push(`restored fixed height on ${report.sliderHeights} slider breakpoint(s) (auto collapses the slide track)`);
  if (report.hardenedSliders) parts.push(`hardened ${report.hardenedSliders} slider(s) (JS height channel / isset booleans / effect→type)`);
  if (report.droppedEmptySlides) parts.push(`dropped ${report.droppedEmptySlides} blank slider slide(s)`);
  if (report.insuredSlides) parts.push(`insured ${report.insuredSlides} slide setting(s) (relative + overflow clip)`);
  if (report.unhidClassContent) parts.push(`revealed ${report.unhidClassContent} permanently-hidden class(es) (a paste runs no JavaScript)`);
  if (report.droppedEmptyNavs) parts.push(`dropped ${report.droppedEmptyNavs} empty nav-menu element(s)`);
  if (report.droppedJunkBlocks) parts.push(`dropped ${report.droppedJunkBlocks} empty block(s) stealing grid/flex slots`);
  if (report.hoistedGridButtons) parts.push(`hoisted ${report.hoistedGridButtons} button-only grid cell(s) into their card`);
  if (report.unhiddenMobileClusters) parts.push(`unhid ${report.unhiddenMobileClusters} mobile-hidden navigation cluster(s) (no burger to show them)`);
  if (report.unhiddenMobileContent) parts.push(`unhid ${report.unhiddenMobileContent} mobile-hidden content block(s) (no burger; phones lost the content)`);
  if (report.strippedDanglingRefs) parts.push(`stripped ${report.strippedDanglingRefs} class reference(s) the payload never defines`);
  if (report.rtlTranscribed) parts.push(`transcribed ${report.rtlTranscribed} RTL direction key(s) into complete _cssCustom rules (bare declarations never render)`);
  if (report.cssRulesWrapped) parts.push(`wrapped ${report.cssRulesWrapped} bare _cssCustom body(ies) into complete CSS rules (Bricks emits them verbatim)`);
  if (report.clampedWidths) parts.push(`clamped ${report.clampedWidths} fixed-pixel width override(s) to 100% at narrow breakpoints`);
  if (report.droppedEmptyTexts) parts.push(`dropped ${report.droppedEmptyTexts} empty text element(s)`);
  if (report.droppedEmptySections) parts.push(`dropped ${report.droppedEmptySections} content-free section(s)`);
  if (report.collapsedScatterGrids) parts.push(`collapsed ${report.collapsedScatterGrids} flat-leaf grid(s) to a single track (auto-placement scatter)`);
  if (report.insuredDarkTexts) parts.push(`insured ${report.insuredDarkTexts} naked heading/text color(s) on dark backgrounds (inheritance drops live — text ships dark-on-dark)`);
  if (report.foldedColonStyleKeys) parts.push(`folded ${report.foldedColonStyleKeys} colon-form style key(s) into their group (_border:radius etc. — Bricks reads only the nested form)`);
  if (report.liftedStrandedHexes) parts.push(`lifted ${report.liftedStrandedHexes} stranded fallback hex(es) into their var() color`);
  if (report.insuredVarColors) parts.push(`gave ${report.insuredVarColors} var() color(s) a literal fallback (an undefined var kills the whole border/background declaration on the live page)`);
  if (report.insuredCustomCssVars) parts.push(`gave ${report.insuredCustomCssVars} var() occurrence(s) inside custom CSS a literal fallback (an undefined var kills the whole gradient/rule on the live page)`);
  if (report.cleanedSpacings) parts.push(`stripped !important from ${report.cleanedSpacings} padding/margin value(s)`);
  if (report.doubledClassColors) parts.push(`copied ${report.doubledClassColors} class-carried text color(s) to element level on dark backgrounds (class-channel insurance)`);
  // balancedHeadings is deliberately NOT reported: the balance class applies
  // to EVERY text-bearing heading by design (ACSS parity), so a note here
  // would put a "repair" line on every clean batch's report and bury the
  // real defect notes. The counter stays for tests and the report object.
  if (report.inlinedBadges) parts.push(`returned ${report.inlinedBadges} absolutely-positioned badge(s) to in-flow (they escape the card and get clipped)`);
  if (report.strippedCursorKeys) parts.push(`deleted ${report.strippedCursorKeys} invented cursor key(s) from _typography (not a Bricks key)`);
  if (report.droppedPlaceholderRows) parts.push(`dropped ${report.droppedPlaceholderRows} label-only placeholder cell(s) (brand names lived in labels, not text)`);
  if (!parts.length) return '';
  return `${name}: responsive auto-repair — ${parts.join(', ')}`;
}
