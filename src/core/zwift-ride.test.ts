// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimController, LEFT_KEYS } from './sim/controller';
import { FakeCharacteristic, fakeDevice, stubBluetooth, view } from './testing/fake-gatt';
import {
  ASYNC_CHAR,
  BUTTON_BITS,
  diffButtons,
  HANDSHAKE,
  LEGACY_SERVICE,
  MSG_KEYPAD,
  parseKeypad,
  RIDE_DEVICE_TYPE,
  RIDE_SERVICE,
  SYNC_RX_CHAR,
  SYNC_TX_CHAR,
  ZWIFT_COMPANY_ID,
  ZwiftRide,
} from './zwift-ride';

afterEach(() => vi.unstubAllGlobals());

const ALL_RELEASED = 0x1ffff;

function varint(n: number): number[] {
  const out: number[] = [];
  do {
    out.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0));
    n >>>= 7;
  } while (n);
  return out;
}

const hex = (s: string) => view(...s.match(/../g)!.map((b) => parseInt(b, 16)));

const keypad = (released: number) => [MSG_KEYPAD, 0x08, ...varint(released)];

describe('parseKeypad', () => {
  it('reads a varint bitmap, 0 = pressed', () => {
    const raw = ALL_RELEASED & ~BUTTON_BITS.shiftUpRight;
    expect(parseKeypad(view(...keypad(raw)))?.buttons).toBe(BUTTON_BITS.shiftUpRight);
  });

  it('reads a fixed32 bitmap', () => {
    const raw = ~BUTTON_BITS.a >>> 0;
    expect(parseKeypad(view(MSG_KEYPAD, 0x0d, raw & 0xff, (raw >> 8) & 0xff, (raw >> 16) & 0xff, raw >>> 24))?.buttons)
      .toBe(BUTTON_BITS.a);
  });

  it('skips other fields before the bitmap', () => {
    expect(parseKeypad(view(MSG_KEYPAD, 0x12, 0x02, 0xaa, 0xbb, ...keypad(ALL_RELEASED).slice(1)))?.buttons).toBe(0);
  });

  it('reads signed brakes', () => {
    const msg = hex('2308ffffffff0f1a05080010c7011a05080110c8011a04080210001a0408031000');
    expect(parseKeypad(msg)?.brakes).toEqual({ left: 100, right: 100 });
    expect(parseKeypad(hex('2308ffffffff0f1a040800102f1a0408011016'))?.brakes).toEqual({ left: 24, right: 11 });
  });

  it('defaults missing brakes to 0', () => {
    expect(parseKeypad(view(...keypad(ALL_RELEASED)))?.brakes).toEqual({ left: 0, right: 0 });
  });

  it('ignores other message types', () => {
    expect(parseKeypad(view(0x19, 0x08, 0x00))).toBeUndefined();
  });

  it('ignores truncated messages', () => {
    expect(parseKeypad(view(MSG_KEYPAD, 0x08, 0xff))).toBeUndefined();
  });
});

describe('diffButtons', () => {
  it('emits press and release edges', () => {
    expect(diffButtons(BUTTON_BITS.a, BUTTON_BITS.b)).toEqual([
      { button: 'a', pressed: false },
      { button: 'b', pressed: true },
    ]);
  });
});

function ride(service: string | number = RIDE_SERVICE) {
  const chars = {
    events: new FakeCharacteristic(),
    tx: new FakeCharacteristic(),
    rx: new FakeCharacteristic(),
  };
  stubBluetooth(fakeDevice({
    [service]: { [ASYNC_CHAR]: chars.events, [SYNC_TX_CHAR]: chars.tx, [SYNC_RX_CHAR]: chars.rx },
  }));
  return chars;
}

describe('ZwiftRide', () => {
  it.each([['left', 0x08], ['right', 0x07]] as const)('filters the %s side by manufacturer data', async (side, type) => {
    ride();
    const request = vi.spyOn(navigator.bluetooth, 'requestDevice');
    await new ZwiftRide(side).connection.connect();
    const options = request.mock.calls[0][0] as RequestDeviceOptions;
    expect(RIDE_DEVICE_TYPE[side]).toBe(type);
    expect(options.filters).toEqual([
      { manufacturerData: [{ companyIdentifier: ZWIFT_COMPANY_ID, dataPrefix: Uint8Array.of(type) }] },
    ]);
    expect(options.optionalServices).toEqual([RIDE_SERVICE, LEGACY_SERVICE]);
  });

  it('sends the handshake', async () => {
    const { rx } = ride();
    const written = vi.fn();
    rx.onWrite = written;
    await new ZwiftRide('left').connection.connect();
    expect(written).toHaveBeenCalledWith(HANDSHAKE);
  });

  it('falls back to the legacy service', async () => {
    ride(LEGACY_SERVICE);
    const r = new ZwiftRide('left');
    await r.connection.connect();
    expect(r.connection.state).toBe('connected');
  });

  it('emits button edges', async () => {
    const { events } = ride();
    const r = new ZwiftRide('left');
    await r.connection.connect();
    const received = vi.fn();
    r.buttons.on(received);

    events.notify(keypad(ALL_RELEASED & ~BUTTON_BITS.shiftUpLeft));
    events.notify(keypad(ALL_RELEASED & ~BUTTON_BITS.shiftUpLeft));
    events.notify(keypad(ALL_RELEASED));

    expect(received.mock.calls.map((c) => c[0])).toEqual([
      { button: 'shiftUpLeft', pressed: true },
      { button: 'shiftUpLeft', pressed: false },
    ]);
  });

  it('emits brake changes only', async () => {
    const { events } = ride();
    const r = new ZwiftRide('left');
    await r.connection.connect();
    const received = vi.fn();
    r.brakes.on(received);

    events.notify([...keypad(ALL_RELEASED), 0x1a, 0x04, 0x08, 0x01, 0x10, 0x16]);
    events.notify([...keypad(ALL_RELEASED), 0x1a, 0x04, 0x08, 0x01, 0x10, 0x16]);
    r.connection.disconnect();

    expect(received.mock.calls.map((c) => c[0])).toEqual([
      { left: 0, right: 11 },
      { left: 0, right: 0 },
    ]);
  });

  it('releases held buttons on disconnect', async () => {
    const { events } = ride();
    const r = new ZwiftRide('left');
    await r.connection.connect();
    events.notify(keypad(ALL_RELEASED & ~BUTTON_BITS.down));
    const received = vi.fn();
    r.buttons.on(received);
    r.connection.disconnect();
    expect(received).toHaveBeenCalledWith({ button: 'down', pressed: false });
  });
});

describe('SimController', () => {
  it('maps keys and ignores repeats', () => {
    const c = new SimController('left', LEFT_KEYS);
    const received = vi.fn();
    c.buttons.on(received);
    c.handleKey('KeyE', true);
    c.handleKey('KeyE', true);
    c.handleKey('KeyE', false);
    c.handleKey('KeyX', true);
    expect(received.mock.calls.map((a) => a[0])).toEqual([
      { button: 'shiftUpLeft', pressed: true },
      { button: 'shiftUpLeft', pressed: false },
    ]);
  });
});
