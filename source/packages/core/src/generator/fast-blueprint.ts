// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
//
// Fast Mode (Blueprint) generation pipeline:
// 1. Extract editable text/heading/button/image slots from a template catalog
//    (without mutating the source templates).
// 2. Deterministically select matching section blueprints for English/Chinese
//    prompts in <5ms.
// 3. Build a compact slot-fill + theme-token prompt for a single LLM call.
// 4. Parse & validate the returned BlueprintFillPlan safely.
// 5. Hydrate deep-cloned blueprints with filled copy + theme tokens, and run
//    the full Bricks hardening pipeline (repairResponsive, rewriteSectionIds,
//    dedupGlobalClassesByName, normalizeIds, nonceGlobalClassNames).

import { extractJSON } from './extract-json.js';
import { repairJSON } from './repair.js';
import { repairResponsive } from './responsive.js';
import { normalizeIds } from './normalize-ids.js';
import { nonceGlobalClassNames } from './nonce-classes.js';
import { rewriteSectionIds, dedupGlobalClassesByName, hasCJK, parseStructuredSections } from './batch.js';

// ─── Types ────────────────────────────────────────────────────────────────

export interface BricksDocument {
  content: any[];
  globalClasses: any[];
}

export type BlueprintSlotKind = 'heading' | 'text' | 'button' | 'image';

export interface BlueprintSlot {
  /** Stable slot identifier within the blueprint (e.g. "heading_1", "text_2"). */
  slotId: string;
  /** Original Bricks element id inside data.content. */
  elementId: string;
  /** Editable slot kind. */
  kind: BlueprintSlotKind;
  /** Semantic role / tag (e.g. "h1", "h2", "p", "button", "link", "image"). */
  role: string;
  /** Original sample text or alt/filename so the LLM matches layout density. */
  sample: string;
  /** Suggested character budget so filled copy preserves template balance. */
  maxChars?: number;
}

export interface BlueprintTemplateInput {
  id: string;
  name: string;
  category: string;
  description?: string;
  preview?: string;
  data: {
    content: any[];
    globalClasses?: any[];
  };
}

export interface BlueprintEntry {
  id: string;
  name: string;
  category: string;
  description?: string;
  slots: BlueprintSlot[];
  data: BricksDocument;
}

export interface ThemeTokens {
  primary?: string;
  secondary?: string;
  accent?: string;
  background?: string;
  surface?: string;
  text?: string;
  mutedText?: string;
  fontHeading?: string;
  fontBody?: string;
  radius?: string;
  mode?: 'light' | 'dark';
}

export interface BlueprintSectionFill {
  blueprintId: string;
  slots: Record<string, string>;
}

export interface BlueprintFillPlan {
  themeTokens?: ThemeTokens;
  sections: BlueprintSectionFill[];
}

export interface SelectBlueprintsOptions {
  maxSections?: number;
}

// ─── Helpers ──────────────────────────────────────────────────────────────

