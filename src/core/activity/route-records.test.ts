// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryKeyedStore } from '../testing/memory-store';
import { ActivityHistory, type ActivityDetails, type ActivityEntry } from './history';
import type { ActivityData, ActivityRecord } from './recorder';
import { placeOf, podiums, routeTimeMs, type RankedEntry } from './route-records';

const START = Date.UTC(2026, 0, 1, 10, 0, 0);

const rec = (second: number, distanceM: number): ActivityRecord => ({
  timeMs: START + second * 1000,
  speedMs: 10,
  gradePercent: 0,
  distanceM,
  altitudeM: 0,
});

const ride = (distances: number[], pauses: ActivityData['pauses'] = []): ActivityData => ({
  startMs: START,
  stopMs: START + distances.length * 1000,
  records: distances.map((d, s) => rec(s, d)),
  pauses,
});

describe('routeTimeMs', () => {
  it('interpolates the moment the length is first reached', () => {
    expect(routeTimeMs(ride([0, 10, 20, 30]), 25)).toBe(2_500);
  });

  it('takes the first leg of a ride back', () => {
    expect(routeTimeMs(ride([0, 10, 20, 30, 40, 50]), 20)).toBe(2_000);
  });

  it('is null for a partial ride', () => {
    expect(routeTimeMs(ride([0, 10, 20]), 25)).toBeNull();
  });

  it('excludes paused time', () => {
    const data = ride([0, 10, 20]);
    data.records[2].timeMs = START + 12_000;
    data.pauses = [{ startMs: START + 2_000, endMs: START + 11_000, auto: true }];
    expect(routeTimeMs(data, 20)).toBe(3_000);
  });
});

describe('podiums', () => {
  const entry = (id: string, routeTimeMs: number | null | undefined, routeId = 'r1', startMs = START): RankedEntry => ({ id, startMs, routeId, routeTimeMs });

  it('keeps the three fastest per route, earlier ride first on ties', () => {
    const p = podiums([
      entry('a', 500),
      entry('b', 300),
      entry('c', 400, 'r1', START + 1),
      entry('d', 400),
      entry('e', 600),
      entry('f', 100, 'r2'),
      entry('g', null),
      entry('h', undefined),
      { id: 'i', startMs: START, routeTimeMs: 50 },
    ]);
    expect(p.r1.map((r) => r.activityId)).toEqual(['b', 'd', 'c']);
    expect(p.r2.map((r) => r.activityId)).toEqual(['f']);
    expect(Object.keys(p)).toEqual(['r1', 'r2']);
    expect(placeOf(p, { id: 'c', routeId: 'r1' })).toBe(3);
    expect(placeOf(p, { id: 'a', routeId: 'r1' })).toBeUndefined();
    expect(placeOf(p, { id: 'i' })).toBeUndefined();
  });
});

describe('ActivityHistory route times', () => {
  let entries: MemoryKeyedStore<ActivityEntry>;
  let history: ActivityHistory;
  let nextId: number;

  beforeEach(() => {
    entries = new MemoryKeyedStore();
    nextId = 0;
    history = new ActivityHistory(entries, new MemoryKeyedStore<ActivityDetails>(), () => `a${++nextId}`);
  });

  it('fills missing route times and ranks them', async () => {
    await history.add(ride([0, 10, 20, 30]), { id: 'r1', name: 'Hill' });
    await history.add(ride([0, 20, 30]), { id: 'r1', name: 'Hill' });
    await history.add(ride([0, 10]), { id: 'r1', name: 'Hill' });
    await history.add(ride([0, 10, 20]), { id: 'gone', name: 'Deleted' });
    await history.add(ride([0, 10, 20]));
    await history.fillRouteTimes((id) => (id === 'r1' ? 20 : undefined));
    expect(entries.values.get('a1')!.routeTimeMs).toBe(2_000);
    expect(entries.values.get('a2')!.routeTimeMs).toBe(1_000);
    expect(entries.values.get('a3')!.routeTimeMs).toBeNull();
    expect(entries.values.get('a4')).not.toHaveProperty('routeTimeMs');
    expect((await history.podiums()).r1.map((r) => r.activityId)).toEqual(['a2', 'a1']);
  });

  it('keeps computed times', async () => {
    await history.add(ride([0, 10, 20]), { id: 'r1', name: 'Hill' });
    await history.fillRouteTimes(() => 20);
    await history.fillRouteTimes(() => 5);
    expect(entries.values.get('a1')!.routeTimeMs).toBe(2_000);
  });

  it('drops a deleted activity from the podium', async () => {
    await history.add(ride([0, 10, 20]), { id: 'r1', name: 'Hill' });
    await history.fillRouteTimes(() => 20);
    await history.delete('a1');
    expect(await history.podiums()).toEqual({});
  });
});
