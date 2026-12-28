// SPDX-License-Identifier: GPL-2.0-or-later
// Part of the Bricks Likeme project.
import type { ResizedImage } from './types.js';

const MAX_WIDTH = 800;
const MAX_HEIGHT = 600;
const JPEG_QUALITY = 0.85;

export async function resizeToBase64(
  input: Buffer | Blob,
  fileName?: string,
): Promise<ResizedImage> {
  if (typeof Blob === 'undefined' || typeof document === 'undefined') {
    throw new Error('resize-browser requires a browser environment with Blob and document');
  }
  const blob = input instanceof Blob ? input : new Blob([input as BlobPart]);
  const arrayBuffer = await blob.arrayBuffer();

  const bitmap = await createImageBitmap(new Blob([arrayBuffer]));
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

  const jpegBlob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('canvas.toBlob returned null'))),
      'image/jpeg',
      JPEG_QUALITY,
    );
  });

  const jpegBuffer = new Uint8Array(await jpegBlob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < jpegBuffer.length; i++) binary += String.fromCharCode(jpegBuffer[i]!);
  return {
    base64: btoa(binary),
    mimeType: 'image/jpeg',
    fileName,
  };
}
