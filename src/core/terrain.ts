// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ProfilePoint } from './activity/recorder';

export const TERRAIN_ZOOM = 12;
const MAX_TILES = 8;
const RETRY_MS = 30_000;
const GRADE_WINDOW_M = 75;
const GRADE_STEP_M = 5;
const MIN_GRADE_SPAN_M = 30;
const AHEAD_STEP_M = 10;
const MAX_PROFILE_POINTS = 200;

interface LatLon {
  lat: number;
  lon: number;
}

/** Square tile of elevations, row by row. */
export interface TerrainTile {
  size: number;
  elevationsM: Float32Array;
}

export type TerrainLoader = (z: number, x: number, y: number) => Promise<TerrainTile>;

/** Converts RGBA pixels in terrarium encoding. */
export function decodeTerrarium(rgba: ArrayLike<number>, size: number): TerrainTile {
  const elevationsM = new Float32Array(size * size);
  for (let i = 0; i < elevationsM.length; i++) {
    elevationsM[i] = rgba[i * 4] * 256 + rgba[i * 4 + 1] + rgba[i * 4 + 2] / 256 - 32768;
  }
  return { size, elevationsM };
}

function tilePosition({ lat, lon }: LatLon) {
  const count = 2 ** TERRAIN_ZOOM;
  const sin = Math.sin((lat * Math.PI) / 180);
  return { x: ((lon + 180) / 360) * count, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * count };
}

function interpolate({ size, elevationsM }: TerrainTile, u: number, v: number): number {
  const clamp = (value: number) => Math.min(size - 1, Math.max(0, value));
  const px = clamp(u * size - 0.5);
  const py = clamp(v * size - 0.5);
  const [x0, y0] = [Math.floor(px), Math.floor(py)];
  const [x1, y1] = [clamp(x0 + 1), clamp(y0 + 1)];
  const row = (y: number) => elevationsM[y * size + x0] * (1 - px + x0) + elevationsM[y * size + x1] * (px - x0);
  return row(y0) * (1 - py + y0) + row(y1) * (py - y0);
}

/** Elevation by position. A missing tile is loaded in the background. */
export class Terrain {
  readonly #tiles = new Map<string, TerrainTile>();
  readonly #loading = new Set<string>();
  readonly #retryAtMs = new Map<string, number>();

  constructor(
    private readonly load: TerrainLoader,
    private readonly now: () => number = Date.now,
  ) {}

  elevationAt(point: LatLon): number | undefined {
    const { x, y } = tilePosition(point);
    const [tileX, tileY] = [Math.floor(x), Math.floor(y)];
    const key = `${tileX}/${tileY}`;
    const tile = this.#tiles.get(key);
    if (!tile) {
      void this.#request(key, tileX, tileY);
      return undefined;
    }
    this.#tiles.delete(key);
    this.#tiles.set(key, tile);
    return interpolate(tile, x - tileX, y - tileY);
  }

  async #request(key: string, x: number, y: number): Promise<void> {
    if (this.#loading.has(key) || this.now() < (this.#retryAtMs.get(key) ?? 0)) {
      return;
    }
    this.#loading.add(key);
    try {
      this.#tiles.set(key, await this.load(TERRAIN_ZOOM, x, y));
      this.#retryAtMs.delete(key);
      if (this.#tiles.size > MAX_TILES) {
        this.#tiles.delete(this.#tiles.keys().next().value!);
      }
    } catch {
      this.#retryAtMs.set(key, this.now() + RETRY_MS);
    } finally {
      this.#loading.delete(key);
    }
  }
}

/** Elevations at the points. Throws when a tile does not load. */
export async function loadElevations(load: TerrainLoader, points: LatLon[]): Promise<number[]> {
  const tiles = new Map<string, Promise<TerrainTile>>();
  return Promise.all(
    points.map(async (point) => {
      const { x, y } = tilePosition(point);
      const [tileX, tileY] = [Math.floor(x), Math.floor(y)];
      const key = `${tileX}/${tileY}`;
      const tile = tiles.get(key) ?? load(TERRAIN_ZOOM, tileX, tileY);
      tiles.set(key, tile);
      return interpolate(await tile, x - tileX, y - tileY);
    }),
  );
}

/** Best-fit line through the elevations around `distanceM`; undefined without enough elevations. */
export function linearFit(
  elevationAt: (distanceM: number) => number | undefined,
  distanceM: number,
  road: { fromM: number; toM: number },
): { elevationM: number; gradePercent: number } | undefined {
  const fromM = Math.max(road.fromM, distanceM - GRADE_WINDOW_M);
  const toM = Math.min(road.toM, distanceM + GRADE_WINDOW_M);
  const points: [number, number][] = [];
  for (let d = fromM; d <= toM; d += GRADE_STEP_M) {
    const elevation = elevationAt(d);
    if (elevation !== undefined) {
      points.push([d, elevation]);
    }
  }
  if (points.length < 2 || points[points.length - 1][0] - points[0][0] < MIN_GRADE_SPAN_M) {
    return undefined;
  }
  const mean = (axis: 0 | 1) => points.reduce((sum, point) => sum + point[axis], 0) / points.length;
  const [meanD, meanE] = [mean(0), mean(1)];
  const covariance = points.reduce((sum, [d, e]) => sum + (d - meanD) * (e - meanE), 0);
  const variance = points.reduce((sum, [d]) => sum + (d - meanD) ** 2, 0);
  const slope = covariance / variance;
  return { elevationM: meanE + slope * (distanceM - meanD), gradePercent: slope * 100 };
}

export function gradePercentAt(...args: Parameters<typeof linearFit>): number | undefined {
  return linearFit(...args)?.gradePercent;
}

/** The ridden profile, thinned for a chart, continued to `toM` with the grade of the road ahead. */
export function extendedProfile(ridden: ProfilePoint[], gradeAt: (distanceM: number) => number | undefined, toM: number): ProfilePoint[] {
  const last = ridden.at(-1);
  if (!last) {
    return [];
  }
  const every = Math.ceil(ridden.length / MAX_PROFILE_POINTS);
  const points = ridden.filter((point, i) => i % every === 0 || point === last);
  let { altitudeM } = last;
  for (let distanceM = last.distanceM + AHEAD_STEP_M; distanceM <= toM; distanceM += AHEAD_STEP_M) {
    const gradePercent = gradeAt(distanceM);
    if (gradePercent === undefined) {
      break;
    }
    altitudeM += (gradePercent / 100) * AHEAD_STEP_M;
    points.push({ distanceM, altitudeM, gradePercent });
  }
  return points;
}

/** Altitude on the profile line. */
export function profileAltitudeAt(profile: ProfilePoint[], distanceM: number): number | undefined {
  const index = profile.findIndex((point) => point.distanceM >= distanceM);
  if (index <= 0) {
    return (index === 0 ? profile[0] : profile.at(-1))?.altitudeM;
  }
  const from = profile[index - 1];
  const to = profile[index];
  return from.altitudeM + ((to.altitudeM - from.altitudeM) * (distanceM - from.distanceM)) / (to.distanceM - from.distanceM);
}