function deepClone<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function cleanSample(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stableHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function isSafeCssValue(v: string): boolean {
  const s = v.trim();
  if (!s || s.length > 80) return false;
  // Block CSS injection characters (braces, semicolons, quotes, comments)
  return !/[{};"'<>\\]/.test(s);
}

// ─── 1. Extract blueprint catalog ─────────────────────────────────────────

/**
 * Extract a normalized, immutable blueprint catalog from raw library templates.
 * Does NOT mutate the input array or any nested template data.
 */
export function extractBlueprintCatalog(
  templates: ReadonlyArray<BlueprintTemplateInput>,
): BlueprintEntry[] {
  if (!Array.isArray(templates)) return [];

  const catalog: BlueprintEntry[] = [];

  for (const tpl of templates) {
    if (!tpl || typeof tpl !== 'object') continue;
    if (typeof tpl.id !== 'string' || !tpl.id.trim()) continue;
    if (!tpl.data || !Array.isArray(tpl.data.content)) continue;

    const clonedContent = deepClone(tpl.data.content);
    const clonedClasses = Array.isArray(tpl.data.globalClasses)
      ? deepClone(tpl.data.globalClasses)
      : [];

    const counters: Record<BlueprintSlotKind, number> = {
      heading: 0,
      text: 0,
      button: 0,
      image: 0,
    };
    const slots: BlueprintSlot[] = [];

    for (const el of clonedContent) {
      if (!el || typeof el !== 'object') continue;
      if (typeof el.id !== 'string' || !el.id) continue;
      const settings = el.settings && typeof el.settings === 'object' ? el.settings : {};
      const elName = String(el.name ?? '');

      if (elName === 'heading') {
        const sample = typeof settings.text === 'string' ? cleanSample(settings.text) : '';
        if (!sample) continue;
        counters.heading++;
        const role = typeof settings.tag === 'string' && settings.tag ? settings.tag : 'h2';
        slots.push({
          slotId: `heading_${counters.heading}`,
          elementId: el.id,
          kind: 'heading',
          role,
          sample: sample.slice(0, 140),
          maxChars: Math.max(40, Math.min(120, Math.round(sample.length * 1.8))),
        });
      } else if (elName === 'text-basic' || elName === 'text' || elName === 'text-link') {
        const sample = typeof settings.text === 'string' ? cleanSample(settings.text) : '';
        if (!sample) continue;
        counters.text++;
        const role = elName === 'text-link'
          ? 'link'
          : (typeof settings.tag === 'string' && settings.tag ? settings.tag : 'p');
        slots.push({
          slotId: `text_${counters.text}`,
          elementId: el.id,
          kind: 'text',
          role,
          sample: sample.slice(0, 200),
          maxChars: Math.max(60, Math.min(300, Math.round(sample.length * 1.8))),
        });
      } else if (elName === 'button') {
        const sample = typeof settings.text === 'string' ? cleanSample(settings.text) : '';
        if (!sample) continue;
        counters.button++;
        slots.push({
          slotId: `button_${counters.button}`,
          elementId: el.id,
          kind: 'button',
          role: 'button',
          sample: sample.slice(0, 60),
          maxChars: Math.max(20, Math.min(48, Math.round(sample.length * 2))),
        });
      } else if (elName === 'image') {
        const img = settings.image && typeof settings.image === 'object' ? settings.image : {};
        const rawSample =
          (typeof img.alt === 'string' && img.alt.trim()) ||
          (typeof el.label === 'string' && el.label.trim()) ||
          (typeof img.filename === 'string' && img.filename.trim()) ||
          'image';
        counters.image++;
        slots.push({
          slotId: `image_${counters.image}`,
          elementId: el.id,
          kind: 'image',
          role: 'image',
          sample: rawSample.slice(0, 80),
          maxChars: 80,
        });
      }
    }

    catalog.push({
      id: tpl.id,
      name: typeof tpl.name === 'string' && tpl.name.trim() ? tpl.name.trim() : tpl.id,
      category: typeof tpl.category === 'string' ? tpl.category.trim().toLowerCase() : 'content',
      description: typeof tpl.description === 'string' ? tpl.description : undefined,
      slots,
      data: {
        content: clonedContent,
        globalClasses: clonedClasses,
      },
    });
  }

  return catalog;
}

// ─── 2. Deterministic blueprint matcher (<5ms) ────────────────────────────

interface IntentRule {
  key: string;
  /** Preferred catalog categories in priority order. */
  categories: string[];
  /** Keywords/phrases matching English & Chinese prompts. */
  pattern: RegExp;
  /** Natural page order weight (lower = earlier on page). */
  order: number;
}

const INTENT_RULES: IntentRule[] = [
  {
    key: 'header',
    categories: ['header-page', 'header', 'nav', 'navbar'],
    pattern: /\b(header|navbar|nav\s*bar|navigation|top\s*bar)\b|导航栏|页头|顶部导航/i,
    order: 0,
  },
  {
    key: 'hero',
    categories: ['hero'],
    pattern: /\b(hero|banner|above\s*the\s*fold|headline\s*section|masthead)\b|英雄区|首屏|主视觉|头图/i,
    order: 10,
  },
  {
    key: 'logos',
    categories: ['logo-section', 'logos', 'trust'],
    pattern: /\b(logos?|trusted\s*by|partners?|clients?\s*strip|brand\s*bar|social\s*proof)\b|合作品牌|客户logo|信任条|品牌墙/i,
    order: 20,
  },
  {
    key: 'features',
    categories: ['feature', 'features', 'grids-and-cards'],
    pattern: /\b(features?|benefits?|capabilit(?:y|ies)|highlights?|why\s*choose|services?|offerings?|advantages?)\b|特点|特色|功能|优势|核心功能|服务项目|产品亮点/i,
    order: 30,
  },
  {
    key: 'how-it-works',
    categories: ['how-it-works', 'steps', 'process'],
    pattern: /\b(how\s*it\s*works|steps?|workflow|process|onboarding)\b|工作原理|使用流程|操作步骤|如何运作|服务流程/i,
    order: 40,
  },
  {
    key: 'stats',
    categories: ['counter', 'stats', 'metrics'],
    pattern: /\b(stats?|statistics|counters?|metrics|numbers|kpi|achievements?)\b|数据统计|核心数据|数字展示|业绩指标/i,
    order: 50,
  },
  {
    key: 'gallery',
    categories: ['gallery', 'portfolio', 'showcase'],
    pattern: /\b(gallery|portfolio|showcase|photos?|work\s*samples?|case\s*stud(?:y|ies))\b|画廊|作品集|案例展示|图库|产品展示/i,
    order: 55,
  },
  {
    key: 'timeline',
    categories: ['timeline', 'history', 'roadmap'],
    pattern: /\b(timeline|roadmap|milestones?|history|journey)\b|时间线|发展历程|路线图|里程碑/i,
    order: 58,
  },
  {
    key: 'pricing',
    categories: ['price', 'pricing', 'plans'],
    pattern: /\b(pricing|prices?|plans?|tiers?|packages?|subscriptions?|billing)\b|定价|价格|套餐|收费|方案对比|会员价格/i,
    order: 60,
  },
  {
    key: 'team',
    categories: ['team', 'about'],
    pattern: /\b(team|founders?|leadership|members?|staff|about\s*us|our\s*story)\b|团队|成员|关于我们|核心团队|创始人/i,
    order: 65,
  },
  {
    key: 'testimonials',
    categories: ['testimonials', 'testimonial', 'reviews'],
    pattern: /\b(testimonials?|reviews?|quotes?|customer\s*stories|feedback|ratings?)\b|评价|客户评价|用户反馈|口碑|好评/i,
    order: 70,
  },
  {
    key: 'faq',
    categories: ['faq', 'faqs', 'content', 'grids-and-cards'],
    pattern: /\b(faq|faqs|frequently\s*asked|questions?\s*(?:&|and)\s*answers?|q&a)\b|常见问题|问答|疑问解答/i,
    order: 75,
  },
  {
    key: 'blog',
    categories: ['blog-section', 'blog-archive', 'blog'],
    pattern: /\b(blog|articles?|news|insights?|journal|posts?)\b|博客|文章|新闻资讯|行业动态/i,
    order: 80,
  },
  {
    key: 'contact',
    categories: ['contact'],
    pattern: /\b(contact(?:\s*us)?|get\s*in\s*touch|inquiry|reach\s*out|location|address)\b|联系我们|联系方式|在线咨询|留言表单/i,
    order: 85,
  },
  {
    key: 'newsletter',
    categories: ['newsletter', 'subscribe'],
    pattern: /\b(newsletter|subscribe|mailing\s*list|email\s*signup)\b|订阅|邮件订阅|通讯订阅/i,
    order: 88,
  },
  {
    key: 'cta',
    categories: ['cta', 'call-to-action'],
    pattern: /\b(cta|call[\s-]to[\s-]action|sign[\s-]?up\s*banner|get\s*started|free\s*trial|book\s*a\s*demo)\b|行动号召|立即开始|免费试用|预约演示|转化横幅/i,
    order: 90,
  },
  {
    key: 'footer',
    categories: ['footer'],
    pattern: /\b(footer|bottom\s*bar|site\s*links|copyright)\b|页脚|底部导航|版权栏/i,
    order: 100,
  },
];

const FULL_PAGE_PATTERN =
  /\b(landing\s*page|home\s*page|homepage|website|web\s*page|full\s*page|sales\s*page|saas\s*page|product\s*page|company\s*site|agency\s*site|portfolio\s*site|startup\s*site|a\s+page|page\s+for|site\s+for)\b|落地页|官网|首页|主页|网站|整页|宣传页|产品页|企业站|页面|网页|界面|展示页|介绍页|单页/i;

const DEFAULT_LANDING_INTENTS = ['hero', 'features', 'testimonials', 'cta', 'footer'];

/** Raw library templates known to overflow at 375px in Chromium physics checks;
 *  deprioritized whenever any clean alternative exists in the same category. */
const OVERFLOW_PRONE_TEMPLATE_IDS = new Set([
  'counter-2',
  'cta-6',
  'cta-9',
  'footer-5',
  'hero-4',
  'hero-8',
  'team-1',
]);

function inspectBlueprintLayout(entry: BlueprintEntry): {
  isStickyOrScroll: boolean;
  hasHorizontalGrid: boolean;
  gridCols: number | null;
  hasIcon: boolean;
} {
  let isStickyOrScroll = /\b(sticky|scroll)\b/i.test(`${entry.name} ${entry.description ?? ''}`);
  let hasHorizontalGrid = false;
  let gridCols: number | null = null;
  let hasIcon = false;

  const checkGridStr = (s: string) => {
    const acssM = /acss_import_grid--(?:auto-)?([2-6])\b/.exec(s);
    if (acssM) {
      hasHorizontalGrid = true;
      gridCols = gridCols ?? parseInt(acssM[1]!, 10);
      return;
    }
    const repM = /repeat\(\s*([2-6])\s*,/.exec(s);
    if (repM) {
      hasHorizontalGrid = true;
      gridCols = gridCols ?? parseInt(repM[1]!, 10);
      return;
    }
    const varM = /var\(\s*--grid-([2-6])\b/.exec(s);
    if (varM) {
      hasHorizontalGrid = true;
      gridCols = gridCols ?? parseInt(varM[1]!, 10);
    }
  };

  for (const el of entry.data.content ?? []) {
    if (!el || typeof el !== 'object') continue;
    if (el.name === 'icon' || el.name === 'svg') hasIcon = true;
    if (typeof el.label === 'string' && /\b(sticky|scroll)\b/i.test(el.label)) {
      isStickyOrScroll = true;
    }
    const cls = el.settings?._cssGlobalClasses;
    if (Array.isArray(cls)) {
      for (const cid of cls) {
        if (typeof cid === 'string') checkGridStr(cid);
      }
    }
    if (typeof el.settings?._gridTemplateColumns === 'string') {
      checkGridStr(el.settings._gridTemplateColumns);
    }
  }

  for (const gc of entry.data.globalClasses ?? []) {
    if (!gc || typeof gc !== 'object') continue;
    if (typeof gc.name === 'string' && /\b(sticky|scroll)\b/i.test(gc.name)) {
      isStickyOrScroll = true;
    }
    if (typeof gc.id === 'string') checkGridStr(gc.id);
    if (typeof gc.settings?._gridTemplateColumns === 'string') {
      checkGridStr(gc.settings._gridTemplateColumns);
    }
  }

  return { isStickyOrScroll, hasHorizontalGrid, gridCols, hasIcon };
}

function pickBestBlueprintForCategories(
  categories: string[],
  byCategory: Map<string, BlueprintEntry[]>,
  usedIds: Set<string>,
  promptLower: string,
  promptTokens: string[],
  promptSeed: number,
): BlueprintEntry | null {
  const wantsIcons = /\bicons?\b|图标/i.test(promptLower);
  const wantsImages = /\b(image|photo|screenshot|visual)\b|图片|配图|截图/i.test(promptLower);
  const wantsButtons = /\b(button|cta)\b|按钮/i.test(promptLower);
  const colMatch = /\b([2-6])[\s-]*(?:card|cards|col|cols|column|columns|tier|tiers|plan|plans)\b|([2-6])\s*(?:列|栏|张|个卡片|个方案)/.exec(promptLower);
  const requestedCols = colMatch ? parseInt(colMatch[1] ?? colMatch[2] ?? '0', 10) : null;

  for (const cat of categories) {
    const allCandidates = (byCategory.get(cat) ?? []).filter((b) => !usedIds.has(b.id));
    if (allCandidates.length === 0) continue;
    const cleanCandidates = allCandidates.filter((b) => !OVERFLOW_PRONE_TEMPLATE_IDS.has(b.id));
    const candidates = cleanCandidates.length > 0 ? cleanCandidates : allCandidates;

    // Deterministic scoring: favor clean horizontal multi-column grid templates
    // with rich editable copy and matching elements, while penalizing
    // sticky-scroll / vertical-list templates when cleaner alternatives exist.
    let best: BlueprintEntry = candidates[0]!;
    let bestScore = -Infinity;

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i]!;
      let score = 0;
      const textSlots = c.slots.filter((s) => s.kind !== 'image').length;
      // Prefer templates with rich editable copy (3..20 slots).
      if (textSlots >= 3 && textSlots <= 20) score += 10;
      else if (textSlots > 0) score += 4;
      else score -= 5;

      const layout = inspectBlueprintLayout(c);
      if (layout.isStickyOrScroll) score -= 25;
      if (layout.hasHorizontalGrid) score += 12;
      if (requestedCols && layout.gridCols === requestedCols) score += 6;
      if (wantsIcons && layout.hasIcon) score += 10;

      const meta = `${c.name} ${c.description ?? ''}`.toLowerCase();
      for (const tok of promptTokens) {
        if (tok.length >= 3 && meta.includes(tok)) score += 3;
      }

      // Hint matching for images / buttons
      if (wantsImages && c.slots.some((s) => s.kind === 'image')) score += 4;
      if (wantsButtons && c.slots.some((s) => s.kind === 'button')) score += 2;

      // Deterministic tie-break spread across prompt hash so different briefs
      // get appropriate variety without randomness.
      const tie = ((promptSeed + i * 31) % 100) / 1000;
      const total = score + tie;
      if (total > bestScore) {
        bestScore = total;
        best = c;
      }
    }
    return best;
  }
  return null;
}

const SINGLE_SECTION_CUES =
  /\b(section|block|card\s*grid|cards?\s*section|banner|strip|bar|table|grid|row|list|form|carousel|slider|accordion|component|widget|module)\b|区块|模块|组件|卡片组|卡片区|网格|横幅|表单|列表|定价表|价格表/i;

/**
 * Determine whether a user prompt is asking for a single specific section or
 * component (e.g. "Design a 3-card feature section with icon, title, and
 * description.", "做一个3列定价表", "Hero section for a coffee shop") rather
 * than a full page or multi-section outline.
 */
export function isSingleSectionPrompt(prompt: string): boolean {
  if (!prompt || typeof prompt !== 'string') return false;
  const trimmed = prompt.trim();
  if (!trimmed) return false;

  // Full-page phrases ("landing page", "生成一个页面给CNCmachine", etc.) are multi-section.
  if (FULL_PAGE_PATTERN.test(trimmed)) return false;

  // Structured outlines with >= 2 labeled sections are multi-section.
  const structured = parseStructuredSections(trimmed);
  if (structured && structured.length >= 2) return false;

  // Ignore inline "CTA button(s)" when counting distinct section intents so
  // "Hero section with two CTA buttons" still counts as 1 section (Hero).
  const intentProbe = trimmed.replace(/\bcta\s+buttons?\b/gi, 'button');
  let matchedIntents = 0;
  for (const rule of INTENT_RULES) {
    if (rule.pattern.test(intentProbe)) {
      matchedIntents++;
      if (matchedIntents >= 2) return false;
    }
  }

  if (matchedIntents === 1) return true;
  return SINGLE_SECTION_CUES.test(trimmed);
}

/**
 * Fast (<5ms) deterministic blueprint selector supporting English & Chinese prompts.
 */
export function selectBlueprintsForPrompt(
  prompt: string,
  catalog: ReadonlyArray<BlueprintEntry>,
  opts?: SelectBlueprintsOptions,
): BlueprintEntry[] {
  if (!prompt || typeof prompt !== 'string') return [];
  const trimmed = prompt.trim();
  if (!trimmed || !Array.isArray(catalog) || catalog.length === 0) return [];

  const maxSections = Math.max(1, Math.min(12, Math.floor(opts?.maxSections ?? 5)));
  const promptLower = trimmed.toLowerCase();
  const promptTokens = promptLower.split(/[^a-z0-9\u4e00-\u9fff]+/).filter(Boolean);
  const promptSeed = stableHash(promptLower);

  // Index catalog by lowercase category
  const byCategory = new Map<string, BlueprintEntry[]>();
  for (const entry of catalog) {
    if (!entry || typeof entry.id !== 'string') continue;
    const cat = (entry.category || 'content').toLowerCase();
    const list = byCategory.get(cat);
    if (list) list.push(entry);
    else byCategory.set(cat, [entry]);
  }

  // 1. Detect all explicitly mentioned intents + their earliest position in prompt
  const matched: Array<{ rule: IntentRule; pos: number }> = [];
  for (const rule of INTENT_RULES) {
    const m = rule.pattern.exec(trimmed);
    if (m) {
      matched.push({ rule, pos: m.index });
    }
  }

  // Also check direct category-name matches for any custom categories in catalog
  const matchedKeys = new Set(matched.map((x) => x.rule.key));
  const extraCategories: Array<{ cat: string; pos: number }> = [];
  for (const cat of byCategory.keys()) {
    if (cat.length < 3) continue;
    const idx = promptLower.indexOf(cat);
    if (idx >= 0) {
      const covered = matched.some((m) => m.rule.categories.includes(cat));
      if (!covered) extraCategories.push({ cat, pos: idx });
    }
  }

  const isFullPage =
    FULL_PAGE_PATTERN.test(trimmed) ||
    (matched.length === 0 && extraCategories.length === 0);

  // If full-page brief (or generic topic brief with no explicit section keywords),
  // augment with default landing structure so Fast Mode handles general prompts.
  if (isFullPage && matched.length < maxSections) {
    for (const defKey of DEFAULT_LANDING_INTENTS) {
      if (matchedKeys.has(defKey)) continue;
      const rule = INTENT_RULES.find((r) => r.key === defKey);
      if (rule) {
        matched.push({ rule, pos: 100_000 + rule.order });
        matchedKeys.add(defKey);
      }
    }
  }

  // Order intents: header first, footer last, explicitly mentioned in prompt order
  // (or natural landing-page order when auto-augmented).
  matched.sort((a, b) => {
    if (a.rule.key === 'header') return -1;
    if (b.rule.key === 'header') return 1;
    if (a.rule.key === 'footer') return 1;
    if (b.rule.key === 'footer') return -1;
    // Both auto-added or both explicit? If mixed on a full-page prompt, use natural page order.
    if (isFullPage) return a.rule.order - b.rule.order;
    return a.pos - b.pos;
  });

  const selected: BlueprintEntry[] = [];
  const usedIds = new Set<string>();

  for (const item of matched) {
    if (selected.length >= maxSections) break;
    const picked = pickBestBlueprintForCategories(
      item.rule.categories,
      byCategory,
      usedIds,
      promptLower,
      promptTokens,
      promptSeed,
    );
    if (picked) {
      usedIds.add(picked.id);
      selected.push(picked);
    }
  }

  for (const extra of extraCategories.sort((a, b) => a.pos - b.pos)) {
    if (selected.length >= maxSections) break;
    const picked = pickBestBlueprintForCategories(
      [extra.cat],
      byCategory,
      usedIds,
      promptLower,
      promptTokens,
      promptSeed,
    );
    if (picked) {
      usedIds.add(picked.id);
      selected.push(picked);
    }
  }

  return selected;
}

// ─── 3. Compact slot-fill prompt builder ──────────────────────────────────

const MAX_SLOTS_PER_BLUEPRINT = 40;

/**
 * Build a compact systemPrompt + userMessage requesting ONLY JSON:
 * `{ themeTokens, sections: [{ blueprintId, slots: { ... } }] }`.
 */
export function buildSlotFillPrompt(
  userPrompt: string,
  selected: ReadonlyArray<BlueprintEntry>,
): { systemPrompt: string; userMessage: string } {
  const cjk = hasCJK(userPrompt);

  const systemPrompt = `You are a conversion copywriter and brand stylist filling structured Bricks Builder layout blueprints.

OUTPUT FORMAT (strict — return ONLY a single valid JSON object, no markdown fences, no prose):
{
  "themeTokens": {
    "primary": "#2563eb",
    "secondary": "#0f172a",
    "accent": "#f59e0b",
    "background": "#ffffff",
    "surface": "#f8fafc",
    "text": "#0f172a",
    "mutedText": "#475569",
    "mode": "light"
  },
  "sections": [
    {
      "blueprintId": "<exact blueprintId from input>",
      "slots": {
        "<slotId>": "<replacement copy>"
      }
    }
  ]
}

RULES:
- Output ONLY valid JSON matching the schema above. Never emit Bricks elements, CSS, HTML tags, or commentary.
- Keep ALL user-visible copy in the SAME language as the user's request (unless the user explicitly asks for another language).
- Match each blueprint's exact "blueprintId" and preserve section order.
- Fill every heading, text, and button slot with authentic, specific copy tailored to the brief (never lorem ipsum or placeholders).
- NEVER copy brand names, framework names, or template names from "sample" (such as "ACSS", "Bricksmaven", "Alpha", "Lorem") — "sample" is ONLY a length/tone guide; write 100% original copy for the USER BRIEF.
- Respect each slot's "maxChars" budget so headings, cards, and buttons stay balanced on desktop and mobile.
- For "image" slots, write a concise descriptive alt text (never invent fake external URLs).
- Choose cohesive hex colors in "themeTokens" matching the brand mood and user brief ("mode": "dark" or "light").`;

  const blueprintsPayload = selected.map((bp) => ({
    blueprintId: bp.id,
    name: bp.name,
    category: bp.category,
    slots: bp.slots.slice(0, MAX_SLOTS_PER_BLUEPRINT).map((s) => ({
      slotId: s.slotId,
      kind: s.kind,
      role: s.role,
      sample: s.sample,
      ...(s.maxChars ? { maxChars: s.maxChars } : {}),
    })),
  }));

  const langNote = cjk
    ? '\n\nLANGUAGE REQUIREMENT (hard): every slot value MUST be written in the SAME LANGUAGE as the user brief above — never drift to English. JSON keys and blueprintId/slotId stay as given.'
    : '';

  const userMessage = `USER BRIEF:
${userPrompt.trim()}

BLUEPRINTS TO FILL (return JSON with themeTokens + sections in this exact order):
${JSON.stringify(blueprintsPayload)}${langNote}`;

  return { systemPrompt, userMessage };
}

// ─── 4. Safe plan parser ──────────────────────────────────────────────────

const ALLOWED_THEME_KEYS = new Set<keyof ThemeTokens>([
  'primary',
  'secondary',
  'accent',
  'background',
  'surface',
  'text',
  'mutedText',
  'fontHeading',
  'fontBody',
  'radius',
  'mode',
]);

/**
 * Safely extract & parse a `BlueprintFillPlan` from raw LLM output using
 * `extractJSON` and `repairJSON`. Returns `null` when invalid or empty.
 */
export function parseBlueprintFillPlan(raw: string): BlueprintFillPlan | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;

  let text = extractJSON(raw) ?? raw.trim();
  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    try {
      text = repairJSON(text);
      parsed = JSON.parse(text);
    } catch {
      return null;
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  if (!Array.isArray(parsed.sections) || parsed.sections.length === 0) return null;

  const sections: BlueprintSectionFill[] = [];
  for (const item of parsed.sections) {
    if (!item || typeof item !== 'object') continue;
    const blueprintId =
      typeof item.blueprintId === 'string' && item.blueprintId.trim()
        ? item.blueprintId.trim()
        : (typeof item.id === 'string' && item.id.trim() ? item.id.trim() : '');
    if (!blueprintId) continue;

    const rawSlots = item.slots && typeof item.slots === 'object' && !Array.isArray(item.slots)
      ? item.slots
      : {};
    const slots: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawSlots)) {
      if (typeof v === 'string') {
        slots[k] = v;
      } else if (typeof v === 'number' || typeof v === 'boolean') {
        slots[k] = String(v);
      }
    }
    sections.push({ blueprintId, slots });
  }

  if (sections.length === 0) return null;

  let themeTokens: ThemeTokens | undefined;
  if (parsed.themeTokens && typeof parsed.themeTokens === 'object' && !Array.isArray(parsed.themeTokens)) {
    const clean: ThemeTokens = {};
    for (const [k, v] of Object.entries(parsed.themeTokens)) {
      if (!ALLOWED_THEME_KEYS.has(k as keyof ThemeTokens)) continue;
      if (typeof v !== 'string') continue;
      const val = v.trim();
      if (!val || !isSafeCssValue(val)) continue;
      if (k === 'mode') {
        if (val === 'light' || val === 'dark') clean.mode = val;
      } else {
        (clean as any)[k] = val;
      }
    }
    if (Object.keys(clean).length > 0) themeTokens = clean;
  }

  return themeTokens ? { themeTokens, sections } : { sections };
}

