// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

export const RIDE_METRICS = [
  { id: 'power', label: 'Power' },
  { id: 'cadence', label: 'Cadence' },
  { id: 'hr', label: 'Heart rate' },
  { id: 'speed', label: 'Speed' },
  { id: 'gear', label: 'Gear' },
  { id: 'grade', label: 'Grade' },
  { id: 'time', label: 'Time' },
  { id: 'distance', label: 'Distance' },
  { id: 'ascent', label: 'Elevation gain' },
  { id: 'descent', label: 'Elevation loss' },
  { id: 'calories', label: 'Calories' },
  { id: 'left', label: 'To go' },
] as const;

export type RideMetricId = (typeof RIDE_METRICS)[number]['id'];

export const rideMetricLabel = (id: RideMetricId) => RIDE_METRICS.find((m) => m.id === id)!.label;
