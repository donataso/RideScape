// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Database } from './idb-store';

export type DatabaseKey = 'settings' | 'routes' | 'activities';

export const DATABASES: Record<DatabaseKey, Database> = {
  settings: new Database('ridescape-settings', [{ name: 'settings' }]),
  routes: new Database('ridescape-routes', [{ name: 'routes', keyPath: 'id' }]),
  activities: new Database('ridescape-activities', [
    { name: 'activity' },
    { name: 'activities', keyPath: 'id', indexes: ['startMs'] },
    { name: 'activityDetails', keyPath: 'id' },
  ]),
};
