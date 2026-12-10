// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { decodeTerrarium, type TerrainTile } from '@/core/terrain';

export const MAPTERHORN_ATTRIBUTION = '<a href="https://mapterhorn.com/attribution" target="_blank">© Mapterhorn</a>';

export async function loadMapterhornTile(z: number, x: number, y: number): Promise<TerrainTile> {
  const response = await fetch(`https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`);
  if (!response.ok) {
    throw new Error(`Elevation tile: HTTP ${response.status}`);
  }
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const size = image.width;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  image.close();
  return decodeTerrarium(context.getImageData(0, 0, size, size).data, size);
}
