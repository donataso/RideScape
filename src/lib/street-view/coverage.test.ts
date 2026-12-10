// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { keepRoadLines } from './coverage';

const SIZE = 32;

function tile(alphaAt: (x: number, y: number) => number) {
  const rgba = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      rgba[(y * SIZE + x) * 4 + 3] = alphaAt(x, y);
    }
  }
  return rgba;
}

const lineAlpha = (x: number) => (x >= 4 && x <= 10 ? 255 : x === 3 || x === 11 ? 64 : 0);
const ringAlpha = (x: number, y: number) => (Math.abs(Math.hypot(x - 22, y - 16) - 4) < 1 ? 191 : 0);

describe('keepRoadLines', () => {
  it('clears photo rings and keeps road lines with their edges', () => {
    const rgba = tile((x, y) => lineAlpha(x) || ringAlpha(x, y));
    keepRoadLines(rgba, SIZE, SIZE);
    expect(rgba).toEqual(tile(lineAlpha));
  });

  it('clears the opaque spots where rings overlap', () => {
    const rgba = tile((x, y) => (x === 22 && y >= 12 && y <= 13 ? 255 : ringAlpha(x, y)));
    keepRoadLines(rgba, SIZE, SIZE);
    expect(rgba.some((value) => value > 0)).toBe(false);
  });
});
