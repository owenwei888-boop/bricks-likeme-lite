import { useEffect, useState } from 'react';
import { t } from '../lib/i18n.js';
import { IMPORT_EXAMPLES } from './import-examples.js';

export interface ImportTabProps {
  html: string;
  css: string;
  js: string;
  onChange: (field: 'html' | 'css' | 'js', value: string) => void;
}

export function ImportTab({ html, css, js, onChange }: ImportTabProps) {
  // Example ticker (2026-09-01 user request, same pattern as the AI tab's):
  // a rotating one-line example that fills BOTH boxes on click. Every pair
  // is converter-verified — see import-examples.ts.
  const [tickIndex, setTickIndex] = useState(0);
  useEffect(() => {
    if (IMPORT_EXAMPLES.length < 2) return;
    const id = setInterval(() => setTickIndex((i) => (i + 1) % IMPORT_EXAMPLES.length), 5000);
    return () => clearInterval(id);
  }, []);
  const example = IMPORT_EXAMPLES[tickIndex % IMPORT_EXAMPLES.length]!;

  return (
    <div className="brickslikeme-panel brickslikeme-import-panel active">
      {/* HTML alone converts structure but lands unstyled — the deterministic
          converter builds its Bricks classes from the CSS. Say so up front
          (user request 2026-09-01: "CSS and HTML together convert better"). */}
      <div className="brickslikeme-import-hint">
        <span aria-hidden="true">💡</span> {t('import.comboHint', 'Paste HTML and CSS together — the CSS is what turns the structure into styled Bricks classes.')}
      </div>

      <button
        type="button"
        className="brickslikeme-prompt-ticker"
        onClick={() => {
          onChange('html', example.html.trim());
          onChange('css', example.css.trim());
        }}
        title="Click to load this example into both boxes"
      >
        <span className="brickslikeme-ticker-star" aria-hidden="true">✨</span>
        <span className="brickslikeme-ticker-label">{t('import.tickerLabel', 'Try:')}</span>
        <span key={tickIndex} className="brickslikeme-ticker-text">{example.label}</span>
      </button>

      <div className="brickslikeme-input-group">
        <label>{t('import.htmlLabel', 'HTML')}</label>
        <textarea
          value={html}
          onChange={(e) => onChange('html', e.target.value)}
          placeholder="Paste your HTML code here..."
          className="brickslikeme-html-input"
        />
      </div>
      <div className="brickslikeme-input-group">
        <label>{t('import.cssLabel', 'CSS')} <span className="optional">(recommended)</span></label>
        <textarea
          value={css}
          onChange={(e) => onChange('css', e.target.value)}
          placeholder="Paste your CSS code here..."
          className="brickslikeme-css-input"
        />
      </div>

      <div className="brickslikeme-js-section">
        <div className="brickslikeme-js-warning">
          <span>JavaScript is added as a Bricks Code element — review the code before publishing.</span>
        </div>
        <div className="brickslikeme-input-group">
          <label>{t('import.jsLabel', 'JavaScript')} <span className="optional">(optional, interactions only)</span></label>
          <textarea
            value={js}
            onChange={(e) => onChange('js', e.target.value)}
            placeholder="Leave empty — paste code only if the section needs interactions..."
            className="brickslikeme-js-input"
          />
        </div>
      </div>
    </div>
  );
}
