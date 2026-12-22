// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { deviceIdsOf, LinkedConnection, partOf } from './setup';
import { SimConnection } from './sim/connection';
import { DeviceSlot } from './slot';

const hub = () => new SimConnection('hub', () => {}, () => {});

describe('LinkedConnection', () => {
  it('is connected only while the hub is connected and the link is up', async () => {
    const h = hub();
    const link = new LinkedConnection(h);
    const seen: string[] = [];
    link.status.on((s) => seen.push(s));
    await h.connect();
    expect(link.state).toBe('disconnected');
    link.linked = true;
    expect(link.state).toBe('connected');
    link.linked = false;
    expect(link.state).toBe('disconnected');
    expect(seen).toEqual(['connected', 'disconnected']);
  });

  it('drops the link when the hub disconnects', async () => {
    const h = hub();
    const link = new LinkedConnection(h);
    await h.connect();
    link.linked = true;
    h.disconnect();
    expect(link.state).toBe('disconnected');
    await h.connect();
    expect(link.state).toBe('disconnected');
  });

  it('acts on the hub', async () => {
    const h = hub();
    const link = new LinkedConnection(h);
    await link.connect();
    expect(h.state).toBe('connected');
    expect(link.id).toBe(h.id);
    link.disconnect();
    expect(h.state).toBe('disconnected');
  });
});

describe('partOf', () => {
  it('follows the active device of the slot', () => {
    const device = (name: string) => ({ connection: hub(), trainer: { connection: new SimConnection(name, () => {}, () => {}) } });
    const real = device('real');
    const sim = device('sim');
    const slot = new DeviceSlot(real, sim);
    const role = partOf('Trainer', { key: 'k', title: 'K', kind: 'hub', slot }, (d) => d.trainer);
    expect(role.slot.real).toBe(real.trainer);
    expect(role.slot.sim).toBe(sim.trainer);
    expect(role.slot.active).toBe(real.trainer);
    let changed = 0;
    role.slot.changed.on(() => changed++);
    slot.use(sim);
    expect(role.slot.active).toBe(sim.trainer);
    expect(changed).toBe(1);
  });
});

describe('deviceIdsOf', () => {
  it('reads the legacy ids', () => {
    expect(deviceIdsOf({ trainerId: 't', rideRightId: 'r' })).toEqual({ trainer: 't', rideRight: 'r' });
  });

  it('prefers saved device ids', () => {
    expect(deviceIdsOf({ trainerId: 'old', deviceIds: { trainer: 'new', ridescape: 'x' } })).toEqual({ trainer: 'new', ridescape: 'x' });
  });
});
