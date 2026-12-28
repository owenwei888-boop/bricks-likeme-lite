import { useState, useEffect, useRef } from 'react';
import { t } from '../lib/i18n.js';

export const AI_PLACEHOLDERS = [
  'Design a bold hero section for a digital marketing agency.',
  'Showcase a pricing table with three plans for a SaaS company.',
  'Create a feature grid for a fitness coach.',
  'Craft a team section for a creative agency.',
  'Layout a FAQ area for a law firm.',
  'Create a minimalist services section.',
  'Design a portfolio gallery for a photographer.',
];

// One-line hint ticker (2026-08-30): a visible, always-on line of English
// example prompts that rotates every 5s. The placeholder rotation above only
// shows while the textarea is EMPTY — during a 40-70s proxy generation the
// user stares at a static panel. The ticker keeps teaching prompt style
// (every example is a single-section ask, which is also what avoids gateway
// timeouts) while they wait. Clicking fills the example into the textarea.
export const TICKER_EXAMPLES = [
  'Design a hero section with a bold headline and two CTA buttons.',
  'Design a 3-card feature section with icon, title, and description.',
  'Design a stats bar with 4 numbers in a row.',
  'Design a testimonial section with 3 quotes and star ratings.',
  'Design a pricing table with 3 plans and feature lists.',
  'Design a FAQ section with 5 questions and answers.',
  'Design a CTA banner with heading, supporting text, and one button.',
  'Design a 2-column section with image on the left and text on the right.',
  'Design a logo strip with 6 brand logos in a row.',
  'Design a footer with 4 link columns and a copyright line.',
  // 2026-09-01: the lite live-test pack (P1-P15) — differentiated asks that
  // each cover a rule the prompt now teaches: highlighted pricing tier,
  // team grid, dense services grid, dark theme, non-English output,
  // combined logo+CTA strip.
  'Design a pricing table with 3 plans where the middle plan is highlighted as "Most Popular" with a small badge.',
  'Design a team section with 6 members: photo, name, role, and a short bio each.',
  'Design a services section with 8 cards in a grid, each with an icon, title, and one-line description.',
  'Design a dark-themed feature section: accent tag, large heading, and 3 cards with borders.',
  'Design a testimonials section in Spanish with 3 quotes and client names.',
  'Design a logo strip with 6 brand logos followed by a CTA banner with one button.',
];

// 2.0.5.15 (user request): PRO builds also rotate WHOLE-PAGE briefs. Pro's
// Generate button IS the batch engine, so one prompt naming every section
// produces a complete page (structured input or planner assembles it).
// Modeled on the template gallery's variety — each brief pieces together
// 5-6 different section types the way the gallery's categories compose.
// Lite keeps the single-section examples only: its Generate is single-shot,
// and whole-page asks there are the #1 gateway-timeout producer.
export const TICKER_PAGE_EXAMPLES = [
  'Generate a full SaaS landing page: hero with headline and screenshot, 3-feature grid, logo strip, pricing table, FAQ, and footer CTA.',
  'Build a restaurant page: full-bleed hero, menu highlights grid, chef story split section, reservation form, and opening-hours footer.',
  'Create a law firm page: trust-first hero, practice-area cards, attorney team grid, case-results stats bar, and a contact CTA.',
  'Make a fitness coach page: bold signup hero, program cards, transformation testimonials, pricing plans, and class schedule.',
  'Generate an industrial machinery page: hero with spec callouts, capabilities grid, machine spec table, certifications strip, and a quote-request form.',
  'Design a photographer portfolio: gallery hero, masonry image grid, about-the-artist split, services pricing, and a contact section.',
  // 2026-09-02 (user request): condensed one-liners of the A1–A8 pro live-test
  // pack — each brief is the gateway to a regression the prompt now teaches:
  // Chinese explicit section lists, prose briefs with "Note:" lines, retro
  // dark themes with decorative glows, identical buttons across sections,
  // 12-section batches, Most-Popular pricing, multi-column footers, and
  // bilingual single sections.
  '帮我生成一个工业包装机械公司的中文落地页: 轮播图, 三条并排优势卡片, 两列图文设备展示, 4条客户问答, 公司页脚.',
  'I need a landing page for an artisan coffee roastery. Note: wholesale buyers only. Cover the hero, roasting process, sourcing ethics, inquiry form, footer.',
  'Design a launch page for a synthwave music plugin: retro-typography hero, neon glow decoration, sound demo section, feature cards, 3-tier pricing.',
  'Build a SaaS product page, navbar, hero, features, pricing, CTA, footer, where EVERY button looks identical — same padding, radius, colors.',
  'Generate a complete 12-section agency site: navbar, hero, client logos, services, three service details, testimonials, team, pricing, FAQ, footer.',
  'Create a pricing section for a VPN: Basic $4.99, Pro $9.99 "Most Popular", Ultra $19.99, small pill badge on Pro, every tier a complete card.',
  'Generate a footer for a B2B machinery exporter: brand column, 5 product links, contact info, copyright bar, multi-column on desktop.',
  'Generate one testimonial section in TWO language versions, Spanish first, then Arabic, both inside the same section, Arabic RTL-friendly.',
];

