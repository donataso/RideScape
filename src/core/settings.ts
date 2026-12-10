// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface ValueStore<T> {
  load(): Promise<T | undefined>;
  save(value: T): Promise<void>;
}

/** Missing or broken storage falls back to defaults. */
export class Settings<T extends object> {
  constructor(
    private readonly store: ValueStore<Partial<T>>,
    private readonly defaults: T,
  ) {}

  async load(): Promise<T> {
    try {
      return { ...this.defaults, ...(await this.store.load()) };
    } catch {
      return { ...this.defaults };
    }
  }

  async save(value: T): Promise<void> {
    try {
      await this.store.save(value);
    } catch {
      // storage unavailable
    }
  }
}
