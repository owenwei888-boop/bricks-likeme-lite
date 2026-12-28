// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import Jimp from 'jimp';
import type { ResizedImage } from './types.js';

const MAX_WIDTH = 800;
const MAX_HEIGHT = 600;
const JPEG_QUALITY = 0.85;

export async function resizeToBase64(
  input: Buffer | Blob,
  fileName?: string,
): Promise<ResizedImage> {
  const buf = Buffer.isBuffer(input)
    ? input
    : Buffer.from(await (input as Blob).arrayBuffer());
  const img = await Jimp.read(buf);

  const w = img.bitmap.width;
  const h = img.bitmap.height;
  if (w > MAX_WIDTH || h > MAX_HEIGHT) {
    const ratio = Math.min(MAX_WIDTH / w, MAX_HEIGHT / h);
    img.scale(ratio);
  }

  // Flatten transparency onto white BEFORE the JPEG encode — JPEG has no
  // alpha channel, so transparent pixels (PNG logos, icons, screenshots)
  // otherwise render with a black background.
  const bg = new Jimp(img.bitmap.width, img.bitmap.height, 0xffffffff);
  bg.composite(img, 0, 0);

  const out = await bg
    .quality(Math.round(JPEG_QUALITY * 100))
    .getBufferAsync(Jimp.MIME_JPEG);
  return {
    base64: out.toString('base64'),
    mimeType: 'image/jpeg',
    fileName,
  };
}
