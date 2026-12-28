// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.

/**
 * String-aware JSON repair. Every transform runs on a character scan that
 * skips double-quoted string spans, so JSON *content* is never mangled:
 *   - URLs ("https://…") survive // comment stripping
 *   - apostrophes in text ("Don't") survive quote conversion
 * The naive regex version destroyed both (verified: `{"a":"https://x"}` →
 * `{"a":"https:}`), which is worse than not repairing at all.
 */
export function repairJSON(input: string): string {
  // Collapse a doubled quote before a property name. Must run FIRST —
  // before escapeInnerQuotes turns the stray quote into content.
  let s = collapseDoubledKeyQuotes(input);

  // Escape double quotes inside string values that are not structural
  // closings (and raw control chars). Must run FIRST: an unescaped quote
  // makes every later pass misjudge where strings end.
  s = escapeInnerQuotes(s);

  // Strip JS-style line + block comments, only outside strings.
  s = stripComments(s);

  // Close braces the model dropped mid-stream (2.0.5.8). Must run before the
  // comma/bracket passes — the inserted `}` changes their scope decisions.
  s = closeDroppedBraces(s);

  // Convert single-quoted KEY/VALUE delimiters to double quotes — string-aware
  // (see convertSingleQuotes). Runs after escapeInnerQuotes so string spans
  // are already well-formed.
  s = convertSingleQuotes(s);

  // Remove trailing commas (outside strings).
  s = stripTrailingCommas(s);

  // Drop closers that contradict the open-scope stack (stray `]`/`}` from
  // the model). Must run before balanceBrackets, whose best-effort pop on
  // a mismatch would otherwise compute the wrong tail closers.
  s = dropMismatchedClosers(s);

  // Balance unclosed brackets with a type stack: an unclosed `[` needs a
  // `]`, not another `}` (the old depth counter appended `}` for both,
  // producing `{"a":[{"b":1}}` — still invalid).
  s = balanceBrackets(s);

  return s;
}

/** Collapse a doubled quote before a property name.
 *
 *  Fingerprint (3× in the 2026-08-30 MiniMax-M3 corpus, identical shape):
 *  `,""_padding:mobile_portrait":` — the property-name opening quote is
 *  emitted twice. JSON.parse fails with "Expected ':' after property name"
 *  because `""` scans as an empty string value. The pass only fires OUTSIDE
 *  strings (scan-tracked), only right after `,` or `{` (a key position),
 *  and only when the second quote opens something that looks like a key
 *  (`"ident"` + `:`). Without it, escapeInnerQuotes rescues the document
 *  structurally but leaves the key mangled as `"_padding:mobile_portrait`
 *  (leading quote baked into the name), silently dropping that responsive
 *  override in Bricks. */
function collapseDoubledKeyQuotes(input: string): string {
  let out = '';
  let inString = false;
  let escape = false;
  let lastNonWs = '';
  let i = 0;
  const keyAhead = (pos: number) => /^"[\w.:-]+"\s*:/.test(input.slice(pos, pos + 80));
  while (i < input.length) {
    const ch = input[i]!;
    if (escape) { escape = false; out += ch; i++; continue; }
    if (inString) {
      if (ch === '\\') escape = true;
      else if (ch === '"') { inString = false; lastNonWs = '"'; }
      out += ch;
      i++;
      continue;
    }
    if (ch === '"') {
      if (
        input[i + 1] === '"' &&
        (lastNonWs === ',' || lastNonWs === '{') &&
        keyAhead(i + 1)
      ) {
        // Spurious quote — drop it; the scan resumes at the real key quote.
        i++;
        continue;
      }
      inString = true;
      out += ch;
      i++;
      continue;
    }
    if (!/\s/.test(ch)) lastNonWs = ch;
    out += ch;
    i++;
  }
  return out;
}

