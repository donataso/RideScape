// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { SetupType } from '../setup';
import { kickrZwiftRide } from './kickr-zwift-ride';
import { rideScape } from './ridescape';

/** The first is the default. */
export const SETUP_TYPES: readonly SetupType[] = [kickrZwiftRide, rideScape];
