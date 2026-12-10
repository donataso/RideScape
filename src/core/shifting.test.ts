// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { Gearbox, geometricRatios, WheelCircumferenceShifting } from './shifting';

describe('geometricRatios', () => {
  it('spans easiest to hardest', () => {
    const r = geometricRatios(5, 1, 16);
    expect(r.map((x) => +x.toFixed(6))).toEqual([1, 2, 4, 8, 16]);
  });
});

describe('Gearbox', () => {
  it('starts in the middle and clamps at the ends', () => {
    const g = new Gearbox([1, 2, 3, 4]);
    expect(g.index).toBe(2);
    g.shift('right', 5);
    expect(g.ratio).toBe(4);
    g.shift('left', -10);
    expect(g.ratio).toBe(1);
  });

  it('emits only on change', () => {
    const g = new Gearbox([1, 2], 1);
    const changed = vi.fn();
    g.changed.on(changed);
    g.shift('right', 1);
    g.shift('right', -1);
    expect(changed.mock.calls).toEqual([[1]]);
  });
});

describe('WheelCircumferenceShifting', () => {
  it('scales circumference by virtual / real ratio', () => {
    const target = { setWheelCircumference: vi.fn() };
    new WheelCircumferenceShifting(target, 2, 2000).setRatio(3);
    expect(target.setWheelCircumference).toHaveBeenCalledWith(3000);
  });
});
