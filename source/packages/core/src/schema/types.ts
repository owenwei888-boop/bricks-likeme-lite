// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import type { ElementName } from './element-names.js';

export interface BricksElementSettings {
  text?: string;
  tag?: string;
  link?: { url: string; type?: string; isFrontPage?: boolean };
  [key: string]: unknown;
}

export interface BricksElement {
  id: string;
  name: ElementName;
  parent: 0 | string;
  children: string[];
  settings: BricksElementSettings;
  label?: string;
}

export interface BricksGlobalClass {
  id: string;
  name?: string;
  settings?: BricksElementSettings;
}

export interface BricksJSON {
  id: number;
  name: string;
  title: string;
  type: 'section';
  content: BricksElement[];
  templateType?: 'section';
  /** Bricks v2 pastes carry globalClasses; the generator emits it too. */
  globalClasses?: BricksGlobalClass[];
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
}
