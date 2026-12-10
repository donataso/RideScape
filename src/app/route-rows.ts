// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo } from 'react';
import { hasTerrainElevation, routePoints } from '@/core/route/elevation';
import type { GeoPoint } from '@/core/route/gpx';
import type { RouteRecord } from '@/core/route/library';
import { Route } from '@/core/route/route';
import { validSmoothingM } from '@/core/route/settings';
import { routeStats, type RouteStats } from '@/core/route/stats';

export interface RouteRow {
  record: RouteRecord;
  route?: Route;
  stats?: RouteStats;
}

const pointsCache = new WeakMap<RouteRecord, GeoPoint[]>();
function pointsOf(record: RouteRecord): GeoPoint[] {
  let points = pointsCache.get(record);
  if (!points) {
    points = routePoints(record);
    pointsCache.set(record, points);
  }
  return points;
}

/** Parsed routes with stats; `route` and `stats` are absent for an invalid GPX. */
export function useRouteRows(records: readonly RouteRecord[], smoothingM: number): RouteRow[] {
  const smoothing = validSmoothingM(smoothingM);
  return useMemo(
    () =>
      records.map((record) => {
        try {
          const route = new Route(pointsOf(record), smoothing, hasTerrainElevation(record));
          return { record, route, stats: routeStats(route) };
        } catch {
          return { record };
        }
      }),
    [records, smoothing],
  );
}
