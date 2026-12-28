# Bricks Likeme Lite

**GPL-2.0-or-later WordPress plugin for Bricks Builder** — generate Bricks v2 sections with semantic BEM classes and fluid CSS variables using your own AI key (BYOK), or convert HTML/CSS & reference screenshots into native editable Bricks elements.

- **Website:** [brickslikeme.com](https://brickslikeme.com)
- **Features & Install Guide:** [brickslikeme.com/features#install](https://brickslikeme.com/features#install)
- **Direct Zip Download:** [brickslikeme.com/download/lite](https://brickslikeme.com/download/lite)
- **WordPress.org submission package (v1.0.42-lite):** [releases/bricks-likeme-1.0.42-lite.zip](releases/bricks-likeme-1.0.42-lite.zip)
- **Support:** `support@brickslikeme.com`

---

## Key Features (Free Forever in Lite)

- **Built-in Fluid Design System (No External CSS Framework Required):** Ships a lightweight zero-specificity (`:where()`) fluid `clamp()` token layer (320px–1280px) so generated sections work cleanly on a blank Bricks install — and automatically yields if your site already uses ACSS or Core Framework. Scoped, salted BEM class names prevent Global Class collisions.
- **HTML / CSS / JS → Native Bricks (Zero API Key Needed):** Paste raw HTML, CSS, or Tailwind markup and convert it deterministically into real, editable Bricks containers, headings, buttons, and responsive global classes in milliseconds.
- **Screenshot / Reference Image → Bricks:** Drop a Figma export or reference screenshot next to your prompt to build editable Bricks sections mapped to BEM classes and fluid CSS variables.
- **AI Generate (32 BYOK Providers):** Bring your own API key — **OpenAI, Anthropic, Gemini, DeepSeek, OpenRouter, GLM, MiniMax, Qwen** and many more (including coding-plan endpoints) — pay your provider directly, with zero monthly subscription or token markup.
- **40 Curated Fluid Templates:** Ready-to-paste, mobile-safe Bricks sections with live search.
- **Day / Night Mode & Token Cost Tracker:** Switch panel themes anytime and monitor token spend per generation.
- **GPL-2.0-or-later:** Readable, un-obfuscated PHP with zero hidden telemetry.

---

## Requirements

- **WordPress:** 5.8+
- **PHP:** 7.4+
- **Theme:** Bricks Builder 1.9+
- **HTTPS:** Recommended (required by browsers for one-click clipboard paste inside the Bricks canvas)

---

## Installation

### Option 1: Upload Zip in WordPress Admin (Recommended)

1. Download the latest `bricks-likeme-1.0.42-lite.zip` from [brickslikeme.com/download/lite](https://brickslikeme.com/download/lite) or the [Releases](https://github.com/owenwei888-boop/bricks-likeme-lite/releases) page.
2. In WordPress Admin, go to **Plugins → Add New → Upload Plugin**.
3. Choose the `.zip` file, click **Install Now**, then **Activate**.

### Option 2: Git Clone (Developers)

Clone directly into your WordPress plugins directory as `bricks-likeme`:

```bash
cd wp-content/plugins
git clone https://github.com/owenwei888-boop/bricks-likeme-lite.git bricks-likeme
```

Then activate **Bricks Likeme** in **WP Admin → Plugins**.

---

## Quick Setup & Usage

1. **HTML/CSS → Bricks (No API Key Required):**
   - Open any page in **Bricks Builder** and click the **Bricks Likeme** icon in the editor toolbar.
   - Switch to **Import HTML & CSS**, paste your HTML/CSS, and click **Convert** → paste into the Bricks canvas (`Ctrl+V` / `Cmd+V`).
2. **AI Section Generation & Screenshot → Bricks (BYOK):**
   - In the panel, click **Configure** (or visit **WP Admin → Settings → Bricks Likeme**).
   - Select your provider (any of the 32 supported providers), paste your API key, click **Sync models**, and **Save**.
   - Type a section description (and optionally attach a reference screenshot), then click **Generate** and paste into Bricks.

---

## Upgrading from Lite to Pro

Looking for **whole-page Batch Generate** (generate 8–10+ sections in one pass into a single merged payload) and **all 87+ cloud templates**? See [brickslikeme.com/lite-upgrade](https://brickslikeme.com/lite-upgrade).

When upgrading from Lite to Pro:
1. Go to **WP Admin → Plugins**, click **Deactivate → Delete** on Bricks Likeme Lite (clears cached panel assets cleanly; re-enter your AI key afterward).
2. Upload your Pro zip from [license.brickslikeme.com/account](https://license.brickslikeme.com/account), activate, and enter your license key in the Bricks Likeme panel.

---

## Source Code

The unminified source for the compiled editor panel (`assets/js/editor-panel.js`) lives in [`source/`](source/) — the TypeScript/React packages `packages/core` and `packages/ui-react`. The PHP code at the repository root is already unminified. Everything is licensed under **GPL-2.0-or-later**.

---

## License & Trademarks

- Licensed under **GPL-2.0-or-later**.
- Not affiliated with or endorsed by BricksBuilder Ltd. "Bricks" is a trademark of its respective owner.