/** Ticker rotation list per build flavor. Pro mixes section-level and
 *  whole-page examples; lite keeps the section-level set only. */
export function tickerExamplesFor(isLite: boolean): string[] {
  return isLite ? TICKER_EXAMPLES : [...TICKER_EXAMPLES, ...TICKER_PAGE_EXAMPLES];
}

// Compile-time lite flag (same idiom as proxy-generate/TemplateGallery).
declare const BP_LITE: boolean | undefined;
const IS_LITE = typeof BP_LITE !== 'undefined' && BP_LITE === true;
const ROTATION = tickerExamplesFor(IS_LITE);

/** One persistent line of the batch report. 2.0.5.14: batch feedback used to
 * be 4s auto-dismissing toasts ONLY, so any fast failure (expired nonce →
 * all sections 403, rate-limit 429, provider error) flashed and vanished
 * with no readable trace — "pressed Generate, something showed briefly,
 * then everything was gone". The report persists until the next run/Clear. */
export interface BatchLogEntry {
  kind: 'info' | 'ok' | 'warn' | 'error';
  text: string;
}

export interface AITabProps {
  prompt: string;
  onPromptChange: (p: string) => void;
  onImageChange: (img: { base64: string; mimeType: string; fileName: string } | null) => void;
  onSubmit: () => void;
  isProcessing?: boolean;
  thinking?: string;
  status?: string;
  showCost?: boolean;
  costLabel?: string;
  /** Live/persistent batch report (pro builds). Rendered instead of the
   *  single-shot streaming block — the batch path never touches generator
   *  state, so without this the AI tab stayed blank during AND after a batch. */
  batchLog?: BatchLogEntry[] | null;
  batchRunning?: boolean;
  /** Surfaced when a dragged file is rejected (non-image / unreadable). */
  onImageError?: (message: string) => void;
  /** Current reference-image value — when the parent clears it (Clear button),
   *  ImageBar drops its thumbnail too, so the UI never shows an image that is
   *  no longer attached to the next generation. */
  image?: { base64: string; mimeType: string; fileName: string } | null;
  /** @deprecated 1.0.41: design-system tokens now adapt automatically with or without ACSS. Ignored. */
  acssTokens?: boolean;
  /** @deprecated 1.0.41: manual ACSS checkbox removed. Ignored. */
  onAcssTokensChange?: (v: boolean) => void;
  /** 1.0.38: "⚡ Fast Mode (Blueprint)" toggle (Pro-only, hidden when a
   *  reference image is attached). Checked = selects matching layout blueprints
   *  locally and fills copy + theme tokens in one fast LLM call, with graceful
   *  fallback to parallel bespoke batch generation if needed. */
  fastMode?: boolean;
  onFastModeChange?: (v: boolean) => void;
  /** 1.0.29: set when Generate was blocked by the too-short guard — lights
   * a persistent hint under the prompt box. The old behavior relied on a
   * 4s toast, which users read as "the button did nothing". */
  shortBlocked?: boolean;
}

