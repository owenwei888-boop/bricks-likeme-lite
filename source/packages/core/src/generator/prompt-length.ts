/**
 * Effective prompt length with CJK characters counted double.
 *
 * The submit guards compare prompts against a threshold tuned for English
 * ("at least 10 characters"), but a meaningful Chinese prompt is routinely
 * 6-8 characters — "生成类似的结构" is 7 UTF-16 code units and was rejected
 * as too short, with the only feedback a 4-second toast that users read as
 * "the button did nothing". Counting every CJK code point as 2 puts that
 * prompt at 14 and lets it through, while a 3-character Chinese prompt
 * still fails (6 < 10).
 */

// CJK radicals + unified ideographs (incl. ext A), kana, Hangul jamo +
// syllables, compat ideographs, fullwidth forms (！？： etc.).
const CJK = /[ᄀ-ᇿ⺀-鿿ꥠ-ꥼ가-힯豈-﫿＀-￯]/;

/** Sum of code points, each CJK character contributing 2. */
export function effectivePromptLength(s: string): number {
  let n = 0;
  for (const ch of s) n += CJK.test(ch) ? 2 : 1;
  return n;
}

/** Minimum effective length Generate requires before it will run. A
 * reference image carries the design spec, so the text only has to express
 * intent (≥ 4 — e.g. "照着做") instead of describing the section (≥ 10). */
export function minPromptLength(hasReferenceImage = false): number {
  return hasReferenceImage ? 4 : 10;
}

export function isPromptTooShort(prompt: string, hasReferenceImage = false): boolean {
  return effectivePromptLength(prompt.trim()) < minPromptLength(hasReferenceImage);
}
