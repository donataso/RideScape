// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface Keyed {
  id: string;
}

export interface KeyedStore<T extends Keyed> {
  put(value: T): Promise<void>;
  get(id: string): Promise<T | undefined>;
  delete(id: string): Promise<void>;
  list(): Promise<T[]>;
  /** Highest `field` first, only values below `before`. `field` must be indexed. */
  pageDescending(field: keyof T & string, before: number | undefined, limit: number): Promise<T[]>;
}
