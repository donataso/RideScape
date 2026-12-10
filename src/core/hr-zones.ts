// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

export type HrZoneMode = 'hrMax' | 'hrReserve' | 'manual';

export const HR_ZONE_MODES: { id: HrZoneMode; name: string }[] = [
  { id: 'hrMax', name: '% of max HR' },
  { id: 'hrReserve', name: '% of HR reserve' },
  { id: 'manual', name: 'Manual' },
];

export const HR_ZONE_PERCENTS = [50, 60, 70, 80, 90];
export const HR_ZONE_COLORS = ['#9ca3af', '#3b82f6', '#22c55e', '#f97316', '#ef4444'];
export const DEFAULT_RESTING_HR = 60;
export const DEFAULT_MAX_HR = 190;

export interface HrZoneSettings {
  restingHr: number;
  maxHr: number;
  hrZoneMode: HrZoneMode;
  /** Lower bounds of the zones, used in manual mode. */
  manualHrZones: number[];
}

/** Lower bounds of zones 1..5. */
export type HrZones = number[];

export function autoHrZones(mode: Exclude<HrZoneMode, 'manual'>, restingHr: number, maxHr: number): HrZones {
  const base = mode === 'hrReserve' ? restingHr : 0;
  return HR_ZONE_PERCENTS.map((p) => Math.round(base + (p / 100) * (maxHr - base)));
}

export function validHrZones(zones: unknown): zones is HrZones {
  return (
    Array.isArray(zones) &&
    zones.length === HR_ZONE_PERCENTS.length &&
    zones.every((z, i) => Number.isFinite(z) && z > 0 && (i === 0 || z > zones[i - 1]))
  );
}

export function validHr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : fallback;
}

export function hrZoneSettings(s: Partial<HrZoneSettings>): HrZoneSettings {
  const restingHr = validHr(s.restingHr, DEFAULT_RESTING_HR);
  const maxHr = validHr(s.maxHr, DEFAULT_MAX_HR);
  const hrZoneMode = HR_ZONE_MODES.some((m) => m.id === s.hrZoneMode) ? s.hrZoneMode! : 'hrReserve';
  const manualHrZones = validHrZones(s.manualHrZones) ? s.manualHrZones : autoHrZones('hrReserve', restingHr, maxHr);
  return { restingHr, maxHr, hrZoneMode, manualHrZones };
}

export function hrZones(s: HrZoneSettings): HrZones {
  return s.hrZoneMode === 'manual' ? s.manualHrZones : autoHrZones(s.hrZoneMode, s.restingHr, s.maxHr);
}

/** 1..5; 0 below zone 1. */
export function hrZoneOf(zones: HrZones, hr: number): number {
  let zone = 0;
  zones.forEach((lower, i) => {
    if (hr >= lower) {
zone = i + 1;
}
  });
  return zone;
}
