// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityController } from './controller';
import { ActivityPersistence, PERSIST_INTERVAL_MS, type ActivityStore } from './persistence';
import { Recorder, type ActivitySnapshot } from './recorder';

class FakeStore implements ActivityStore {
  saved?: ActivitySnapshot;
  saves = 0;
  failing = false;

  async load() {
    if (this.failing) {
throw new Error('storage broken');
}
    return this.saved && structuredClone(this.saved);
  }

  async save(snapshot: ActivitySnapshot) {
    if (this.failing) {
throw new Error('storage broken');
}
    this.saves++;
    this.saved = structuredClone(snapshot);
  }

  async clear() {
    if (this.failing) {
throw new Error('storage broken');
}
    this.saved = undefined;
  }
}

let store: FakeStore;
let recorder: Recorder;
let persistence: ActivityPersistence;
let controller: ActivityController;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T10:00:00Z'));
  store = new FakeStore();
  recorder = new Recorder();
  persistence = new ActivityPersistence(store);
  controller = new ActivityController(recorder, persistence, () => ({ speedKmh: 36, gradePercent: 2, distanceM: 0 }));
});

afterEach(() => vi.useRealTimers());

describe('ActivityPersistence', () => {
  it('throttles unforced saves', async () => {
    const snapshot = () => recorder.snapshot();
    await persistence.save(snapshot);
    await persistence.save(snapshot);
    expect(store.saves).toBe(1);
    vi.advanceTimersByTime(PERSIST_INTERVAL_MS);
    await persistence.save(snapshot);
    expect(store.saves).toBe(2);
    await persistence.save(snapshot, true);
    expect(store.saves).toBe(3);
  });

  it('ignores storage failures', async () => {
    store.failing = true;
    await expect(persistence.save(() => recorder.snapshot(), true)).resolves.not.toThrow();
    await expect(persistence.clear()).resolves.not.toThrow();
    await expect(persistence.recover()).resolves.toBeUndefined();
  });
});

describe('ActivityController', () => {
  it('samples every second and persists', async () => {
    controller.start();
    vi.advanceTimersByTime(7000);
    await persistence.save(() => recorder.snapshot(), true);
    expect(recorder.recordCount).toBe(7);
    expect(store.saved?.records).toHaveLength(7);
    expect(store.saved?.state).toBe('recording');
  });

  it('recovers an unsaved activity as paused', async () => {
    controller.start();
    vi.advanceTimersByTime(7000);
    await persistence.save(() => recorder.snapshot(), true);

    const next = new Recorder();
    const reloaded = new ActivityController(next, new ActivityPersistence(store), () => ({ gradePercent: 0 }));
    expect(await reloaded.recover()).toBe(true);
    expect(reloaded.recovered).toBe(true);
    expect(next.state).toBe('paused');
    expect(next.recordCount).toBe(7);
    reloaded.resume();
    expect(next.state).toBe('recording');
    expect(reloaded.recovered).toBe(false);
  });

  it('recovers nothing from an empty store', async () => {
    expect(await controller.recover()).toBe(false);
    expect(recorder.state).toBe('idle');
  });

  it('clears storage after discard', async () => {
    controller.start();
    vi.advanceTimersByTime(3000);
    controller.stop();
    await persistence.save(() => recorder.snapshot(), true);
    expect(store.saved?.state).toBe('stopped');
    controller.discard();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.saved).toBeUndefined();
    expect(recorder.state).toBe('idle');
  });

  it('recovers the route of an unsaved activity', async () => {
    recorder.routeRef = { id: 'r1', name: 'Hill' };
    controller.start();
    recorder.routeRef = undefined;
    vi.advanceTimersByTime(2000);
    await persistence.save(() => recorder.snapshot(), true);
    const next = new Recorder();
    await new ActivityController(next, new ActivityPersistence(store), () => ({ gradePercent: 0 })).recover();
    expect(next.activityRoute).toEqual({ id: 'r1', name: 'Hill' });
  });

  it('recovers the exploration of an unsaved activity and keeps it in later saves', async () => {
    const start = { panoId: 'a', lat: 1, lon: 2, headingDeg: 90 };
    const exploreRef = { start, at: { ...start, panoId: 'b', pathM: 12 } };
    recorder.course = { at: () => ({ latDeg: 1, lonDeg: 2 }), exploreRef: () => exploreRef };
    controller.start();
    await vi.advanceTimersByTimeAsync(0);
    const next = new Recorder();
    await new ActivityController(next, new ActivityPersistence(store), () => ({ gradePercent: 0 })).recover();
    await vi.advanceTimersByTimeAsync(0);
    expect(next.activityExplore).toEqual(exploreRef);
    expect(store.saved?.exploreRef).toEqual(exploreRef);
  });

  it('stops sampling after stop', () => {
    controller.start();
    vi.advanceTimersByTime(3000);
    controller.stop();
    vi.advanceTimersByTime(5000);
    expect(recorder.recordCount).toBe(3);
  });
});
