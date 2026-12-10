// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ActivityData } from './recorder';

export const PODIUM_SIZE = 3;

export type Place = 1 | 2 | 3;

export interface RouteResult {
  activityId: string;
  startMs: number;
  timeMs: number;
}

/** Best first, per route id. */
export type Podiums = Record<string, RouteResult[]>;

export interface RankedEntry {
  id: string;
  startMs: number;
  routeId?: string;
  routeTimeMs?: number | null;
}

/** Timer time when the distance first reached `lengthM`; null if it never did. */
export function routeTimeMs({ startMs, records, pauses }: Pick<ActivityData, 'startMs' | 'records' | 'pauses'>, lengthM: number): number | null {
  const i = records.findIndex((r) => r.distanceM >= lengthM);
  if (i < 0) {
return null;
}
  const r = records[i];
  const prev = records[i - 1];
  const atMs =
    prev && r.distanceM > prev.distanceM
      ? prev.timeMs + ((lengthM - prev.distanceM) / (r.distanceM - prev.distanceM)) * (r.timeMs - prev.timeMs)
      : r.timeMs;
  const pausedMs = pauses.reduce((sum, p) => sum + Math.max(0, Math.min(p.endMs, atMs) - p.startMs), 0);
  return Math.round(atMs - startMs - pausedMs);
}

/** Fastest results first; equal times go to the earlier ride. */
export function podiums(entries: readonly RankedEntry[]): Podiums {
  const byRoute: Podiums = {};
  for (const e of entries) {
    if (e.routeId !== undefined && typeof e.routeTimeMs === 'number') {
(byRoute[e.routeId] ??= []).push({ activityId: e.id, startMs: e.startMs, timeMs: e.routeTimeMs });
}
  }
  for (const id of Object.keys(byRoute)) {
byRoute[id] = byRoute[id].sort((a, b) => a.timeMs - b.timeMs || a.startMs - b.startMs).slice(0, PODIUM_SIZE);
}
  return byRoute;
}

export function placeOf(p: Podiums, entry: Pick<RankedEntry, 'id' | 'routeId'>): Place | undefined {
  const i = entry.routeId === undefined ? -1 : (p[entry.routeId]?.findIndex((r) => r.activityId === entry.id) ?? -1);
  return i < 0 ? undefined : ((i + 1) as Place);
}
