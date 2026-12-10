// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Metadata } from './tiles-client';

const EARTH_RADIUS_M = 6_371_008.8;
const rad = (deg: number) => (deg * Math.PI) / 180;

export interface LatLon {
  lat: number;
  lon: number;
}

export interface PanoStop {
  panoId: string;
  pathM: number;
  inHeading: number;
  outHeading: number;
  meta?: Metadata;
}

/** The path turned back at `atM`; the stop `panoId` follows at `backM` and `next` continues from there. */
export interface UTurn {
  id: number;
  atM: number;
  panoId: string;
  backM: number;
}

/** Panoramas in riding order; `next` resolves undefined while nothing more is ready. */
export interface StopSource {
  next(afterM: number, minM: number, riderM: number): Promise<PanoStop | undefined>;
  readonly uTurn?: UTurn;
}

/** False for photos by users, which can link to each other, and for indoor imagery. */
export const isRoadPano = (meta: Metadata) =>
  /\bGoogle$/.test(meta.copyright ?? '') && meta.imageryType !== 'indoor' && !!meta.links?.length;

export const wrap = (value: number, size: number) => ((value % size) + size) % size;
export const signedAngle = (from: number, to: number) => wrap(to - from + 180, 360) - 180;
export const angleDiff = (a: number, b: number) => Math.abs(signedAngle(a, b));

export function haversineM(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDeg(a: LatLon, b: LatLon): number {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
