// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { BrakePulls } from './brake-pulls';

describe('BrakePulls', () => {
  it('gives a side once per pull', () => {
    const pulls = new BrakePulls();
    expect(pulls.update({ left: 30, right: 0 })).toEqual([]);
    expect(pulls.update({ left: 60, right: 0 })).toEqual(['left']);
    expect(pulls.update({ left: 100, right: 0 })).toEqual([]);
    expect(pulls.update({ left: 40, right: 0 })).toEqual([]);
    expect(pulls.update({ left: 60, right: 0 })).toEqual([]);
    expect(pulls.update({ left: 0, right: 0 })).toEqual([]);
    expect(pulls.update({ left: 60, right: 0 })).toEqual(['left']);
  });

  it('reads the sides apart and ignores the sign', () => {
    const pulls = new BrakePulls();
    expect(pulls.update({ left: 100, right: 0 })).toEqual(['left']);
    expect(pulls.update({ left: 100, right: -100 })).toEqual(['right']);
  });
});
