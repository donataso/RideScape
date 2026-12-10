// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ActivitySnapshot } from './recorder';

export const PERSIST_INTERVAL_MS = 5000;

export interface ActivityStore {
  load(): Promise<ActivitySnapshot | undefined>;
  save(snapshot: ActivitySnapshot): Promise<void>;
  clear(): Promise<void>;
}

/** Throttled, serialized writes. Storage failures are ignored. */
export class ActivityPersistence {
  #queue: Promise<unknown> = Promise.resolve();
  #lastSaveMs = -Infinity;

  constructor(
    private readonly store: ActivityStore,
    private readonly now: () => number = Date.now,
    private readonly intervalMs = PERSIST_INTERVAL_MS,
  ) {}

  async recover(): Promise<ActivitySnapshot | undefined> {
    try {
      return await this.store.load();
    } catch {
      return undefined;
    }
  }

  save(snapshot: () => ActivitySnapshot, force = false): Promise<unknown> {
    const nowMs = this.now();
    if (!force && nowMs - this.#lastSaveMs < this.intervalMs) {
return this.#queue;
}
    this.#lastSaveMs = nowMs;
    return this.#enqueue(() => this.store.save(snapshot()));
  }

  clear(): Promise<unknown> {
    this.#lastSaveMs = -Infinity;
    return this.#enqueue(() => this.store.clear());
  }

  #enqueue(op: () => Promise<void>): Promise<unknown> {
    this.#queue = this.#queue.then(op).catch(() => {});
    return this.#queue;
  }
}
