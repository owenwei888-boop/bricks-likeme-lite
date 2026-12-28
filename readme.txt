=== Bricks Likeme ===
Contributors: owenwei90
Tags: bricks, builder, ai, html, converter
Requires at least: 5.8
Tested up to: 6.9
Stable tag: 1.0.42-lite
Requires PHP: 7.4
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Convert HTML/CSS to Bricks elements or AI-generate Bricks designs. Bring your own key for 32 AI providers — OpenAI, Anthropic, OpenRouter, DeepSeek, GLM, MiniMax (CN/International), MiniMax Token Plan (CN/International), Qwen, Gemini, Groq, xAI, Mistral, Moonshot AI, Together AI, NVIDIA NIM, Fireworks AI, Cerebras, Hugging Face, Z.AI Coding, Kimi For Coding, Vercel AI Gateway, Ant Ling, Qwen Token Plan, Xiaomi MiMo, and more (coding-plan endpoints included).

== Description ==

Bricks Likeme provides two core capabilities for Bricks Builder users:

* **Convert HTML/CSS** to native Bricks Builder elements with one click
* **AI-generate Bricks designs** from plain-English prompts using 32 BYOK providers — OpenAI, Anthropic, OpenRouter, DeepSeek, GLM, MiniMax (CN/International), MiniMax Token Plan (CN/International), Qwen, Gemini, Groq, xAI, Mistral, Moonshot AI (intl/CN), Together AI, NVIDIA NIM, Fireworks AI, Cerebras, Hugging Face, Z.AI Coding (intl/CN), Kimi For Coding, Vercel AI Gateway, Ant Ling, Qwen Token Plan (intl/CN), Xiaomi MiMo, and Xiaomi Token Plan (AMS/SGP/CN)

= Source Code =

The unminified source code for the compiled editor panel (assets/js/editor-panel.js) lives at https://github.com/owenwei888-boop/bricks-likeme-lite/tree/main/source (TypeScript/React packages core and ui-react). The PHP code ships unminified. License: GPL-2.0-or-later.

= BYO API Key =

