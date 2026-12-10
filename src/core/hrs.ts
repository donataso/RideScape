// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BleConnection } from './ble';
import type { HeartRateSource } from './device';
import { Signal } from './signal';

export function parseHeartRate(v: DataView): number {
  return v.getUint8(0) & 0x01 ? v.getUint16(1, true) : v.getUint8(1);
}

export class HeartRateMonitor implements HeartRateSource {
  readonly connection = new BleConnection(
    { filters: [{ services: ['heart_rate'] }] },
    (server) => this.#setup(server),
  );
  readonly heartRate = new Signal<number>();

  async #setup(server: BluetoothRemoteGATTServer): Promise<void> {
    const service = await server.getPrimaryService('heart_rate');
    const measurement = await service.getCharacteristic('heart_rate_measurement');
    measurement.oncharacteristicvaluechanged = () => {
      if (measurement.value) {
this.heartRate.emit(parseHeartRate(measurement.value));
}
    };
    await measurement.startNotifications();
  }
}
