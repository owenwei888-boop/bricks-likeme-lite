// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
export const FORBIDDEN_KEYS = [
  // _cssGlobalClasses and global_classes are ALLOWED — real Bricks v2 templates
  // (BricksMaven, BricksBoard) use them extensively. Removing from forbidden list.
] as const;

export type ForbiddenKey = (typeof FORBIDDEN_KEYS)[number];

export const RESPONSIVE_SUFFIXES = ['', ':mobile_landscape', ':tablet_portrait'] as const;
export type ResponsiveSuffix = (typeof RESPONSIVE_SUFFIXES)[number];

export const BOX_STYLE_KEYS = [
  '_padding', '_margin', '_background', '_border',
  '_width', '_widthMax', '_maxWidth', '_height',
  '_display', '_flexDirection', '_flexWrap', '_alignItems',
  '_justifyContent', '_gap', '_gridTemplateColumns', '_gridGap',
  '_cssGrid', '_position', '_zIndex', '_boxShadow',
] as const;