// ─── 5. Theme token application & hydration ───────────────────────────────

function applyVarFallback(raw: string, tokens: ThemeTokens): string {
  const map: Array<[string, string | undefined]> = [
    ['--primary', tokens.primary],
    ['--primary-hover', tokens.primary],
    ['--secondary', tokens.secondary],
    ['--accent', tokens.accent ?? tokens.primary],
    ['--base', tokens.secondary ?? tokens.primary],
    ['--bg-light', tokens.surface ?? tokens.background],
    ['--neutral-ultra-light', tokens.surface],
    ['--text-dark', tokens.text],
    ['--neutral-ultra-dark', tokens.text],
    ['--neutral-dark', tokens.mutedText ?? tokens.text],
    ['--text-dark-muted', tokens.mutedText],
  ];

  let out = raw;
  for (const [varName, hex] of map) {
    if (!hex) continue;
    // Match `var(--primary)` or `var(--primary, anything)` and ensure fallback is hex
    const escaped = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`var\\(\\s*${escaped}(?:\\s*,[^)]+)?\\)`, 'g');
    out = out.replace(re, `var(${varName}, ${hex})`);
  }
  return out;
}

function walkAndApplyTheme(obj: any, tokens: ThemeTokens): void {
  if (!obj || typeof obj !== 'object') return;
  if (Array.isArray(obj)) {
    for (const item of obj) walkAndApplyTheme(item, tokens);
    return;
  }
  if (typeof obj.raw === 'string' && obj.raw.includes('var(')) {
    obj.raw = applyVarFallback(obj.raw, tokens);
  }
  for (const key of Object.keys(obj)) {
    const val = obj[key];
    if (val && typeof val === 'object') {
      walkAndApplyTheme(val, tokens);
    }
  }
}

