// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { RidePosition } from '@/core/route/ride';
import type { Route } from '@/core/route/route';

const HEADING_LOOKAHEAD_M = 10;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Degrees clockwise from north, in the riding direction. */
export function headingDeg(route: Route, position: RidePosition): number {
  const step = position.direction === 'out' ? HEADING_LOOKAHEAD_M : -HEADING_LOOKAHEAD_M;
  let fromM = position.routeM;
  const toM = Math.min(route.lengthM, Math.max(0, fromM + step));
  if (toM === fromM) {
fromM -= step;
}
  const a = route.positionAt(fromM);
  const b = route.positionAt(toM);
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
