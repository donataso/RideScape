// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { SimSession } from './session';

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
  };
}

describe('SimSession', () => {
  it('is empty at first', () => {
    expect(new SimSession(memoryStorage()).active()).toEqual([]);
  });

  it('keeps slots across instances', () => {
    const storage = memoryStorage();
    const first = new SimSession(storage);
    first.set('trainer', true);
    first.set('hrm', true);
    first.set('trainer', true);
    first.set('hrm', false);
    expect(new SimSession(storage).active()).toEqual(['trainer']);
  });

  it('ignores bad stored data', () => {
    const storage = memoryStorage();
    storage.setItem('activeSims', '{bad');
    expect(new SimSession(storage).active()).toEqual([]);
    storage.setItem('activeSims', '["trainer", 3]');
    expect(new SimSession(storage).active()).toEqual(['trainer']);
  });

  it('works without storage', () => {
    const session = new SimSession(undefined);
    session.set('trainer', true);
    expect(session.active()).toEqual([]);
  });

  it('survives a throwing storage', () => {
    const session = new SimSession({
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    session.set('trainer', true);
    expect(session.active()).toEqual([]);
  });
});
