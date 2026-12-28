import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { stubNodeImageResizePlugin, SHARED_EXTERNALS } from './vite.shared';

// 1.0.42 (Anti-Crack Layer 2): strip all 88 Pro template JSON payloads out of
// the Pro WP IIFE bundle (dist/bricks-likeme-panel.js). Activated Pro installs
// load the catalog from the authenticated cloud proxy (/pro/templates).
// Lite builds use vite.lite.config.ts (never this alias) and keep 40 local
// free-trial templates; vitest uses vitest.config.ts and keeps the full fixture.
const PRO_CLOUD_TEMPLATES = resolve(__dirname, 'src/lib/template-library.pro-cloud.ts');
const proCloudTemplatesPlugin = {
  name: 'pro-cloud-templates',
  enforce: 'pre' as const,
  resolveId(source: string) {
    if (process.env.BP_LITE === 'true') return null;
    if (/(?:^|[\\/])lib[\\/]template-library(?:\.(?:js|ts))?$/.test(source)) {
      return PRO_CLOUD_TEMPLATES;
    }
    return null;
  },
};

// Two outputs, produced by two vite build invocations:
//   1. dist/bricks-likeme-panel.js (IIFE) — for the WP plugin consumer that
//      loads via a <script> tag in the Bricks editor iframe. React/ReactDOM
//      come from local UMD vendor scripts and are kept external (globals).
//      Exposes the bundle on `window.BricksLikemeUI`.
//   2. dist/index.js (ESM) — for the desktop renderer / external ESM consumers
//      that do `import { AITab } from '@bricks-likeme/ui-react'`.
//      Selected via `vite build --config vite.esm.config.ts`.
// Vite's lib mode does NOT accept multiple entries when IIFE is one of the
// formats, so two configs are required.
// @bricks-likeme/core is bundled inline so each output is self-contained.
// Classic JSX runtime (React.createElement) avoids the react/jsx-runtime external.
//
// TypeScript declarations (dist/index.d.ts) are emitted by a separate
// `tsc --emitDeclarationOnly` step wired into the `build` npm script.
//
// The stub-node-image-resize plugin and SHARED_EXTERNALS list live in
// vite.shared.ts so the IIFE and ESM configs stay in sync.
export default defineConfig({
  plugins: [
    proCloudTemplatesPlugin,
    react({ jsxRuntime: 'classic' }),
    stubNodeImageResizePlugin,
  ],
  define: {
    // In library mode (IIFE), Vite doesn't auto-replace process.env.NODE_ENV.
    // React's bundled code + react-dom/client stub reference `process` at
    // module-eval time → ReferenceError in browser. Hard-replace to 'production'.
    'process.env.NODE_ENV': JSON.stringify('production'),
    'process.env': '{}',
    'process.platform': JSON.stringify('browser'),
    'process.version': JSON.stringify(''),
    'process.versions': '{}',
    // Lite build flag (WP.org variant). build-wp-plugin-lite.sh sets
    // BP_LITE=true in the env; everything else gets the full panel.
    // Replaced statically so rollup dead-code-eliminates the gated branches.
    BP_LITE: JSON.stringify(process.env.BP_LITE === 'true'),
  },
  build: {
    lib: {
      entry: {
        'bricks-likeme-panel': 'src/index.ts',
      },
      formats: ['iife'],
      fileName: () => 'bricks-likeme-panel.js',
      name: 'BricksLikemeUI',
    },
    rollupOptions: {
      external: SHARED_EXTERNALS,
      output: {
        globals: {
          react: 'React',
          'react-dom': 'ReactDOM',
        },
        assetFileNames: (asset) => (asset.name?.endsWith('.css') ? 'bricks-likeme-panel.css' : asset.name!),
      },
    },
    cssCodeSplit: false,
    sourcemap: true,
    // First build empties dist; second build (esm) must NOT empty it.
    emptyOutDir: true,
    minify: 'esbuild',
  },
});
