// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { RouteStops } from './route-stops';
import type { Metadata } from './tiles-client';

const M_PER_DEG = 111_195;
const PANO_STEP_M = 10;
const path = { lengthM: 60, positionAt: (pathM: number) => ({ lat: pathM / M_PER_DEG, lon: 0 }) };

function clientWith(excluded: Record<string, Partial<Metadata>>) {
  return {
    findPanoIds: async (points: { lat: number }[]) => points.map(({ lat }) => String(Math.floor((lat * M_PER_DEG + 0.01) / PANO_STEP_M))),
    fetchMetadata: async (panoId: string) =>
      ({ panoId, copyright: '© 2023 Google', imageryType: 'outdoor', links: [{ panoId: 'next', heading: 0 }], ...excluded[panoId] }) as Metadata,
  };
}

async function riddenIds(excluded: Record<string, Partial<Metadata>>) {
  const stops = new RouteStops(clientWith(excluded), path, 0);
  const ids: string[] = [];
  let afterM = -Infinity;
  for (let stop = await stops.next(afterM, afterM, 0); stop; stop = await stops.next(afterM, afterM, 0)) {
    ids.push(stop.panoId);
    afterM = stop.pathM;
  }
  return ids;
}

describe('RouteStops', () => {
  it('skips photos by users, unlinked panoramas and indoor imagery', async () => {
    expect(await riddenIds({ 2: { copyright: 'Photo by: A User' }, 4: { imageryType: 'indoor' }, 6: { links: [] } })).toEqual(['0', '1', '3', '5']);
  });
});
