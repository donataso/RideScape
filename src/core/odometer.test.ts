// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { Odometer } from './odometer';

describe('Odometer', () => {
  it('integrates constant speed', () => {
    const o = new Odometer();
    o.update({ speedKmh: 36 }, 0);
    o.update({ speedKmh: 36 }, 1000);
    expect(o.update({ speedKmh: 36 }, 2000)).toBeCloseTo(20);
  });

  it('holds the previous speed over each interval', () => {
    const o = new Odometer();
    o.update({ speedKmh: 36 }, 0);
    o.update({ speedKmh: 72 }, 1000);
    expect(o.update({ speedKmh: 72 }, 2000)).toBeCloseTo(30);
  });

  it('skips long gaps', () => {
    const o = new Odometer();
    o.update({ speedKmh: 36 }, 0);
    expect(o.update({ speedKmh: 36 }, 10_000)).toBe(0);
    expect(o.update({ speedKmh: 36 }, 11_000)).toBeCloseTo(10);
  });

  it('ignores packets without speed', () => {
    const o = new Odometer();
    o.update({ speedKmh: 36 }, 0);
    o.update({ powerW: 200 }, 500);
    expect(o.update({ speedKmh: 36 }, 1000)).toBeCloseTo(10);
  });

  it('prefers trainer distance once seen', () => {
    const o = new Odometer();
    o.update({ speedKmh: 36 }, 0);
    o.update({ distanceM: 500 }, 1000);
    expect(o.update({ speedKmh: 36 }, 2000)).toBe(500);
  });

  it('resets', () => {
    const o = new Odometer();
    o.update({ distanceM: 500 }, 0);
    o.reset();
    o.update({ speedKmh: 36 }, 0);
    expect(o.update({ speedKmh: 36 }, 1000)).toBeCloseTo(10);
  });
});
