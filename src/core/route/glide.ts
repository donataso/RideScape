// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Time to work off the gap between shown and expected distance. */
const CATCH_UP_S = 2;
/** Longest extrapolation without new data. */
const MAX_AHEAD_S = 1.5;
/** Larger gaps jump. */
const MAX_GAP_M = 300;

/**
 * Shown distance for an animation: moves forward at the reported speed between sparse,
 * uneven distance reports, closes the gap gently and never moves back.
 */
export class DistanceGlide {
  #shownM?: number;
  #shownAtMs = 0;
  #rateMs = 0;
  #reportedM?: number;
  #reportedAtMs = 0;

  update(reportedM: number, speedMs: number, nowMs: number): void {
    if (reportedM !== this.#reportedM) {
      this.#reportedM = reportedM;
      this.#reportedAtMs = nowMs;
    }
    const expectedM = reportedM + speedMs * Math.min(MAX_AHEAD_S, (nowMs - this.#reportedAtMs) / 1000);
    const shownM = this.at(nowMs);
    this.#shownM = shownM === undefined || Math.abs(expectedM - shownM) > MAX_GAP_M ? expectedM : shownM;
    this.#shownAtMs = nowMs;
    this.#rateMs = Math.max(0, speedMs + (expectedM - this.#shownM) / CATCH_UP_S);
  }

  at(nowMs: number): number | undefined {
    if (this.#shownM === undefined) {
return undefined;
}
    return this.#shownM + this.#rateMs * Math.min(MAX_AHEAD_S, Math.max(0, nowMs - this.#shownAtMs) / 1000);
  }
}