No subscription required. Bring your own API key. Your key is stored locally (in your browser's localStorage by default) and never sent to any server except the AI provider you choose.

= Privacy =

Outbound requests this plugin makes:

1. Calls from your server (WP REST proxy) to your chosen AI provider (any of the 32 listed above), including your prompt and optional reference image. The API key travels from your browser (your own panel key, held in localStorage) or from the server-side encrypted global key — it is never printed into the page.

No analytics, no telemetry, no other phone-home.

== Installation ==

1. Install via Plugins → Add New (search "Bricks Likeme"), or upload the zip via Plugins → Add New → Upload Plugin
2. Activate
3. Go to Settings → Bricks Likeme to optionally set a global API key
4. Edit any page with Bricks Builder
5. Click the floating Bricks Likeme button in the bottom-right corner

== Frequently Asked Questions ==

= Does this require Bricks Builder? =

Yes. This plugin is an extension for the Bricks theme/builder.

= Where is my API key stored? =

By default, in your browser's localStorage per user. Optionally, an admin can set a global key that's shared with permitted roles (stored encrypted in WP options).

== Changelog ==

= 1.0.42-lite =
* Lite distribution of Bricks Likeme for the WordPress.org directory. Same converter and AI generator, trimmed feature set: 39 templates (curated subset of the 87 in Pro), no Batch Generate, no license system, no self-updater (updates come from WordPress.org only). The Pro build (brickslikeme.com) carries the full template library, Batch Generate, and optional license activation.

= 1.0.42 =
* Cloud-delivered Pro templates: Pro template payloads are now fetched on demand from our authenticated cloud catalog after Pro license activation (cached securely per site in WordPress transients with manual refresh/retry) instead of being embedded in the Pro plugin JavaScript — cutting the Pro editor bundle size by over 50%.
* Server-side Pro enforcement: WordPress REST `/generate-batch` and `/pro/templates` endpoints verify active Pro license status server-side and immediately clear cached cloud templates upon deactivation or revocation.
* Lite unchanged: Lite continues shipping its 40 local free-trial templates with zero license code or external template requests.

= 1.0.41 =
* Built-in fluid design system & automatic ACSS detection: ships a lightweight zero-specificity (`:where()`) fluid `clamp()` token stylesheet (`bricks-likeme-tokens.css`) covering spacing, section rhythm, typography, and self-safe auto-grids — automatically enqueued on sites without Automatic.css and automatically skipped when ACSS is active, removing the redundant manual "Adapt to Automatic.css (ACSS)" checkbox.
* Fluid fallback & dark-card polish: upgraded inline CSS variable fallbacks to smooth `clamp()` scales (320px–1280px), added sticky-safe `margin-block: 0; overflow-x: clip` on root sections, and extended dark-surface text contrast insurance to dark cards.
* Provider catalog & live model sync UX: updated built-in GLM (`glm-5-turbo`, `glm-5.2`, `glm-5.2-highspeed`, `glm-5.3`) and MiniMax (`MiniMax-M3[1m]`) catalogs, added case-insensitive model deduplication preferring live API casing, and added a clear `live` badge in both the editor modal and WordPress settings picker.

= 1.0.40 =
* Single-section Pro fast-path: single-section prompts (such as "Design a 3-card feature section with icon, title, and description.") now route straight to a single direct desktop-first AI generation call instead of being hijacked into full-page blueprint templates or paying a Planner roundtrip. Fast Mode ("⚡ Fast Mode (full-page blueprints)") focuses on full-page and multi-section prompts.
* Non-ACSS compatibility & border repair: naked Automatic.css CSS variables (`var(--space-*)`, `var(--grid-gap)`, `var(--grid-1..6)`, `var(--radius-*)`, `var(--text-*)`, etc.) automatically gain safe literal fallbacks so pasted sections keep full spacing, borders, and desktop grid layouts on WordPress sites without ACSS; unit-suffixed `_border.width` values (`0.1rem`, `1px`) are normalized to unitless px for Bricks v2.
* Blueprint selection & copy hygiene: Fast Mode strongly prefers clean horizontal multi-column grids over sticky-scroll vertical templates, boosts icon-bearing templates when icons are requested, and forbids copying template sample brand names into generated copy.

= 1.0.39 =
* Fast Mode (Blueprint) matching: recognizes Chinese general page prompts (e.g. "页面"/"网页"/"展示页") and English single-page prompts, defaults generic topic briefs to full-page landing blueprints instead of falling back to slow custom batch, and avoids known overflowing raw templates when clean alternatives exist.
* Broken inline SVG auto-repair: detects malformed `data:image/svg+xml` URLs (such as premature `</svg>` inside `<defs>`) and swaps in a clean placeholder SVG so generated pages never render broken image icons.
* Bricks v2 key coercion: automatically normalizes `_minHeight` → `_heightMin`, bare positioned `top`/`right`/`bottom`/`left` offsets → `_top`/`_right`/`_bottom`/`_left`, missing `#` prefixes on hex colors, and flat `_boxShadow` objects into Bricks v2 `{ values, color }` shape.
* Hero & section layout polish: strips conflicting `_height: "100%"` on aspect-ratio non-absolute images so hero images stay within their grid row, zeroes vertical `_margin` on root `<section>` elements to prevent white gaps between sections, ensures comfortable Hero H1 line-height and spacing, and restricts mobile flex-column fixes to container elements.
* Batch stability: lowered default parallel batch concurrency to 2 with sequential transient retries for higher completion reliability on MiniMax and rate-sensitive providers.
* Settings & model sync fix (Pro & Lite): clicking "Sync models" in the Bricks editor modal now works using your server-saved global API key (with clear live-sync status feedback and fixed Gemini model filtering), and saving provider/model changes in the editor modal now syncs back to WordPress settings instead of reverting on page reload.

= 1.0.38 =
* New: Fast Mode (Blueprint) for Pro generation — selects matching layout blueprints and fills copy + theme tokens in a single fast LLM call, with automatic fallback to parallel section generation.
* Faster AI generation: bounded parallel section execution via WP proxy `/generate-batch` (`curl_multi`), Anthropic prompt caching, compact single-shot system prompts, and trimmed batch prompts.
* Mobile overflow overhaul: fixed Bricks container specificity, unitless typography sizes, grid column-span resets on mobile, implicit flex-row wrapping, min-width/vw/rem clamping, left-edge overflow detection, and template-copy responsive repair.
* HTML/CSS converter overhaul: compound/attribute/structural selectors, `@media` breakpoint inversion (desktop-first), paren-aware shorthand expansion, lossless `%root%` `_cssCustom` escape hatch, and synthesized `globalClasses`.
* Pro licensing enforcement: in Pro builds, the Template Library now requires an active Pro license to copy/use templates (showing an activation prompt when unactivated). Lite keeps its free-trial template subset unchanged.
* Fix: license verification cache now stores and compares UTC timestamps accurately across all WordPress timezones, and plugin updater no longer references external repository URLs.

= 1.0.37 =
* Fix: the license card in the editor panel (License key, Plan, Status, Activations…) rendered gray-on-blue and was hard to read inside the Bricks builder — text now carries its own high-contrast colors instead of inheriting the builder's, and secondary labels in dark modals are one step lighter.

= 1.0.36 =
* Licensing is live: Batch Generate and the full template library now require an active license key (in-panel Activate button; paste the key from your purchase email). The public beta's "everything unlocked" period has ended with the launch of Pro pricing.
* Site-count tiers: Solo covers 3 sites, Studio 10, Agency 100. Reaching your limit shows in-panel upgrade guidance instead of a bare error.
* Compliance: AI training/prompt wording around Automatic.css (ACSS) now says "built on ACSS conventions" — templates were always our own GPL code, and the wording now matches that.
* Fix: one-time login links in the account page no longer break when a mail scanner prefetches them — the link stays replayable for its full 15-minute lifetime.

= 1.0.35 =
* Fixed: AI-generated pages could cut off mid-thought on the MiniMax Token Plan (CN/International) providers in the desktop app — the shared Anthropic-protocol generator now uses the provider's full 32,768-token output budget (the web plugin already did; MiniMax models spend 7-8k tokens on hidden reasoning before the first visible word, and the old 8,192 ceiling could exhaust the budget on reasoning alone).
* Housekeeping: provider-count wording in the outbound-requests disclosure now matches the actual 32-provider catalog.

= 1.0.34 =
* New providers: MiniMax Token Plan (CN) and MiniMax Token Plan (International). MiniMax Token Plan keys (the subscription keys issued for Claude Code and other coding tools) could not be used before — the existing MiniMax entries point at the platform API (/v1/text/chatcompletion_v2), which only accepts platform keys, so a Token Plan key answered 401 "login fail" on every call. Pick the entry matching the console you subscribed on (platform.minimax.cn → CN, platform.minimax.io → International) and paste the key from your Token Plan page; models MiniMax-M3 / M3[1m] / M2.7 / M2.7-highspeed on the Anthropic-protocol endpoints (api.minimax.cn/anthropic, api.minimax.io/anthropic).
* Anthropic-protocol requests now carry the API key as both x-api-key and Authorization: Bearer — the Anthropic standard is x-api-key, but the MiniMax Token Plan realm is documented for Bearer (ANTHROPIC_AUTH_TOKEN); sending both authenticates against either flavour.


= 1.0.32 =
* Token-first generation: layout, spacing, typography and section rhythm now come from named ACSS utility tokens (padding--m, gap--s, text--l, section--m …) instead of hand-written CSS values. The system transcribes every token into its exact responsive settings — with the mobile shrink included — on any site, ACSS or not. Model-written sizes and paddings were where generation errors concentrated (desktop values reaching phones, mismatched breakpoint edges); tokens eliminate that whole class at the source.
* When an element wears a token, a hand-written copy of the same property is now deleted before the token's value lands (one mechanism per property) — the doubled-setting fights over breakpoint edges that produced 1px drift and inconsistent mobile gutters can no longer occur.
* New token families materialized: font sizes (text--xs…xxl, fluid with phone floor), uniform padding (padding--xs…xxl + padding--none), and section vertical rhythm with its horizontal gutter (section--s/m/l + section--none keeps the gutter).
* Fixed a transcriber bug found by this round's tests: breakpoint-suffixed justify/align tokens (justify-content--center-l and friends) read their breakpoint from the wrong capture group, which silently claimed ownership of the desktop value too — the diet pass then deleted a sibling token's freshly materialized base alignment. Tier tokens now own exactly their own tier's keys.

= 1.0.31 =
* When the phone-fit check has to skip (measurement unavailable in your environment), the batch report now says WHY it was skipped — e.g. "fit check skipped (measurement styles did not apply)" — instead of a bare "skipped" line, so a screenshot of the report pinpoints the environment cause without a debugging round-trip.
* Hardening from ten adversarial review rounds, verified against a real browser engine: right-to-left pages (Arabic) are measured correctly — a long word overflowing to the LEFT is caught by the same dual metric (`scrollWidth` carries leftward overflow in RTL); a security plugin's CSP that strips inline styles is detected and reported as a skipped check instead of a confident false all-clear; hostile payloads (duplicated element ids, 35-level nesting, a literal `</style>` smuggled into custom CSS, 400-element pages) are all survived honestly — measured, named, or skipped, never crashed and never falsely cleared.

= 1.0.30 =
* New: every generated page is now measured at phone width before it reaches your clipboard. The finished layout is rendered offscreen at 375px and anything sticking past the viewport is caught in the panel — not discovered by you after publishing. Until now the pipeline validated the JSON's shape but never measured its layout; your phone was the first renderer.
* What the gate fixes automatically (up to two rounds, re-measured after each): elements wider than the phone get their width clamped to 100% at the mobile breakpoint — including widths that live on a class rather than the element — text that overflows via one unbreakable word gets `overflow-wrap:anywhere`, and content inside a grid that still has multiple columns at phone width gets the grid stacked to one column.
* What it can't fix silently, it names: each surviving overflow is reported in the batch log with the element and by how many pixels it sticks out (e.g. "heading +125px (width 480px)"), so a too-big hero headline stays your design decision instead of a silent ship.
* Converted pages get the same check: output from the Import tab — both the deterministic converter and AI conversion — is measured at 375px before the clipboard copy, with the same auto-fixes and named survivors (converted HTML carries wide tables and fixed widths just like generated pages do).
* The check never blocks pasting: if measurement isn't possible in your environment, the report says the fit check was skipped and the paste proceeds untouched.

= 1.0.29 =
* Generate no longer refuses short prompts written in Chinese, Japanese or Korean: the minimum-length guard counted raw characters, so a complete seven-character instruction like "生成类似的结构" was rejected as "too short" — and because the only feedback was a brief toast, the Generate button appeared to do nothing. CJK characters now count double toward the minimum, and attaching a reference image lowers the bar further (the image is the spec; the text only has to express intent).
* When a prompt is still too short, the panel shows a persistent inline warning under the prompt box instead of relying solely on the disappearing toast — and the desktop app, which previously returned without any feedback at all, now explains itself the same way.
* Batch generation's section-list parser applies the same CJK-aware counting, so short Chinese section descriptions under markdown headers are no longer silently dropped from explicit section lists.

= 1.0.28 =
* Fixed generated sections losing ALL their styling on the live page while still looking perfect inside the Bricks editor — the root cause was class-name collisions: Bricks registers pasted classes against the site-wide class store by name, and a section reusing names an earlier generation already seeded never registers its styles, so the live page emits nothing for them (the editor keeps rendering from memory, which is why the builder always looked fine). Every generation now carries unique class names (a short per-run suffix), with identical styling — you'll see names like `hero__heading-k7f3` in the class manager; the suffix is what makes re-generating the same section twice on one site safe.
* Text colors that lived only on a class inside a dark section are now also written at the element level as insurance, so a heading can no longer fall back to the theme's black text on a dark background when the class channel fails.
* Heading text gets `text-wrap: balance` via a shared class, matching Automatic.css behavior — long headlines no longer strand a single word on the last line at large sizes.
* Padding/margin values carrying a stray `!important` flag are cleaned at paste time (real Automatic.css export data taught the pattern), invented `cursor` keys are stripped from typography settings, and whole-row placeholder blocks that render nothing (e.g. an "invisible logo strip" of empty blocks) are dropped instead of shipping blank space.
* Batch generation prompt laws: every FAQ question gets its answer element, logo/trust strips are real text (brand names, not empty blocks), and badges stay inside the card flow instead of floating out and getting clipped.

= 1.0.27 =
* Fixed generated cards losing their borders and light fills on the live page while still showing them in the Bricks editor: the generator had learned made-up design-system variable names (from its own built-in examples) that no Automatic.css install defines, and an undefined variable inside a border declaration invalidates the entire declaration in the browser — the border silently vanishes (a background falls back to transparent). Every generated color variable now carries a literal fallback at paste time, so the card renders its border and tint even on sites where the variable is missing, and stays pixel-identical where it exists. The same insurance covers naked variables inside custom CSS text — gradients and hover rules in `_cssCustom` — where an undefined variable kills the whole rule the same way (spacing and layout variables are left alone).
* Two malformed shapes the same live payload carried are folded into the form Bricks actually reads: colon-form style keys (`_border:radius`, `_border:width` — the outline button shipped square corners, the tagline shipped no top border) nest into the border group, and a stranded fallback hex placed at the wrong object level is lifted into its variable as the fallback (using the model's own intended color).
* The generator's own examples and rules now teach the real Automatic.css neutral color scale with fallbacks inline, a hard "every var() color carries a literal fallback" law listing the safe vocabulary, and the made-up names never to invent; the no-ACSS mode demands plain hex colors outright. The last unit-suffixed border widths ("0.1rem") that taught an older border-vanishing bug are scrubbed from every example.
* The ready-made template library (which bypasses the repair pipeline) had all 70 of the same undefined variable references fixed at source, with the same fallback semantics.

= 1.0.26 =
* Fixed the "white text in the editor, black on the live page" defect on dark sections (navy heroes, dark footers): a generated heading or text that carried no color of its own now gets an explicit white — with a safe fallback for sites that don't define the design-system variable — the moment it's pasted, so the live page no longer falls back to the theme's dark body color and renders black-on-navy.
* The generator's own examples and rules now teach every heading and text inside a dark background to carry its color directly instead of relying on inheritance from a parent block, so the defect is prevented at the source too — the paste-time pass is the safety net behind it.

= 1.0.25 =
* The thinking-disable speedup now covers Qwen and Kimi too, not just GLM and MiniMax: Qwen / Qwen Token Plan requests send the API's documented `enable_thinking: false` (newer Qwen3.x models think by default), and Moonshot requests send `thinking: disabled` for kimi-k2.6 (which also thinks by default) — so sections finish well inside Cloudflare's ~100-second limit on those providers as well.
* Models where the switch doesn't apply are protected automatically: kimi-k2.7-code (the API rejects `thinking: disabled` there), kimi-k3 and the thinking-only Kimi variants (no off switch), and the third-party models hosted on the Qwen Token Plan endpoints never receive a parameter that doesn't belong to them. The provider table now supports per-model overrides for exactly this.

= 1.0.24 =
* GLM (Zhipu) generation is now dramatically faster: the plugin sends the API's documented `thinking: disabled` switch with every GLM request (GLM / Z.AI Coding entries) plus a 32k output budget — the same pairing MiniMax already uses. Previously GLM 5.2 sections could think for 2+ minutes and get cut off by Cloudflare's ~100-second limit (losing whole sections).

= 1.0.23 =
* Fixed the root cause of Arabic/RTL pages rendering left-to-right: Bricks pastes custom CSS (`_cssCustom`) into the page stylesheet verbatim, so a bare `direction: rtl;` declaration with no selector is invalid CSS and the browser silently drops it. The repair pipeline now rewrites every such value into a complete rule (`.class { direction: rtl; }`) — same fix applied to gradients and hover effects written the same way, which had also been silently dropping.
* Generation prompts now ask for complete CSS rules (selector included) in `_cssCustom` everywhere, matching how real Bricks templates author custom CSS.
* HTTP 524 errors (Cloudflare's ~100-second origin limit) now explain the real cause and the working fixes (faster model, batch mode, or routing the REST endpoint around the proxy) instead of generic wording.

= 1.0.22 =
* Single-section generation now retries once on its own when the AI provider's server rejects a request within seconds (a transient gateway error) — same resilience batch generation got in 1.0.21. Deterministic errors (wrong API key, prompt too short) and slow failures are not re-tried, and pressing Cancel is still instant.
* The Cancel button now actually stops the in-flight single-section request instead of letting it run to completion in the background; a cancelled generation shows "Cancelled" rather than an error.

= 1.0.21 =
* Resilience to provider outages: the planning step of a batch generation and each section generation now retry once on their own when the AI provider's server rejects a request (a transient gateway error no longer kills the whole page); pressing Cancel during a request is still instant.
* Honest error messages: a fast server rejection (a couple of seconds in) is now reported as a transient provider/gateway error — "press Generate again, or switch the model/provider to isolate it" — instead of the old "the server may have cut off a long generation", which only makes sense when a long run was actually interrupted (10s+ keeps that wording).
* When the server answering with an error is a gateway rather than WordPress itself, the first words of its raw response are now included in the error, so the report shows which side failed.

= 1.0.20 =
* RTL text (Arabic pages): Bricks has no "direction" setting and "_direction" controls the flex axis, so a generated "direction: rtl" never worked. Those keys now become a real `direction: rtl` CSS declaration (via _cssCustom) on elements AND classes; flex row/column settings are untouched.
* Fixed-pixel widths on content: an element (or class) wider than a phone/tablet breakpoint — a 640px-wide subtitle, a 900px image — now gets clamped to 100% at exactly the breakpoints it would overflow. Percent/var/calc widths and width-maximums are untouched.
* Generated debris cleanup: empty text placeholders ("Here goes my text"), styled-but-empty boxes whose content was never generated (a blank "Pro" tier column, an empty hero intro), and whole sections that end up with no visible content are dropped before paste — real content embeds (code blocks, dividers, post elements) and deliberate spacers (fixed height or padding, next to real content) are kept.
* Misaligned card rows and timelines: bare text items placed directly into a multi-column grid (year in one column, its title in another, its description in a third) now collapse to one clean column at the widths where the tracks would scatter them. Exact-fit bands (three counters on a 3-column grid) keep their desktop columns.
* Blank phones: whole content clusters or every text item of a section hidden at a phone breakpoint with no burger to show them are un-hidden again — including hides carried by a global class rather than the element.
* Generation prompts: repeated/parallel items (pricing tiers, feature cards) are planned as ONE section with one grid instead of duplicated sections; grid children must be complete card blocks; every element must carry visible content or children that do; image elements always carry a source; content elements never get fixed-pixel widths.

= 1.0.19 =
* Mobile hardening: a breakpoint grid value holding a bare single "1fr" now hardens to "minmax(0, 1fr)" like multi-track values already did — the bare form's automatic minimum is min-content, so one wide card could push the track past the phone viewport.
* ACSS justify/align utilities (justify-content--*, align-items--*, and the flex--justify-*/flex--align-* blends) now materialize into inline Bricks alignment settings with breakpoint variants, so centered/spaced layouts survive on sites without Automatic.css.
* Structural sweep for pasted sections (which run no JavaScript): empty nav-menu elements and provably-empty blocks stealing grid slots are dropped; a button living alone in its own grid cell is hoisted into the nearest card missing a button; a mobile-hidden navigation cluster is un-hidden when its section has no burger to reveal it (burgers are detected by element settings, naming, native nav-menu, or the same pattern carried by a class the element wears); a global class hiding content at base with no show-anywhere key is revealed (covering both id and name references, and deleting redundant breakpoint "none" keys) — invisible FAQ answers were silent content loss.
* Class hygiene: "_exists": false export flags are stripped before paste, and class references the payload never defines are removed (keeping ACSS site tokens and references that spell a defined class name, which the import rewriter resolves later).

= 1.0.18 =
* ACSS-native generation: layouts name Automatic.css utility classes for flex collapse (flex--row + flex--col-l/-m/-s), hide/show (display--{l,m,s}-none, burger pattern) and spacing (gap--{step}), and a deterministic pass materializes every token into plain inline Bricks settings — so generated pages work with AND without Automatic.css installed.
* Materialization is injection-only (never overwrites settings the element already defines), covers the full Bricks breakpoint chain (ACSS l→tablet-portrait+mobile, m→mobile, s→phone), and registers inert marker entries for worn tokens so the Bricks class manager lists them cleanly.
* New "Adapt to Automatic.css (ACSS)" checkbox (Generate tab, Pro): unchecked makes the generator hand-write plain Bricks breakpoint JSON with zero ACSS class ids — for sites not running Automatic.css. Default checked; remembered per browser.
* One-mechanism-per-property rule: when a token owns a responsive behavior, the generator no longer also writes that property's breakpoint keys (doubled mechanisms fight over 1px-off breakpoint boundaries).

= 1.0.17 =
* Batch-generated hero carousels collapsed to an empty-looking frame on phones (single-section generation never uses the slider element, so it never broke): a Bricks slider reads its track height from a separate runtime setting ("height", no underscore) that defaults to 50vh when absent, and every observed generation wrote only the CSS height channel — phones rendered a fixed ~330px track under 480px+ slides. The repair pass now mirrors the intended pixel heights into that runtime setting at every breakpoint.
* Slider boolean settings are on-by-presence in Bricks (isset semantics), so a generated "arrows": false still showed arrows; false-valued slider booleans are now removed (absence is the off state) and the invented "effect" key is renamed to Bricks' "type".
* Blank slides (no children, text or background) are dropped instead of autoplaying as empty frames, and every slide gets element-level position:relative + overflow:hidden when neither the slide nor a class it wears provides the clip — a slide whose layout class failed to attach let its absolute overlays escape the slide and push the whole page sideways on phones.
* The section prompt teaches the slider structure (one block per slide, shared slide class with the clip) and the runtime height channel; the planner prompt now describes mobile behavior in visual terms only and never dictates responsive mechanics, which produced mobile-first hero overrides.
* Review hardening: dead-interaction CSS stripping keeps @media blocks and class-level channels and cleans orphan !important; a lone display:none with a companion show-rule (the burger mechanism) is no longer folded away; slider "auto" heights are stripped before the size cascade so phones inherit the model's tablet value; phone-portrait completion compares group values key-order-insensitively; mobile gutter equalization chains across breakpoints; the overflow-clip scan reads _position breakpoint variants; and the Import-tab demo image is an inline data URI instead of an external test domain.

= 1.0.16 =
* A fake accordion the AI sometimes invents for FAQ sections can never work — a pasted Bricks section runs no JavaScript. Its "display: none" answers leaked visible in a broken half-card layout (defeated by the element's own flex display), its "cursor: pointer" questions promised a toggle that doesn't exist, and its +/− toggle glyph spans rendered as stray icons. Dead-interaction declarations are stripped from custom CSS on text elements, lone toggle glyphs are dropped, and the generator prompt now bans the pattern.
* Slider sections collapsed to empty slides on phones: a slider's slides size from the slider's own height, so breakpoint heights of "auto" shrank the track to nothing. Auto breakpoint heights on slider elements are removed so phones fall back to the base pixel height, and the prompt teaches smaller pixel values instead.
* Missing mobile-portrait overrides now cascade from mobile-landscape: Bricks falls back to the DESKTOP base at phone-portrait width, not to the adjacent breakpoint — a topbar stacked only at mobile-landscape rendered the desktop row on phones (overflowing the page sideways), and a heading's mobile font-size written only at mobile-landscape shipped the desktop h1 to phones. Every style key (and every property of a style group like typography) with a narrower-breakpoint override gets its missing phone-portrait value filled.
* Stacked intro blocks now center their children, not just their text — text-align cannot move a flex-child CTA button, so hero buttons and links that sat glued left under centered text now center via align-items.
* The navbar burger show/hide mechanism the model writes as "display" without the leading underscore never worked (Bricks reads only _display): the burger showed on desktop and the nav links never hid on phones. Those keys now fold into the real _display key at every breakpoint.

= 1.0.15 =
* AI-assisted conversion never actually ran for models that follow the convert prompt's `<<<END>>>` output marker (live-verified: every MiniMax-M3 reply carried it) — the reply ended `}<<<END>>>`, the bare JSON.parse rejected the trailing marker, and every call silently fell back to the deterministic engine. Replies are now parsed with the same extractor the batch path uses (marker/code-fence/multi-document aware, with JSON repair as a second chance); genuinely broken output still falls back to deterministic with a toast.

= 1.0.14 =
* A gradient written as a background color (`_background.color.raw = linear-gradient(...)`) is invalid CSS that browsers drop whole — the section rendered transparent with white text on a white page. Gradients now move to `_cssCustom` as `background-image`, the channel that always works.
* Border widths carrying units ("0.1rem", "2px") render NO border in Bricks' unitless field — this is what shipped the synthwave pricing tiers borderless. They are normalized to unitless px, and the generator prompt no longer teaches a "0.2rem" border width (that line is where the model learned it).
* Style keys nested one brace too deep inside a style group (`_boxShadow`, `_cssCustom`, `_margin` trapped inside `_background`) are lifted to the settings top level where Bricks reads them.
* Invented absolute-position offset keys (`_positionTop`, `_positionRight`) are mapped to the real `_top`/`_right` keys — the hero's decorative blob ignored its offsets entirely.
* Mobile repairs from the A1/A2 live reports: a one-sided-zero padding gutter (desktop flush-column design) is equalized at the stacked breakpoints so stacked text no longer hugs the screen edge; intro/heading blocks center their text on phones.
* A fixed pixel size with narrower-breakpoint overrides now cascades into missing narrower breakpoints — Bricks falls back to the DESKTOP base, not to the adjacent breakpoint, so a 220px waveform with no mobile_portrait override overflowed 375px phones.
* Sections containing absolutely-positioned decorations get an element-level position/overflow clip — class-level clipping proved unreliable on the live page and let decorative blobs push the whole page past the viewport.
* The batch report collapses same-name class conflicts to one line per class name (four "btn--primary defined with different styles" lines for one fact), decorative class-styled divs no longer warn as "empty containers", and JSON parse failures name the exact error character with a context window instead of only head+tail excerpts.
* The pro ticker rotates eight new whole-page briefs condensed from the A1–A8 live-test pack (Chinese section lists, prose briefs with "Note:" lines, retro dark themes, identical buttons, 12-section batches, Most-Popular pricing, multi-column footers, bilingual sections).

= 1.0.13 =
* The license activation input's text color referenced theme tokens that don't exist, so it silently inherited the surrounding page's text color — on a light page behind the dark activation modal, the pasted key was invisible unless you selected it. The input, the key-format hint chip and the footer hints now use the tokens the stylesheet actually defines, each with a literal fallback.

= 1.0.12 =
* A shared class defined with identical styles but keys emitted in a different order is no longer flagged as a "different styles" conflict — the batch report stopped crying wolf on every same-named class.
* Two elements that share one id inside a single section now resolve to the first element when references are rewritten — the same tie-break the id normalizer already used, so two passes can't disagree anymore.
* A batch plan whose section descriptions contain square brackets (e.g. "[Hero] big banner") now parses — the plan extractor used to cut at the first "]" and the whole batch died before section one.
* The batch report prints every error in full (they name the sections missing from your page) and, when warnings are truncated, tells you the full list is in the browser console.
* The GitHub token is now stored encrypted like the API key (values saved by older versions keep working), and update checks remember GitHub API failures for 30 minutes instead of re-requesting on every admin page load.
* License activate/deactivate now require administrator capability; editors see a clear "ask an administrator" message instead of a bare failure.
* The activation response no longer echoes the license server's raw reply or the plaintext key back into the browser.
* License data is never "encrypted" under a fallback key printed in the public source: if wp-config AUTH_KEY is missing, saving refuses instead of pretending.
* Uninstalling the plugin frees the license activation slot on the license server instead of leaving the machine counted against your key forever.

= 1.0.11 =
* A prose brief whose sentences start with "Word:" lines (e.g. "Note: …", "Important: …") is no longer misread as an explicit section list — that skipped the AI planner and silently built the page from throwaway remarks.
* Chinese/Japanese/Korean section names now get distinct per-section class prefixes; previously every such section shared one prefix, so same-named classes merged first-wins and one section could silently inherit another's typography.
* AI-assisted conversion output now runs the same hardening as generation (common-mistake coercion, responsive repair, random id salt, schema validation) — pasting two AI conversions onto one page no longer collides element ids, and invalid output falls back to the deterministic converter instead of shipping raw.
* Batch generation has a working Cancel button: it aborts the in-flight request (browser and server side) and discards the partial page instead of only hiding the progress bar.
* The plugin updater now attaches your saved GitHub token to the update package download, so updates from a private repository actually install instead of failing with "Download failed. Not Found".
* License verification honors the server's per-machine activation flag — a database clone of an activated site no longer keeps Pro forever without occupying an activation slot.
* The masked license key shown in the panel reveals only the last group (was: two of three random groups).
* The panel bundle no longer references a sourcemap that isn't shipped (DevTools 404 on every load).

= 1.0.10 =
* Batch generation reports no longer flag every class reference as "dangling" when the merged page defines the class — a 7-section page previously piled up ~100 false "will have no styling" warnings that buried the real ones.
* Text alignment the model writes as a flat invented key (`_text-align`, `_text-align:<breakpoint>`, `_textAlign`) now folds into the nested `_typography` shape Bricks actually reads — this is what made the footer copyright stay left-aligned on mobile and the coffee hero's text centering not apply.
* An invented `_maxWidth` key is renamed to the real Bricks `_widthMax` (the hero's 900px content cap now applies).

= 1.0.9 =
* Version bump to force a clean asset load: two builds stamped 1.0.8 kept the panel's JavaScript filename identical, so cached copies of the first 1.0.8 build kept loading and the late-1.0.8 fixes below never reached the browser.
* Style keys the model writes one brace too early (at the top level of an element or class instead of inside its settings) are now moved into settings instead of being stripped — this is what restores centered card content in dark-themed sections on mobile.
* The grid gap fallback is now the unitless number Bricks expects ("24", not "24px"), and CSS `flex-direction` maps to the `_direction` key Bricks templates actually use.
* The Import HTML & CSS tab gained a rotating set of one-click example pairs (clicking fills both the HTML and CSS boxes) and an up-front hint that pasting HTML and CSS together is what produces a styled result.

= 1.0.8 =
* Pasting several generated sections onto one page no longer corrupts the layout: every generation now stamps its own random id salt, so element ids from different sections can never collide (sections previously cross-linked and rendered stacked on desktop from the fourth paste on).
* A multi-part reply (e.g. a section requested in two languages) is merged into one complete paste instead of silently keeping only the first half — the Arabic block of a Spanish + Arabic request used to vanish without any error.
* Pricing "Most Popular" tier: keeps the shared card look (no more dark/inverted swap) and the badge is a small pill in flow at the top of the tier — never a floating absolutely-positioned label, and the plan name stays in its card.
* Footer columns are flat again: no per-column boxes or borders — separation comes from the grid gap, ending the mixed boxed/bare footer look.
* FAQ sections default to a simple centered intro above a single-column Q & A list (the sticky intro column is gone), and a defined two-column layout class now attaches to its wrapper instead of being silently dropped (desktop hero renders side-by-side again).
* Parent/child mismatches in generated JSON are reconciled to the parent that actually claims the child (a price tag double-mounted under two cards is repointed), invented top-level keys are stripped, and orphan ACSS grid classes are adopted by the wrapper that needs them.
* New report warnings: a class reference that matches no definition, one dark card among light siblings, and a defined class no element uses.
* Convert no longer requires an API key (the deterministic engine runs in the browser), and a converter crash now surfaces as an error toast instead of a silent no-op.

= 1.0.7 =
* The live-tested pricing/card design rules (every tier is a complete card with plan name, price, feature list and CTA; sibling cards carry identical border/padding/background with a stronger border marking the recommended tier; adjacent columns alternate backgrounds; feature markers written as "✓ text", never hidden elements) are now also taught to the classic single-section generator, phrased without class vocabulary.

= 1.0.6 =
* Single-section generation now shows validation warnings in its report (inconsistent sibling cards, blank containers) — previously only batch generation surfaced them, so a defect could ship behind a green "Done".
* The sibling-card consistency warning no longer misfires on intentional alternating designs (white/shade/white tiers expressed as classes) or duplicated class references, and radius repair now also handles shorthand ("8") and per-breakpoint flat forms.
* The legacy single-section system prompt no longer teaches a flat "_border.radius" key or dotted "_typography." notation that Bricks ignores.

= 1.0.5 =
* Border radius written by the AI as a separate "_border.radius" key is now folded into the nested _border form Bricks actually reads — generated cards, badges and buttons get their rounded corners back instead of silently shipping square.
* Hidden glyph helper elements (stray "✓" / "." fragments the AI sometimes emits for feature markers) are stripped before paste — they previously rendered as floating artifacts below buttons when their hide class failed.
* Feature list markers are now taught as plain text ("✓ Feature name") and the prompt no longer invites pseudo-element CSS keys it used to recommend.

= 1.0.4 =
* Sibling card consistency check: when one card in a row of generated columns misses the shared class its siblings all carry (the class that holds the border/background), the report now names that card as a warning instead of shipping a visually inconsistent row.

= 1.0.3 =
* Footer sections are now generated multi-column on desktop (brand + link columns + contact) with alternating white/gray backgrounds and a copyright bar — previously a failed-then-retried footer could compact into a single stacked column; the retry instruction now explicitly forbids compacting layout into a stack.
* Pricing tiers: every tier is generated as a complete card (plan name, price, feature list, CTA), and sibling columns/tiers alternate backgrounds (white / light gray / white) so each block reads separately.
* A section element that would render as a blank box (no children, no text, no media) is now flagged in the report warnings instead of silently shipping an empty column.

= 1.0.2 =
* Layout fix: multi-column sections (pricing tiers, feature grids) no longer stack vertically on desktop when the AI writes a column-flow direction at the base — the flow is straightened to row and mobile stacking keys are injected in the same pass.
* A single-track "1fr" base no longer silently vetoes ACSS grid class materialization (the class the AI named wins for desktop columns; deliberate var()/calc() values are still respected).
* AI output that fails to parse is no longer a bare "JSON parse failed": the error carries head+tail excerpts of the raw response (full text in the browser console), so the failure is diagnosable and reportable.

= 1.0.1 =
* Robustness fix: when the AI's JSON merges repeated blocks (feature cards, pricing columns) into one object, the page used to fail validation with orphan-element errors — the merge is now detected and repaired deterministically, so the section generates successfully.
* ACSS utility grid classes (e.g. grid--auto-3) keep their site-class binding in single-section generation, and element labels that drifted into settings are lifted back to the element.

= 1.0.0 =
* Initial release.
* Convert HTML/CSS to native Bricks Builder elements with one click.
* AI-generate Bricks sections from plain-language prompts with 32 bring-your-own-key providers (OpenAI, Anthropic, OpenRouter, DeepSeek, GLM, MiniMax, MiniMax Token Plan, Qwen, Gemini, Groq, xAI, Mistral, Moonshot AI, and more).
* Deterministic responsive repair on every generated section: desktop-first settings (Bricks base = desktop layout), tablet/mobile collapse keys, and minmax(0, 1fr) grid-track hardening.
* Automatic.css (ACSS) utility grid classes: the generator names the layout on multi-column wrappers (e.g. grid--auto-3) and the plugin materializes it into full responsive grid settings — verified against the ACSS plugin's own CSS.
* Curated template library of ready-made ACSS sections to insert and restyle.
* API key stays yours: stored in your browser's localStorage (or a server-side encrypted global key), sent only to the AI provider you choose.
