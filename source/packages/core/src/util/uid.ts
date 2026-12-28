// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function uid(existing?: Set<string>): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let s = '';
    for (let i = 0; i < 6; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    if (!existing || !existing.has(s)) return s;
  }
  throw new Error('uid: failed to generate unique id after 50 attempts');
}
