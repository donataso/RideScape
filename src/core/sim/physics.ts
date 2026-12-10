// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Simulation } from '../device';

const G = 9.81;
const AIR_DENSITY_KG_M3 = 1.225;
const MIN_SPEED_MS = 1;

/** Drag uses the rider's own CdA, not the FTMS wind resistance coefficient sent to trainers. */
export interface Rider {
  massKg: number;
  cdaM2: number;
}

export function resistanceForceN(speedMs: number, sim: Simulation, rider: Rider): number {
  const theta = Math.atan(sim.gradePercent / 100);
  const rolling = sim.crr * rider.massKg * G * Math.cos(theta);
  const gravity = rider.massKg * G * Math.sin(theta);
  const airSpeed = speedMs + sim.windSpeedMs;
  const drag = 0.5 * AIR_DENSITY_KG_M3 * rider.cdaM2 * airSpeed * Math.abs(airSpeed);
  return rolling + gravity + drag;
}

/** One integration step. Propulsive force is capped at low speed to avoid P/0. */
export function step(speedMs: number, powerW: number, sim: Simulation, rider: Rider, dtS: number): number {
  const propulsive = powerW / Math.max(speedMs, MIN_SPEED_MS);
  const acceleration = (propulsive - resistanceForceN(speedMs, sim, rider)) / rider.massKg;
  return Math.max(0, speedMs + acceleration * dtS);
}

export function steadySpeedMs(powerW: number, sim: Simulation, rider: Rider): number {
  const excess = (v: number) => v * resistanceForceN(v, sim, rider) - powerW;
  let lo = 0;
  let hi = 50;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (excess(mid) > 0) {
hi = mid;
} else {
lo = mid;
}
  }
  return (lo + hi) / 2;
}