/** Escape unescaped double quotes inside string values.
 *
 *  `JSON.parse` failing with "Expected ':' after property name" is the
 *  fingerprint of an embedded quote: in `"label":"Blog "Hero" Section"` the
 *  quote before Hero closes the value early, `"Hero"` then scans as the next
 *  property name, and the parser demands a colon after it. LLMs produce
 *  these constantly in CSS/HTML values (`content: "★"`, `url("…")`,
 *  `<a href="…">`).
 *
 *  Heuristic: a `"` inside a string is only trusted as the closing quote
 *  when the next non-whitespace char is structural (`:` `,` `}` `]`) AND the
 *  token after THAT looks legal for that position (`"key":` must be followed
 *  by a value, a `,` by a new key or `}`/`]`, a closing brace by `,`/`}`/`]`/
 *  EOF). The second look-ahead matters because of cases like
 *  `"font-family": "Inter", sans-serif"` — the quote after Inter is followed
 *  by `,` (structural!) but by ` sans-serif` after it (not a new key), so it
 *  is content, not a close. Everything not provably a close gets escaped.
 *  Raw newlines / tabs inside strings are escaped too (JSON.parse rejects
 *  control chars).
 *  Fails LOUD, not wrong: when the heuristic guesses wrong the output stays
 *  unparseable and the caller still reports an error — it never silently
 *  mangles a valid document, because valid documents only ever have
 *  closings followed by legal tokens.
 */
function escapeInnerQuotes(input: string): string {
  let out = '';
  let inString = false;
  let escape = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      continue;
    }
    if (escape) { escape = false; out += ch; continue; }
    if (ch === '\\') { escape = true; out += ch; continue; }
    if (ch === '"') {
      if (quoteCloses(input, i)) {
        inString = false;
        out += ch;
      } else {
        out += '\\"';
      }
      continue;
    }
    if (ch === '\n') { out += '\\n'; continue; }
    if (ch === '\r') { out += '\\r'; continue; }
    if (ch === '\t') { out += '\\t'; continue; }
    out += ch;
  }
  return out;
}

/** Convert single-quoted KEY/VALUE delimiters to double quotes.
 *
 *  A `'` is only converted when ALL of these hold:
 *    1. it sits OUTSIDE a double-quoted string (ScanState-tracked),
 *    2. the last non-whitespace char before it is a delimiter (`{ [ , :`)
 *       or it opens the document — prose apostrophes ("Don't") never match,
 *    3. its span is cleanly closed by an unescaped `'`,
 *    4. the char after the closing `'` (after whitespace) is structural.
 *
 *  The previous whole-document regex ignored rule 1: inside a code sample
 *  embedded in a string value (`greet({ first: 'Ada', last: 'Lovelace' })`)
 *  the `'Ada'` sits after `: ` and before `,` — a perfect structural match —
 *  so it was converted to `"Ada"`, injecting a RAW `"` into the enclosing
 *  JSON string, closing it early, and surfacing as
 *  `Expected ',' or '}' after property value` (user corpus 2026-08-30,
 *  position 5671). The scan keeps such spans untouched: they are content,
 *  not delimiters. Inner `"` in a converted span is escaped on the way out. */
function convertSingleQuotes(input: string): string {
  let out = '';
  const state: ScanState = { inString: false, escape: false };
  let lastNonWs = ''; // last non-whitespace char seen OUTSIDE strings
  let i = 0;
  while (i < input.length) {
    const ch = input[i]!;
    if (step(state, ch)) { out += ch; i++; continue; }
    if (ch === "'" && (lastNonWs === '' || '{[,:'.includes(lastNonWs))) {
      // Candidate delimiter — scan the span body: ([^'\] | \.)*
      let j = i + 1;
      let inner = '';
      while (j < input.length && input[j] !== "'") {
        if (input[j] === '\\' && j + 1 < input.length) { inner += input[j]! + input[j + 1]!; j += 2; continue; }
        if (input[j] === '"') inner += '\\"'; // bare inner double quote — escape on the way out
        else inner += input[j]!;
        j++;
      }
      if (j < input.length) {
        // Closed — check the lookahead: \s* then one of , } ] :
        let k = j + 1;
        while (k < input.length && /\s/.test(input[k]!)) k++;
        if (k < input.length && ',}]:'.includes(input[k]!)) {
          out += '"' + inner + '"';
          lastNonWs = '"';
          i = j + 1;
          continue;
        }
      }
    }
    if (!/\s/.test(ch)) lastNonWs = ch;
    out += ch;
    i++;
  }
  return out;
}

