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
  encodeForget,
  encodeScan,
  encodeSelect,
  encodeSettings,
  encodeStopScan,
  KEYPAD_CHAR,
  LINK_BITS,
  PAIRED_CHAR,
  PAIRING_CHAR,
  PAIRING_OP,
  parseLinks,
  parsePaired,
  parsePairingEvent,
  parseProxyKeypad,
  parseSettings,
  PROXY_SERVICE,
  RIDES_CHAR,
  rideScape,
  RideScapeDevice,
  SETTINGS_CHAR,
  STATUS_CHAR,
  type ScanResult,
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

const ADDR = [0x06, 0x05, 0x04, 0x03, 0x02, 0xc1];
const ADDR_TEXT = 'C1:02:03:04:05:06';
const text = (s: string) => [...new TextEncoder().encode(s)];
const pairedRecord = (slot: number, name = '', addr = ADDR) => [slot, 1, ...addr, name.length, ...text(name)];

describe('settings codec', () => {
  it('reads flags, ANT+ numbers and battery capacity', () => {
    expect(parseSettings(view(0x01, 0x39, 0x30, 0x34, 0x12, 0xb8, 0x0b))).toEqual({ autoConnect: true, antHr: 12345, antHrInUse: 0x1234, batteryCapacity: 3000 });
    expect(parseSettings(view(0x00, 0, 0))).toBeUndefined();
  });

  it('writes flags, the locked number and battery capacity', () => {
    expect([...encodeSettings({ autoConnect: false, antHr: 12345, batteryCapacity: 3000 })]).toEqual([0x00, 0x39, 0x30, 0, 0, 0xb8, 0x0b]);
    expect([...encodeSettings({ autoConnect: true, antHr: 0, batteryCapacity: 0 })]).toEqual([0x01, 0, 0, 0, 0, 0, 0]);
  });
});

describe('parsePaired', () => {
  it('reads all records', () => {
    const bytes = [...pairedRecord(0, 'KICKR'), ...pairedRecord(1, '', [0, 0, 0, 0, 0, 0]), ...pairedRecord(3, 'RIDE R')];
    expect(parsePaired(view(...bytes))).toEqual([
      { slot: 'trainer', device: { type: 1, address: ADDR_TEXT, name: 'KICKR' } },
      { slot: 'hrm' },
      { slot: 'right', device: { type: 1, address: ADDR_TEXT, name: 'RIDE R' } },
    ]);
  });

  it('skips unknown slots and stops at a short record', () => {
    expect(parsePaired(view(...pairedRecord(9, 'X'), ...pairedRecord(2, 'L'), 0, 1))).toEqual([
      { slot: 'left', device: { type: 1, address: ADDR_TEXT, name: 'L' } },
    ]);
  });

  it('clamps a truncated name', () => {
    expect(parsePaired(view(...pairedRecord(0, 'KICKR').slice(0, -2)))[0]).toEqual({
      slot: 'trainer',
      device: { type: 1, address: ADDR_TEXT, name: 'KIC' },
    });
  });
});

describe('parsePairingEvent', () => {
  it('reads a scan result', () => {
    expect(parsePairingEvent(view(1, -60 & 0xff, 0, ...ADDR, ...text('HRM-Pro')))).toEqual({
      slot: 'hrm',
      rssi: -60,
      type: 0,
      address: ADDR_TEXT,
      name: 'HRM-Pro',
    });
  });

  it('reads the end of the scan and rejects malformed events', () => {
    expect(parsePairingEvent(view(PAIRING_OP.scanEnded))).toBe('ended');
    expect(parsePairingEvent(view(0, 0, 0))).toBeUndefined();
    expect(parsePairingEvent(view(7, 0, 0, ...ADDR))).toBeUndefined();
  });
});

describe('pairing commands', () => {
  it('encodes slot commands', () => {
    expect([...encodeScan('left')]).toEqual([PAIRING_OP.scan, 2]);
    expect([...encodeStopScan()]).toEqual([PAIRING_OP.stop]);
    expect([...encodeForget('right')]).toEqual([PAIRING_OP.forget, 3]);
  });

  it('encodes the address least significant byte first', () => {
    expect([...encodeSelect('trainer', { type: 1, address: ADDR_TEXT })]).toEqual([PAIRING_OP.select, 0, 1, ...ADDR]);
    expect(() => encodeSelect('trainer', { type: 1, address: 'C1:02' })).toThrow();
  });
});

