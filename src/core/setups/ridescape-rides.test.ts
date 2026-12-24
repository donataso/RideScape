// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeCharacteristic, view } from '../testing/fake-gatt';
import { decodeRide, parseStoredRide, rideActivity, RIDES_OP, RIDES_STATUS, RideScapeRides, type StoredRide } from './ridescape-rides';

afterEach(() => vi.useRealTimers());

const HEADER = [0x52, 0x53, 0x52, 1, 0, 0, 0, 0, 0, 0, 0, 0];
/** Same bytes as in the firmware encoder test. */
const FIRST = [0x1b, 0x92, 0x03, 0xb6, 0x01, 0xf2, 0x2e, 0xf3, 0x03];
const SECOND = [0x05, 0x03, 0x9a, 0x02];
const ride = (...items: number[][]) => Uint8Array.from([...HEADER, ...items.flat()]);
const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24];
const record = (id: number, flags: number, age: number, duration: number, size: number) => [RIDES_OP.list, ...u32(id), flags, ...u32(age), ...u32(duration), ...u32(size)];

describe('parseStoredRide', () => {
  it('calculates the start from the age', () => {
    expect(parseStoredRide(view(...record(7, 0x03, 60, 50, 400)), 100_000)).toEqual({ id: 7, downloaded: true, startMs: 40_000, durationS: 50, sizeBytes: 400 });
  });

  it('has no start after a power loss and rejects short records', () => {
    expect(parseStoredRide(view(...record(7, 0, 0, 50, 400)), 100_000)).toMatchObject({ downloaded: false, startMs: undefined });
    expect(parseStoredRide(view(RIDES_OP.list, 1), 0)).toBeUndefined();
  });
});

describe('decodeRide', () => {
  it('decodes changed fields only', () => {
    expect(decodeRide(ride(FIRST, SECOND, [0])).samples).toEqual([
      { powerW: 200, cadenceRpm: 90, heartRate: undefined, speedKmh: 30, gradePercent: -2.5 },
      { powerW: 198, cadenceRpm: 90, heartRate: 140, speedKmh: 30, gradePercent: -2.5 },
      { powerW: 198, cadenceRpm: 90, heartRate: 140, speedKmh: 30, gradePercent: -2.5 },
    ]);
  });

  it('trims samples and keeps pauses', () => {
    const decoded = decodeRide(ride(FIRST, [0], [0], [0x40, 2], [0x41, 0xf0, 0xa2, 0x04], [0]));
    expect(decoded.samples).toHaveLength(2);
    expect(decoded.pauses).toEqual([{ index: 1, lengthMs: 70_000 }]);
  });

  it('ignores an item cut off at the end', () => {
    expect(decodeRide(ride(FIRST, SECOND.slice(0, -1))).samples).toHaveLength(1);
  });

  it('rejects other data', () => {
    expect(() => decodeRide(Uint8Array.of(1, 2, 3))).toThrow();
    expect(() => decodeRide(ride([0x20]))).toThrow();
  });
});

describe('rideActivity', () => {
  it('makes an activity with pauses, distance and altitude', () => {
    const sample = { powerW: 200, speedKmh: 36, gradePercent: 10 };
    const data = rideActivity({ samples: Array(20).fill(sample), pauses: [{ index: 10, lengthMs: 60_000 }] }, 1_000_000, { startAltitudeM: 100 });
    expect(data.startMs).toBe(1_000_000);
    expect(data.stopMs).toBe(1_080_000);
    expect(data.records).toHaveLength(20);
    expect(data.pauses).toEqual([{ startMs: 1_010_000, endMs: 1_070_000, auto: false }]);
    expect(data.records.at(-1)!.distanceM).toBeCloseTo(180);
    expect(data.records.at(-1)!.altitudeM).toBeCloseTo(118);
  });

  it('keeps samples without speed', () => {
    const data = rideActivity({ samples: Array(90).fill({ heartRate: 90, gradePercent: 0 }), pauses: [] }, 0);
    expect(data.records).toHaveLength(90);
    expect(data.pauses).toEqual([]);
  });

  it('rejects an empty ride', () => {
    expect(() => rideActivity({ samples: [], pauses: [] }, 0)).toThrow();
  });
});

describe('RideScapeRides', () => {
  async function connected(reply: (char: FakeCharacteristic, bytes: number[]) => void) {
    const char = new FakeCharacteristic();
    const writes: number[][] = [];
    char.onWrite = (bytes) => {
      writes.push([...bytes]);
      queueMicrotask(() => reply(char, [...bytes]));
    };
    const rides = new RideScapeRides();
    await rides.attach(char as unknown as BluetoothRemoteGATTCharacteristic);
    return { rides, writes, char };
  }
  const stored = (sizeBytes: number): StoredRide => ({ id: 0x0102, downloaded: false, durationS: 1, sizeBytes });

  it('lists the newest ride first', async () => {
    const { rides } = await connected((char) => {
      char.notify(record(1, 0, 0, 5, 20));
      char.notify(record(2, 0, 0, 5, 20));
      char.notify([RIDES_OP.done, RIDES_OP.list, RIDES_STATUS.ok]);
    });
    expect((await rides.list()).map((r) => r.id)).toEqual([2, 1]);
  });

  it('downloads in pieces', async () => {
    const file = [...ride(FIRST)];
    const { rides, writes } = await connected((char) => {
      char.notify([RIDES_OP.read, ...file.slice(0, 5)]);
      char.notify([RIDES_OP.read, ...file.slice(5)]);
      char.notify([RIDES_OP.done, RIDES_OP.read, RIDES_STATUS.ok]);
    });
    const progress: number[] = [];
    expect((await rides.download(stored(file.length), (f) => progress.push(f))).samples).toHaveLength(1);
    expect(writes).toEqual([[RIDES_OP.read, 2, 1, 0, 0]]);
    expect(progress.at(-1)).toBe(1);
  });

  it('rejects an incomplete download and a device error', async () => {
    const short = await connected((char) => char.notify([RIDES_OP.done, RIDES_OP.read, RIDES_STATUS.ok]));
    await expect(short.rides.download(stored(20))).rejects.toThrow('not complete');
    const missing = await connected((char, [op]) => char.notify([RIDES_OP.done, op, RIDES_STATUS.notFound]));
    await expect(missing.rides.delete(stored(20))).rejects.toThrow('not on the device');
  });

  it('fails when the device disconnects or does not respond', async () => {
    const { rides } = await connected(() => {});
    const list = rides.list();
    await Promise.resolve();
    await Promise.resolve();
    rides.detach();
    await expect(list).rejects.toThrow('disconnected');
    await expect(rides.list()).rejects.toThrow('not connected');

    vi.useFakeTimers();
    const silent = await connected(() => {});
    const failed = expect(silent.rides.list()).rejects.toThrow('not respond');
    await vi.advanceTimersByTimeAsync(20_000);
    await failed;
  });
});