/** Does the quote at input[i] close its string? Two-token lookahead:
 *  the char after the quote (after trivia) must be structural, and the char
 *  after THAT (after trivia) must be a legal continuation for that structure.
 *  "Trivia" includes JS comments — `{"a": /* c *\/ 1}` has a comment between
 *  the colon and its value, and without skipping it the key's closing quote
 *  looks non-structural and gets wrongly escaped. */
function quoteCloses(input: string, i: number): boolean {
  const len = input.length;
  const j = skipTrivia(input, i + 1);
  const c = input[j];
  if (c === undefined) return true; // truncated tail — treat as close
  const k = skipTrivia(input, j + 1);
  const v = input[k];
  if (c === ':') {
    // "key": must be followed by a value start
    return v === undefined || v === '"' || v === '{' || v === '[' || v === '-' || /[0-9tfn]/.test(v!);
  }
  if (c === ',') {
    // "value", must be followed by a new key (object) or a value /
    // close (array). Scalars matter: ["Inter", 2] — a comma in an array
    // is followed by a number/bool/null, and excluding them mangles the
    // string's real closing quote.
    return v === undefined || v === '"' || v === '{' || v === '[' || v === '}' || v === ']'
      || v === '-' || /[0-9tfn]/.test(v!);
  }
  if (c === '}' || c === ']') {
    // "value"} must be followed by a separator, another close, or EOF
    return v === undefined || v === ',' || v === '}' || v === ']' || v === ':';
  }
  return false;
}

/** Advance past whitespace and JS comments (line + block). Used only for
 *  quote-closing lookahead, mirroring what stripComments removes later. */
function skipTrivia(s: string, from: number): number {
  let k = from;
  for (;;) {
    while (k < s.length && /\s/.test(s[k]!)) k++;
    if (s[k] === '/' && s[k + 1] === '*') {
      const close = s.indexOf('*/', k + 2);
      k = close < 0 ? s.length : close + 2;
      continue;
    }
    if (s[k] === '/' && s[k + 1] === '/') {
      const nl = s.indexOf('\n', k);
      k = nl < 0 ? s.length : nl + 1;
      continue;
    }
    return k;
  }
}

/** Scan state shared by the string-aware passes. */
interface ScanState {
  inString: boolean;
  escape: boolean;
}

function step(state: ScanState, ch: string): boolean {
  // Returns true when the char is INSIDE a string.
  if (state.inString) {
    if (state.escape) { state.escape = false; return true; }
    if (ch === '\\') { state.escape = true; return true; }
    if (ch === '"') state.inString = false;
    return true;
  }
  if (ch === '"') { state.inString = true; return true; }
  return false;
}

function stripComments(input: string): string {
  let out = '';
  const state: ScanState = { inString: false, escape: false };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (step(state, ch)) { out += ch; continue; }
    if (ch === '/' && input[i + 1] === '/') {
      // Line comment: consume to AND INCLUDING the end of line (matches the
      // historical behavior the tests pin: `{// c\n"a":1}` → `{"a":1}`).
      const nl = input.indexOf('\n', i);
      i = nl < 0 ? input.length - 1 : nl;
      continue;
    }
    if (ch === '/' && input[i + 1] === '*') {
      const close = input.indexOf('*/', i + 2);
      i = close < 0 ? input.length - 1 : close + 1;
      continue;
    }
    out += ch;
  }
  return out;
}

