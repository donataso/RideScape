// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Course, CoursePoint } from '../activity/recorder';
import type { Route } from './route';
import type { RouteEnd } from './settings';

export type Direction = 'out' | 'back';

export interface RidePosition extends CoursePoint {
  routeM: number;
  direction: Direction;
  remainingM: number;
}

/** Maps activity distance onto the route, turning around at both ends when riding back. */
export class RouteRide implements Course {
  constructor(
    readonly route: Route,
    readonly end: RouteEnd,
  ) {}

  get endM(): number | undefined {
    return this.end === 'autoStop' ? this.route.lengthM : undefined;
  }

  at(activityM: number): RidePosition {
    const lengthM = this.route.lengthM;
    const distanceM = Math.max(0, activityM);
    let routeM = Math.min(distanceM, lengthM);
    let direction: Direction = 'out';
    if (this.end === 'rideBack') {
      const leg = Math.floor(distanceM / lengthM);
      const alongM = distanceM - leg * lengthM;
      direction = leg % 2 === 0 ? 'out' : 'back';
      routeM = direction === 'out' ? alongM : lengthM - alongM;
    }
    const { lat, lon } = this.route.positionAt(routeM);
    const { hasElevation } = this.route;
    const grade = hasElevation ? this.route.gradeAt(routeM) : undefined;
    return {
      latDeg: lat,
      lonDeg: lon,
      altitudeM: hasElevation ? this.route.elevationAt(routeM) : undefined,
      gradePercent: direction === 'out' || grade === undefined ? grade : -grade,
      routeM,
      direction,
      remainingM: direction === 'out' ? lengthM - routeM : routeM,
    };
  }
}
