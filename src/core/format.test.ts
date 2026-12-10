// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { fmtUnit, formatDateTime, unitSystem } from './format';

describe('unitSystem', () => {
  it('keeps metric values', () => {
    const u = unitSystem('metric');
    expect(u.speed.fromMetric(36)).toBe(36);
    expect(u.distance.fromMetric(1500)).toBe(1.5);
    expect(u.elevation.fromMetric(100)).toBe(100);
    expect([u.speed.unit, u.distance.unit, u.elevation.unit]).toEqual(['km/h', 'km', 'm']);
  });

  it('converts to imperial', () => {
    const u = unitSystem('imperial');
    expect(u.speed.fromMetric(1.609344)).toBeCloseTo(1);
    expect(u.distance.fromMetric(1609.344)).toBeCloseTo(1);
    expect(u.elevation.fromMetric(0.3048)).toBeCloseTo(1);
    expect([u.speed.unit, u.distance.unit, u.elevation.unit]).toEqual(['mph', 'mi', 'ft']);
  });

  it('converts input back to metric', () => {
    const u = unitSystem('imperial');
    expect(u.elevation.toMetric(u.elevation.fromMetric(123))).toBeCloseTo(123);
    expect(u.distance.toMetric(1)).toBeCloseTo(1609.344);
  });
});

describe('fmtUnit', () => {
  it('formats with unit', () => {
    expect(fmtUnit(unitSystem('imperial').elevation, 100)).toBe('328 ft');
    expect(fmtUnit(unitSystem('metric').distance, 12345, 1)).toBe('12.3 km');
    expect(fmtUnit(unitSystem('metric').distance, undefined)).toBe('–');
  });
});

describe('formatDateTime', () => {
  const ms = new Date(2026, 0, 2, 15, 4, 5).getTime();

  it('uses a 24-hour clock', () => {
    expect(formatDateTime(ms, '24h', 'system', 'en-US')).toMatch(/15:04:05/);
  });

  it('uses a 12-hour clock', () => {
    expect(formatDateTime(ms, '12h', 'system', 'en-GB')).toMatch(/3:04:05\spm/i);
  });

  it('follows the locale by default', () => {
    expect(formatDateTime(ms, 'system', 'system', 'en-US')).toMatch(/3:04:05\sPM/);
    expect(formatDateTime(ms, 'system', 'system', 'en-GB')).toMatch(/15:04:05/);
  });

  it('uses the date format', () => {
    expect(formatDateTime(ms, '24h', 'ymd', 'en-US')).toBe('2026-01-02 15:04:05');
    expect(formatDateTime(ms, '24h', 'dmy', 'en-US')).toBe('02/01/2026 15:04:05');
    expect(formatDateTime(ms, '24h', 'mdy', 'en-US')).toBe('01/02/2026 15:04:05');
    expect(formatDateTime(ms, '12h', 'ymd', 'en-US')).toMatch(/^2026-01-02 3:04:05\sPM$/);
  });

  it('keeps the locale date by default', () => {
    expect(formatDateTime(ms, '24h', 'system', 'en-US')).toMatch(/1\/2\/2026/);
  });
});
