// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
//
// Compile-time build flag. vite `define` replaces BP_LITE statically:
//   - full build → false (all features)
//   - lite build (build-wp-plugin-lite.sh, BP_LITE=true) → true (no batch,
//     no license UI, evenly-sampled template gallery)
// Declaring it here keeps tsc happy; the runtime value never exists.

declare const BP_LITE: boolean | undefined;