function buildThemeCssVars(tokens: ThemeTokens): string {
  const decls: string[] = [];
  if (tokens.primary) decls.push(`--primary: ${tokens.primary}`);
  if (tokens.secondary) {
    decls.push(`--secondary: ${tokens.secondary}`);
    decls.push(`--base: ${tokens.secondary}`);
  }
  if (tokens.accent) decls.push(`--accent: ${tokens.accent}`);
  if (tokens.background) decls.push(`--bg-light: ${tokens.background}`);
  if (tokens.surface) decls.push(`--neutral-ultra-light: ${tokens.surface}`);
  if (tokens.text) decls.push(`--text-dark: ${tokens.text}`);
  if (tokens.mutedText) decls.push(`--neutral-dark: ${tokens.mutedText}`);
  return decls.join('; ');
}

function applyThemeTokensToSection(doc: BricksDocument, tokens: ThemeTokens): void {
  walkAndApplyTheme(doc.globalClasses, tokens);
  walkAndApplyTheme(doc.content, tokens);

  const varsDecl = buildThemeCssVars(tokens);
  const rootSection = doc.content.find((el: any) => el && el.parent === 0);
  if (!rootSection) return;

  if (!rootSection.settings || typeof rootSection.settings !== 'object') {
    rootSection.settings = {};
  }

  // Scope CSS custom properties onto a real class worn by the root section so
  // even sites with ACSS installed inherit the user's chosen palette locally
  // (and nonceGlobalClassNames rewrites the selector cleanly).
  if (varsDecl) {
    const rootClassIds: string[] = Array.isArray(rootSection.settings._cssGlobalClasses)
      ? rootSection.settings._cssGlobalClasses
      : [];
    const targetClass = doc.globalClasses.find(
      (gc: any) =>
        gc &&
        typeof gc.id === 'string' &&
        !gc.id.startsWith('acss_import_') &&
        typeof gc.name === 'string' &&
        gc.name &&
        rootClassIds.includes(gc.id),
    );
    if (targetClass) {
      if (!targetClass.settings || typeof targetClass.settings !== 'object') {
        targetClass.settings = {};
      }
      const existing = typeof targetClass.settings._cssCustom === 'string'
        ? targetClass.settings._cssCustom.trim()
        : '';
      const rule = `.${targetClass.name} { ${varsDecl}; }`;
      targetClass.settings._cssCustom = existing ? `${existing}\n${rule}` : rule;
    }
  }
}

