// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { Settings, type ValueStore } from './settings';

interface Values {
  a: number;
  b?: string;
}

class MemoryValueStore implements ValueStore<Partial<Values>> {
  value?: Partial<Values>;
  failing = false;

  async load() {
    if (this.failing) {
throw new Error('broken');
}
    return this.value;
  }

  async save(value: Partial<Values>) {
    if (this.failing) {
throw new Error('broken');
}
    this.value = structuredClone(value);
  }
}

describe('Settings', () => {
  it('fills missing values from defaults', async () => {
    const store = new MemoryValueStore();
    const settings = new Settings<Values>(store, { a: 1 });
    expect(await settings.load()).toEqual({ a: 1 });
    store.value = { b: 'x' };
    expect(await settings.load()).toEqual({ a: 1, b: 'x' });
  });

  it('saves and loads', async () => {
    const settings = new Settings<Values>(new MemoryValueStore(), { a: 1 });
    await settings.save({ a: 2, b: 'y' });
    expect(await settings.load()).toEqual({ a: 2, b: 'y' });
  });

  it('falls back to defaults when storage fails', async () => {
    const store = new MemoryValueStore();
    store.failing = true;
    const settings = new Settings<Values>(store, { a: 1 });
    await expect(settings.save({ a: 3 })).resolves.toBeUndefined();
    expect(await settings.load()).toEqual({ a: 1 });
  });
});