function fakeRideScape() {
  const status = new FakeCharacteristic();
  const keypad = new FakeCharacteristic();
  const settings = new FakeCharacteristic();
  const paired = new FakeCharacteristic();
  const pairing = new FakeCharacteristic();
  const pairingWrites: number[][] = [];
  const settingsWrites: number[][] = [];
  pairing.onWrite = (bytes) => pairingWrites.push([...bytes]);
  settings.onWrite = (bytes) => settingsWrites.push([...bytes]);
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
      [PROXY_SERVICE]: {
        [STATUS_CHAR]: status,
        [KEYPAD_CHAR]: keypad,
        [SETTINGS_CHAR]: settings,
        [PAIRED_CHAR]: paired,
        [PAIRING_CHAR]: pairing,
        [RIDES_CHAR]: new FakeCharacteristic(),
      },
      fitness_machine: { indoor_bike_data: new FakeCharacteristic(), fitness_machine_control_point: cp },
      heart_rate: { heart_rate_measurement: hr },
    }),
  );
  return { status, keypad, hr, order, settings, paired, pairing, pairingWrites, settingsWrites };
}

describe('RideScapeDevice', () => {
  it('reads the status before FTMS', async () => {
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

describe('RideScapeConfig', () => {
  it('reads settings and paired devices on connect and follows notifications', async () => {
    const fake = fakeRideScape();
    fake.settings.value = view(0x01, 0, 0, 0x39, 0x30, 150, 0);
    fake.paired.value = view(...pairedRecord(0, 'KICKR'));
    const device = new RideScapeDevice();
    await device.connection.connect();
    expect(device.config.settings).toEqual({ autoConnect: true, antHr: 0, antHrInUse: 12345, batteryCapacity: 150 });
    expect(device.config.paired[0]).toEqual({ slot: 'trainer', device: { type: 1, address: ADDR_TEXT, name: 'KICKR' } });
    expect(device.config.paired[1]).toEqual({ slot: 'hrm' });

    fake.paired.notify(pairedRecord(0, '', [0, 0, 0, 0, 0, 0]));
    fake.settings.notify([0x00, 0x39, 0x30, 0x39, 0x30, 150, 0]);
    expect(device.config.paired[0]).toEqual({ slot: 'trainer' });
    expect(device.config.settings).toEqual({ autoConnect: false, antHr: 12345, antHrInUse: 12345, batteryCapacity: 150 });
  });

  it('sends commands and passes scan events', async () => {
    const fake = fakeRideScape();
    const device = new RideScapeDevice();
    await device.connection.connect();
    const results: ScanResult[] = [];
    let ended = 0;
    device.config.scanResult.on((r) => results.push(r));
    device.config.scanEnded.on(() => ended++);

    await device.config.startScan('hrm');
    fake.pairing.notify([1, -50 & 0xff, 0, ...ADDR]);
    fake.pairing.notify([PAIRING_OP.scanEnded]);
    await device.config.select('hrm', { type: 0, address: ADDR_TEXT });
    await device.config.forget('left');
    await device.config.setSettings({ autoConnect: true, antHr: 7, batteryCapacity: 150 });

    expect(results).toEqual([{ slot: 'hrm', rssi: -50, type: 0, address: ADDR_TEXT, name: '' }]);
    expect(ended).toBe(1);
    expect(fake.pairingWrites).toEqual([
      [PAIRING_OP.scan, 1],
      [PAIRING_OP.select, 1, 0, ...ADDR],
      [PAIRING_OP.forget, 2],
    ]);
    expect(fake.settingsWrites).toEqual([[0x01, 7, 0, 0, 0, 150, 0]]);
  });

  it('clears state and rejects commands after disconnect', async () => {
    fakeRideScape().settings.value = view(0x01, 0, 0, 0, 0, 0, 0);
    const device = new RideScapeDevice();
    await device.connection.connect();
    let ended = 0;
    device.config.scanEnded.on(() => ended++);
    device.connection.disconnect();
    expect(device.config.settings).toBeUndefined();
    expect(ended).toBe(1);
    await expect(device.config.startScan('trainer')).rejects.toThrow();
  });
});
