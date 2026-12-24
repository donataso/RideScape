// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Recorder, type ActivityData } from '../activity/recorder';
import type { HrZones } from '../hr-zones';

export const RIDES_OP = { list: 0x01, read: 0x02, delete: 0x03, setDownloaded: 0x04, done: 0x80 } as const;
export const RIDES_STATUS = { ok: 0, notFound: 1, failed: 2 } as const;
const LIST_DOWNLOADED = 0x01;
const LIST_START_KNOWN = 0x02;
const LIST_RECORD_SIZE = 18;
const TIMEOUT_MS = 10_000;

const HEADER_SIZE = 12;
const MAGIC = [0x52, 0x53, 0x52, 1];
const TAG_TRIM = 0x40;
const TAG_PAUSE = 0x41;
const FIELD_COUNT = 5;
const NO_VALUE = -1;

export interface StoredRide {
  id: number;
  downloaded: boolean;
  /** Absent after the device lost power, because it has no clock. */
  startMs?: number;
  durationS: number;
  sizeBytes: number;
}

export interface RideSample {
  powerW?: number;
  cadenceRpm?: number;
  heartRate?: number;
  speedKmh?: number;
  gradePercent: number;
}

/** One sample per second of ride time. A pause comes before the sample with its index. */
export interface RideRecording {
  samples: RideSample[];
  pauses: { index: number; lengthMs: number }[];
}

export function parseStoredRide(v: DataView, nowMs: number): StoredRide | undefined {
  if (v.byteLength < LIST_RECORD_SIZE || v.getUint8(0) !== RIDES_OP.list) {
    return undefined;
  }
  const flags = v.getUint8(5);
  return {
    id: v.getUint32(1, true),
    downloaded: !!(flags & LIST_DOWNLOADED),
    startMs: flags & LIST_START_KNOWN ? nowMs - v.getUint32(6, true) * 1000 : undefined,
    durationS: v.getUint32(10, true),
    sizeBytes: v.getUint32(14, true),
  };
}

/** An item cut off at the end is ignored. */
export function decodeRide(bytes: Uint8Array): RideRecording {
  if (bytes.length < HEADER_SIZE || MAGIC.some((b, i) => bytes[i] !== b)) {
    throw new Error('Unknown ride format');
  }
  const samples: RideSample[] = [];
  let pauses: RideRecording['pauses'] = [];
  const last = [NO_VALUE, NO_VALUE, NO_VALUE, NO_VALUE, 0];
  let offset = HEADER_SIZE;
  const varint = (): number | undefined => {
    let value = 0;
    for (let factor = 1; offset < bytes.length; factor *= 128) {
      const byte = bytes[offset++];
      value += (byte & 0x7f) * factor;
      if (!(byte & 0x80)) {
        return value;
      }
    }
    return undefined;
  };
  while (offset < bytes.length) {
    const tag = bytes[offset++];
    if (tag === TAG_TRIM || tag === TAG_PAUSE) {
      const value = varint();
      if (value === undefined) {
        break;
      }
      if (tag === TAG_TRIM) {
        samples.length = Math.max(0, samples.length - value);
        pauses = pauses.map((p) => ({ ...p, index: Math.min(p.index, samples.length) }));
      } else {
        pauses.push({ index: samples.length, lengthMs: value });
      }
      continue;
    }
    if (tag >> FIELD_COUNT) {
      throw new Error('Damaged ride data');
    }
    for (let i = 0; i < FIELD_COUNT; i++) {
      if (tag & (1 << i)) {
        const zigzag = varint();
        if (zigzag === undefined) {
          return { samples, pauses };
        }
        last[i] += zigzag % 2 ? -(zigzag + 1) / 2 : zigzag / 2;
      }
    }
    const [power, cadence, heartRate, speed, grade] = last;
    const valueOf = (raw: number) => (raw === NO_VALUE ? undefined : raw);
    samples.push({
      powerW: valueOf(power),
      cadenceRpm: valueOf(cadence),
      heartRate: valueOf(heartRate),
      speedKmh: speed === NO_VALUE ? undefined : speed / 100,
      gradePercent: grade / 100,
    });
  }
  return { samples, pauses };
}

