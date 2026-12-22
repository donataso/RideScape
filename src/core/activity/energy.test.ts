// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { caloriesKcal, workJ } from './energy';
import type { ActivityRecord } from './recorder';

const START = Date.UTC(2026, 0, 1, 10, 0, 0);

const record = (second: number, powerW: number | undefined): ActivityRecord => ({
  timeMs: START + second * 1000,
  speedMs: 10,
  powerW,
  gradePercent: 0,
  distanceM: second * 10,
  altitudeM: 0,
});

describe('workJ', () => {
  it('adds power over time', () => {
    expect(workJ({ records: [record(0, 100), record(1, 200), record(3, 300)], pauses: [] })).toBe(200 + 600);
  });

  it('skips paused time', () => {
    const pauses = [{ startMs: START + 2000, endMs: START + 10_000, auto: false }];
    expect(workJ({ records: [record(0, 200), record(1, 200), record(11, 200)], pauses })).toBe(200 + 400);
  });

  it('counts records without power as zero', () => {
    expect(workJ({ records: [record(0, 200), record(1, undefined), record(2, 200)], pauses: [] })).toBe(200);
  });

  it('is undefined without power', () => {
    expect(workJ({ records: [record(0, undefined), record(1, undefined)], pauses: [] })).toBeUndefined();
  });
});

describe('caloriesKcal', () => {
  it('gives about 1 kcal per kJ', () => {
    expect(caloriesKcal(500_000)).toBe(500);
    expect(caloriesKcal(undefined)).toBeUndefined();
  });
});