export function AITab({ prompt, onPromptChange, onImageChange, image, onSubmit, isProcessing, thinking, status, showCost, costLabel, batchLog, batchRunning, onImageError, fastMode, onFastModeChange, shortBlocked }: AITabProps) {
  const [phIndex, setPhIndex] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setPhIndex((i) => (i + 1) % AI_PLACEHOLDERS.length), 4000);
    return () => clearInterval(id);
  }, []);

  const [tickIndex, setTickIndex] = useState(0);
  useEffect(() => {
    // Unsynchronized with the placeholder on purpose (5s vs 4s) — the two
    // never march in lockstep, so the panel feels alive instead of ticking.
    const id = setInterval(() => setTickIndex((i) => (i + 1) % ROTATION.length), 5000);
    return () => clearInterval(id);
  }, []);
  const tickerExample = ROTATION[tickIndex % ROTATION.length]!;

  // Keep the batch report pinned to its newest line while it runs.
  const batchLinesRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (batchRunning && batchLinesRef.current) {
      batchLinesRef.current.scrollTop = batchLinesRef.current.scrollHeight;
    }
  }, [batchLog?.length, batchRunning]);

  const count = prompt.length;
  const tooLong = count > 3000;

  return (
    <div className="brickslikeme-panel brickslikeme-ai-panel active">
      {showCost && costLabel && (
        <div className="brickslikeme-credits-info">
          <span className="brickslikeme-credits-badge">{costLabel}</span>
        </div>
      )}
      <label className="brickslikeme-input-label">{t('ai.label', 'Describe what you want to create')}</label>
      <div className="brickslikeme-input-wrapper">
        <textarea
          className="brickslikeme-prompt-input"
          value={prompt}
          onChange={(e) => onPromptChange(e.target.value)}
          placeholder={AI_PLACEHOLDERS[phIndex]}
          maxLength={3000}
          aria-label="Prompt"
        />
        <div className={`brickslikeme-char-counter ${tooLong || shortBlocked ? 'warning' : ''}`}>
          <span>{count}</span>/3000
        </div>
      </div>
      {shortBlocked && (
        <div className="brickslikeme-short-hint">
          ⚠ Add a little more detail — or attach a reference image. (Chinese / Japanese / Korean characters count double.)
        </div>
      )}

      <button
        type="button"
        className="brickslikeme-prompt-ticker"
        onClick={() => onPromptChange(tickerExample)}
        title="Click to use this example"
      >
        <span className="brickslikeme-ticker-star" aria-hidden="true">✨</span>
        <span className="brickslikeme-ticker-label">{t('ai.tickerLabel', 'Try:')}</span>
        {/* key on the index forces a remount so the slide animation replays
            each time the example rotates. */}
        <span key={tickIndex} className="brickslikeme-ticker-text">{tickerExample}</span>
      </button>

      {!IS_LITE && onFastModeChange && !image && (
        <label
          className="brickslikeme-checkbox-label brickslikeme-acss-toggle brickslikeme-fast-mode-toggle"
          title={t(
            'ai.fastModeHint',
            'Checked: accelerates full-page prompts by matching layout blueprints locally and filling copy + theme tokens in one fast AI call (single-section prompts still generate custom layouts directly). Unchecked: builds every section from scratch via parallel batch generation.',
          )}
        >
          <input
            type="checkbox"
            checked={fastMode !== false}
            onChange={(e) => onFastModeChange(e.target.checked)}
            disabled={batchRunning}
          />
          {/* Pitfall 117: ALWAYS render .brickslikeme-checkbox-custom span —
              the stylesheet hides the native input and draws the visible box here. */}
          <span className="brickslikeme-checkbox-custom" aria-hidden="true" />
          <span className="brickslikeme-checkbox-text">{t('ai.fastModeToggle', '⚡ Fast Mode (full-page blueprints)')}</span>
        </label>
      )}

      <ImageBar image={image} onImageChange={onImageChange} onError={onImageError} />

      {/* Batch report — the persistent counterpart of the single-shot thinking
          box. Mutually exclusive with it in practice: the panel resets the
          generator surface when a batch starts, and the single-shot path never
          sets batchLog. */}
      {batchLog && batchLog.length > 0 && (
        <div
          className={`brickslikeme-batch-report${batchRunning ? ' running' : ''}`}
          data-batch-has-error={batchLog.some((l) => l.kind === 'error') || undefined}
        >
          <div className="brickslikeme-batch-report-header">
            {batchRunning
              ? <div className="brickslikeme-progress-spinner" />
              : <span style={{ marginRight: 4 }}>{batchLog.some((l) => l.kind === 'error') ? '❌' : '✅'}</span>}
            <span className="brickslikeme-progress-status">
              {batchRunning ? 'Generating section by section…' : 'Last generation'}
            </span>
          </div>
          <div className="brickslikeme-batch-lines" ref={batchLinesRef}>
            {batchLog.map((l, i) => (
              <div key={i} className={`brickslikeme-batch-line is-${l.kind}`}>{l.text}</div>
            ))}
          </div>
        </div>
      )}

      {(isProcessing || thinking) && (
        <div className="brickslikeme-progress">
          <div className="brickslikeme-progress-header">
            {!isProcessing && <span style={{ marginRight: 4 }}>✅</span>}
            {isProcessing && <div className="brickslikeme-progress-spinner" />}
            <span className="brickslikeme-progress-status">{status || (isProcessing ? 'Processing...' : '')}</span>
          </div>
          {thinking && (
            <div className="brickslikeme-thinking-box">
              <pre className="brickslikeme-thinking-content">{thinking}</pre>
            </div>
          )}
        </div>
      )}

      {IS_LITE && (
        <div className="brickslikeme-lite-upgrade-hint">
          {t('ai.liteUpgradeHint', 'Need a full multi-section page in one click?')}{' '}
          <a
            href="https://brickslikeme.com"
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('ai.liteUpgradeLink', 'Upgrade to Pro →')}
          </a>
        </div>
      )}
    </div>
  );
}

