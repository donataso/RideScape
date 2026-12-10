// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Keyed, KeyedStore } from '../keyed-store';

export class MemoryKeyedStore<T extends Keyed> implements KeyedStore<T> {
  readonly values = new Map<string, T>();
  failing = false;

  async put(value: T) {
    this.#check();
    this.values.set(value.id, structuredClone(value));
  }

  async get(id: string) {
    this.#check();
    const value = this.values.get(id);
    return value && structuredClone(value);
  }

  async delete(id: string) {
    this.#check();
    this.values.delete(id);
  }

  async list() {
    this.#check();
    return [...this.values.values()].map((v) => structuredClone(v));
  }

  async pageDescending(field: keyof T & string, before: number | undefined, limit: number) {
    const value = (v: T) => v[field] as number;
    return (await this.list())
      .filter((v) => before === undefined || value(v) < before)
      .sort((a, b) => value(b) - value(a))
      .slice(0, limit);
  }

  #check() {
    if (this.failing) {
throw new Error('storage broken');
}
  }
}
