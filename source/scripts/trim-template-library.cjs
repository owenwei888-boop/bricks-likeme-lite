#!/usr/bin/env node
// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
//
// Build-time lite trim: rewrite template-library.ts keeping only the first N
// templates per category (same sampling as the runtime sampleForLite in
// TemplateGallery.tsx, but applied to the SOURCE so the dropped templates'
// JSON never enters the bundle at all — ~280KB raw / ~40KB gzip saved).
// Called by build-wp-plugin-lite.sh on a STAGED copy of the ui-react source;
// the repo copy keeps all 87 templates. Usage:
//   node scripts/trim-template-library.cjs <file.ts> [perCategory=2]
const fs = require('fs');
const path = process.argv[2];
const perCat = parseInt(process.argv[3] || '2', 10);
const src = fs.readFileSync(path, 'utf8');
const lines = src.split('\n');
const starts = [];
lines.forEach((l, i) => { if (l === '  {') starts.push(i); });
if (starts.length === 0) { console.error('FAIL: no template blocks found'); process.exit(1); }
const endArr = lines.findIndex(l => l === '];');
// find the array opening line (should be 'export const TEMPLATE_LIBRARY... = [')
const arrOpen = lines.findIndex((l, i) => i < starts[0] && /TEMPLATE_LIBRARY[^=]*=\s*\[\s*$/.test(l));
if (arrOpen < 0 || endArr < 0) { console.error('FAIL: array boundaries not found'); process.exit(1); }
const blocks = [];
for (let k = 0; k < starts.length; k++) {
  const from = starts[k];
  const to = k + 1 < starts.length ? starts[k + 1] : endArr;
  blocks.push(lines.slice(from, to)); // includes trailing blank line before next '  {'
}
const seen = new Map(); const kept = [];
for (const b of blocks) {
  const text = b.join('\n');
  const cat = text.match(/"category":\s*"([^"]+)"/);
  const c = cat ? cat[1] : '?';
  const n = seen.get(c) || 0;
  if (n >= perCat) continue;
  seen.set(c, n + 1); kept.push(b);
}
if (kept.length === 0) { console.error('FAIL: sampling kept nothing'); process.exit(1); }
// trailing separator handling: original last block may end with '  }' + newline;
// ensure kept blocks join cleanly: each block except last should end with '},'
const norm = kept.map((b, i) => {
  let b2 = b.slice();
  while (b2.length && b2[b2.length - 1].trim() === '') b2.pop(); // drop trailing blank lines
  return b2;
});
const out = lines.slice(0, starts[0])
  .concat(...norm.map((b, i) => {
    const copy = b.slice();
    if (i < norm.length - 1 && copy[copy.length - 1].trim() === '}') copy[copy.length - 1] = '  },';
    return copy.concat(['']);
  }))
  .concat(lines.slice(endArr)); // '];' onward untouched
fs.writeFileSync(path, out.join('\n'));
console.log('kept ' + kept.length + ' of ' + blocks.length + ' templates across ' + seen.size + ' categories');
