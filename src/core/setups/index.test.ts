// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { SimController, LEFT_KEYS, RIGHT_KEYS } from '../sim/controller';
import { SimHeartRate } from '../sim/heart-rate';
import { SimTrainer } from '../sim/trainer';
import { SETUP_TYPES } from '.';

const sims = {
  trainer: new SimTrainer(),
  heartRate: new SimHeartRate(() => 0),
  left: new SimController('Ride left', LEFT_KEYS),
  right: new SimController('Ride right', RIGHT_KEYS),
};

describe('SETUP_TYPES', () => {
  it('has unique ids', () => {
    expect(new Set(SETUP_TYPES.map((t) => t.id)).size).toBe(SETUP_TYPES.length);
  });

  it.each(SETUP_TYPES.map((t) => [t.id, t] as const))('%s: roles come from its devices', (_id, type) => {
    const setup = type.create(sims);
    const keys = setup.devices.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
    const roles = [setup.trainer, ...(setup.hrm ? [setup.hrm] : []), ...setup.controllers];
    for (const role of roles) {
      expect(setup.devices).toContain(role.device);
    }
  });

  it('starts with Kickr + Zwift Ride and its stored keys', () => {
    const setup = SETUP_TYPES[0].create(sims);
    expect(SETUP_TYPES[0].name).toBe('Kickr + Zwift Ride');
    expect(setup.devices.map((d) => d.key)).toEqual(['trainer', 'hrm', 'rideLeft', 'rideRight']);
  });
});
