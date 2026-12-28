// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.

// One-click HTML+CSS example pairs for the Import tab's ticker (2026-09-01
// user request). Every pair here is VERIFIED against the deterministic
// converter by core's tests/converter/integration.test.ts ("UI example
// pairs") — the HTML and CSS below must stay byte-compatible with those
// tests, or the example ships broken. Pairs deliberately stick to selectors
// and properties the converter maps (class selectors, display/gap/padding/
// border/background, no var(), no media queries).
export interface ImportExample {
  label: string;
  html: string;
  css: string;
}

export const IMPORT_EXAMPLES: ImportExample[] = [
  {
    label: 'Two-column hero with image and CTA button',
    html: `<section class="hero">
  <div class="hero-copy">
    <h1>Ship your site faster</h1>
    <p>A focused toolkit that stays out of your way.</p>
    <a class="btn" href="#start">Get started</a>
  </div>
  <div class="hero-media">
    <img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='640' height='480'%3E%3Crect width='100%25' height='100%25' fill='%232563eb'/%3E%3C/svg%3E" alt="Product screenshot">
  </div>
</section>`,
    css: `.hero { display: flex; gap: 48px; align-items: center; padding: 96px 32px; }
.hero-copy { max-width: 560px; }
.btn { display: inline-flex; padding: 14px 32px; border-radius: 8px; background: #2563eb; color: #ffffff; font-weight: 600; }`,
  },
  {
    label: 'Feature grid with 3 bordered cards',
    html: `<section class="features">
  <h2>Everything you need</h2>
  <div class="feature-grid">
    <div class="feature-card">
      <h3>Fast</h3>
      <p>Built for speed from day one.</p>
    </div>
    <div class="feature-card">
      <h3>Secure</h3>
      <p>Safety on by default.</p>
    </div>
    <div class="feature-card">
      <h3>Simple</h3>
      <p>No setup required.</p>
    </div>
  </div>
</section>`,
    css: `.features { padding: 80px 32px; }
.feature-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; }
.feature-card { padding: 32px; border: 1px solid #e5e7eb; border-radius: 12px; }`,
  },
  {
    label: 'Dark CTA banner with button',
    html: `<section class="cta">
  <h2 class="cta-title">Start today</h2>
  <p class="cta-sub">Free for 14 days. No credit card required.</p>
  <a class="btn" href="#signup">Create account</a>
</section>`,
    css: `.cta { text-align: center; padding: 64px 32px; background: #0f172a; }
.cta-title { color: #ffffff; font-size: 36px; }
.cta-sub { color: #cbd5e1; font-size: 18px; }
.btn { display: inline-flex; padding: 14px 32px; border-radius: 8px; background: #2563eb; color: #ffffff; font-weight: 600; }`,
  },
];
