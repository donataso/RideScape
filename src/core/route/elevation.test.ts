// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import SPARSE from '../../../assets/albinen_200m_no_elevation.gpx?raw';
import FIXTURE from '../../../assets/test_route.gpx?raw';
import { MemoryKeyedStore } from '../testing/memory-store';
import type { TerrainTile } from '../terrain';
import { fetchElevations, routeOf } from './elevation';
import { RouteLibrary, type RouteRecord } from './library';

const SIZE = 512;
/** Rises to the east. */
const slope: TerrainTile = { size: SIZE, elevationsM: Float32Array.from({ length: SIZE * SIZE }, (_, i) => 1000 + (i % SIZE)) };

describe('route elevation', () => {
  const route = routeOf({ gpx: SPARSE });

  it('is missing in the sample route', () => {
    expect(route.hasElevation).toBe(false);
    expect(route.lengthM).toBeGreaterThan(190);
    expect(route.lengthM).toBeLessThan(210);
  });

  it('comes from terrain at equal steps and loads each tile once', async () => {
    const load = vi.fn(async () => slope);
    const elevationsM = await fetchElevations(route, load);
    expect(load).toHaveBeenCalledTimes(1);
    const fetched = routeOf({ gpx: SPARSE, elevationsM }, 0);
    expect(fetched).toMatchObject({ hasElevation: true, terrainElevation: true });
    expect(fetched.lengthM).toBeCloseTo(route.lengthM, 2);
    const stepM = route.lengthM / (elevationsM.length - 1);
    elevationsM.forEach((elevationM, i) => expect(fetched.rawElevationAt(i * stepM)).toBeCloseTo(elevationM, 1));
    expect(fetched.rawElevationAt(0)).toBeGreaterThan(fetched.rawElevationAt(route.lengthM));
  });

  it('fails when a tile does not load', async () => {
    await expect(fetchElevations(route, () => Promise.reject(new Error('offline')))).rejects.toThrow('offline');
  });

  it('can be cleared and replaced on a route with GPX elevation', async () => {
    const store = new MemoryKeyedStore<RouteRecord>();
    const library = new RouteLibrary(store);
    const { id } = await library.import('Test', FIXTURE);
    expect(routeOf(library.find(id)!).hasElevation).toBe(true);
    await library.setElevations(id, []);
    expect(routeOf(library.find(id)!).hasElevation).toBe(false);
    await library.setElevations(id, [10, 20]);
    expect(routeOf(store.values.get(id)!, 0).rawElevationAt(0)).toBe(10);
  });
});
