// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeartRateMonitor, parseHeartRate } from './hrs';
import { FakeCharacteristic, fakeDevice, stubBluetooth, view } from './testing/fake-gatt';

afterEach(() => vi.unstubAllGlobals());

describe('parseHeartRate', () => {
  it('parses uint8 format', () => {
    expect(parseHeartRate(view(0x00, 72))).toBe(72);
  });

  it('parses uint16 format', () => {
    expect(parseHeartRate(view(0x01, 0x2c, 0x01))).toBe(300);
  });
});

describe('HeartRateMonitor', () => {
  it('emits measurements', async () => {
    const measurement = new FakeCharacteristic();
    stubBluetooth(fakeDevice({ heart_rate: { heart_rate_measurement: measurement } }));
    const hrm = new HeartRateMonitor();
    await hrm.connection.connect();

    const received = vi.fn();
    hrm.heartRate.on(received);
    measurement.notify([0x00, 120]);
    expect(received).toHaveBeenCalledWith(120);
  });
});
