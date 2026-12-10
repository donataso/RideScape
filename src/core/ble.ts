// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Connection, Status } from './device';
import { Signal } from './signal';

export type Setup = (server: BluetoothRemoteGATTServer) => Promise<void>;

export function isBluetoothAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
}

export function canRestoreDevices(): boolean {
  return isBluetoothAvailable() && typeof navigator.bluetooth.getDevices === 'function';
}

const connections = new Set<BleConnection>();

export class BleConnection implements Connection {
  readonly status = new Signal<Status>();
  #state: Status = 'disconnected';
  #device?: BluetoothDevice;
  #onDisconnected = () => this.#set('disconnected');

  constructor(
    private readonly options: RequestDeviceOptions,
    private readonly setup: Setup,
  ) {
    connections.add(this);
  }

  get state(): Status {
    return this.#state;
  }

  get id(): string | undefined {
    return this.#device?.id;
  }

  get name(): string | undefined {
    return this.#device?.name;
  }

  async connect(): Promise<void> {
    this.#use(await navigator.bluetooth.requestDevice(this.options));
    await this.reconnect();
  }

  async restore(id: string): Promise<boolean> {
    if (!canRestoreDevices()) {
return false;
}
    const device = (await navigator.bluetooth.getDevices()).find((d) => d.id === id);
    if (!device) {
return false;
}
    this.#use(device);
    await this.reconnect();
    return true;
  }

  async reconnect(): Promise<void> {
    const gatt = this.#device?.gatt;
    if (!gatt) {
throw new Error('No device selected');
}
    const owner = [...connections].find((c) => c !== this && c.id === this.id && c.state !== 'disconnected');
    if (owner) {
throw new Error(`${this.name ?? 'Device'} is already in use`);
}
    this.#set('connecting');
    try {
      await this.setup(await gatt.connect());
      this.#set('connected');
    } catch (e) {
      gatt.disconnect();
      this.#set('disconnected');
      throw e;
    }
  }

  disconnect(): void {
    this.#device?.gatt?.disconnect();
  }

  #use(device: BluetoothDevice): void {
    this.#device?.removeEventListener('gattserverdisconnected', this.#onDisconnected);
    this.#device = device;
    device.addEventListener('gattserverdisconnected', this.#onDisconnected);
  }

  #set(state: Status): void {
    this.#state = state;
    this.status.emit(state);
  }
}
