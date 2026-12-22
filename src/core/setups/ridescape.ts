// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BleConnection } from '../ble';
import type { Controller, HeartRateSource, Trainer } from '../device';
import { FtmsTrainer } from '../ftms';
import { HeartRateMonitor } from '../hrs';
import { LinkedConnection, partOf, type SetupType } from '../setup';
import { SimHub } from '../sim/hub';
import { DeviceSlot, type Connectable } from '../slot';
import { BUTTON_BITS, KeypadEvents, type Keypad, type RideSide } from '../zwift-ride';

const proxyUuid = (n: number) => `8560000${n}-594e-4c38-812c-69ca458fbf03`;
export const PROXY_SERVICE = proxyUuid(1);
export const STATUS_CHAR = proxyUuid(2);
export const KEYPAD_CHAR = proxyUuid(3);
export const SETTINGS_CHAR = proxyUuid(4);

export const LINK_BITS = { trainer: 0x01, hrm: 0x02, left: 0x04, right: 0x08 } as const;
export type Link = keyof typeof LINK_BITS;

export const KEYPAD_SIDES: readonly RideSide[] = ['left', 'right'];
const ALL_BUTTONS = Object.values(BUTTON_BITS).reduce((m, b) => m | b, 0);

export function parseLinks(v: DataView): Record<Link, boolean> {
  const bits = v.byteLength ? v.getUint8(0) : 0;
  return {
    trainer: !!(bits & LINK_BITS.trainer),
    hrm: !!(bits & LINK_BITS.hrm),
    left: !!(bits & LINK_BITS.left),
    right: !!(bits & LINK_BITS.right),
  };
}

/** Side, button bits (1 = pressed), left and right brake. Undefined if malformed. */
export function parseProxyKeypad(v: DataView): { side: RideSide; keypad: Keypad } | undefined {
  const side = v.byteLength >= 7 ? KEYPAD_SIDES[v.getUint8(0)] : undefined;
  if (!side) {
    return undefined;
  }
  const clamp = (n: number) => Math.max(-100, Math.min(100, n));
  return {
    side,
    keypad: {
      buttons: v.getUint32(1, true) & ALL_BUTTONS,
      brakes: { left: clamp(v.getInt8(5)), right: clamp(v.getInt8(6)) },
    },
  };
}

export interface RideScapeParts {
  trainer: Trainer;
  hrm: HeartRateSource;
  left: Controller;
  right: Controller;
}

interface Hub extends Connectable {
  readonly parts: RideScapeParts;
}

class ProxyController implements Controller {
  readonly #keypad = new KeypadEvents();
  readonly buttons = this.#keypad.buttons;
  readonly brakes = this.#keypad.brakes;

  constructor(readonly connection: LinkedConnection) {
    connection.status.on((s) => s === 'disconnected' && this.#keypad.release());
  }

  update(keypad: Keypad): void {
    this.#keypad.update(keypad);
  }
}

/** RideScape device as a proxy: FTMS, HRS and the controllers over one connection. */
export class RideScapeDevice implements Hub {
  readonly connection = new BleConnection(
    { filters: [{ services: [PROXY_SERVICE] }], optionalServices: ['fitness_machine', 'heart_rate'] },
    (server) => this.#setup(server),
  );
  readonly #links: Record<Link, LinkedConnection> = {
    trainer: new LinkedConnection(this.connection),
    hrm: new LinkedConnection(this.connection),
    left: new LinkedConnection(this.connection),
    right: new LinkedConnection(this.connection),
  };
  readonly #ftms = new FtmsTrainer(this.connection);
  readonly #hrs = new HeartRateMonitor(this.connection);
  readonly #controllers = { left: new ProxyController(this.#links.left), right: new ProxyController(this.#links.right) };
  readonly parts: RideScapeParts = {
    trainer: {
      connection: this.#links.trainer,
      data: this.#ftms.data,
      error: this.#ftms.error,
      setGrade: (percent) => this.#ftms.setGrade(percent),
      setWheelCircumference: (mm) => this.#ftms.setWheelCircumference(mm),
    },
    hrm: { connection: this.#links.hrm, heartRate: this.#hrs.heartRate },
    left: this.#controllers.left,
    right: this.#controllers.right,
  };

  async #setup(server: BluetoothRemoteGATTServer): Promise<void> {
    const service = await server.getPrimaryService(PROXY_SERVICE);
    const status = await service.getCharacteristic(STATUS_CHAR);
    this.#applyLinks(await status.readValue());
    status.oncharacteristicvaluechanged = () => status.value && this.#applyLinks(status.value);
    await status.startNotifications();

    const keypad = await service.getCharacteristic(KEYPAD_CHAR);
    keypad.oncharacteristicvaluechanged = () => {
      const message = keypad.value && parseProxyKeypad(keypad.value);
      if (message) {
        this.#controllers[message.side].update(message.keypad);
      }
    };
    await keypad.startNotifications();

    await this.#ftms.attach(server);
    await this.#hrs.attach(server);
  }

  #applyLinks(v: DataView): void {
    const links = parseLinks(v);
    for (const link of Object.keys(links) as Link[]) {
      this.#links[link].linked = links[link];
    }
  }
}

export const rideScape: SetupType = {
  id: 'ridescape',
  name: 'RideScape device',
  create(sims) {
    const sim = new SimHub('RideScape', { trainer: sims.trainer, hrm: sims.heartRate, left: sims.left, right: sims.right });
    const device = {
      key: 'ridescape',
      title: 'RideScape',
      kind: 'hub',
      hasSettings: true,
      slot: new DeviceSlot<Hub>(new RideScapeDevice(), sim),
    } as const;
    return {
      devices: [device],
      trainer: partOf('Trainer', device, (d) => d.parts.trainer),
      hrm: partOf('Heart rate', device, (d) => d.parts.hrm),
      controllers: [partOf('Ride left', device, (d) => d.parts.left), partOf('Ride right', device, (d) => d.parts.right)],
    };
  },
};
