# Bricks Likeme — Source Code

This directory contains the human-readable, unminified source for the compiled editor panel
shipped in `assets/js/editor-panel.js` (and its version-pinned twin). License: GPL-2.0-or-later.

## Layout

- `packages/core/` — shared TypeScript library: HTML/CSS to Bricks converter, Bricks JSON schema
  validation, AI prompt and generation pipeline, provider adapters.
- `packages/ui-react/` — React 18 editor panel mounted inside the Bricks builder.
- `scripts/trim-template-library.cjs` — trims the bundled template library to the 39 templates
  included in the free Lite build.

The PHP side of the plugin is not minified and lives at the repository root
(`bricks-likeme.php`, `includes/`).

## Build

Requirements: Node.js 18+ and pnpm 8.

```bash
cd source
pnpm install
pnpm --filter @bricks-likeme/core build
pnpm --filter @bricks-likeme/ui-react build
```

The public distribution bundle is produced from `packages/ui-react/vite.lite.config.ts`
(`BP_LITE=true`, staged with the trimmed template library).
