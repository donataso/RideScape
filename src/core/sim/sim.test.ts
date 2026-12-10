// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SIMULATION } from '../device';
import { DeviceSlot } from '../slot';
import { SimHeartRate } from './heart-rate';
import { step, steadySpeedMs } from './physics';
import { SimTrainer } from './trainer';

const RIDER = { massKg: 85, cdaM2: 0.32 };
const flat = { ...DEFAULT_SIMULATION };
const climb = { ...DEFAULT_SIMULATION, gradePercent: 8 };
const descent = { ...DEFAULT_SIMULATION, gradePercent: -5 };

describe('physics', () => {
  it('gives a plausible flat speed for 200 W', () => {
    const kmh = steadySpeedMs(200, flat, RIDER) * 3.6;
    expect(kmh).toBeGreaterThan(32);
    expect(kmh).toBeLessThan(36);
  });

  it('is slower uphill', () => {
    expect(steadySpeedMs(200, climb, RIDER)).toBeLessThan(steadySpeedMs(200, flat, RIDER) / 2);
  });

  it('rolls downhill without power', () => {
    const kmh = steadySpeedMs(0, descent, RIDER) * 3.6;
    expect(kmh).toBeGreaterThan(46);
    expect(kmh).toBeLessThan(55);
  });

  it('integrates towards steady speed', () => {
    let v = 0;
    for (let t = 0; t < 300; t += 0.25) {
v = step(v, 250, flat, RIDER, 0.25);
}
    expect(v).toBeCloseTo(steadySpeedMs(250, flat, RIDER), 2);
  });

  it('never goes below zero', () => {
    expect(step(0.5, 0, { ...DEFAULT_SIMULATION, gradePercent: 15 }, RIDER, 1)).toBe(0);
  });
});

describe('SimTrainer', () => {
  it('accelerates, follows grade and reports power', () => {
    const t = new SimTrainer();
    t.riding = true;
    const data = vi.fn();
    t.data.on(data);
    for (let i = 0; i < 400; i++) {
t.tick(0.25);
}
    const flatKmh = data.mock.lastCall![0].speedKmh;

    t.setGrade(8);
    for (let i = 0; i < 400; i++) {
t.tick(0.25);
}
    const last = data.mock.lastCall![0];

    expect(last.speedKmh).toBeLessThan(flatKmh);
    expect(last.powerW).toBe(200);
    expect(last.distanceM).toBeGreaterThan(0);
  });

  it('reports zero cadence without power', () => {
    const t = new SimTrainer();
    t.riding = true;
    t.powerW = 0;
    const data = vi.fn();
    t.data.on(data);
    t.tick(1);
    expect(data.mock.lastCall![0].cadenceRpm).toBe(0);
  });

  it('sends zero power, cadence and speed while not riding', () => {
    const t = new SimTrainer();
    const data = vi.fn();
    t.data.on(data);
    t.tick(1);
    expect(data.mock.lastCall![0]).toMatchObject({ powerW: 0, cadenceRpm: 0, speedKmh: 0 });
  });

  it('stops at once when riding ends and follows power again after', () => {
    const t = new SimTrainer();
    const data = vi.fn();
    t.data.on(data);
    t.riding = true;
    for (let i = 0; i < 100; i++) {
t.tick(0.25);
}
    expect(data.mock.lastCall![0].speedKmh).toBeGreaterThan(10);
    const distanceM = data.mock.lastCall![0].distanceM;
    t.riding = false;
    t.tick(1);
    expect(data.mock.lastCall![0]).toMatchObject({ powerW: 0, cadenceRpm: 0, speedKmh: 0, distanceM });
    t.riding = true;
    t.tick(1);
    expect(data.mock.lastCall![0]).toMatchObject({ powerW: 200, cadenceRpm: 90 });
  });
});

describe('SimHeartRate', () => {
  it('approaches the target for the power', () => {
    const hr = new SimHeartRate(() => 200);
    const bpm = vi.fn();
    hr.heartRate.on(bpm);
    for (let i = 0; i < 300; i++) {
hr.tick(1);
}
    expect(bpm.mock.lastCall![0]).toBe(130);
  });
});

describe('DeviceSlot', () => {
  it('restores the simulator for a sim id', async () => {
    const slot = new DeviceSlot(new SimTrainer(), new SimTrainer());
    expect(await slot.restore(slot.sim.connection.id)).toBe(true);
    expect(slot.active).toBe(slot.sim);
    expect(slot.sim.connection.state).toBe('connected');
    slot.sim.connection.disconnect();
  });

  it('disconnects the previous device on switch', async () => {
    const real = new SimTrainer();
    const slot = new DeviceSlot(real, new SimTrainer());
    await real.connection.connect();
    slot.use(slot.sim);
    expect(real.connection.state).toBe('disconnected');
  });
});
