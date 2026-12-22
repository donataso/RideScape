// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BleConnection } from './ble';
import { NO_BRAKES, type Brakes, type Button, type ButtonEvent, type Controller } from './device';
import { Signal } from './signal';

const zwiftUuid = (n: number) => `0000000${n}-19ca-4651-86e5-fa29dcdd09d1`;
export const RIDE_SERVICE = 0xfc82;
export const LEGACY_SERVICE = zwiftUuid(1);
export const ASYNC_CHAR = zwiftUuid(2);
export const SYNC_RX_CHAR = zwiftUuid(3);
export const SYNC_TX_CHAR = zwiftUuid(4);
export const HANDSHAKE = Uint8Array.from('RideOn', (c) => c.charCodeAt(0));
export const MSG_KEYPAD = 0x23;
export const ZWIFT_COMPANY_ID = 0x094a;

export type RideSide = 'left' | 'right';
export const RIDE_DEVICE_TYPE: Readonly<Record<RideSide, number>> = { left: 0x08, right: 0x07 };

export const BUTTON_BITS: Readonly<Record<Button, number>> = {
  left: 0x00001,
  up: 0x00002,
  right: 0x00004,
  down: 0x00008,
  a: 0x00010,
  b: 0x00020,
  y: 0x00040,
  z: 0x00080,
  shiftUpLeft: 0x00100,
  shiftDownLeft: 0x00200,
  powerUpLeft: 0x00400,
  onOffLeft: 0x00800,
  shiftUpRight: 0x01000,
  shiftDownRight: 0x02000,
  powerUpRight: 0x04000,
  onOffRight: 0x08000,
};

const ALL_BITS = Object.values(BUTTON_BITS).reduce((m, b) => m | b, 0);

function readVarint(v: DataView, o: number): [number, number] {
  let value = 0;
  for (let shift = 0; ; shift += 7) {
    const b = v.getUint8(o++);
    value += (b & 0x7f) * 2 ** shift;
    if (!(b & 0x80)) {
return [value, o];
}
  }
}

export interface Keypad {
  /** 1 = pressed. */
  buttons: number;
  brakes: Brakes;
}

const BRAKE_LOCATIONS: Readonly<Record<number, keyof Brakes>> = { 0: 'left', 1: 'right' };

const zigzag = (n: number) => (n >>> 1) ^ -(n & 1);

function parseAnalog(v: DataView, o: number, end: number, brakes: Brakes): void {
  let location = 0;
  let value = 0;
  while (o < end) {
    const [tag, next] = readVarint(v, o);
    const [n, after] = readVarint(v, next);
    if (tag === 0x08) {
location = n;
} else if (tag === 0x10) {
value = zigzag(n);
}
    o = after;
  }
  const side = BRAKE_LOCATIONS[location];
  if (side) {
brakes[side] = Math.max(-100, Math.min(100, side === 'left' ? -value : value));
}
}

/** Device sends 0 = pressed. Undefined if not a keypad message. */
export function parseKeypad(v: DataView): Keypad | undefined {
  try {
    if (v.getUint8(0) !== MSG_KEYPAD) {
return undefined;
}
    let buttons: number | undefined;
    const brakes = { ...NO_BRAKES };
    let o = 1;
    while (o < v.byteLength) {
      const [tag, next] = readVarint(v, o);
      o = next;
      const field = tag >>> 3;
      switch (tag & 7) {
        case 0: {
          const [value, n] = readVarint(v, o);
          if (field === 1) {
buttons = ~(value >>> 0) & ALL_BITS;
}
          o = n;
          break;
        }
        case 1: o += 8; break;
        case 2: {
          const [len, n] = readVarint(v, o);
          if (n + len > v.byteLength) {
return undefined;
}
          if (field === 3) {
parseAnalog(v, n, n + len, brakes);
}
          o = n + len;
          break;
        }
        case 5:
          if (field === 1) {
buttons = ~v.getUint32(o, true) & ALL_BITS;
}
          o += 4;
          break;
        default: return undefined;
      }
    }
    return buttons === undefined ? undefined : { buttons, brakes };
  } catch {
    return undefined;
  }
}

export function diffButtons(prev: number, next: number): ButtonEvent[] {
  const events: ButtonEvent[] = [];
  for (const [button, bit] of Object.entries(BUTTON_BITS) as [Button, number][]) {
    if ((prev & bit) !== (next & bit)) {
events.push({ button, pressed: (next & bit) !== 0 });
}
  }
  return events;
}

/** Turns keypad states into button and brake events. */
export class KeypadEvents {
  readonly buttons = new Signal<ButtonEvent>();
  readonly brakes = new Signal<Brakes>();
  #pressed = 0;
  #brakes: Brakes = { ...NO_BRAKES };

  update({ buttons, brakes }: Keypad): void {
    const events = diffButtons(this.#pressed, buttons);
    this.#pressed = buttons;
    for (const e of events) {
this.buttons.emit(e);
}
    if (brakes.left !== this.#brakes.left || brakes.right !== this.#brakes.right) {
      this.#brakes = brakes;
      this.brakes.emit(brakes);
    }
  }

  release(): void {
    this.update({ buttons: 0, brakes: { ...NO_BRAKES } });
  }
}

/** One Zwift Ride side. Left and right are separate BLE devices. */
export class ZwiftRide implements Controller {
  readonly connection: BleConnection;
  readonly #keypad = new KeypadEvents();
  readonly buttons = this.#keypad.buttons;
  readonly brakes = this.#keypad.brakes;

  constructor(side: RideSide) {
    this.connection = new BleConnection(
      {
        filters: [{
          manufacturerData: [{ companyIdentifier: ZWIFT_COMPANY_ID, dataPrefix: Uint8Array.of(RIDE_DEVICE_TYPE[side]) }],
        }],
        optionalServices: [RIDE_SERVICE, LEGACY_SERVICE],
      },
      (server) => this.#setup(server),
    );
    this.connection.status.on((s) => s === 'disconnected' && this.#keypad.release());
  }

  async #setup(server: BluetoothRemoteGATTServer): Promise<void> {
    const service = await server
      .getPrimaryService(RIDE_SERVICE)
      .catch(() => server.getPrimaryService(LEGACY_SERVICE));

    const events = await service.getCharacteristic(ASYNC_CHAR);
    events.oncharacteristicvaluechanged = () => {
      const keypad = events.value && parseKeypad(events.value);
      if (keypad) {
this.#keypad.update(keypad);
}
    };
    await events.startNotifications();

    await (await service.getCharacteristic(SYNC_TX_CHAR)).startNotifications();

    const rx = await service.getCharacteristic(SYNC_RX_CHAR);
    await (rx.properties.write ? rx.writeValueWithResponse(HANDSHAKE) : rx.writeValueWithoutResponse(HANDSHAKE));
  }
}
