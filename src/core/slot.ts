// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Connection } from './device';
import { Signal } from './signal';
import { SIM_ID_PREFIX } from './sim/connection';

export interface Connectable {
  readonly connection: Connection;
}

/** One device role (e.g. trainer) with a real and a simulated device; one is active. */
export class DeviceSlot<T extends Connectable> {
  readonly changed = new Signal<T>();
  #active: T;

  constructor(
    readonly real: T,
    readonly sim: T,
  ) {
    this.#active = real;
  }

  get active(): T {
    return this.#active;
  }

  use(device: T): void {
    if (device === this.#active) {
return;
}
    this.#active.connection.disconnect();
    this.#active = device;
    this.changed.emit(device);
  }

  connectReal(): Promise<void> {
    this.use(this.real);
    return this.real.connection.connect();
  }

  connectSim(): Promise<void> {
    this.use(this.sim);
    return this.sim.connection.connect();
  }

  restore(id: string): Promise<boolean> {
    const device = id.startsWith(SIM_ID_PREFIX) ? this.sim : this.real;
    this.use(device);
    return device.connection.restore(id);
  }
}
