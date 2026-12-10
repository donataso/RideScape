// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

export function formatDuration(ms: number): string {
  const total = Math.floor(ms / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(total / 3600)}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}`;
}

export const fmt = (v: number | undefined, digits = 0) => (v === undefined ? '–' : v.toFixed(digits));

export type TimeFormat = 'system' | '24h' | '12h';

const TIME_FORMAT_OPTIONS: Record<TimeFormat, Intl.DateTimeFormatOptions> = {
  system: {},
  '24h': { hourCycle: 'h23' },
  '12h': { hour12: true },
};

export type DateFormat = 'system' | 'ymd' | 'dmy' | 'mdy';

const pad2 = (n: number) => String(n).padStart(2, '0');

function formatDate(date: Date, dateFormat: Exclude<DateFormat, 'system'>): string {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  if (dateFormat === 'ymd') {
return `${y}-${m}-${d}`;
}
  return dateFormat === 'dmy' ? `${d}/${m}/${y}` : `${m}/${d}/${y}`;
}

export function formatDateTime(ms: number, timeFormat: TimeFormat = 'system', dateFormat: DateFormat = 'system', locale?: string): string {
  const date = new Date(ms);
  if (dateFormat === 'system') {
return date.toLocaleString(locale, TIME_FORMAT_OPTIONS[timeFormat]);
}
  return `${formatDate(date, dateFormat)} ${date.toLocaleTimeString(locale, TIME_FORMAT_OPTIONS[timeFormat])}`;
}

export type Units = 'metric' | 'imperial';

const M_PER_MI = 1609.344;
const M_PER_FT = 0.3048;

/** Metric value ⇄ display value. */
export interface Conversion {
  unit: string;
  fromMetric(value: number): number;
  toMetric(value: number): number;
}

const scale = (unit: string, metricPerDisplay: number): Conversion => ({
  unit,
  fromMetric: (v) => v / metricPerDisplay,
  toMetric: (v) => v * metricPerDisplay,
});

export interface UnitSystem {
  /** From km/h. */
  speed: Conversion;
  /** Long distance, from m. */
  distance: Conversion;
  /** Elevation and short distance, from m. */
  elevation: Conversion;
}

const SYSTEMS: Record<Units, UnitSystem> = {
  metric: { speed: scale('km/h', 1), distance: scale('km', 1000), elevation: scale('m', 1) },
  imperial: {
    speed: scale('mph', M_PER_MI / 1000),
    distance: scale('mi', M_PER_MI),
    elevation: scale('ft', M_PER_FT),
  },
};

export const unitSystem = (units: Units): UnitSystem => SYSTEMS[units];

/** Display value with its unit, e.g. "12.3 km"; "–" when undefined. */
export const fmtUnit = (c: Conversion, metric: number | undefined, digits = 0) =>
  metric === undefined ? '–' : `${c.fromMetric(metric).toFixed(digits)} ${c.unit}`;

export const convert = (c: Conversion, metric: number | undefined) => (metric === undefined ? undefined : c.fromMetric(metric));
