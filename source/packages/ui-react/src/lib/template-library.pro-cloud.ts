// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
//
// Pro WP IIFE build alias for template-library.ts (1.0.42 Anti-Crack Layer 2):
// Strips all 88 Pro template JSON payloads out of the client JS bundle.
// Activated Pro installs fetch the live catalog from the authenticated WP REST
// proxy (/brickslikeme/v1/pro/templates → license.brickslikeme.com → R2).

export type { LibraryTemplate } from './template-library.js';

export const CATEGORY_META: Record<string, { icon: string; label: string }> = {
  'hero': { icon: '🦸', label: 'Hero Sections' },
  'cta': { icon: '📣', label: 'Call to Action' },
  'feature': { icon: '⭐', label: 'Features' },
  'pricing': { icon: '💰', label: 'Pricing' },
  'team': { icon: '👥', label: 'Team' },
  'testimonials': { icon: '💬', label: 'Testimonials' },
  'footer': { icon: '🦶', label: 'Footers' },
  'header-page': { icon: '🔽', label: 'Headers' },
  'blog-archive': { icon: '📰', label: 'Blog Archive' },
  'blog-section': { icon: '📝', label: 'Blog Sections' },
  'blog-single-page': { icon: '📄', label: 'Blog Single' },
  'contact': { icon: '✉️', label: 'Contact' },
  'content': { icon: '📦', label: 'Content Blocks' },
  'counter': { icon: '🔢', label: 'Counters' },
  'gallery': { icon: '🖼️', label: 'Gallery' },
  'grids-and-cards': { icon: '🎴', label: 'Grids & Cards' },
  'how-it-works': { icon: '⚙️', label: 'How It Works' },
  'logo-section': { icon: '🎨', label: 'Logo Sections' },
  'newsletter': { icon: '📧', label: 'Newsletter' },
  'timeline': { icon: '📅', label: 'Timeline' },
};

export const TEMPLATE_LIBRARY: import('./template-library.js').LibraryTemplate[] = [];
