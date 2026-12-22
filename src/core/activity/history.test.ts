// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Decoder, Stream } from '@garmin/fitsdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryKeyedStore } from '../testing/memory-store';
import { ActivityController } from './controller';
import { ActivityHistory, type ActivityDetails, type ActivityEntry } from './history';
import { ActivityPersistence } from './persistence';
import { Recorder, type ActivityData, type ActivityRecord } from './recorder';
import { activitySeries, summarize, timerSeconds } from './summary';

const START = Date.UTC(2026, 0, 1, 10, 0, 0);

function record(second: number, over: Partial<ActivityRecord> = {}): ActivityRecord {
  return {
    timeMs: START + second * 1000,
    speedMs: 10,
    powerW: 200,
    cadenceRpm: 90,
    heartRate: 140,
    gradePercent: 5,
    distanceM: second * 10,
    altitudeM: second * 0.5,
    ...over,
  };
}

const data: ActivityData = {
  startMs: START,
  stopMs: START + 14_000,
  records: [0, 1, 2, 3, 4, 10, 11, 12, 13].map((s) =>
    record(s, { powerW: s === 4 ? 400 : 200, heartRate: s === 4 ? 180 : s === 0 ? undefined : 140, speedMs: s === 3 ? 12 : 10 }),
  ),
  pauses: [{ startMs: START + 5_000, endMs: START + 10_000, auto: false }],
};

describe('summarize', () => {
  it('computes ascent and descent from altitudes', () => {
    const records = [100, 110, 105, 120, 90].map((altitudeM, s) => record(s, { altitudeM }));
    const s = summarize({ ...data, records, pauses: [] });
    expect(s.ascentM).toBe(25);
    expect(s.descentM).toBe(35);
  });

  it('computes durations, distance, ascent and averages', () => {
    const s = summarize(data);
    expect(s.timerMs).toBe(9_000);
    expect(s.distanceM).toBe(130);
    expect(s.ascentM).toBe(7);
    expect(s.maxPowerW).toBe(400);
    expect(s.avgPowerW).toBeCloseTo((8 * 200 + 400) / 9);
    expect(s.maxHeartRate).toBe(180);
    expect(s.avgHeartRate).toBeCloseTo((7 * 140 + 180) / 8);
    expect(s.avgCadenceRpm).toBe(90);
    expect(s.maxCadenceRpm).toBe(90);
    expect(s.maxSpeedKmh).toBeCloseTo(12 * 3.6);
    expect(s.avgSpeedKmh).toBeCloseTo((130 / 9) * 3.6);
    expect(s.workJ).toBe(3 * 200 + 400 + 200 + 3 * 200);
  });

  it('leaves absent signals undefined', () => {
    const s = summarize({ ...data, records: [record(0, { heartRate: undefined, powerW: undefined })], pauses: [] });
    expect(s.avgHeartRate).toBeUndefined();
    expect(s.maxPowerW).toBeUndefined();
  });

  it('handles an activity without records', () => {
    const s = summarize({ ...data, records: [], pauses: [] });
    expect(s.distanceM).toBe(0);
    expect(s.maxSpeedKmh).toBeUndefined();
  });
});

