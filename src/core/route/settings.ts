// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

export const DEFAULT_SMOOTHING_M = 10;

export type RouteEnd = 'rideBack' | 'autoStop';

export const ROUTE_ENDS: { id: RouteEnd; name: string }[] = [
  { id: 'rideBack', name: 'Ride back' },
  { id: 'autoStop', name: 'Auto-stop' },
];

export interface RouteSettings {
  routeSmoothingM: number;
  routeEnd: RouteEnd;
}

export const ROUTE_SETTINGS_DEFAULTS: RouteSettings = {
  routeSmoothingM: DEFAULT_SMOOTHING_M,
  routeEnd: 'rideBack',
};

export function validSmoothingM(value: number): number {
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_SMOOTHING_M;
}