function zeroVerticalMarginsInSettings(settings: any): void {
  if (!settings || typeof settings !== 'object') return;
  for (const key of Object.keys(settings)) {
    if (!/^_margin(?::[a-z_]+)?$/.test(key)) continue;
    const m = settings[key];
    if (!m || typeof m !== 'object' || Array.isArray(m)) continue;
    delete m.top;
    delete m.bottom;
    if (Object.keys(m).length === 0) {
      delete settings[key];
    }
  }
}

function zeroRootSectionVerticalMargin(doc: BricksDocument): void {
  const rootSectionClassIds = new Set<string>();
  const nonRootClassIds = new Set<string>();

  for (const el of doc.content) {
    if (!el || typeof el !== 'object') continue;
    const isRootSection = el.parent === 0 && el.name === 'section';
    const cls = Array.isArray(el.settings?._cssGlobalClasses) ? el.settings._cssGlobalClasses : [];
    if (isRootSection) {
      zeroVerticalMarginsInSettings(el.settings);
      for (const cid of cls) {
        if (typeof cid === 'string') rootSectionClassIds.add(cid);
      }
    } else {
      for (const cid of cls) {
        if (typeof cid === 'string') nonRootClassIds.add(cid);
      }
    }
  }

  for (const gc of doc.globalClasses) {
    if (!gc || typeof gc !== 'object' || typeof gc.id !== 'string') continue;
    if (rootSectionClassIds.has(gc.id) && !nonRootClassIds.has(gc.id)) {
      zeroVerticalMarginsInSettings(gc.settings);
    }
  }
}

