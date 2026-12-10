// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { autoHrZones, hrZoneOf, hrZoneSettings, hrZones, validHrZones } from './hr-zones';

describe('HR zones', () => {
  it('computes zones from max HR', () => {
    expect(autoHrZones('hrMax', 60, 200)).toEqual([100, 120, 140, 160, 180]);
  });

  it('computes zones from HR reserve', () => {
    expect(autoHrZones('hrReserve', 60, 200)).toEqual([130, 144, 158, 172, 186]);
  });

  it('uses manual zones in manual mode', () => {
    const s = hrZoneSettings({ hrZoneMode: 'manual', manualHrZones: [90, 110, 130, 150, 170] });
    expect(hrZones(s)).toEqual([90, 110, 130, 150, 170]);
  });

  it('fills defaults and replaces invalid values', () => {
    expect(hrZoneSettings({})).toEqual({ restingHr: 60, maxHr: 190, hrZoneMode: 'hrReserve', manualHrZones: [125, 138, 151, 164, 177] });
    const s = hrZoneSettings({ restingHr: -1, maxHr: NaN, manualHrZones: [100, 90, 120, 130, 140] });
    expect(s.restingHr).toBe(60);
    expect(s.maxHr).toBe(190);
    expect(s.manualHrZones).toEqual([125, 138, 151, 164, 177]);
  });

  it('validates zone bounds', () => {
    expect(validHrZones([1, 2, 3, 4, 5])).toBe(true);
    expect(validHrZones([1, 2, 3, 4])).toBe(false);
    expect(validHrZones([1, 2, 2, 4, 5])).toBe(false);
    expect(validHrZones(undefined)).toBe(false);
  });

  it('finds the zone of a heart rate', () => {
    const zones = [100, 120, 140, 160, 180];
    expect(hrZoneOf(zones, 99)).toBe(0);
    expect(hrZoneOf(zones, 100)).toBe(1);
    expect(hrZoneOf(zones, 159)).toBe(3);
    expect(hrZoneOf(zones, 220)).toBe(5);
  });
});
