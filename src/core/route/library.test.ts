// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';
import FIXTURE from '../../../assets/test_route.gpx?raw';
import { MemoryKeyedStore } from '../testing/memory-store';
import { RouteLibrary, type RouteRecord } from './library';
import { parseGpx } from './gpx';
import { Route } from './route';
import { elevationProfile, routeStats } from './stats';

let store: MemoryKeyedStore<RouteRecord>;
let library: RouteLibrary;
let nextId: number;

const makeLibrary = (selectedId?: string) =>
  new RouteLibrary(store, selectedId, () => `id${++nextId}`, () => 1000 + nextId);

beforeEach(() => {
  store = new MemoryKeyedStore();
  nextId = 0;
  library = makeLibrary();
});

describe('RouteLibrary', () => {
  it('imports with a generated id, the GPX text and the import date', async () => {
    const record = await library.import('Test', FIXTURE);
    expect(record).toEqual({ id: 'id1', name: 'Test', gpx: FIXTURE, importedMs: 1001 });
    expect(store.values.get('id1')).toEqual(record);
  });

  it('keeps both routes when names are equal', async () => {
    const a = await library.import('Same', FIXTURE);
    const b = await library.import('Same', FIXTURE);
    expect(a.id).not.toBe(b.id);
    expect(library.routes.map((r) => r.id)).toEqual([b.id, a.id]);
    expect(store.values.size).toBe(2);
  });

  it('rejects an invalid file without storing it', async () => {
    await expect(library.import('bad', '<gpx></gpx>')).rejects.toThrow();
    expect(store.values.size).toBe(0);
    expect(library.routes).toEqual([]);
  });

  it('keeps the library unchanged when storage fails', async () => {
    store.failing = true;
    await expect(library.import('Test', FIXTURE)).rejects.toThrow('storage broken');
    expect(library.routes).toEqual([]);
  });

  it('renames a route and keeps its id', async () => {
    const { id } = await library.import('Old', FIXTURE);
    await library.rename(id, '  New  ');
    expect(library.find(id)?.name).toBe('New');
    expect(store.values.get(id)?.name).toBe('New');
  });

  it('ignores an empty rename', async () => {
    const { id } = await library.import('Old', FIXTURE);
    await library.rename(id, '   ');
    expect(library.find(id)?.name).toBe('Old');
  });

  it('deletes a route', async () => {
    const a = await library.import('A', FIXTURE);
    await library.import('B', FIXTURE);
    await library.delete(a.id);
    expect(library.routes.map((r) => r.name)).toEqual(['B']);
    expect(store.values.has(a.id)).toBe(false);
  });

  it('selects a route and clears the selection on delete', async () => {
    const a = await library.import('A', FIXTURE);
    const b = await library.import('B', FIXTURE);
    library.select(a.id);
    expect(library.selected?.id).toBe(a.id);
    await library.delete(b.id);
    expect(library.selectedId).toBe(a.id);
    await library.delete(a.id);
    expect(library.selectedId).toBeUndefined();
    expect(library.selected).toBeUndefined();
  });

  it('selects none for an unknown id or undefined', async () => {
    const a = await library.import('A', FIXTURE);
    library.select(a.id);
    library.select('missing');
    expect(library.selectedId).toBeUndefined();
  });

  it('loads stored routes newest first and keeps a valid selection', async () => {
    const a = await library.import('A', FIXTURE);
    await library.import('b', FIXTURE);
    const reloaded = makeLibrary(a.id);
    await reloaded.load();
    expect(reloaded.routes.map((r) => r.name)).toEqual(['b', 'A']);
    expect(reloaded.selectedId).toBe(a.id);
  });

  it('orders by the later of import and last ride', async () => {
    const a = await library.import('A', FIXTURE);
    await library.import('B', FIXTURE);
    await library.import('C', FIXTURE);
    expect(library.routes.map((r) => r.name)).toEqual(['C', 'B', 'A']);
    await library.markRidden(a.id);
    expect(library.routes.map((r) => r.name)).toEqual(['A', 'C', 'B']);
    expect(store.values.get(a.id)?.lastRiddenMs).toBe(1003);
    const reloaded = makeLibrary();
    await reloaded.load();
    expect(reloaded.routes.map((r) => r.name)).toEqual(['A', 'C', 'B']);
  });

  it('orders equal dates by name', async () => {
    store.values.set('x', { id: 'x', name: 'b', gpx: FIXTURE, importedMs: 5 });
    store.values.set('y', { id: 'y', name: 'A', gpx: FIXTURE, importedMs: 1, lastRiddenMs: 5 });
    await library.load();
    expect(library.routes.map((r) => r.name)).toEqual(['A', 'b']);
  });

  it('ignores marking an unknown route as ridden', async () => {
    let changes = 0;
    library.changed.on(() => changes++);
    await library.markRidden('missing');
    await library.markRidden(undefined);
    expect(changes).toBe(0);
  });

  it('takes the selection given to load', async () => {
    const a = await library.import('A', FIXTURE);
    const reloaded = makeLibrary();
    await reloaded.load(a.id);
    expect(reloaded.selectedId).toBe(a.id);
  });

  it('drops a stored selection that no longer exists', async () => {
    const reloaded = makeLibrary('gone');
    await reloaded.load();
    expect(reloaded.selectedId).toBeUndefined();
  });

  it('notifies on every change', async () => {
    let changes = 0;
    library.changed.on(() => changes++);
    const { id } = await library.import('A', FIXTURE);
    library.select(id);
    await library.rename(id, 'B');
    await library.delete(id);
    expect(changes).toBe(4);
  });
});

describe('routeStats', () => {
  const route = new Route(parseGpx(FIXTURE), 10);

  it('reports length, ascent and grade range of the fixture', () => {
    const stats = routeStats(route);
    expect(stats.lengthM).toBeCloseTo(route.lengthM);
    expect(stats.ascentM).toBeCloseTo(route.ascentM);
    expect(stats.descentM).toBeCloseTo(route.descentM);
    expect(stats.minGradePercent).toBeLessThan(stats.avgGradePercent);
    expect(stats.maxGradePercent).toBeGreaterThan(stats.avgGradePercent);
  });

  it('weights the average grade by distance', () => {
    const stats = routeStats(route);
    const net = ((route.points.at(-1)!.ele - route.points[0].ele) / route.lengthM) * 100;
    expect(stats.avgGradePercent).toBeCloseTo(net, 0);
  });

  it('follows the smoothing window', () => {
    const rough = routeStats(new Route(parseGpx(FIXTURE), 0));
    const smooth = routeStats(new Route(parseGpx(FIXTURE), 200));
    expect(smooth.maxGradePercent - smooth.minGradePercent).toBeLessThan(rough.maxGradePercent - rough.minGradePercent);
  });

  it('gives a smoothed elevation profile from start to end', () => {
    const profile = elevationProfile(route);
    expect(profile[0].distanceM).toBe(0);
    expect(profile.at(-1)!.distanceM).toBeCloseTo(route.lengthM);
    expect(profile.at(-1)!.elevationM).toBeCloseTo(route.elevationAt(route.lengthM));
  });
});