/**
 * Hydrate a `BlueprintFillPlan` against `catalog`:
 * deep-clones selected blueprints, fills slots, applies `themeTokens`, and
 * merges via `repairResponsive` + `rewriteSectionIds` +
 * `dedupGlobalClassesByName` + `normalizeIds` + `nonceGlobalClassNames`.
 */
export function hydrateBlueprints(
  plan: BlueprintFillPlan,
  catalog: ReadonlyArray<BlueprintEntry>,
): BricksDocument {
  if (!plan || !Array.isArray(plan.sections) || !Array.isArray(catalog) || catalog.length === 0) {
    return { content: [], globalClasses: [] };
  }

  const byId = new Map<string, BlueprintEntry>();
  for (const entry of catalog) {
    if (entry && typeof entry.id === 'string') {
      byId.set(entry.id, entry);
    }
  }

  const allContent: any[] = [];
  const allClasses: any[] = [];
  let sectionIndex = 0;

  for (const sectionFill of plan.sections) {
    if (!sectionFill || typeof sectionFill.blueprintId !== 'string') continue;
    const entry = byId.get(sectionFill.blueprintId);
    if (!entry) continue;

    // Deep-clone so catalog entries are never mutated across runs or duplicate sections
    const clonedDoc: BricksDocument = {
      content: deepClone(entry.data.content),
      globalClasses: deepClone(entry.data.globalClasses ?? []),
    };

    // Build slotId -> BlueprintSlot and elementId -> BlueprintSlot maps
    const slotBySlotId = new Map<string, BlueprintSlot>();
    const slotByElementId = new Map<string, BlueprintSlot>();
    for (const s of entry.slots) {
      slotBySlotId.set(s.slotId, s);
      slotByElementId.set(s.elementId, s);
    }

    const elementById = new Map<string, any>();
    for (const el of clonedDoc.content) {
      if (el && typeof el.id === 'string') {
        elementById.set(el.id, el);
      }
    }

    // Apply slot replacements
    const fillMap = sectionFill.slots && typeof sectionFill.slots === 'object' ? sectionFill.slots : {};
    for (const [key, rawValue] of Object.entries(fillMap)) {
      if (typeof rawValue !== 'string') continue;
      const value = rawValue.trim();
      if (!value) continue;

      const slot = slotBySlotId.get(key) ?? slotByElementId.get(key);
      const targetEl = slot ? elementById.get(slot.elementId) : elementById.get(key);
      if (!targetEl) continue;

      if (!targetEl.settings || typeof targetEl.settings !== 'object') {
        targetEl.settings = {};
      }

      const kind: BlueprintSlotKind = slot
        ? slot.kind
        : (targetEl.name === 'image'
          ? 'image'
          : targetEl.name === 'heading'
            ? 'heading'
            : targetEl.name === 'button'
              ? 'button'
              : 'text');

      if (kind === 'image') {
        if (!targetEl.settings.image || typeof targetEl.settings.image !== 'object') {
          targetEl.settings.image = { external: true };
        }
        if (/^(https?:\/\/|data:image\/)/i.test(value)) {
          targetEl.settings.image.url = value;
          targetEl.settings.image.external = true;
        } else {
          targetEl.settings.image.alt = value;
        }
      } else {
        targetEl.settings.text = value;
      }
    }

    // Apply theme tokens if present
    if (plan.themeTokens && Object.keys(plan.themeTokens).length > 0) {
      applyThemeTokensToSection(clonedDoc, plan.themeTokens);
    }

    // Per-section hardening + ID namespacing
    zeroRootSectionVerticalMargin(clonedDoc);
    repairResponsive(clonedDoc);
    zeroRootSectionVerticalMargin(clonedDoc);
    rewriteSectionIds(clonedDoc, sectionIndex);
    sectionIndex++;

    for (const el of clonedDoc.content) allContent.push(el);
    for (const gc of clonedDoc.globalClasses) allClasses.push(gc);
  }

  if (allContent.length === 0) {
    return { content: [], globalClasses: [] };
  }

  const merged = dedupGlobalClassesByName(allContent, allClasses);
  normalizeIds(merged);
  nonceGlobalClassNames(merged);

  return {
    content: merged.content,
    globalClasses: merged.globalClasses,
  };
}
