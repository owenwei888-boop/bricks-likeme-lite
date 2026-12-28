import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { stubNodeImageResizePlugin, SHARED_EXTERNALS } from './vite.shared';

// LITE build config (build-wp-plugin-lite.sh). Lives INSIDE packages/ui-react
// so 'vite'/plugins resolve from the workspace node_modules; `root` is the
// staged source copy (trimmed template library), set by the build script via
// the CLI positional arg. Same define as vite.config.ts plus BP_LITE=true.
export default defineConfig({
  root: process.env.BP_LITE_ROOT,
  // The staged root has no node_modules: map workspace deps back to the real
  // packages so imports resolve without touching the repo's src (only the
  // staged template-library.ts differs — everything else is identical code).
  resolve: {
    alias: {
      '@bricks-likeme/core': resolve(__dirname, '../core/src/index.ts'),
    },
  },
  plugins: [
    react({ jsxRuntime: 'classic' }),
    stubNodeImageResizePlugin,
  ],
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    'process.env': '{}',
    'process.platform': JSON.stringify('browser'),
    'process.version': JSON.stringify(''),
    'process.versions': '{}',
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
      // Function form: the staged root has no node_modules, so bare-subpath
      // imports ('react-dom/client') can't resolve to be matched against the
      // string array — match the specifier directly instead.
      external: (id) => SHARED_EXTERNALS.some((e) => id === e || id.startsWith(e + '/')),
      output: {
        globals: {
          react: 'React',
          'react-dom': 'ReactDOM',
          'react-dom/client': 'ReactDOM', // subpath import: same UMD global
        },
        assetFileNames: (asset) => (asset.name?.endsWith('.css') ? 'bricks-likeme-panel.css' : asset.name!),
      },
    },
    cssCodeSplit: false,
    sourcemap: true,
    emptyOutDir: true,
    minify: 'esbuild',
  },
});
