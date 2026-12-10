// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { linearFit, loadElevations, type TerrainLoader } from '../terrain';
import { parseGpx, type GeoPoint } from './gpx';
import type { RouteRecord } from './library';
import { Route } from './route';

const STEP_M = 10;

const withoutElevation = (points: GeoPoint[]): GeoPoint[] => points.map(({ lat, lon }) => ({ lat, lon }));

/** Adds points between the GPX points, because those can be far apart. */
function withElevations(points: GeoPoint[], elevationsM: number[]): GeoPoint[] {
  const flat = new Route(withoutElevation(points));
  const stepM = flat.lengthM / (elevationsM.length - 1);
  const elevationAt = (distanceM: number) => {
    const index = Math.min(elevationsM.length - 2, Math.floor(distanceM / stepM));
    return elevationsM[index] + (elevationsM[index + 1] - elevationsM[index]) * (distanceM / stepM - index);
  };
  let sample = 1;
  return points.flatMap(({ lat, lon }, i) => {
    const distanceM = flat.distancesM[i];
    const added: GeoPoint[] = [];
    for (; sample * stepM < distanceM; sample++) {
      added.push({ ...flat.positionAt(sample * stepM), ele: elevationsM[sample] });
    }
    return [...added, { lat, lon, ele: elevationAt(distanceM) }];
  });
}

export function routePoints({ gpx, elevationsM }: Pick<RouteRecord, 'gpx' | 'elevationsM'>): GeoPoint[] {
  const points = parseGpx(gpx);
  if (!elevationsM) {
    return points;
  }
  return elevationsM.length > 1 ? withElevations(points, elevationsM) : withoutElevation(points);
}

export const hasTerrainElevation = ({ elevationsM }: Pick<RouteRecord, 'elevationsM'>) => !!elevationsM?.length;

export function routeOf(record: Pick<RouteRecord, 'gpx' | 'elevationsM'>, smoothingM?: number): Route {
  return new Route(routePoints(record), smoothingM, hasTerrainElevation(record));
}

/** Terrain elevations at equal steps from the start to the end of the route. */
export async function fetchElevations(route: Route, load: TerrainLoader): Promise<number[]> {
  const steps = Math.max(1, Math.ceil(route.lengthM / STEP_M));
  const stepM = route.lengthM / steps;
  const raw = await loadElevations(
    load,
    Array.from({ length: steps + 1 }, (_, i) => route.positionAt(i * stepM)),
  );
  const rawAt = (distanceM: number) => {
    const index = Math.min(steps - 1, Math.floor(distanceM / stepM));
    return raw[index] + (raw[index + 1] - raw[index]) * (distanceM / stepM - index);
  };
  return raw.map((elevationM, i) => {
    const fit = linearFit(rawAt, i * stepM, { fromM: 0, toM: route.lengthM });
    return Math.round((fit?.elevationM ?? elevationM) * 10) / 10;
  });
}
