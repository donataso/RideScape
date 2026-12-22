// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from 'vitest';
import { BleConnection } from './ble';
import { fakeDevice, stubBluetooth } from './testing/fake-gatt';

afterEach(() => vi.unstubAllGlobals());

const connection = (setup = vi.fn(async () => {})) => new BleConnection({ acceptAllDevices: true }, setup);

describe('BleConnection', () => {
  it('selects a known device by id without connecting', async () => {
    stubBluetooth(fakeDevice({}, 'a'), fakeDevice({}, 'b', 'Kickr'));
    const setup = vi.fn(async () => {});
    const c = connection(setup);
    expect(await c.restore('b')).toBe(true);
    expect(c.state).toBe('disconnected');
    expect(setup).not.toHaveBeenCalled();
    expect(c.name).toBe('Kickr');
  });

  it('returns false for an unknown id', async () => {
    stubBluetooth(fakeDevice({}, 'a'));
    const c = connection();
    expect(await c.restore('x')).toBe(false);
    expect(c.state).toBe('disconnected');
  });

  it('goes disconnected and rethrows when setup fails', async () => {
    stubBluetooth(fakeDevice({}));
    const c = connection(vi.fn(async () => Promise.reject(new Error('boom'))));
    await expect(c.connect()).rejects.toThrow('boom');
    expect(c.state).toBe('disconnected');
  });

  it('refuses a device another connection uses', async () => {
    stubBluetooth(fakeDevice({}, 'a', 'Ride'));
    const first = connection();
    await first.connect();
    const second = connection();
    await expect(second.connect()).rejects.toThrow('Ride is already in use');
    expect(second.state).toBe('disconnected');
    first.disconnect();
  });

  it('keeps disconnect events after another connection used the device', async () => {
    stubBluetooth(fakeDevice({}, 'a'));
    const first = connection();
    await first.connect();
    first.disconnect();
    const second = connection();
    await second.connect();
    second.disconnect();
    await first.reconnect();
    first.disconnect();
    expect(first.state).toBe('disconnected');
  });

  it('emits status changes', async () => {
    stubBluetooth(fakeDevice({}));
    const c = connection();
    const states = vi.fn();
    c.status.on(states);
    await c.connect();
    c.disconnect();
    expect(states.mock.calls.map((a) => a[0])).toEqual(['connecting', 'connected', 'disconnected']);
  });
});
