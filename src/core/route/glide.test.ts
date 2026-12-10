// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { DistanceGlide } from './glide';

/** Frames at 30 fps while integer distance reports of a steady 8.3 m/s come once per second. */
function ride(seconds: number, speedMs = 8.3) {
  const glide = new DistanceGlide();
  const shown: number[] = [];
  for (let ms = 0; ms <= seconds * 1000; ms += 33) {
    if (ms % 1000 < 33) {
glide.update(Math.floor((speedMs * ms) / 1000), speedMs, ms);
}
    shown.push(glide.at(ms)!);
  }
  return shown;
}

describe('DistanceGlide', () => {
  it('starts at the first report', () => {
    const glide = new DistanceGlide();
    expect(glide.at(0)).toBeUndefined();
    glide.update(42, 0, 0);
    expect(glide.at(500)).toBe(42);
  });

  it('never moves back on uneven reports', () => {
    const shown = ride(30);
    for (let i = 1; i < shown.length; i++) {
expect(shown[i]).toBeGreaterThanOrEqual(shown[i - 1]);
}
  });

  it('moves at a steady speed', () => {
    const steps = ride(30).slice(300).map((m, i, all) => (i ? m - all[i - 1] : 0)).slice(1);
    const perFrameM = 8.3 * 0.033;
    for (const step of steps) {
expect(step).toBeCloseTo(perFrameM, 1);
}
  });

  it('stays close to the reported distance', () => {
    const shown = ride(30);
    expect(Math.abs(shown.at(-1)! - 8.3 * 30)).toBeLessThan(5);
  });

  it('stops at the reported distance when speed drops to zero', () => {
    const glide = new DistanceGlide();
    glide.update(100, 8, 0);
    glide.update(108, 0, 1000);
    expect(glide.at(10_000)).toBeLessThanOrEqual(108);
    expect(glide.at(20_000)).toBeGreaterThan(glide.at(1000)! - 1e-9);
  });

  it('jumps on a large gap', () => {
    const glide = new DistanceGlide();
    glide.update(0, 0, 0);
    glide.update(5000, 0, 1000);
    expect(glide.at(1000)).toBe(5000);
  });
});
