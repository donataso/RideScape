// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { BikeData } from './device';

/** Longer gaps (e.g. reconnect) are not integrated. */
const MAX_GAP_S = 5;

/** Uses trainer distance once seen; otherwise integrates speed, holding each value until the next. */
export class Odometer {
  #distanceM = 0;
  #speedMs = 0;
  #lastMs?: number;
  #trainerDistance = false;

  get distanceM(): number {
    return this.#distanceM;
  }

  update(data: BikeData, nowMs: number): number {
    if (data.distanceM !== undefined) {
      this.#trainerDistance = true;
      this.#distanceM = data.distanceM;
    } else if (data.speedKmh !== undefined && !this.#trainerDistance) {
      if (this.#lastMs !== undefined) {
        const dtS = (nowMs - this.#lastMs) / 1000;
        if (dtS > 0 && dtS <= MAX_GAP_S) {
this.#distanceM += this.#speedMs * dtS;
}
      }
      this.#lastMs = nowMs;
    }
    if (data.speedKmh !== undefined) {
this.#speedMs = data.speedKmh / 3.6;
}
    return this.#distanceM;
  }

  reset(): void {
    this.#distanceM = 0;
    this.#speedMs = 0;
    this.#lastMs = undefined;
    this.#trainerDistance = false;
  }
}
