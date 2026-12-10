// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { newId as createId } from '../id';
import type { Keyed, KeyedStore } from '../keyed-store';
import { activityFileName, encodeFit } from './fit';
import { fitFile } from './export';
import type { BikeRef } from '../bike';
import type { ActivityData, RouteRef } from './recorder';
import { podiums, routeTimeMs, type Podiums } from './route-records';
import { summarize, type ActivitySummary } from './summary';

export interface ActivityEntry extends Keyed {
  startMs: number;
  stopMs: number;
  name?: string;
  routeId?: string;
  routeName?: string;
  bikeId?: string;
  bikeName?: string;
  summary: ActivitySummary;
  uploaded: boolean;
  /** Timer time to first reach the route length; null: never reached; absent: not computed yet. */
  routeTimeMs?: number | null;
}

export interface ActivityDetails extends Keyed {
  fit: Uint8Array<ArrayBuffer>;
  records: ActivityData['records'];
  pauses: ActivityData['pauses'];
  /** Absent in older saved entries. */
  profile?: ActivityData['profile'];
  /** Zones in use when recorded. Absent in older saved entries. */
  hrZones?: ActivityData['hrZones'];
}

export class ActivityHistory {
  constructor(
    private readonly entries: KeyedStore<ActivityEntry>,
    private readonly details: KeyedStore<ActivityDetails>,
    private readonly newId: () => string = createId,
  ) {}

  async add(data: ActivityData, route?: RouteRef, bike?: BikeRef): Promise<ActivityEntry> {
    const id = this.newId();
    const entry: ActivityEntry = {
      id,
      startMs: data.startMs,
      stopMs: data.stopMs,
      routeId: route?.id,
      routeName: route?.name,
      bikeId: bike?.id,
      bikeName: bike?.name,
      summary: summarize(data),
      uploaded: false,
    };
    await this.details.put({ id, fit: encodeFit(data) as Uint8Array<ArrayBuffer>, records: data.records, pauses: data.pauses, profile: data.profile, hrZones: data.hrZones });
    await this.entries.put(entry);
    return entry;
  }

  /** Newest first, starting before `beforeStartMs`. */
  page(beforeStartMs: number | undefined, limit: number): Promise<ActivityEntry[]> {
    return this.entries.pageDescending('startMs', beforeStartMs, limit);
  }

  get(id: string): Promise<ActivityEntry | undefined> {
    return this.entries.get(id);
  }

  getDetails(id: string): Promise<ActivityDetails | undefined> {
    return this.details.get(id);
  }

  async file(entry: ActivityEntry): Promise<File> {
    const details = await this.details.get(entry.id);
    if (!details) {
throw new Error('Activity data not found');
}
    return fitFile(details.fit, activityFileName(entry.startMs));
  }

  async setUploaded(id: string, uploaded: boolean): Promise<void> {
    const entry = await this.entries.get(id);
    if (entry) {
await this.entries.put({ ...entry, uploaded });
}
  }

  /** An empty name removes it. */
  async rename(id: string, name: string): Promise<void> {
    const entry = await this.entries.get(id);
    if (!entry) {
      return;
    }
    const title = name.trim() || undefined;
    const details = await this.details.get(id);
    if (details) {
      const fit = encodeFit({ startMs: entry.startMs, stopMs: entry.stopMs, ...details }, title) as Uint8Array<ArrayBuffer>;
      await this.details.put({ ...details, fit });
    }
    await this.entries.put({ ...entry, name: title });
  }

  /** Computes missing route times. Entries whose route length is unknown stay as they are. */
  async fillRouteTimes(lengthOf: (routeId: string) => number | undefined): Promise<void> {
    for (const entry of await this.entries.list()) {
      const lengthM = entry.routeId === undefined || entry.routeTimeMs !== undefined ? undefined : lengthOf(entry.routeId);
      const details = lengthM === undefined ? undefined : await this.details.get(entry.id);
      if (lengthM !== undefined && details) {
await this.entries.put({ ...entry, routeTimeMs: routeTimeMs({ startMs: entry.startMs, ...details }, lengthM) });
}
    }
  }

  async podiums(): Promise<Podiums> {
    return podiums(await this.entries.list());
  }

  async delete(id: string): Promise<void> {
    await this.entries.delete(id);
    await this.details.delete(id);
  }
}
