import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { unlinkSync, existsSync } from 'node:fs';
import { stubNodeImageResizePlugin, SHARED_EXTERNALS } from './vite.shared';

// ESM companion build for `vite build --config vite.esm.config.ts`.
// Emits dist/index.js (ESM) for external ESM consumers such as the desktop
// renderer. Must NOT empty the out dir — the IIFE build already wrote
// dist/bricks-likeme-panel.{js,css,map}.
//
// CSS is intentionally suppressed here: the IIFE build emits the canonical
// dist/bricks-likeme-panel.css. The ESM build would otherwise emit a duplicate
// dist/style.css (Vite's default asset name for a single-entry lib build).
// We delete it in writeBundle.
//
// Plugin + externals list are imported from vite.shared.ts so the IIFE and
// ESM configs stay in sync.
export default defineConfig({
  plugins: [
    react({ jsxRuntime: 'classic' }),
    stubNodeImageResizePlugin,
    {
      // Vite emits both bricks-likeme-panel.css and style.css for the second build.
      // We canonicalize to bricks-likeme-panel.css by deleting the stray one.
      name: 'drop-stray-css',
      writeBundle() {
        const stray = resolve(__dirname, 'dist', 'style.css');
        try {
          if (existsSync(stray)) unlinkSync(stray);
        } catch {
          /* swallow — best-effort cleanup */
        }
      },
    },
  ],
  define: {
    // Keep in sync with vite.config.ts — the lite flag must exist in BOTH
    // configs or the ESM build crashes on the undeclared identifier. The
    // desktop ESM consumer never sets BP_LITE, so it always gets 'false'.
    BP_LITE: JSON.stringify(process.env.BP_LITE === 'true'),
  },
  build: {
    lib: {
      entry: {
        index: 'src/index.ts',
      },
      formats: ['es'],
      fileName: () => 'index.js',
    },
    rollupOptions: {
      external: SHARED_EXTERNALS,
    },
    cssCodeSplit: false,
    sourcemap: true,
    emptyOutDir: false,
    minify: 'esbuild',
  },
});
