// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeSimulation, encodeWheelCircumference, FtmsTrainer, parseIndoorBikeData } from './ftms';
import { DEFAULT_SIMULATION } from './device';
import { FakeCharacteristic, fakeDevice, stubBluetooth, view } from './testing/fake-gatt';

const OP_REQUEST_CONTROL = 0x00;
const OP_START = 0x07;
const OP_SET_SIMULATION = 0x11;
const OP_SET_WHEEL_CIRCUMFERENCE = 0x12;

const gradeOf = (write: number[]) => new DataView(Uint8Array.from(write).buffer).getInt16(3, true) / 100;

async function connectedTrainer() {
  const bikeData = new FakeCharacteristic();
  const cp = new FakeCharacteristic();
  const writes: number[][] = [];
  const held: number[] = [];
  const ctl = { auto: true, result: 0x01 };
  const respond = (opcode: number) => cp.notify([0x80, opcode, ctl.result]);

  cp.onWrite = (bytes) => {
    writes.push([...bytes]);
    if (ctl.auto) {
queueMicrotask(() => respond(bytes[0]));
} else {
held.push(bytes[0]);
}
  };
  const releaseHeld = () => respond(held.shift()!);

  stubBluetooth(
    fakeDevice({ fitness_machine: { indoor_bike_data: bikeData, fitness_machine_control_point: cp } }),
  );
  const trainer = new FtmsTrainer();
  await trainer.connection.connect();
  return { trainer, bikeData, writes, ctl, releaseHeld };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('parseIndoorBikeData', () => {
  it('parses speed, cadence and power', () => {
    const flags = (1 << 2) | (1 << 6);
    expect(parseIndoorBikeData(view(flags, 0x00, 0xb8, 0x0b, 0xb4, 0x00, 0xfa, 0x00))).toEqual({
      speedKmh: 30,
      cadenceRpm: 90,
      powerW: 250,
    });
  });

  it('skips speed with More Data flag and parses distance and heart rate', () => {
    const flags = (1 << 0) | (1 << 4) | (1 << 9);
    expect(parseIndoorBikeData(view(flags & 0xff, flags >> 8, 0x45, 0x23, 0x01, 72))).toEqual({
      distanceM: 0x012345,
      heartRate: 72,
    });
  });

  it('skips average and energy fields', () => {
    const flags = (1 << 1) | (1 << 3) | (1 << 6) | (1 << 7) | (1 << 8);
    const v = view(flags & 0xff, flags >> 8, 0, 0, 1, 1, 2, 2, 0xc8, 0x00, 3, 3, 4, 4, 5, 5, 6);
    expect(parseIndoorBikeData(v)).toEqual({ speedKmh: 0, powerW: 200 });
  });

  it('parses negative power', () => {
    const flags = 1 | (1 << 6);
    expect(parseIndoorBikeData(view(flags, 0, 0xf6, 0xff))).toEqual({ powerW: -10 });
  });
});

describe('encodeSimulation', () => {
  it('encodes positive grade with defaults', () => {
    expect([...encodeSimulation({ ...DEFAULT_SIMULATION, gradePercent: 5.5 })]).toEqual([
      OP_SET_SIMULATION, 0x00, 0x00, 0x26, 0x02, 40, 51,
    ]);
  });

  it('encodes negative grade and wind', () => {
    const bytes = [...encodeSimulation({ ...DEFAULT_SIMULATION, gradePercent: -2, windSpeedMs: -1.5 })];
    expect(bytes.slice(1, 5)).toEqual([0x24, 0xfa, 0x38, 0xff]);
  });
});

describe('encodeWheelCircumference', () => {
  it('encodes 0.1 mm units', () => {
    expect([...encodeWheelCircumference(2105)]).toEqual([OP_SET_WHEEL_CIRCUMFERENCE, 0x3a, 0x52]);
  });
});

describe('FtmsTrainer', () => {
  it('requests control, starts and sends simulation on connect', async () => {
    const { trainer, writes } = await connectedTrainer();
    expect(trainer.connection.state).toBe('connected');
    expect(writes.map((w) => w[0])).toEqual([OP_REQUEST_CONTROL, OP_START, OP_SET_SIMULATION]);
    expect(gradeOf(writes[2])).toBe(0);
  });

  it('emits indoor bike data', async () => {
    const { trainer, bikeData } = await connectedTrainer();
    const received = vi.fn();
    trainer.data.on(received);
    bikeData.notify([1 | (1 << 6), 0, 0x64, 0x00]);
    expect(received).toHaveBeenCalledWith({ powerW: 100 });
  });

  it('sends only the newest grade while a write is in flight', async () => {
    const { trainer, writes, ctl, releaseHeld } = await connectedTrainer();
    ctl.auto = false;

    trainer.setGrade(1);
    await vi.waitFor(() => expect(writes).toHaveLength(4));
    trainer.setGrade(2);
    trainer.setGrade(3);

    releaseHeld();
    await vi.waitFor(() => expect(writes).toHaveLength(5));
    releaseHeld();
    await new Promise((r) => setTimeout(r, 10));

    expect(writes.slice(3).map(gradeOf)).toEqual([1, 3]);
  });

  it('sends wheel circumference and resends it on reconnect', async () => {
    const { trainer, writes } = await connectedTrainer();
    trainer.setWheelCircumference(2105);
    await vi.waitFor(() => expect(writes.at(-1)).toEqual([OP_SET_WHEEL_CIRCUMFERENCE, 0x3a, 0x52]));

    trainer.connection.disconnect();
    writes.length = 0;
    await trainer.connection.reconnect();
    expect(writes.map((w) => w[0])).toEqual([
      OP_REQUEST_CONTROL, OP_START, OP_SET_WHEEL_CIRCUMFERENCE, OP_SET_SIMULATION,
    ]);
  });

  it('emits an error when the trainer does not respond', async () => {
    const { trainer, ctl } = await connectedTrainer();
    ctl.auto = false;
    vi.useFakeTimers();
    const errors = vi.fn();
    trainer.error.on(errors);

    trainer.setGrade(4);
    await vi.advanceTimersByTimeAsync(5000);

    expect(errors).toHaveBeenCalledOnce();
    expect(errors.mock.calls[0][0].message).toMatch(/no response/);
  });

  it('emits an error on a failed result code', async () => {
    const { trainer, ctl } = await connectedTrainer();
    ctl.result = 0x04;
    const errors = vi.fn();
    trainer.error.on(errors);

    trainer.setGrade(4);
    await vi.waitFor(() => expect(errors).toHaveBeenCalledOnce());
    expect(errors.mock.calls[0][0].message).toMatch(/result 4/);
  });

  it('goes disconnected when the device drops', async () => {
    const { trainer } = await connectedTrainer();
    trainer.connection.disconnect();
    expect(trainer.connection.state).toBe('disconnected');
  });
});
