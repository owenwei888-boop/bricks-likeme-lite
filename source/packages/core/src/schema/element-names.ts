// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
export const ELEMENT_NAMES = [
  'section', 'container', 'div', 'block',
  'heading', 'text-basic', 'text', 'text-link',
  'button', 'image', 'video', 'icon', 'code', 'divider',
  'form', 'counter', 'logo', 'nav-menu', 'search',
  'slider-nested', 'tabs-nested', 'social-icons',
  'image-gallery', 'pagination',
  'post-title', 'post-content', 'post-excerpt', 'post-sharing',
] as const;

export type ElementName = (typeof ELEMENT_NAMES)[number];
