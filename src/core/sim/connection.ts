// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Connection, Status } from '../device';
import { Signal } from '../signal';

export const SIM_ID_PREFIX = 'sim:';

export class SimConnection implements Connection {
  readonly status = new Signal<Status>();
  readonly id: string;
  readonly name: string;
  #state: Status = 'disconnected';

  constructor(
    kind: string,
    private readonly start: () => void,
    private readonly stop: () => void,
  ) {
    this.id = SIM_ID_PREFIX + kind;
    this.name = `Simulated ${kind}`;
  }

  get state(): Status {
    return this.#state;
  }

  async connect(): Promise<void> {
    if (this.#state === 'connected') {
return;
}
    this.start();
    this.#set('connected');
  }

  reconnect(): Promise<void> {
    return this.connect();
  }

  async restore(id: string): Promise<boolean> {
    if (id !== this.id) {
return false;
}
    await this.connect();
    return true;
  }

  disconnect(): void {
    if (this.#state !== 'connected') {
return;
}
    this.stop();
    this.#set('disconnected');
  }

  #set(state: Status): void {
    this.#state = state;
    this.status.emit(state);
  }
}
