// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Route } from './route';

const GRADE_SAMPLE_M = 10;
const PROFILE_MAX_POINTS = 400;

export interface RouteStats {
  lengthM: number;
  ascentM: number;
  descentM: number;
  minGradePercent: number;
  maxGradePercent: number;
  /** Distance-weighted mean of the smoothed grade, sampled at equal steps. */
  avgGradePercent: number;
}

export function routeStats(route: Route): RouteStats {
  const steps = Math.max(1, Math.ceil(route.lengthM / GRADE_SAMPLE_M));
  const stepM = route.lengthM / steps;
  let min = Infinity;
  let max = -Infinity;
  let weighted = 0;
  for (let i = 0; i < steps; i++) {
    const grade = route.gradeAt((i + 0.5) * stepM);
    min = Math.min(min, grade);
    max = Math.max(max, grade);
    weighted += grade * stepM;
  }
  return {
    lengthM: route.lengthM,
    ascentM: route.ascentM,
    descentM: route.descentM,
    minGradePercent: min,
    maxGradePercent: max,
    avgGradePercent: weighted / route.lengthM,
  };
}

export interface ProfilePoint {
  distanceM: number;
  elevationM: number;
}

export function elevationProfile(route: Route, maxPoints = PROFILE_MAX_POINTS): ProfilePoint[] {
  const steps = Math.max(1, Math.min(maxPoints, Math.ceil(route.lengthM / GRADE_SAMPLE_M)));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const distanceM = (i * route.lengthM) / steps;
    return { distanceM, elevationM: route.elevationAt(distanceM) };
  });
}
