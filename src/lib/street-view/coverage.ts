// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

const OPAQUE = 255;
const SOLID_RADIUS = 1;
const EDGE_RADIUS = 2;

const clamp = (value: number, size: number) => Math.min(size - 1, Math.max(0, value));

function everyNear(x: number, y: number, radius: number, match: (x: number, y: number) => boolean): boolean {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (!match(x + dx, y + dy)) {
        return false;
      }
    }
  }
  return true;
}

/** Clears the photo rings from a coverage tile. Road lines are solid; rings are thin and semi-transparent. */
export function keepRoadLines(rgba: Uint8ClampedArray, width: number, height: number): void {
  const opaque = (x: number, y: number) => rgba[(clamp(y, height) * width + clamp(x, width)) * 4 + 3] === OPAQUE;
  const keep = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!opaque(x, y) || !everyNear(x, y, SOLID_RADIUS, opaque)) {
        continue;
      }
      for (let row = clamp(y - EDGE_RADIUS, height); row <= clamp(y + EDGE_RADIUS, height); row++) {
        keep.fill(1, row * width + clamp(x - EDGE_RADIUS, width), row * width + clamp(x + EDGE_RADIUS, width) + 1);
      }
    }
  }
  keep.forEach((kept, index) => {
    if (!kept) {
      rgba[index * 4 + 3] = 0;
    }
  });
}

export async function loadCoverageTile(url: string, signal: AbortSignal): Promise<ImageBitmap> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`Street View coverage: ${response.status}`);
  }
  const bitmap = await createImageBitmap(await response.blob());
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  keepRoadLines(image.data, image.width, image.height);
  return createImageBitmap(image);
}