/** Distance comes from the speed, altitude from the grade. */
export function rideActivity({ samples, pauses }: RideRecording, startMs: number, options: { startAltitudeM?: number; hrZones?: HrZones } = {}): ActivityData {
  if (!samples.length) {
    throw new Error('The ride is empty');
  }
  let nowMs = startMs;
  let distanceM = 0;
  const recorder = new Recorder(() => nowMs);
  recorder.autoPause = { ...recorder.autoPause, enabled: false };
  recorder.startAltitudeM = options.startAltitudeM ?? 0;
  recorder.hrZones = options.hrZones;
  recorder.start();
  samples.forEach((sample, index) => {
    for (const { lengthMs } of pauses.filter((p) => p.index === index)) {
      recorder.pause();
      nowMs += lengthMs;
      recorder.resume();
    }
    nowMs += 1000;
    distanceM += (sample.speedKmh ?? 0) / 3.6;
    recorder.sample({ ...sample, distanceM });
  });
  recorder.stop();
  return recorder.data()!;
}

interface Pending {
  op: number;
  onData: (v: DataView) => void;
  resolve: () => void;
  reject: (e: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

/** Rides stored on the RideScape device. Commands run one at a time. */
export class RideScapeRides {
  #char?: BluetoothRemoteGATTCharacteristic;
  #pending?: Pending;
  #queue: Promise<unknown> = Promise.resolve();

  async attach(char: BluetoothRemoteGATTCharacteristic): Promise<void> {
    char.oncharacteristicvaluechanged = () => char.value && this.#receive(char.value);
    await char.startNotifications();
    this.#char = char;
  }

  detach(): void {
    this.#char = undefined;
    this.#finish(new Error('RideScape disconnected'));
  }

  /** Newest first. */
  async list(): Promise<StoredRide[]> {
    const rides: StoredRide[] = [];
    await this.#command(RIDES_OP.list, undefined, (v) => {
      const ride = parseStoredRide(v, Date.now());
      if (ride) {
        rides.push(ride);
      }
    });
    return rides.sort((a, b) => b.id - a.id);
  }

  async download(ride: StoredRide, onProgress?: (fraction: number) => void): Promise<RideRecording> {
    const bytes = new Uint8Array(ride.sizeBytes);
    let received = 0;
    await this.#command(RIDES_OP.read, ride.id, (v) => {
      const chunk = new Uint8Array(v.buffer, v.byteOffset + 1, v.byteLength - 1);
      if (received + chunk.length <= bytes.length) {
        bytes.set(chunk, received);
      }
      received += chunk.length;
      onProgress?.(Math.min(1, received / bytes.length));
    });
    if (received !== bytes.length) {
      throw new Error('The ride download is not complete');
    }
    return decodeRide(bytes);
  }

  setDownloaded(ride: StoredRide): Promise<void> {
    return this.#command(RIDES_OP.setDownloaded, ride.id);
  }

  delete(ride: StoredRide): Promise<void> {
    return this.#command(RIDES_OP.delete, ride.id);
  }

  #command(op: number, id?: number, onData: Pending['onData'] = () => {}): Promise<void> {
    const run = this.#queue.then(() => this.#run(op, id, onData));
    this.#queue = run.catch(() => {});
    return run;
  }

  #run(op: number, id: number | undefined, onData: Pending['onData']): Promise<void> {
    const char = this.#char;
    if (!char) {
      return Promise.reject(new Error('RideScape is not connected'));
    }
    return new Promise((resolve, reject) => {
      this.#pending = { op, onData, resolve, reject };
      this.#restartTimeout();
      const bytes = id === undefined ? [op] : [op, id & 0xff, (id >>> 8) & 0xff, (id >>> 16) & 0xff, id >>> 24];
      char.writeValueWithResponse(Uint8Array.from(bytes)).catch((e: Error) => this.#finish(e));
    });
  }

  #receive(v: DataView): void {
    const pending = this.#pending;
    if (!pending || !v.byteLength) {
      return;
    }
    const op = v.getUint8(0);
    if (op === RIDES_OP.done && v.byteLength >= 3 && v.getUint8(1) === pending.op) {
      const status = v.getUint8(2);
      this.#finish(status === RIDES_STATUS.ok ? undefined : new Error(status === RIDES_STATUS.notFound ? 'The ride is not on the device' : 'The device could not do this'));
    } else if (op === pending.op) {
      this.#restartTimeout();
      pending.onData(v);
    }
  }

  #restartTimeout(): void {
    const pending = this.#pending!;
    clearTimeout(pending.timer);
    pending.timer = setTimeout(() => this.#finish(new Error('The device does not respond')), TIMEOUT_MS);
  }

  #finish(error?: Error): void {
    const pending = this.#pending;
    if (!pending) {
      return;
    }
    this.#pending = undefined;
    clearTimeout(pending.timer);
    if (error) {
      pending.reject(error);
    } else {
      pending.resolve();
    }
  }
}