describe('timerSeconds', () => {
  it('excludes paused time', () => {
    expect(timerSeconds(data)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe('ActivityHistory', () => {
  let store: MemoryKeyedStore<ActivityEntry>;
  let details: MemoryKeyedStore<ActivityDetails>;
  let history: ActivityHistory;
  let nextId: number;

  beforeEach(() => {
    store = new MemoryKeyedStore();
    details = new MemoryKeyedStore();
    nextId = 0;
    history = new ActivityHistory(store, details, () => `a${++nextId}`);
  });

  it('stores the activity with route, FIT bytes, summary and series', async () => {
    const stored = await history.add(data, { id: 'r1', name: 'Hill' });
    expect(stored).toMatchObject({
      id: 'a1',
      startMs: START,
      stopMs: START + 14_000,
      routeId: 'r1',
      routeName: 'Hill',
      uploaded: false,
    });
    expect(stored.summary.timerMs).toBe(9_000);
    expect(store.values.get('a1')).toEqual(stored);
    expect(stored).not.toHaveProperty('fit');
    expect(stored).not.toHaveProperty('records');
    const d = await history.getDetails('a1');
    expect(d!.records).toHaveLength(9);
    expect(new Decoder(Stream.fromByteArray(d!.fit)).checkIntegrity()).toBe(true);
    expect((await history.file(stored)).name).toMatch(/^ridescape-\d{8}-\d{4}\.fit$/);
  });

  it('gets an entry by id', async () => {
    const stored = await history.add(data);
    expect(await history.get(stored.id)).toEqual(stored);
    expect(await history.get('missing')).toBeUndefined();
  });

  it('stores the course profile with the details', async () => {
    const profile = [{ distanceM: 0, altitudeM: 1, gradePercent: 2 }];
    const { id } = await history.add({ ...data, profile });
    expect((await history.getDetails(id))!.profile).toEqual(profile);
  });

  it('stores an activity without a route', async () => {
    const stored = await history.add(data);
    expect(stored.routeId).toBeUndefined();
    expect(stored.routeName).toBeUndefined();
  });

  it('lists newest first', async () => {
    await history.add({ ...data, startMs: START });
    await history.add({ ...data, startMs: START + 86_400_000 });
    await history.add({ ...data, startMs: START - 86_400_000 });
    expect((await history.page(undefined, 10)).map((a) => a.startMs)).toEqual([START + 86_400_000, START, START - 86_400_000]);
  });

  it('pages from the newest', async () => {
    for (let day = 0; day < 5; day++) {
await history.add({ ...data, startMs: START + day * 86_400_000 });
}
    const first = await history.page(undefined, 2);
    const second = await history.page(first.at(-1)!.startMs, 2);
    const last = await history.page(second.at(-1)!.startMs, 2);
    expect([first, second, last].map((p) => p.map((a) => (a.startMs - START) / 86_400_000))).toEqual([[4, 3], [2, 1], [0]]);
  });

  it('marks uploaded and back', async () => {
    const { id } = await history.add(data);
    await history.setUploaded(id, true);
    expect((await history.page(undefined, 1))[0].uploaded).toBe(true);
    await history.setUploaded(id, false);
    expect((await history.page(undefined, 1))[0].uploaded).toBe(false);
  });

  it('renames an activity and removes the name', async () => {
    const { id } = await history.add(data);
    const original = (await history.getDetails(id))!.fit;
    const fitMessages = async () => new Decoder(Stream.fromByteArray((await history.getDetails(id))!.fit)).read().messages as Record<string, Record<string, unknown>[]>;
    await history.rename(id, ' Morning ride ');
    expect((await history.get(id))?.name).toBe('Morning ride');
    expect((await fitMessages()).sessionMesgs[0].sportProfileName).toBe('Morning ride');
    expect((await fitMessages()).sportMesgs[0].name).toBe('Morning ride');
    await history.rename(id, ' ');
    expect((await history.get(id))?.name).toBeUndefined();
    expect((await history.getDetails(id))!.fit).toEqual(original);
  });

  it('deletes an activity', async () => {
    const a = await history.add(data);
    await history.add(data);
    await history.delete(a.id);
    expect((await history.page(undefined, 10)).map((x) => x.id)).toEqual(['a2']);
    expect(details.values.has(a.id)).toBe(false);
  });
});

describe('ActivityController history', () => {
  let store: MemoryKeyedStore<ActivityEntry>;
  let history: ActivityHistory;
  let recorder: Recorder;
  let controller: ActivityController;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T10:00:00Z'));
    store = new MemoryKeyedStore();
    history = new ActivityHistory(store, new MemoryKeyedStore(), () => 'a1');
    recorder = new Recorder();
    controller = new ActivityController(
      recorder,
      new ActivityPersistence(new MemoryUnsavedStore()),
      () => ({ speedKmh: 36, gradePercent: 2, distanceM: 0 }),
    );
  });

  afterEach(() => vi.useRealTimers());

  it('stores the stopped activity and resets to idle', async () => {
    recorder.routeRef = { id: 'r1', name: 'Hill' };
    recorder.bikeRef = { id: 'b1', name: 'Road' };
    controller.start();
    recorder.bikeRef = { id: 'b2', name: 'Gravel' };
    vi.advanceTimersByTime(3000);
    controller.stop();
    const stored = await controller.save(history);
    expect(stored).toMatchObject({ id: 'a1', routeId: 'r1', routeName: 'Hill', bikeId: 'b1', bikeName: 'Road' });
    expect(store.values.size).toBe(1);
    expect(recorder.state).toBe('idle');
    controller.start();
    expect(recorder.state).toBe('recording');
  });

  it('saves the HR zones the activity started with', async () => {
    const details = new MemoryKeyedStore<ActivityDetails>();
    history = new ActivityHistory(store, details, () => 'a1');
    recorder.hrZones = [100, 120, 140, 160, 180];
    controller.start();
    recorder.hrZones = [90, 110, 130, 150, 170];
    vi.advanceTimersByTime(3000);
    controller.stop();
    await controller.save(history);
    expect(details.values.get('a1')!.hrZones).toEqual([100, 120, 140, 160, 180]);
  });

  it('keeps the route the activity started with', async () => {
    recorder.routeRef = { id: 'r1', name: 'Hill' };
    controller.start();
    recorder.routeRef = { id: 'r2', name: 'Other' };
    vi.advanceTimersByTime(2000);
    controller.stop();
    expect((await controller.save(history))?.routeId).toBe('r1');
  });

  it('stores nothing unless stopped', async () => {
    controller.start();
    vi.advanceTimersByTime(3000);
    expect(await controller.save(history)).toBeUndefined();
    expect(store.values.size).toBe(0);
    expect(recorder.state).toBe('recording');
  });

  it('keeps the activity when storing fails', async () => {
    controller.start();
    vi.advanceTimersByTime(3000);
    controller.stop();
    store.failing = true;
    await expect(controller.save(history)).rejects.toThrow('storage broken');
    expect(recorder.state).toBe('stopped');
  });

  it('does not store a discarded activity', async () => {
    controller.start();
    vi.advanceTimersByTime(3000);
    controller.stop();
    controller.discard();
    expect(store.values.size).toBe(0);
    expect(recorder.state).toBe('idle');
    expect(await controller.save(history)).toBeUndefined();
  });
});

class MemoryUnsavedStore {
  async load() {
    return undefined;
  }
  async save() {}
  async clear() {}
}

describe('activitySeries distance rows', () => {
  const records = [record(0), record(1, { powerW: 300 }), record(2, { powerW: 400 })];
  const profile = [0, 5, 10, 15, 20].map((distanceM) => ({ distanceM, altitudeM: 100 + distanceM, gradePercent: distanceM / 10 }));

  it('takes altitude and grade from the profile and other values from the nearest record', () => {
    const { distanceRows } = activitySeries({ ...data, records, pauses: [], profile });
    expect(distanceRows.map((r) => r.distanceM)).toEqual([0, 5, 10, 15, 20]);
    expect(distanceRows.map((r) => r.altitudeM)).toEqual([100, 105, 110, 115, 120]);
    expect(distanceRows.map((r) => r.gradePercent)).toEqual([0, 0.5, 1, 1.5, 2]);
    expect(distanceRows.map((r) => r.powerW)).toEqual([200, 200, 300, 300, 400]);
  });

  it('falls back to the records without a profile', () => {
    const series = activitySeries({ ...data, records, pauses: [] });
    expect(series.distanceRows).toBe(series.rows);
  });
});

describe('activitySeries', () => {
  it('builds one row per record and a track of located records', () => {
    const series = activitySeries({
      ...data,
      records: [record(0, { heartRate: undefined, latDeg: 1, lonDeg: 2 }), record(1), record(2, { powerW: undefined })],
      pauses: [],
    });
    expect(series.rows.map((r) => r.timerS)).toEqual([0, 1, 2]);
    expect(series.rows[0].heartRate).toBeUndefined();
    expect(series.rows[2].powerW).toBeUndefined();
    expect(series.rows[0].speedKmh).toBeCloseTo(36);
    expect(series.rows[0].gradePercent).toBe(record(0).gradePercent);
    expect(series.track).toEqual([[1, 2]]);
  });
});
