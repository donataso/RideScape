// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ButtonEvent } from '../device';
import { SimController, LEFT_KEYS, RIGHT_KEYS } from '../sim/controller';
import { SimHeartRate } from '../sim/heart-rate';
import { SimTrainer } from '../sim/trainer';
import { FakeCharacteristic, fakeDevice, stubBluetooth, view } from '../testing/fake-gatt';
import { BUTTON_BITS } from '../zwift-ride';
import {
  KEYPAD_CHAR,
  LINK_BITS,
  parseLinks,
  parseProxyKeypad,
  PROXY_SERVICE,
  rideScape,
  RideScapeDevice,
  STATUS_CHAR,
} from './ridescape';

afterEach(() => vi.unstubAllGlobals());

const u32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24];
const keypadMessage = (side: number, buttons: number, left = 0, right = 0) => [side, ...u32(buttons), left & 0xff, right & 0xff];

describe('parseLinks', () => {
  it('reads the linked devices', () => {
    expect(parseLinks(view(LINK_BITS.trainer | LINK_BITS.right))).toEqual({ trainer: true, hrm: false, left: false, right: true });
    expect(parseLinks(view())).toEqual({ trainer: false, hrm: false, left: false, right: false });
  });
});

describe('parseProxyKeypad', () => {
  it('reads side, buttons and brakes', () => {
    expect(parseProxyKeypad(view(...keypadMessage(1, BUTTON_BITS.shiftUpRight, -20, 100)))).toEqual({
      side: 'right',
      keypad: { buttons: BUTTON_BITS.shiftUpRight, brakes: { left: -20, right: 100 } },
    });
  });

  it('rejects a short message or an unknown side', () => {
    expect(parseProxyKeypad(view(0, 1, 0, 0))).toBeUndefined();
    expect(parseProxyKeypad(view(...keypadMessage(2, 0)))).toBeUndefined();
  });

  it('ignores unknown bits and clamps brakes', () => {
    expect(parseProxyKeypad(view(...keypadMessage(0, 0xffffffff, -128, 127)))?.keypad).toEqual({
      buttons: Object.values(BUTTON_BITS).reduce((m, b) => m | b, 0),
      brakes: { left: -100, right: 100 },
    });
  });
});

function fakeRideScape() {
  const status = new FakeCharacteristic();
  const keypad = new FakeCharacteristic();
  const cp = new FakeCharacteristic();
  const hr = new FakeCharacteristic();
  const order: string[] = [];
  status.onRead = () => order.push('status');
  cp.onWrite = (bytes) => {
    order.push('ftms');
    queueMicrotask(() => cp.notify([0x80, bytes[0], 0x01]));
  };
  stubBluetooth(
    fakeDevice({
      [PROXY_SERVICE]: { [STATUS_CHAR]: status, [KEYPAD_CHAR]: keypad },
      fitness_machine: { indoor_bike_data: new FakeCharacteristic(), fitness_machine_control_point: cp },
      heart_rate: { heart_rate_measurement: hr },
    }),
  );
  return { status, keypad, hr, order };
}

describe('RideScapeDevice', () => {
  it('reads the encrypted status before FTMS', async () => {
    const fake = fakeRideScape();
    fake.status.value = view(LINK_BITS.trainer);
    const device = new RideScapeDevice();
    await device.connection.connect();
    expect(fake.order[0]).toBe('status');
    expect(fake.order).toContain('ftms');
    expect(device.parts.trainer.connection.state).toBe('connected');
    expect(device.parts.hrm.connection.state).toBe('disconnected');
  });

  it('follows status notifications', async () => {
    const fake = fakeRideScape();
    const device = new RideScapeDevice();
    await device.connection.connect();
    fake.status.notify([LINK_BITS.hrm | LINK_BITS.left]);
    expect(device.parts.hrm.connection.state).toBe('connected');
    expect(device.parts.left.connection.state).toBe('connected');
    expect(device.parts.trainer.connection.state).toBe('disconnected');
    device.connection.disconnect();
    expect(device.parts.hrm.connection.state).toBe('disconnected');
  });

  it('sends keypad messages to the side', async () => {
    const fake = fakeRideScape();
    const device = new RideScapeDevice();
    await device.connection.connect();
    const left: ButtonEvent[] = [];
    const right: ButtonEvent[] = [];
    device.parts.left.buttons.on((e) => left.push(e));
    device.parts.right.buttons.on((e) => right.push(e));
    fake.keypad.notify(keypadMessage(1, BUTTON_BITS.shiftUpRight));
    fake.keypad.notify(keypadMessage(1, 0));
    expect(left).toEqual([]);
    expect(right).toEqual([
      { button: 'shiftUpRight', pressed: true },
      { button: 'shiftUpRight', pressed: false },
    ]);
  });

  it('releases held buttons when the device disconnects', async () => {
    const fake = fakeRideScape();
    fake.status.value = view(LINK_BITS.left);
    const device = new RideScapeDevice();
    await device.connection.connect();
    fake.keypad.notify(keypadMessage(0, BUTTON_BITS.shiftUpLeft));
    const events: ButtonEvent[] = [];
    device.parts.left.buttons.on((e) => events.push(e));
    device.connection.disconnect();
    expect(events).toEqual([{ button: 'shiftUpLeft', pressed: false }]);
  });

  it('passes heart rate through', async () => {
    const fake = fakeRideScape();
    const device = new RideScapeDevice();
    await device.connection.connect();
    const bpm: number[] = [];
    device.parts.hrm.heartRate.on((v) => bpm.push(v));
    fake.hr.notify([0x00, 142]);
    expect(bpm).toEqual([142]);
  });
});

describe('rideScape setup', () => {
  const sims = () => ({
    trainer: new SimTrainer(),
    heartRate: new SimHeartRate(() => 0),
    left: new SimController('Ride left', LEFT_KEYS),
    right: new SimController('Ride right', RIGHT_KEYS),
  });

  it('simulates all parts over one connection', async () => {
    vi.stubGlobal('window', new EventTarget());
    const s = sims();
    const setup = rideScape.create(s);
    expect(setup.devices).toHaveLength(1);
    await setup.devices[0].slot.connectSim();
    expect(setup.trainer.slot.active).toBe(s.trainer);
    expect([s.trainer, s.heartRate, s.left, s.right].map((d) => d.connection.state)).toEqual(Array(4).fill('connected'));
    setup.devices[0].slot.active.connection.disconnect();
    expect(s.trainer.connection.state).toBe('disconnected');
  });
});
