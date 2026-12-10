// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { decodeTerrarium, extendedProfile, gradePercentAt, profileAltitudeAt, Terrain, type TerrainTile } from './terrain';

const POINT = { lat: 55, lon: 25 };
const tile = (west: number, east: number): TerrainTile => ({ size: 2, elevationsM: Float32Array.of(west, east, west, east) });

describe('decodeTerrarium', () => {
  it('decodes elevations', () => {
    const { elevationsM } = decodeTerrarium([128, 0, 0, 255, 130, 19, 128, 255, 127, 246, 0, 255, 128, 0, 0, 255], 2);
    expect([...elevationsM]).toEqual([0, 531.5, -10, 0]);
  });
});

describe('Terrain', () => {
  it('loads a tile once, then gives elevations between its pixels', async () => {
    const load = vi.fn(async () => tile(100, 200));
    const terrain = new Terrain(load);
    expect(terrain.elevationAt(POINT)).toBeUndefined();
    expect(terrain.elevationAt(POINT)).toBeUndefined();
    await vi.waitFor(() => expect(terrain.elevationAt(POINT)).toBeDefined());
    expect(load).toHaveBeenCalledExactlyOnceWith(12, 2332, 1295);
    const u = ((25 + 180) / 360) * 4096 - 2332;
    expect(terrain.elevationAt(POINT)).toBeCloseTo(100 + 100 * Math.min(1, Math.max(0, u * 2 - 0.5)), 3);
  });

  it('retries a failed tile only after a delay', async () => {
    let nowMs = 0;
    const load = vi.fn(async (): Promise<TerrainTile> => {
      throw new Error('offline');
    });
    const terrain = new Terrain(load, () => nowMs);
    const settle = () => new Promise((resolve) => setTimeout(resolve));
    terrain.elevationAt(POINT);
    await settle();
    terrain.elevationAt(POINT);
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
    nowMs = 60_000;
    terrain.elevationAt(POINT);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('gradePercentAt', () => {
  const road = { fromM: 0, toM: 1000 };

  it('gives the slope, also at the road ends', () => {
    for (const distanceM of [0, 500, 1000]) {
      expect(gradePercentAt((d) => 100 + d * 0.05, distanceM, road)).toBeCloseTo(5, 5);
    }
  });

  it('smooths elevation steps', () => {
    const stepped = (d: number) => Math.round(d * 0.03 * 2) / 2;
    for (let d = 100; d < 900; d += 7) {
      expect(Math.abs(gradePercentAt(stepped, d, road)! - 3)).toBeLessThan(0.5);
    }
  });

  it('is undefined on a short road or without elevations', () => {
    expect(gradePercentAt(() => 1, 5, { fromM: 0, toM: 10 })).toBeUndefined();
    expect(gradePercentAt(() => undefined, 500, road)).toBeUndefined();
  });

  it('uses the known elevations while others load', () => {
    expect(gradePercentAt((d) => (d > 520 ? undefined : d * 0.04), 500, road)).toBeCloseTo(4, 5);
  });
});

describe('extendedProfile', () => {
  const ridden = (count: number) => Array.from({ length: count }, (_, i) => ({ distanceM: i * 5, altitudeM: 100 + i, gradePercent: 20 }));

  it('continues the ridden altitude with the grade ahead', () => {
    const profile = extendedProfile(ridden(3), (d) => (d > 30 ? undefined : 10), 100);
    expect(profile.map((p) => p.distanceM)).toEqual([0, 5, 10, 20, 30]);
    expect(profile.at(-1)!.altitudeM).toBeCloseTo(104, 8);
  });

  it('thins a long ride and keeps both ends', () => {
    const profile = extendedProfile(ridden(10_000), () => undefined, 0);
    expect(profile.length).toBeLessThanOrEqual(201);
    expect(profile[0].distanceM).toBe(0);
    expect(profile.at(-1)!.distanceM).toBe(49_995);
  });

  it('is empty before the first ridden point', () => {
    expect(extendedProfile([], () => 5, 100)).toEqual([]);
  });

  it('gives altitudes between points and at the ends', () => {
    const profile = ridden(3);
    expect(profileAltitudeAt(profile, 7.5)).toBeCloseTo(101.5, 8);
    expect(profileAltitudeAt(profile, 0)).toBe(100);
    expect(profileAltitudeAt(profile, 99)).toBe(102);
    expect(profileAltitudeAt([], 5)).toBeUndefined();
  });
});
