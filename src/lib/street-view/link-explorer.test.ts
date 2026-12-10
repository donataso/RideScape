// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { findStartPano, LinkExplorer } from './link-explorer';
import type { Metadata } from './tiles-client';

const STEP_DEG = 0.0001;
const PANOS = 10;

const client = {
  fetchMetadata: async (panoId: string) => {
    const index = Number(panoId);
    const links = [
      { panoId: String(index + 1), heading: 0 },
      { panoId: String(index - 1), heading: 180 },
    ].filter((link) => Number(link.panoId) >= 0 && Number(link.panoId) < PANOS);
    return { panoId, lat: index * STEP_DEG, lng: 0, copyright: 'Photo by: Google', links } as unknown as Metadata;
  },
};

async function ridden(stops: number) {
  const explorer = await LinkExplorer.create(client, '0', 0);
  for (let count = 0; count < stops; count++) {
    await explorer.next(explorer.lengthM, 0, 0);
  }
  return explorer;
}

async function resumed(explorer: LinkExplorer, distanceM: number) {
  const { panoId, headingDeg, pathM } = explorer.roadPointAt(distanceM);
  const next = await LinkExplorer.create(client, panoId, headingDeg, undefined, pathM);
  await next.advance(distanceM + 1);
  return next;
}

describe('LinkExplorer.roadPointAt', () => {
  it('continues the same road at the same distance', async () => {
    const explorer = await ridden(5);
    const distanceM = explorer.lengthM * 0.6;
    const next = await resumed(explorer, distanceM);
    expect(next.positionAt(distanceM).lat).toBeCloseTo(explorer.positionAt(distanceM).lat, 8);
    expect(next.headingAt(distanceM)).toBeCloseTo(explorer.headingAt(distanceM), 5);
  });

  it('continues back along the road after a turn around', async () => {
    const explorer = await ridden(5);
    const turnM = explorer.lengthM * 0.65;
    explorer.turnAround(turnM);
    await explorer.advance(turnM + 20);
    for (const distanceM of [turnM, turnM + 2, turnM + 15]) {
      const next = await resumed(explorer, distanceM);
      expect(next.positionAt(distanceM).lat).toBeCloseTo(explorer.positionAt(distanceM).lat, 8);
      expect(next.headingAt(distanceM)).toBeCloseTo(180, 5);
    }
  });
});

describe('LinkExplorer.advance', () => {
  it('extends the road without a view', async () => {
    const explorer = await ridden(0);
    await explorer.advance(50);
    expect(explorer.lengthM).toBeGreaterThanOrEqual(50);
    expect(explorer.positionAt(40).lat).toBeGreaterThan(explorer.positionAt(30).lat);
  });

  it('adds each panorama once when calls overlap', async () => {
    const explorer = await ridden(0);
    await Promise.all([explorer.advance(50), explorer.advance(50), explorer.next(0, 0, 0)]);
    const lats = explorer.track.map((p) => p.lat);
    expect(new Set(lats).size).toBe(lats.length);
  });

  it('gives a new view the panorama behind the rider, then the next one', async () => {
    const explorer = await ridden(0);
    await explorer.advance(60);
    const first = await explorer.next(-Infinity, -Infinity, 30);
    expect(first?.panoId).toBe('2');
    const second = await explorer.next(first!.pathM, 30, 30);
    expect(second?.panoId).toBe('3');
  });
});

describe('LinkExplorer.turnAround', () => {
  it('turns back at the rider when no view runs', async () => {
    const explorer = await ridden(0);
    await explorer.advance(80);
    explorer.turnAround(70);
    expect(explorer.lengthM).toBeLessThan(75);
    await explorer.advance(80);
    expect(explorer.positionAt(80).lat).toBeCloseTo(explorer.positionAt(60).lat, 8);
  });

  it('continues forward after two turns in one hop', async () => {
    const explorer = await ridden(0);
    await explorer.next(-Infinity, -Infinity, 0);
    await explorer.advance(80);
    const before = explorer.positionAt(30).lat;
    explorer.turnAround(30);
    explorer.turnAround(32);
    expect(explorer.headingAt(33)).toBeCloseTo(0, 5);
    expect(explorer.positionAt(34).lat).toBeCloseTo(before, 8);
    await explorer.advance(50);
    expect(explorer.positionAt(44).lat).toBeGreaterThan(before);
  });
});

describe('LinkExplorer.previewPositionAt', () => {
  it('continues along the road that is not explored yet', async () => {
    const explorer = await ridden(0);
    await vi.waitFor(() => expect(explorer.previewM).toBeGreaterThan(90));
    expect(explorer.lengthM).toBe(0);
    const ahead = explorer.previewPositionAt(50).lat;
    expect(ahead).toBeGreaterThan(0);
    await explorer.advance(60);
    expect(explorer.positionAt(50).lat).toBeCloseTo(ahead, 8);
    expect(explorer.previewPositionAt(80).lat).toBeGreaterThan(explorer.positionAt(60).lat);
  });
});

describe('photos by users', () => {
  const photo = { panoId: 'photo', lat: 0, lng: 0, copyright: 'Photo by: A User', links: [{ panoId: 'photo2', heading: 0 }] } as Metadata;
  const withPhoto = {
    fetchMetadata: async (panoId: string) => {
      if (panoId === 'photo') {
        return photo;
      }
      const meta = await client.fetchMetadata(panoId);
      return panoId === '2' ? { ...meta, links: [{ panoId: 'photo', heading: 0 }, { panoId: '3', heading: 10 }] } : meta;
    },
  };

  it('are not followed', async () => {
    const explorer = await LinkExplorer.create(withPhoto, '0', 0);
    await explorer.advance(50);
    expect(explorer.lengthM).toBeGreaterThanOrEqual(50);
    expect(explorer.track.map((p) => Math.round(p.lat / STEP_DEG))).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('are not start points when a road is near', async () => {
    const findPanoIds = async (points: unknown[]) => (points.length === 1 ? ['photo'] : ['', 'photo', '4', '1']);
    const start = await findStartPano({ ...withPhoto, findPanoIds }, { lat: 0, lon: 0 });
    expect(start.panoId).toBe('1');
  });

  it('give an error when no road is near', async () => {
    const findPanoIds = async (points: unknown[]) => points.map(() => 'photo');
    await expect(findStartPano({ ...withPhoto, findPanoIds }, { lat: 0, lon: 0 })).rejects.toThrow('No road');
  });
});
