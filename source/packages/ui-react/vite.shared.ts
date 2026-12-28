// packages/ui-react/vite.shared.ts
// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
// Shared Vite machinery for the IIFE (browser-loadable) and ESM (desktop-importable) builds.

// Node-only packages that core's CJS bundle statically imports. In the browser build,
// these are stubbed to empty objects so the IIFE wrapper doesn't throw ReferenceError
// when the bare identifier (e.g., `Jimp`) isn't on window.
const NODE_ONLY_PACKAGES = [
  'jimp', 'pngjs', 'file-type', 'strtok3', 'token-types',
  'buffer-crc32', 'exif-parser', 'bmp-js', 'utif',
  'fs', 'path', 'os', 'crypto', 'stream', 'util', 'zlib',
  'http', 'https', 'url', 'net',
];

/**
 * Intercept imports of Node-only packages and replace with empty stubs.
 * Without this, Vite either (a) externalizes them (IIFE throws ReferenceError
 * because the bare identifier isn't on window) or (b) bundles 700KB of jimp
 * cruft that never runs in the browser.
 *
 * Also intercepts the resize-node module path directly for belt-and-suspenders
 * safety.
 */
export const stubNodeImageResizePlugin = {
  name: 'stub-node-image-resize',
  enforce: 'pre' as const,
  resolveId(source: string, importer: string | undefined) {
    // 1. Catch resize-node imports from the resize dispatcher
    const isResizeNode =
      source.includes('resize-node') &&
      (source.endsWith('.js') || source.endsWith('.ts') || !source.includes('.'));
    const importerIsResize = importer && importer.replace(/\\/g, '/').includes('image/resize.');
    if (isResizeNode && importerIsResize) {
      return '\0virtual:empty-node-resize';
    }

    // 2. Catch direct imports of Node-only packages (bare specifiers)
    //    Vite may try to resolve 'jimp', 'pngjs', etc. from node_modules.
    //    Intercept BEFORE resolution and return a virtual stub.
    const bareMatch = source.match(/^(@?[\w/-]+)$/);
    if (bareMatch && NODE_ONLY_PACKAGES.includes(source)) {
      return `\0virtual:stub:${source}`;
    }

    // 3. Catch subpath imports like 'file-type/core' or '@jimp/custom'
    for (const pkg of NODE_ONLY_PACKAGES) {
      if (source === pkg || source.startsWith(pkg + '/')) {
        return `\0virtual:stub:${pkg}`;
      }
    }

    return null;
  },
  load(id: string) {
    if (id === '\0virtual:empty-node-resize') {
      return 'export const resizeToBase64 = async () => { throw new Error("Node resize unavailable in browser build"); };';
    }
    // Return an ES module with a Proxy default export so any property access
    // returns a no-op function instead of crashing.
    if (id.startsWith('\0virtual:stub:')) {
      const pkg = id.replace('\0virtual:stub:', '');
      return `
        const noop = () => {};
        const handler = { get: () => noop };
        const stub = new Proxy({}, handler);
        export default stub;
        export { stub as ${pkg.replace(/[^a-zA-Z0-9]/g, '_')} };
      `;
    }
    return null;
  },
};

/**
 * Externalized deps that ARE available as browser globals (loaded via separate
 * <script> tags in WP plugin context) or resolved by the desktop renderer.
 */
export const SHARED_EXTERNALS = [
  'react', 'react-dom',
];
