<?php
/**
 * Plugin Name:       Bricks Likeme
 * Plugin URI:        https://brickslikeme.com
 * Description:       Generate Bricks Builder designs with AI or convert HTML/CSS to Bricks elements. BYO API key.
 * Version:           1.0.42-lite
 * Requires at least: 5.8
 * Requires PHP:      7.4
 * Author:            Bricks Likeme Team
 * Author URI:        https://brickslikeme.com
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       bricks-likeme
 * Domain Path:       /languages
 *
 * @package BricksLikeme
 */

// SPDX-License-Identifier: GPL-2.0-or-later

if (!defined('ABSPATH')) {
    exit;
}

// 1.0.28 = class-name collision guard + live-round fixes (2026-09-05,
// path-pack.com). 🔴 Pitfall 131 (root cause of live ②③⑥): Bricks matches
// pasted globalClasses against the SITE-WIDE class store by NAME — a name
// any earlier paste seeded (fresh page does NOT escape) doesn't register
// its new id, and the live page emits ZERO CSS for it while the Bricks
// editor still renders from memory. ⑥ was the clean A/B: only the
// name-reusing sections collapsed. Fix: nonceGlobalClassNames salts every
// payload class name per run (hero__heading → hero__heading-k7f3) and
// rewrites .name selectors in _cssCustom on classes AND elements with a
// boundary-aware regex; acss_import_* site bindings are exempt (their id
// AND name are the site binding — collision there is benign, same ACSS
// styles). Wired at all four generation paths AFTER the name-matching
// stages (dedup/normalizeIds), never on re-copy. Also: pitfall 133 — our
// own batch Examples 2/3 taught _padding "1.25rem !important" (real ACSS
// export data); examples now ship empty markers, repair strips the flag
// (units preserved — rem→px root is ambiguous), and invented cursor keys
// leave _typography. Repair additions: class-carried text colors on dark
// backgrounds double-write to element level (the ③ channel death), a
// shared minted heading-balance class gives every text heading
// text-wrap:balance (ACSS parity — ②'s lone last word), the empty-section
// guard skips the section's OWN paint (⑥'s gradient footer CTA shipped a
// blank colored band after its children were pruned), label-only
// placeholder rows (⑥'s logo strip: ≥3 childless text-less blocks that
// paint nothing — radius-only "pill" styling renders nothing) drop whole,
// and short absolutely-positioned badges return to flow (they escape the
// card and the clip cuts them). Batch prompt laws: FAQ answers follow
// every question, logo strips are TEXT (brand names as text-basic), badges
// never absolutely positioned. Core 597 + ui-react 113 tests.
// 1.0.27 = CSS variable insurance — the border/background killer family
// (live defect 2026-09-04 path-pack.com: benefit cards showed thin borders
// + light fills in the Bricks editor and NOTHING on the live preview).
// Root cause chain: the generator hallucinated ACSS var names its own
// prompt examples taught (--shade-light/--shade-ultra-light/--neutral-
// medium — the shade scale beyond shade-black/-white exists on NO ACSS
// install; the real neutral ladder is --neutral/-light/-semi-light/
// -ultra-light/-semi-dark/-dark/-ultra-dark), and CSS semantics finish
// the kill: an undefined var() inside the border SHORTHAND invalidates
// the entire declaration (border gone), inside background-color it falls
// to transparent — while the builder canvas styles the in-memory tree and
// still previews both. The payload also carried two dead shapes Bricks
// never reads: colon-form group keys (_border:radius on btn--outline —
// shipped square corners; _border:width on hero__tagline — no border) and
// a stranded fallback hex at the wrong object level (_background:{color:
// {raw:"var(--shade-ultra-light)"},hex:"#f5f7fa"}). Fixes: (1) new pass
// (j) in repairResponsive runs on every element AND globalClass on both
// generation paths — folds colon-form subkey keys into the nested group,
// lifts stranded hexes into their var() as the literal fallback (the
// model's own intended value), and gives every remaining naked var()
// color a literal fallback (known ACSS tokens map to the values the name
// means; unknown palette vars get a name-guided guess ONLY on the
// declaration-killer border/background channels — typography colors fall
// back to inheritance, the sane default, for unknown names; var NAMES are
// never rewritten so a site defining them in global CSS is untouched).
// Review round 1 added pass (j4): the SAME semantics apply inside FREE CSS
// text — a naked var() in a _cssCustom rule (gradient/hover) or a gradient
// transport string in a color channel kills the whole rule on the live
// page — so those channels get fallbacks too, restricted to names the
// color map knows plus the shade-* family (unambiguous color tokens;
// spacing/grid/radius/template-local vars like --image-height untouched);
// (2) the batch prompt's Examples 1-5 + alternation rule + pattern list
// now teach the REAL neutral scale with inline fallbacks, a hard
// COLOR-VARS-CARRY-A-FALLBACK law with the safe vocabulary and the
// never-invent list, and the no-ACSS override demands hex literals; the
// "0.1rem"/".1rem" border widths that taught the 1.0.14 unit bug are
// finally scrubbed from every example; (3) template-library.ts source —
// template insertion bypasses the repair pipeline (writes the clipboard
// directly) — so all 70 undefined-everywhere var references
// (shade family + text-black + success) gained the same fallbacks at
// source; --image-height is template-local (defined in its own _cssCustom)
// and stays. Core 585 + ui-react 113 + desktop 40 tests; live benefits
// payload replay: card border+fill, btn radius and tagline border all
// survive with fallbacks.
// 1.0.26 = dark-section text color insurance (live defect 2026-09-04
// path-pack.com: hero H1 + footer text white in the builder canvas, black
// on the live page — the taught hero pattern put the section color on the
// intro block and let headings inherit, and when the model dropped that
// source the live stylesheet emitted NO color rule, so the text fell back
// to the theme's dark body color). Paste-time pass: a naked heading /
// text-basic inside a verifiably dark background (hex luminance or a
// dark-named ACSS var), with no color anywhere in its chain, is stamped
// with element-level _typography.color var(--white, #ffffff) — the channel
// curl-verified to reach the live stylesheet, with a literal fallback for
// sites without ACSS's --white. Prompt examples + hard laws updated to
// teach self-contained colors in dark sections.
// 1.0.25 = thinking-disable sweep across the whole provider table +
// per-model modelOverrides (2026-09-04). Doc-verified per family:
// Qwen/DashScope extraBody {"enable_thinking": false} — qwen3.5+ commercial
// models (incl. both token-plan defaults qwen3.7-max) default to thinking
// ON, first-gen qwen3-max/plus/turbo default OFF; Moonshot kimi-k2.6 (the
// moonshotai/moonshotai-cn default) defaults to thinking ON and takes
// {"thinking":{"type":"disabled"}} — but kimi-k2.7-code REJECTS that param
// with a 400 and kimi-k3 / kimi-k2-thinking have no off switch, which is
// why providers.json gained modelOverrides: a per-model {extraBody:null}
// strips the inherited provider-level param for exactly those models. The
// token-plan entries also override-enable it off their third-party models
// (glm/kimi/deepseek/minimax hosted on Aliyun) since enable_thinking is a
// Qwen-only param there. PHP resolves via request_cfg($provider,$model),
// desktop via resolveRequestCfg() — same table, no drift. NOT configured,
// deliberately: deepseek (chat is non-thinking, reasoner can't switch off),
// openai (reasoning_effort would 400 on gpt-4o-era models — per-model
// overrides exist now if ever needed), gemini (native protocol, 3 Pro has
// no disable), groq/mistral/together/cerebras/etc (non-thinking defaults
// or fast hosts), xiaomi MiMo + ant-ling (docs unreachable 2026-09-04,
// unverified — left untouched rather than guessed).
// 1.0.24 = GLM thinking disabled + 32k max_tokens (2026-09-04, D3 batch).
// Live GLM 5.2 sections ran 125-163s and died on the Cloudflare ~100s origin
// ceiling (2/8 sections lost: one 502 after 163s, one 524 after 125s; 5 of 8
// sections needed retries). The glm/zai/zai-coding-cn entries in providers.json
// now carry the same pair MiniMax has had since 2.0.5.12 — extraBody
// {"thinking":{"type":"disabled"}} (documented Zhipu param for the GLM 4.5+
// hybrid family) + maxTokens 32768 — regenerated into provider-config.php.
// Desktop core reads the same fields (glm.ts inline, openaiCompat.ts factory)
// so the two paths cannot drift. If a GLM account rejects the param the
// section fails fast with a 400 (visible, one-line revert) — never silently.
// 1.0.23 = full-rule _cssCustom (2026-09-03, C5 live corpus). ROOT CAUSE
// found in the Bricks source itself: Bricks pastes every _cssCustom string
// into the page stylesheet VERBATIM (assets.php generate_inline_css_from_
// element — parse_css, no selector wrapping). A BARE declaration
// ("direction: rtl;") is invalid CSS at the top level and the browser drops
// it silently — which is why the C5 Arabic page shipped LTR (direction
// lived only as bare class text) AND why the dark gradient in the same
// string never rendered (light phone background, pixel-verified). All 86
// _cssCustom uses across the 352-template real-Bricks corpus are complete
// rules (".class { … }"), never bare. Fixes: (1) new page-level pass in
// repairResponsive transcribes dead direction keys into COMPLETE rules —
// on the owning class directly, on elements via a minted dedicated class
// (a shared worn class must not flip its other wearers); (2) every
// remaining bare _cssCustom body (model-written gradients/hover taught
// bare by the old prompt, the 1.0.14 gradient lift's transport form) is
// wrapped into a complete rule, elements onto content-hashed minted
// classes; (3) the prompt now teaches full-rule syntax everywhere it
// mentions _cssCustom; (4) HTTP 524 gets Cloudflare-specific coaching (the
// live C6/C7 deaths "HTTP 524 after 126s" — CF's ~100s origin ceiling, not
// the plugin's 220s timeout; the fix it names is faster model / batch /
// grey-cloud, not retry). Core 555 + ui-react 113 tests; C5 payload replay
// renders rtl with 0 offenders at 375/768/1440.
// 1.0.22 = single-shot fast-fail retry + cancel wiring (2026-09-03, the lite
// absorption round). Audit of pro 1.0.10→1.0.21 against the lite build: the
// entire repair pipeline (coercion, responsive passes, prompts, validation)
// is shared source, so a lite rebuild inherits all of it — the two REAL gaps
// were both in the single-shot driver, which is lite's ONLY generation path:
// (1) A transient fast HTTP failure (the 1.0.21 outage family: refused in
// ~2s, nothing generated, no token burn) killed the generation instantly —
// batch got its retry in 1.0.21, single-shot had nothing. It now retries
// once when the failure is BOTH transient (5xx/429/network) AND fast (≤10s);
// deterministic 4xx (bad key, short prompt) and slow failures are not
// re-rolled. proxyGenerate error envelopes now carry elapsedS + status so
// the caller can tell the families apart. (2) The cancel button never
// aborted the in-flight single-shot request — the AbortController existed
// but wasn't wired into the fetch, so the browser call and the provider
// stream burned to completion; the signal is connected now and a cancel
// renders as "Cancelled", not a red error. Core 548 + ui-react 112 tests.
// The lite zip rebuilt from this source jumps 1.0.9-lite → 1.0.22-lite and
// absorbs: 1.0.14 styling-drop repairs, 1.0.16 fake-accordion + slider
// collapse + phone-portrait completion, 1.0.17 slider JS-height channel,
// 1.0.18 ACSS materialization, 1.0.19 structural sweep, 1.0.20 C-series
// seven passes, 1.0.21 honest 502 reporting + PHP empty-error naming, and
// this round's retry/cancel — batch/license UI stays excluded (BP_LITE).
// 1.0.21 = planner/transport resilience + honest error reporting (2026-09-03,
// live outage report: "Planning failed: HTTP 502 — the server may have cut
// off a long generation. (after 2s)" on EVERY prompt, all day). Three fixes:
// (1) The batch planner call — the one LLM request in the pipeline with zero
// retry — now gets one retry (transport error OR unparseable plan; the retry
// carries a strict-JSON demand; a cancelled call never re-fires). Section
// calls also retry once on transport errors now: the old catch bailed on the
// first throw on the theory that "an identical retry adds nothing", which is
// exactly backwards for transient provider/gateway blips — the live outage
// killed every section on attempt 0. (2) The panel's 502/503/504 message is
// duration-aware: under 10s it now says the request was REFUSED (transient
// provider/gateway error — press Generate again, switch model/provider to
// isolate) instead of accusing a long-generation cutoff a 2-second failure
// cannot be; 10s+ keeps the cutoff wording. The non-JSON gateway body is no
// longer read and discarded — the first 140 chars ride along, so "nginx" vs
// "cloudflare" in the report names the side that failed. (3) The WP proxy
// relaying an upstream 502 with an empty body used to answer {error:""},
// which the panel treated as "no message" and rewrote into its generic
// gateway text, pointing at WordPress when the provider was down; it now
// says "Provider answered HTTP 502 with no error details". 548 core +
// 109 ui-react tests.
// 1.0.20 = C-series structural sweep (2026-09-03, live C2/C3/C5/C6/C9/C10
// arbitration + two review rounds): seven deterministic passes close the
// remaining mobile-adaptation families the overflow checkers cannot see.
// (1) RTL: Bricks has no "direction" style key and "_direction" is the flex
// axis — plain direction/_direction:"rtl" (and rtl on classes) transcribe
// into _cssCustom "direction: rtl;" (property-boundary dedupe, so a
// flex-direction line doesn't block it); row/column/:hover survive.
// (2) Width clamp: fixed-px _width larger than a breakpoint's narrow edge
// gets that breakpoint clamped to 100% (640px subtitle classes were clipping
// phones); %/var()/calc/auto and _widthMax untouched.
// (3) Junk fixpoint: empty text placeholders (no text, no class) drop;
// block/div/container with no resolved children and no keep-signal in MERGED
// settings (own + worn classes) drop and cascade — _height/_padding spacers
// survive only BESIDE visible siblings (a padded husk that is its parent's
// whole content is a blank band, not breathing room; root spacers compare
// root neighbors). (4) Contentless sections drop once the shells are gone
// (last-section guard kept; code embeds, dividers, post-*/pagination/
// post-sharing count as content). (5) Flat-leaf scatter: a multi-track grid
// with MORE bare text leaves than tracks (surplus-only — exact-fit stat
// bands are legitimate) collapses to a single minmax(0, 1fr) track at every
// width still carrying ≥2 tracks, element keys overriding the class channel.
// (6) Mobile-hide reveal extends to text-rich clusters (≥3 text leaves) and
// to leaf-level hides when EVERY text leaf of a burger-less section is
// hidden at a breakpoint — including hides carried by a worn class
// (bp-only class hides, the base-none family pass f already took).
// Prompts: planner folds parallel/repeated items (pricing tiers, card sets)
// into ONE section; section rules add one-grid-per-item-set, grid children
// are card blocks, no empty elements, image sources mandatory, RTL via
// _cssCustom, and content elements never carry fixed-px _width (only small
// widgets ≤480; _widthMax is the safe bound). Corpus replay: every family
// fires on the real C5/C6/C10 payloads; renderer 375/768/1440 zero
// offenders; 544/544 core tests.
// 1.0.19 = mobile/structural repair sweep (2026-09-02, live A1-A8
// arbitration): the launch directive was "生成水平没问题, 手机端适配是最后一
// 个坎" — pixel arbitration of every live report showed the payloads
// themselves stack cleanly at 375/768/1440, and the REAL mobile killers live
// in structures the overflow checkers can't see. This version hardens them.
// (1) Grid tracks: a BREAKPOINT key holding a bare single "1fr" now hardens
// to minmax(0, 1fr) like the multi-track injections already did — the bare
// form's auto minimum is min-content, so one unshrinkable card pushes the
// track past the viewport (base single-track stays exempt: it is the
// mobile-first-drift signal for grid materialization). (2) ACSS
// justify/align tokens materialize inline: justify-content--{start,center,
// end,between,around,stretch}[-l|-m|-s] and align-items--{...} are real ACSS
// utilities, and flex--justify-*/flex--align-* are the blends the model
// invents — none of them bind anything on an ACSS-less site, so both shapes
// now transcribe to _justifyContent/_alignItems (+ breakpoint variants).
// (3) Structural sweep (a paste runs NO JavaScript): strips _exists:false
// export flags the model echoes (poisons the class manager); drops empty
// nav-menu elements and provably-empty blocks stealing grid/flex slots
// (spacers keep their classes/size keys and survive); hoists a button-only
// grid cell into the nearest preceding card lacking a button (A6's Pro CTA
// living in its own invisible cell); deletes mobile-hide keys on interactive
// clusters when the section has no burger to reveal them — burger detection
// covers base-hidden/mobile-shown elements, nav-menu, menu-ish naming, AND
// the same signature carried by a worn global class; reveals a class-level
// BASE display:none worn by content (id OR name ref) when no breakpoint
// shows it, deleting the redundant breakpoint "none" keys too (A1's FAQ
// answers were permanently invisible — content loss no overflow checker
// flags); strips class refs the payload never defines (A5's 207, A3's 58)
// while keeping acss_import_* site tokens and refs that spell a defined
// class NAME (the id rewriters remap those later). Prompt: the FAQ no-fake-
// accordion rule now covers the class channel too. Corpus replay: every fix
// fires on the 7 real defect payloads; renderer regression 21/21 zero
// offenders at 375/768/1440.
// 1.0.18 = ACSS-native generation + the ACSS toggle (2026-09-02, user
// request "是否适配acss,勾起来就加入"): generation now NAMES ACSS utility
// classes wherever ACSS covers the responsive mechanics, and a deterministic
// materialization pass transcribes each token into plain inline Bricks
// settings — so the SAME page works on sites running Automatic.css (class
// wins via the stylesheet) AND on sites without it (inline settings carry
// the layout). New token families (beyond 2.0.5.17's grid--auto-*): flex--
// row + flex--col-l/-m/-s (row→column collapse; ACSS l maps to tablet_
// portrait+mobile_landscape+mobile_portrait, m→ml+mp, s→mp), display--
// {l,m,s}-none / display--none + display--m-flex (hide/show + burger), and
// gap--{step} / gap--m-s (spacing from ACSS --space-* px values). Prompt
// teaches the exact vocabulary + ONE MECHANISM PER PROPERTY (name a token
// OR hand-write the breakpoint keys, never both — 1px-off breakpoints make
// doubled mechanisms fight). The panel gains an "Adapt to Automatic.css
// (ACSS)" checkbox (pro only, default checked, persisted in localStorage
// bl_acss_tokens): unchecked appends a no-ACSS override to the section
// system prompt — the model hand-writes plain Bricks breakpoint JSON and
// emits zero acss_import_ ids — while the materialization pass stays on as
// the safety net for any stray token. Materialization is injection-only
// (never overwrites a key the element already sets) and registers inert
// marker entries (category 'acss') for worn tokens the class manager lacks.
// 1.0.17 = A1 batch hero root cause + review hardening (2026-09-02, live
// test site): the batch-only hero carousel broke on phones while single
// generation never did — three stacked causes, all fixed. (1) Bricks
// sliders read their track height from a SEPARATE JS channel
// (settings.height / height:<bp>, no underscore) that defaults to 50vh when
// absent; every observed roll wrote only the CSS channel (_height), so
// phones rendered a fixed ~330px track under 480px+ slides — the collapsed
// "empty frame" hero. Repair now mirrors CSS-channel px values into the JS
// channel, filling every narrower breakpoint (JS options objects REPLACE
// each other in Bricks — no CSS-style cascade), and strips "auto" from the
// JS channel too. (2) isset() traps: boolean controls (pagination/arrows/
// autoplay…) are ON BY PRESENCE, so a model-written arrows:false still
// showed arrows — false values are deleted (absence = off); the invented
// "effect" key renames to Bricks' "type". (3) slide shape insurance: a
// blank slide (no children/text/background) is dropped instead of
// autoplaying as an empty frame, and every slide gets element-level
// position:relative + overflow:hidden when neither it nor a worn class
// provides the clip — the live failure had an unattached slide class, whose
// absolute overlays then escaped the slide and pushed the page sideways.
// Section prompt teaches the slider structure + JS height channel + isset
// semantics; the planner prompt now forbids dictating responsive mechanics
// ("移动端自适应高度"-style wording produced mobile-first hero overrides).
// Plus the 1.0.17 review wave: display-fold guard (a lone display:none on a
// text element with a companion show rule is the burger mechanism — kept,
// not folded), dead-interaction CSS stripping hardened (@media blocks,
// class-level channels, !important orphans), slider auto-height strip
// hoisted above the size cascade (base auto too), key-order-insensitive
// phone-portrait completion, chained mobile-gutter equalization, clip scan
// reads _position breakpoint variants, and the Import-tab demo image is a
// data URI (the zip no longer references an external test domain). Pro-only
// build — lite stays 1.0.9.
// 1.0.16 = pro live-test round A1-A4, wave 2 (2026-09-02, live test site):
// (1) fake-accordion FAQ (A1) — the model invented an interaction a paste
// cannot run: display:none answers (defeated by their own _display:flex, so
// they leaked visible in a broken half-card layout), cursor:pointer
// questions and stray +/− toggle glyph spans. Dead declarations are
// stripped from _cssCustom on text elements, lone toggle glyphs are
// dropped, and the prompt now bans the pattern outright. (2) slider mobile
// collapse (A1) — slides size from the slider's OWN height, so breakpoint
// heights of "auto" collapsed the track and phones rendered the slide
// empty; auto breakpoint heights on slider/slider-nested are removed
// (prompt teaches fixed px + smaller values). (3) phone-portrait
// completion (A2) — Bricks falls back to the DESKTOP BASE at
// mobile_portrait, not to mobile_landscape: the topbar's column stack and
// the heading's mobile font-size were written at mobile_landscape only, so
// phones rendered the desktop ROW (page-wide sideways overflow) and the
// desktop h1. Every key family with a narrower-breakpoint override now
// gets its missing mobile_portrait key/property filled from the effective
// mobile_landscape value (never overwriting, never dead weight). Column
// intros also get _alignItems:center on mobile — text-align cannot move a
// flex-child CTA button (A2 hero button/link left-anchored). (4) display
// without underscore (A4) — the navbar burger/nav-links show-hide
// mechanism shipped as "display":"none"/"display:mobile_landscape":"block"
// which Bricks never reads; those fold into _display[:bp] so the burger
// hides on desktop and the link row hides on phones. Pro-only build —
// lite stays 1.0.9.
// 1.0.15 = AI-convert parse fix (2026-09-02, live-tested with MiniMax-M3):
// the convert system prompt embeds the shared section prompt, which teaches
// the batch protocol's <<<END>>> marker — so model replies ended
// "}<<<END>>>" and normalizeAIDoc's bare JSON.parse rejected the trailing
// marker on EVERY call (6/6 live M3 replies carried it). AI-assisted
// conversion silently degraded to the deterministic engine since 1.0.11;
// it now parses via core's extractJSON (marker/fence/multi-doc aware) with
// repairJSON as a second chance, and genuinely broken output still falls
// back to deterministic with a toast. Pro-only build — lite stays 1.0.9.
// 1.0.14 = pro live-test round A1-A4 fixes (2026-09-02, live test site):
// four families of silently-dropped styling found by pasting generated
// pages back from Bricks — (1) gradient backgrounds written into
// _background.color (CSS background-color rejects gradients, so whole
// sections rendered transparent behind white text) move to _cssCustom as
// background-image; (2) _border.width values with units ("0.1rem") render
// NO border in Bricks' unitless field — normalized to unitless px, and the
// prompt's own "0.2rem" teaching is fixed; (3) style keys nested one brace
// too deep inside _background/_border groups (_boxShadow, _cssCustom,
// _margin) are lifted to settings top level; (4) invented
// _positionTop/_positionRight offset keys map to the real _top/_right.
// Mobile repairs: one-sided-zero gutters equalized at stacked breakpoints,
// missing narrower _width/_height overrides cascade from the nearest wider
// one (Bricks falls back to BASE, not to sibling breakpoints), intro/heading
// blocks center on phones, and sections containing absolute-positioned
// decorations get an element-level overflow clip (class-level clip proved
// unreliable live). Report hygiene: same-name class conflicts collapse to
// one line per name (A4 showed 4x btn--primary noise), decorative
// class-styled divs no longer warn as "empty containers", and JSON parse
// failures name the error position with a context window. A1-A8 test
// briefs joined the pro ticker rotation. Pro-only build — lite stays 1.0.9.
// 1.0.13 = license modal input fix (2026-09-02, desktop live-report): the
// activation input referenced CSS tokens that styles.css never defines, so
// its text color silently inherited the host page's body color — on the
// desktop app (light page behind a dark modal) the pasted key was invisible
// unless selected. Tokens renamed to the real ones with literal fallbacks,
// plus a cross-check test (ui-react tests/license-modal-vars.test.ts). The
// plugin header Version is also realigned (it had drifted to 1.0.11 while
// the runtime constant was 1.0.12). Pro-only build — lite stays 1.0.9.
// 1.0.12 = pro hardening round (2026-09-02): class-conflict detection is
// key-order-insensitive (no more false "different styles" alarms);
// duplicate element ids inside one section resolve first-wins, matching
// normalizeIds; planner JSON containing brackets inside strings parses
// instead of dying; batch report prints all errors and points to the
// console for truncated warnings; the GitHub PAT is stored AES-encrypted
// (plaintext legacy values still decrypt); license activate/deactivate
// require manage_options; the activate response no longer ships the raw
// server body or the plaintext key; license encryption refuses a missing
// AUTH_KEY instead of a public fallback literal; uninstall frees the
// server-side activation slot; update checks negative-cache API failures
// for 30 min. Pro-only build — lite stays 1.0.9.
define('BRICKS_LIKEME_VERSION', '1.0.42-lite');
define('BRICKS_LIKEME_PLUGIN_DIR', plugin_dir_path(__FILE__));
define('BRICKS_LIKEME_PLUGIN_URL', plugin_dir_url(__FILE__));
define('BRICKS_LIKEME_PLUGIN_BASENAME', plugin_basename(__FILE__));
// React vendor script version. Bump here only when we upgrade the local
// react.production.min.js / react-dom.production.min.js bundles.
define('BRICKS_LIKEME_REACT_VERSION', '18.3.1');
// LITE flag. The full (Pro) build leaves this unset — false. The lite build
// (build-wp-plugin.sh --lite, for the WordPress.org directory) defines it to
// true via a sed step at package time, which makes class-plugin.php skip the
// license includes/endpoints/cron and class-assets.php drop the license
// config passed to the React panel. The lite build ships without
// class-license*.php files at all, so the flag must keep every reference out.
if (!defined('BRICKS_LIKEME_LITE')) {
    define('BRICKS_LIKEME_LITE', true);
}

require_once BRICKS_LIKEME_PLUGIN_DIR . 'includes/class-plugin.php';

register_activation_hook(__FILE__, ['BricksLikeme_Plugin', 'activate']);
register_deactivation_hook(__FILE__, ['BricksLikeme_Plugin', 'deactivate']);

add_action('plugins_loaded', ['BricksLikeme_Plugin', 'instance']);
