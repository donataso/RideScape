// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { backupFileName, decodeBackup, encodeBackup } from './backup';

describe('backup', () => {
  it('round-trips entries and binary data', () => {
    const bytes = new Uint8Array(70000).map((_, i) => i % 256);
    const stores = {
      activity: [{ key: 'current', value: { state: 'paused', records: [{ t: 1 }] } }],
      activityDetails: [{ key: 'a', value: { id: 'a', fit: bytes } }],
    };
    const decoded = decodeBackup('activities', encodeBackup('activities', stores));
    expect(decoded).toEqual(stores);
    expect((decoded.activityDetails[0].value as { fit: Uint8Array }).fit).toBeInstanceOf(Uint8Array);
  });

  it('rejects a backup of another database', () => {
    expect(() => decodeBackup('routes', encodeBackup('settings', {}))).toThrow(/settings backup/);
  });

  it('rejects foreign or broken files', () => {
    expect(() => decodeBackup('routes', 'not json')).toThrow(/not valid JSON/);
    expect(() => decodeBackup('routes', '{"stores":{}}')).toThrow(/Not a RideScape/);
    expect(() => decodeBackup('routes', 'null')).toThrow(/Not a RideScape/);
    const broken = JSON.stringify({ app: 'ridescape', version: 1, database: 'routes', stores: { routes: [{ key: 'a' }] } });
    expect(() => decodeBackup('routes', broken)).toThrow(/broken/);
  });

  it('rejects other versions', () => {
    const file = JSON.stringify({ app: 'ridescape', version: 2, database: 'routes', stores: {} });
    expect(() => decodeBackup('routes', file)).toThrow(/version 2/);
  });

  it('names files by database and date', () => {
    expect(backupFileName('routes', Date.UTC(2026, 11, 7, 12))).toBe('ridescape-routes-2026-12-07.json');
  });
});