function stripTrailingCommas(input: string): string {
  let out = '';
  const state: ScanState = { inString: false, escape: false };
  const pending: number[] = []; // indices in `out` of commas awaiting verdict
  for (const ch of input) {
    if (step(state, ch)) {
      out += ch;
      // A string cannot appear between a comma and }/] in valid JSON, so
      // any pending comma is ordinary — keep it.
      if (pending.length) pending.length = 0;
      continue;
    }
    if (ch === ',') {
      pending.push(out.length);
      out += ch;
      continue;
    }
    if ((ch === '}' || ch === ']') && pending.length) {
      // Drop the most recent pending comma (only one can directly precede).
      const idx = pending.pop()!;
      out = out.slice(0, idx) + out.slice(idx + 1);
      pending.length = 0;
      out += ch;
      continue;
    }
    if (ch === '\n' || ch === '\r' || ch === ' ' || ch === '\t') {
      out += ch;
      continue; // whitespace between comma and }/] — keep pending
    }
    pending.length = 0;
    out += ch;
  }
  return out;
}

function balanceBrackets(input: string): string {
  const stack: string[] = [];
  const state: ScanState = { inString: false, escape: false };
  for (const ch of input) {
    if (step(state, ch)) continue;
    if (ch === '{' || ch === '[') stack.push(ch === '{' ? '}' : ']');
    else if (ch === '}' || ch === ']') stack.pop(); // may pop on mismatch — best effort
  }
  return input + stack.reverse().join('');
}

/** Drop closers whose type contradicts the open-scope stack.
 *
 *  Corpus (MiniMax-M3, 2026-08-30 live batches, two shapes):
 *   - `…"left":"0","right":"0"}}}]]}<<<END>>>` — a stray extra `]` right
 *     before the document's final `}` (a `]` closing an object scope).
 *   - `…"_textAlign":"center"}},{"label":"Container"}` — an extra `}`
 *     arriving while the content ARRAY is the innermost open scope.
 *  In valid JSON a closer always matches the innermost opener, so the
 *  trigger can never fire on a valid document (same safety direction as
 *  every pass here). Repair: DROP the stray closer and keep the scope
 *  open — its real closer comes later. Must run BEFORE balanceBrackets:
 *  its best-effort `stack.pop()` on a mismatch would compute the wrong
 *  tail otherwise. */
function dropMismatchedClosers(input: string): string {
  let out = '';
  const stack: string[] = []; // '{' | '['
  const state: ScanState = { inString: false, escape: false };
  for (const ch of input) {
    if (step(state, ch)) { out += ch; continue; }
    if (ch === '{' || ch === '[') {
      stack.push(ch);
      out += ch;
      continue;
    }
    if (ch === '}' || ch === ']') {
      const top = stack[stack.length - 1];
      const matches = top !== undefined && ((ch === '}' && top === '{') || (ch === ']' && top === '['));
      if (matches) stack.pop();
      else continue; // stray closer — drop it, keep the scope open
    }
    out += ch;
  }
  return out;
}

/** Split objects the model merged by dropping the `}` + `{` between repeated
 *  array siblings (user corpus 2026-08-31, lite reference-image test):
 *
 *    …"label":"Card 1"},"id":"crd02","name":"block"…
 *
 *  The comma is there but the element's closing `}` and the next element's
 *  opening `{` are gone. JSON.parse ACCEPTS this — duplicate keys are legal
 *  and the last one silently wins — so unlike every other corruption here it
 *  never reaches repairJSON: the document "parses successfully", three cards
 *  collapse into one, and only the schema validator catches it, over the
 *  cards' now-orphaned children ("Orphan element …: parent "crd01" not
 *  found") — killing otherwise excellent output.
 *
 *  Signature: a `,` at OBJECT scope whose next token is the key `"id":`,
 *  where that object already saw an `"id":` key AND sits directly inside an
 *  array. In valid JSON an object has exactly one id key, so the trigger
 *  cannot fire on a valid document (same safety direction as every pass
 *  here). Repair: replace the comma with `},{` — close the merged element,
 *  let the comma separate the array items, open the next. */
