// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Controller, HeartRateSource, Trainer } from '../device';
import { FtmsTrainer } from '../ftms';
import { HeartRateMonitor } from '../hrs';
import { roleOf, type SetupType } from '../setup';
import { DeviceSlot } from '../slot';
import { ZwiftRide } from '../zwift-ride';

export const kickrZwiftRide: SetupType = {
  id: 'kickr-zwift-ride',
  name: 'Kickr + Zwift Ride',
  create(sims) {
    const trainer = { key: 'trainer', title: 'Trainer', kind: 'trainer', slot: new DeviceSlot<Trainer>(new FtmsTrainer(), sims.trainer) } as const;
    const hrm = { key: 'hrm', title: 'Heart-rate monitor', kind: 'hrm', slot: new DeviceSlot<HeartRateSource>(new HeartRateMonitor(), sims.heartRate) } as const;
    const left = { key: 'rideLeft', title: 'Ride left', kind: 'controller', slot: new DeviceSlot<Controller>(new ZwiftRide('left'), sims.left) } as const;
    const right = { key: 'rideRight', title: 'Ride right', kind: 'controller', slot: new DeviceSlot<Controller>(new ZwiftRide('right'), sims.right) } as const;
    return {
      devices: [trainer, hrm, left, right],
      trainer: roleOf('Trainer', trainer),
      hrm: roleOf('Heart rate', hrm),
      controllers: [roleOf('Ride left', left), roleOf('Ride right', right)],
    };
  },
};
