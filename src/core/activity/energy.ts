// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ActivityData } from './recorder';

/** Mechanical work from power, without paused time; undefined without power. */
export function workJ({ records, pauses }: Pick<ActivityData, 'records' | 'pauses'>): number | undefined {
  if (!records.some((r) => r.powerW !== undefined)) {
    return undefined;
  }
  let total = 0;
  for (let i = 1; i < records.length; i++) {
    const fromMs = records[i - 1].timeMs;
    const toMs = records[i].timeMs;
    const pausedMs = pauses.reduce((sum, p) => sum + Math.max(0, Math.min(p.endMs, toMs) - Math.max(p.startMs, fromMs)), 0);
    total += ((records[i].powerW ?? 0) * (toMs - fromMs - pausedMs)) / 1000;
  }
  return total;
}

/** Gross efficiency of about 24 % cancels 4.184 kJ/kcal, so 1 kJ of work is about 1 kcal burned, resting burn included. */
export const caloriesKcal = (work: number | undefined) => (work === undefined ? undefined : work / 1000);