export function splitMergedObjects(input: string): string {
  let out = '';
  const state: ScanState = { inString: false, escape: false };
  // Open scopes with a per-object "already saw an id key" flag. Strings are
  // skipped by the scan, so `"id":` inside a VALUE never flags its object,
  // and the flag is per-SCOPE — an id key inside settings never counts
  // against the element that owns it.
  const stack: { open: string; hasId: boolean }[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i]!;
    // Handled before step(): a quote OUTSIDE strings opens a key or value
    // (inside strings step() owns every quote — including the closing one).
    // Peek key shape ("id" + colon — a value is never followed by `:`) to
    // flag the current object.
    if (ch === '"' && !state.inString) {
      if (/^"id"\s*:/.test(input.slice(i, i + 10))) {
        const top = stack[stack.length - 1];
        if (top && top.open === '{') top.hasId = true;
      }
      state.inString = true;
      out += ch;
      i++;
      continue;
    }
    if (step(state, ch)) { out += ch; i++; continue; }
    if (ch === '{' || ch === '[') { stack.push({ open: ch, hasId: false }); out += ch; i++; continue; }
    if (ch === '}' || ch === ']') { stack.pop(); out += ch; i++; continue; }
    if (ch === ',') {
      let j = i + 1;
      while (j < input.length && /\s/.test(input[j]!)) j++;
      const top = stack[stack.length - 1];
      if (
        /^"id"\s*:/.test(input.slice(j, j + 10)) &&
        top !== undefined && top.open === '{' && top.hasId &&
        stack.length >= 2 && stack[stack.length - 2]!.open === '['
      ) {
        stack.pop();
        stack.push({ open: '{', hasId: true }); // the upcoming key IS its id
        out += '},{';
        i++;
        continue;
      }
      out += ',';
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** Re-parse `text` after splitting merged sibling objects; returns the
 *  original `parsed` unchanged when the split produced nothing new or its
 *  output doesn't parse (a failed split then fails loudly in validation,
 *  never silently mangles the document). Shared by all three parse sites
 *  (core generate, the panel's proxy path, batch sections) so the hook
 *  can't drift between them. */
export function applyMergedObjectSplit(text: string, parsed: any): any {
  const split = splitMergedObjects(text);
  if (split === text) return parsed;
  try {
    return JSON.parse(split);
  } catch {
    return parsed;
  }
}

/** Insert braces the model dropped mid-stream.
 *
 *  Corpus (MiniMax M-series, user report 2026-08-30):
 *  `…"​_typography:hover":{"color":{"hex":"#ffffff"}}},\n{"id":"hc01bo"…`
 *  The enclosing class object's closing `}` is missing, so the comma after
 *  its settings sits at OBJECT scope while the next token is `{` — the
 *  parser wants a property name and meets `{`:
 *  `JSON.parse: Expected double-quoted property name in JSON at position N`.
 *  (This is the same error family as 坑66's position-18959 report; the
 *  mechanism was hypothesized then and is now confirmed by this corpus.)
 *
 *  In valid JSON a `,` inside an object is ALWAYS followed by a string key —
 *  `{`/`[` there is impossible, so the trigger only fires on input that is
 *  already broken (same safety direction as every pass here: a wrong guess
 *  leaves the document unparseable → loud failure downstream, never a
 *  silently mangled valid one). Repair: close `{` levels until the comma
 *  separates ARRAY elements, then let the scan continue. */
function closeDroppedBraces(input: string): string {
  let out = '';
  const stack: string[] = []; // '{' | '[' — open scopes
  const state: ScanState = { inString: false, escape: false };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (step(state, ch)) { out += ch; continue; }
    if (ch === ',') {
      // Next non-whitespace char after the comma (comments are already
      // stripped by the time this pass runs).
      let j = i + 1;
      while (j < input.length && /\s/.test(input[j]!)) j++;
      const next = input[j];
      if (next === '{' || next === '[') {
        // Illegal in an object — close `{` levels until the comma becomes
        // an array-element separator. Cap at 4: deeper damage is not this
        // pattern, and the doc fails loudly instead.
        let closed = 0;
        while (closed < 4 && stack.length > 0 && stack[stack.length - 1] === '{') {
          stack.pop();
          closed++;
          out += '}';
        }
      }
      out += ch;
      continue;
    }
    if (ch === '{' || ch === '[') { stack.push(ch); out += ch; continue; }
    if (ch === '}' || ch === ']') { stack.pop(); out += ch; continue; }
    out += ch;
  }
  return out;
}
