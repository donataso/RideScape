// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GeoPoint } from './gpx';
import { DEFAULT_SMOOTHING_M } from './settings';

const EARTH_RADIUS_M = 6_371_008.8;
const rad = (deg: number) => (deg * Math.PI) / 180;

export function haversineM(a: Position, b: Position): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface Position {
  lat: number;
  lon: number;
}

/**
 * Smoothed elevation is the mean of the piecewise-linear raw profile over a centered window,
 * so a window smaller than the point spacing approaches the raw profile.
 */
export class Route {
  /** 0 everywhere when the route has no elevation. */
  readonly points: Required<GeoPoint>[];
  readonly hasElevation: boolean;
  readonly distancesM: number[];
  readonly lengthM: number;
  readonly smoothingM: number;
  readonly #integrals: number[];

  constructor(
    source: GeoPoint[],
    smoothingM = DEFAULT_SMOOTHING_M,
    /** Elevation comes from terrain data. */
    readonly terrainElevation = false,
  ) {
    this.hasElevation = source.every((p) => p.ele !== undefined);
    const points = source.map(({ lat, lon, ele = 0 }) => ({ lat, lon, ele: this.hasElevation ? ele : 0 }));
    this.points = points;
    if (points.length < 2) {
throw new Error('Route needs at least 2 points');
}
    this.smoothingM = Math.max(0, smoothingM);
    this.distancesM = [0];
    this.#integrals = [0];
    for (let i = 1; i < points.length; i++) {
      const stepM = haversineM(points[i - 1], points[i]);
      this.distancesM.push(this.distancesM[i - 1] + stepM);
      this.#integrals.push(this.#integrals[i - 1] + (stepM * (points[i - 1].ele + points[i].ele)) / 2);
    }
    this.lengthM = this.distancesM.at(-1)!;
    if (this.lengthM <= 0) {
throw new Error('Route has no length');
}
  }

  positionAt(distanceM: number): Position {
    const { i, t } = this.#locate(distanceM);
    const a = this.points[i];
    const b = this.points[i + 1];
    return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
  }

  rawElevationAt(distanceM: number): number {
    const { i, t } = this.#locate(distanceM);
    return this.points[i].ele + (this.points[i + 1].ele - this.points[i].ele) * t;
  }

  elevationAt(distanceM: number): number {
    const [from, to] = this.#window(distanceM);
    if (to - from < 1e-9) {
return this.rawElevationAt(distanceM);
}
    return (this.#integralTo(to) - this.#integralTo(from)) / (to - from);
  }

  /** Percent, in the forward direction. Derivative of the smoothed elevation. */
  gradeAt(distanceM: number): number {
    const [from, to] = this.#window(distanceM);
    if (to - from < 1e-9) {
      const { i } = this.#locate(distanceM);
      const runM = this.distancesM[i + 1] - this.distancesM[i];
      return runM > 0 ? ((this.points[i + 1].ele - this.points[i].ele) / runM) * 100 : 0;
    }
    return ((this.rawElevationAt(to) - this.rawElevationAt(from)) / (to - from)) * 100;
  }

  get ascentM(): number {
    return this.#elevationChange().ascentM;
  }

  get descentM(): number {
    return this.#elevationChange().descentM;
  }

  #elevationChange(): { ascentM: number; descentM: number } {
    let ascentM = 0;
    let descentM = 0;
    let previous = this.elevationAt(0);
    for (const d of this.distancesM.slice(1)) {
      const ele = this.elevationAt(d);
      if (ele > previous) {
ascentM += ele - previous;
} else {
descentM += previous - ele;
}
      previous = ele;
    }
    return { ascentM, descentM };
  }

  #window(distanceM: number): [number, number] {
    const d = this.#clamp(distanceM);
    const half = this.smoothingM / 2;
    return [Math.max(0, d - half), Math.min(this.lengthM, d + half)];
  }

  #clamp(distanceM: number): number {
    return Math.min(this.lengthM, Math.max(0, distanceM));
  }

  #integralTo(distanceM: number): number {
    const { i } = this.#locate(distanceM);
    const d = this.#clamp(distanceM);
    return this.#integrals[i] + ((d - this.distancesM[i]) * (this.points[i].ele + this.rawElevationAt(d))) / 2;
  }

  /** Segment i (points i and i+1) and fraction t along it. */
  #locate(distanceM: number): { i: number; t: number } {
    const d = this.#clamp(distanceM);
    let lo = 0;
    let hi = this.distancesM.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.distancesM[mid] <= d) {
lo = mid;
} else {
hi = mid - 1;
}
    }
    const runM = this.distancesM[lo + 1] - this.distancesM[lo];
    return { i: lo, t: runM > 0 ? Math.min(1, (d - this.distancesM[lo]) / runM) : 0 };
  }
}
