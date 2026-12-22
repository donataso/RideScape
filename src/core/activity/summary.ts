// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { workJ } from './energy';
import { defined, elevationChange, max, mean } from './fit';
import type { ActivityData, ProfilePoint } from './recorder';

export interface ActivitySummary {
  timerMs: number;
  distanceM: number;
  ascentM: number;
  /** Absent in older saved entries. */
  descentM?: number;
  avgPowerW?: number;
  maxPowerW?: number;
  avgHeartRate?: number;
  maxHeartRate?: number;
  avgCadenceRpm?: number;
  maxCadenceRpm?: number;
  avgSpeedKmh?: number;
  maxSpeedKmh?: number;
  /** Absent without power and in older saved entries. */
  workJ?: number;
}

const MS_TO_KMH = 3.6;

export function timerMs({ startMs, stopMs, pauses }: ActivityData): number {
  return stopMs - startMs - pauses.reduce((sum, p) => sum + p.endMs - p.startMs, 0);
}

export function summarize(data: ActivityData): ActivitySummary {
  const { records } = data;
  const timer = timerMs(data);
  const distanceM = records.at(-1)?.distanceM ?? 0;
  const powers = defined(records.map((r) => r.powerW));
  const heartRates = defined(records.map((r) => r.heartRate));
  const cadences = defined(records.map((r) => r.cadenceRpm));
  const maxSpeedMs = max(records.map((r) => r.speedMs));
  return {
    timerMs: timer,
    distanceM,
    ascentM: elevationChange(records).ascent,
    descentM: elevationChange(records).descent,
    avgPowerW: mean(powers),
    maxPowerW: max(powers),
    avgHeartRate: mean(heartRates),
    maxHeartRate: max(heartRates),
    avgCadenceRpm: mean(cadences),
    maxCadenceRpm: max(cadences),
    avgSpeedKmh: timer > 0 ? (distanceM / (timer / 1000)) * MS_TO_KMH : undefined,
    maxSpeedKmh: maxSpeedMs === undefined ? undefined : maxSpeedMs * MS_TO_KMH,
    workJ: workJ(data),
  };
}

/** Timer seconds per record: elapsed time without pauses. */
export function timerSeconds({ startMs, records, pauses }: Pick<ActivityData, 'startMs' | 'records' | 'pauses'>): number[] {
  return records.map((r) => {
    const paused = pauses.reduce((sum, p) => sum + Math.max(0, Math.min(p.endMs, r.timeMs) - p.startMs), 0);
    return (r.timeMs - startMs - paused) / 1000;
  });
}

export interface SeriesRow {
  timerS: number;
  distanceM: number;
  speedKmh: number;
  altitudeM: number;
  gradePercent: number;
  powerW?: number;
  heartRate?: number;
  cadenceRpm?: number;
  latDeg?: number;
  lonDeg?: number;
}

export interface ActivitySeries {
  /** One per record, so charts share indexes. */
  rows: SeriesRow[];
  /** One per profile point, with the values of the nearest record; `rows` without a profile. */
  distanceRows: SeriesRow[];
  track: [number, number][];
}

export function activitySeries(data: Pick<ActivityData, 'startMs' | 'records' | 'pauses' | 'profile'>): ActivitySeries {
  const seconds = timerSeconds(data);
  const rows = data.records.map((r, i) => ({
    timerS: seconds[i],
    distanceM: r.distanceM,
    speedKmh: r.speedMs * MS_TO_KMH,
    altitudeM: r.altitudeM,
    gradePercent: r.gradePercent,
    powerW: r.powerW,
    heartRate: r.heartRate,
    cadenceRpm: r.cadenceRpm,
    latDeg: r.latDeg,
    lonDeg: r.lonDeg,
  }));
  return {
    rows,
    distanceRows: data.profile?.length && rows.length ? profileRows(rows, data.profile) : rows,
    track: rows.flatMap((r) => (r.latDeg !== undefined && r.lonDeg !== undefined ? [[r.latDeg, r.lonDeg] as [number, number]] : [])),
  };
}

function profileRows(rows: SeriesRow[], profile: ProfilePoint[]): SeriesRow[] {
  let i = 0;
  return profile.map((p) => {
    while (i + 1 < rows.length && Math.abs(rows[i + 1].distanceM - p.distanceM) < Math.abs(rows[i].distanceM - p.distanceM)) {
i++;
}
    return { ...rows[i], distanceM: p.distanceM, altitudeM: p.altitudeM, gradePercent: p.gradePercent };
  });
}
