// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { createShifter, DEFAULT_BIKE_ID, isValidBike, newBike, shiftingSetup } from './bike';
import { Drivetrain } from './gearing';
import { Gearbox } from './shifting';

describe('bike', () => {
  it('validates stored bikes', () => {
    expect(isValidBike(newBike('a'))).toBe(true);
    expect(isValidBike({ ...newBike('a'), chainrings: [] })).toBe(false);
    expect(isValidBike({ ...newBike('a'), realCog: 0 })).toBe(false);
    expect(isValidBike(newBike(DEFAULT_BIKE_ID))).toBe(false);
    expect(isValidBike(null)).toBe(false);
  });

  it('uses the real chainring and cog as the real ratio', () => {
    expect(shiftingSetup({ ...newBike('a'), realChainring: 36, realCog: 12, wheelCircumferenceMm: 2096 })).toEqual({
      realRatio: 3,
      wheelCircumferenceMm: 2096,
    });
  });

  it('keeps the geometric gearbox as the default bike', () => {
    expect(createShifter(undefined)).toBeInstanceOf(Gearbox);
    expect(createShifter(newBike('a'))).toBeInstanceOf(Drivetrain);
  });
});
