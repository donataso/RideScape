// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Connection, Controller, HeartRateSource, Status, Trainer } from './device';
import type { SimController } from './sim/controller';
import type { SimHeartRate } from './sim/heart-rate';
import type { SimTrainer } from './sim/trainer';
import { Signal } from './signal';
import type { Connectable, DeviceSlot } from './slot';

export type DeviceKind = 'trainer' | 'hrm' | 'controller' | 'hub';

/** A device the user connects: one card in Devices. */
export interface SetupDevice<T extends Connectable = Connectable> {
  /** Stored device id and simulator state are kept per key: the same key means the same kind of device. */
  readonly key: string;
  readonly title: string;
  readonly kind: DeviceKind;
  readonly slot: DeviceSlotView<T>;
  readonly hasSettings?: boolean;
}

export interface SlotView<T> {
  readonly real: T;
  readonly sim: T;
  readonly active: T;
  readonly changed: { on(listener: () => void): () => void };
}

export type DeviceSlotView<T> = SlotView<T> & Pick<DeviceSlot<Connectable>, 'connectReal' | 'connectSim' | 'restore'>;

/** A data source the app uses, provided by one of the setup's devices. */
export interface Role<T> {
  readonly label: string;
  readonly device: SetupDevice;
  readonly slot: SlotView<T>;
}

export interface Setup {
  readonly devices: readonly SetupDevice[];
  readonly trainer: Role<Trainer>;
  readonly hrm?: Role<HeartRateSource>;
  readonly controllers: readonly Role<Controller>[];
}

/** Simulators are shared by all setup types; only one setup is in use. */
export interface SimDevices {
  readonly trainer: SimTrainer;
  readonly heartRate: SimHeartRate;
  readonly left: SimController;
  readonly right: SimController;
}

export interface SetupType {
  readonly id: string;
  readonly name: string;
  create(sims: SimDevices): Setup;
}

export function roleOf<T extends Connectable>(label: string, device: SetupDevice<T>): Role<T> {
  return { label, device, slot: device.slot };
}

/** A role of a device that provides several roles, e.g. the trainer of a hub. */
export function partOf<T extends Connectable, P>(label: string, device: SetupDevice<T>, pick: (d: T) => P): Role<P> {
  const { slot } = device;
  return {
    label,
    device,
    slot: {
      real: pick(slot.real),
      sim: pick(slot.sim),
      get active() {
        return pick(slot.active);
      },
      changed: slot.changed,
    },
  };
}

/** Connected while the hub is connected and reports the downstream device as linked. */
export class LinkedConnection implements Connection {
  readonly status = new Signal<Status>();
  #linked = false;
  #state: Status;

  constructor(private readonly hub: Connection) {
    this.#state = hub.state === 'connected' ? 'disconnected' : hub.state;
    hub.status.on(() => {
      if (hub.state === 'disconnected') {
        this.#linked = false;
      }
      this.#update();
    });
  }

  get state(): Status {
    return this.#state;
  }

  get id(): string | undefined {
    return this.hub.id;
  }

  get name(): string | undefined {
    return this.hub.name;
  }

  set linked(linked: boolean) {
    this.#linked = linked;
    this.#update();
  }

  connect(): Promise<void> {
    return this.hub.connect();
  }

  reconnect(): Promise<void> {
    return this.hub.reconnect();
  }

  restore(id: string): Promise<boolean> {
    return this.hub.restore(id);
  }

  disconnect(): void {
    this.hub.disconnect();
  }

  #update(): void {
    const state = this.hub.state === 'connected' ? (this.#linked ? 'connected' : 'disconnected') : this.hub.state;
    if (state !== this.#state) {
      this.#state = state;
      this.status.emit(state);
    }
  }
}

export interface LegacyDeviceIds {
  trainerId?: string;
  hrmId?: string;
  rideLeftId?: string;
  rideRightId?: string;
  deviceIds?: Record<string, string>;
}

/** Saved device ids by device key. */
export function deviceIdsOf(s: LegacyDeviceIds): Record<string, string> {
  const legacy = { trainer: s.trainerId, hrm: s.hrmId, rideLeft: s.rideLeftId, rideRight: s.rideRightId };
  const ids: Record<string, string> = {};
  for (const [key, id] of Object.entries({ ...legacy, ...s.deviceIds })) {
    if (typeof id === 'string') {
      ids[key] = id;
    }
  }
  return ids;
}
