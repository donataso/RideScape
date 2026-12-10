// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { newId as createId } from '../id';
import type { KeyedStore } from '../keyed-store';
import { Signal } from '../signal';
import { parseGpx } from './gpx';
import { Route } from './route';

export interface RouteRecord {
  id: string;
  name: string;
  gpx: string;
  importedMs: number;
  lastRiddenMs?: number;
  /** Replaces the GPX elevation: terrain elevations at equal steps, or empty when cleared. */
  elevationsM?: number[];
}

const DEFAULT_NAME = 'Route';

const recency = (r: RouteRecord) => Math.max(r.importedMs, r.lastRiddenMs ?? 0);

const byRecency = (a: RouteRecord, b: RouteRecord) =>
  recency(b) - recency(a) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

export class RouteLibrary {
  readonly changed = new Signal<void>();
  #routes: RouteRecord[] = [];
  #selectedId?: string;

  constructor(
    private readonly store: KeyedStore<RouteRecord>,
    selectedId?: string,
    private readonly newId: () => string = createId,
    private readonly now: () => number = Date.now,
  ) {
    this.#selectedId = selectedId;
  }

  get routes(): readonly RouteRecord[] {
    return this.#routes;
  }

  get selectedId(): string | undefined {
    return this.#selectedId;
  }

  get selected(): RouteRecord | undefined {
    return this.find(this.#selectedId);
  }

  find(id: string | undefined): RouteRecord | undefined {
    return id === undefined ? undefined : this.#routes.find((r) => r.id === id);
  }

  /** A selection that no longer exists is dropped. */
  async load(selectedId = this.#selectedId): Promise<void> {
    this.#routes = (await this.store.list()).sort(byRecency);
    this.#selectedId = selectedId;
    if (!this.selected) {
this.#selectedId = undefined;
}
    this.changed.emit();
  }

  /** Throws when the GPX is invalid. Never replaces a route with the same name. */
  async import(name: string, gpx: string): Promise<RouteRecord> {
    new Route(parseGpx(gpx));
    const record = { id: this.newId(), name: name.trim() || DEFAULT_NAME, gpx, importedMs: this.now() };
    await this.store.put(record);
    this.#routes = [...this.#routes, record].sort(byRecency);
    this.changed.emit();
    return record;
  }

  async rename(id: string, name: string): Promise<void> {
    const route = this.find(id);
    const trimmed = name.trim();
    if (!route || !trimmed || trimmed === route.name) {
return;
}
    const renamed = { ...route, name: trimmed };
    await this.store.put(renamed);
    this.#routes = this.#routes.map((r) => (r.id === id ? renamed : r)).sort(byRecency);
    this.changed.emit();
  }

  async setElevations(id: string, elevationsM: number[]): Promise<void> {
    const route = this.find(id);
    if (!route) {
      return;
    }
    const updated = { ...route, elevationsM };
    await this.store.put(updated);
    this.#routes = this.#routes.map((r) => (r.id === id ? updated : r));
    this.changed.emit();
  }

  async markRidden(id: string | undefined): Promise<void> {
    const route = this.find(id);
    if (!route) {
return;
}
    const ridden = { ...route, lastRiddenMs: this.now() };
    await this.store.put(ridden);
    this.#routes = this.#routes.map((r) => (r.id === route.id ? ridden : r)).sort(byRecency);
    this.changed.emit();
  }

  async delete(id: string): Promise<void> {
    if (!this.find(id)) {
return;
}
    await this.store.delete(id);
    this.#routes = this.#routes.filter((r) => r.id !== id);
    if (this.#selectedId === id) {
this.#selectedId = undefined;
}
    this.changed.emit();
  }

  select(id: string | undefined): void {
    const next = this.find(id) ? id : undefined;
    if (next === this.#selectedId) {
return;
}
    this.#selectedId = next;
    this.changed.emit();
  }
}