function ImageBar({ image, onImageChange, onError }: { image?: { base64: string; mimeType: string; fileName: string } | null; onImageChange: (img: any) => void; onError?: (m: string) => void }) {
  const [dragOver, setDragOver] = useState(false);

  // Preview is DERIVED from the parent's `image` prop, never independent
  // state. The old version kept a local object-URL that synced to the parent
  // in only one direction (parent→null), so a parent-set image never showed
  // a thumbnail, and a failed parent update could leave a stale one. A data
  // URL needs no revoke bookkeeping either.
  const preview = image
    ? { url: `data:${image.mimeType};base64,${image.base64}`, name: image.fileName || 'reference image' }
    : null;

  async function handleFile(file: File) {
    // Some desktop file managers hand over images with an empty MIME type —
    // fall back to the extension before rejecting.
    const looksLikeImage = file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(file.name);
    if (!looksLikeImage) {
      onError?.('Only image files (JPEG, PNG, WebP, GIF) can be used as a reference.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onError?.('Reference image must be under 10 MB.');
      return;
    }
    try {
      // Decode/resize FIRST, notify parent SECOND: if the browser can't
      // decode it (e.g. HEIC on Chrome/Windows), the parent keeps its
      // previous value and the thumbnail (now derived) keeps showing the
      // previous file — never a desync where the UI shows a new image that
      // isn't actually attached.
      const out = await resizeImageBrowser(file);
      onImageChange(out);
    } catch {
      onError?.('Could not read that image file (some formats, e.g. HEIC, cannot be decoded by this browser).');
    }
  }

  return (
    <div
      className={`brickslikeme-image-bar${dragOver ? ' drag-over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDragOver(true); }}
      onDragLeave={(e) => {
        e.preventDefault();
        // Only leave the highlight when the pointer actually exits the bar —
        // dragleave also fires when the drag moves onto a child element.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault(); e.stopPropagation();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) handleFile(file);
      }}
    >
      <input
        id="brickslikeme-image-input"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files?.[0]) handleFile(e.target.files[0]);
          // Allow picking the same file again after Clear.
          e.target.value = '';
        }}
        aria-label="Reference image"
      />
      <button
        type="button"
        className="brickslikeme-image-trigger"
        onClick={() => document.getElementById('brickslikeme-image-input')?.click()}
      >
        {t('ai.addReferenceImage', 'Add reference image (or drag & drop)')}
      </button>
      {preview && (
        <div className="brickslikeme-image-preview visible">
          <img src={preview.url} alt={preview.name} className="brickslikeme-image-thumb" />
          <span className="brickslikeme-image-name">{preview.name}</span>
        </div>
      )}
    </div>
  );
}

/** Browser-only canvas resize. Mirrors core/image/resize-browser.ts without pulling jimp. */
async function resizeImageBrowser(
  file: File,
): Promise<{ base64: string; mimeType: string; fileName: string }> {
  const MAX_WIDTH = 800;
  const MAX_HEIGHT = 600;
  const JPEG_QUALITY = 0.85;

  const bitmap = await createImageBitmap(file);
  let width = bitmap.width;
  let height = bitmap.height;
  if (width > MAX_WIDTH || height > MAX_HEIGHT) {
    const ratio = Math.min(MAX_WIDTH / width, MAX_HEIGHT / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  // JPEG has no alpha channel — flatten transparency onto white first, or
  // transparent PNG logos render with a black background after encode.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);

  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('canvas.toBlob returned null'))),
      'image/jpeg',
      JPEG_QUALITY,
    );
  });

  const buf = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < buf.length; i++) binary += String.fromCharCode(buf[i]!);
  return {
    base64: btoa(binary),
    mimeType: 'image/jpeg',
    fileName: file.name,
  };
}
