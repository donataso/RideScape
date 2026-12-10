// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Course, CoursePoint, ExploreRef, ProfilePoint, RoadPoint } from '@/core/activity/recorder';
import { extendedProfile, gradePercentAt, type Terrain } from '@/core/terrain';
import type { LinkExplorer } from '@/lib/street-view/link-explorer';

export type ExploreStart = RoadPoint;

/** Position from the explored road; altitude follows the grade. */
export class ExploreCourse implements Course {
  explorer?: LinkExplorer;

  constructor(
    /** Undefined when the rider sets the grade. */
    private readonly terrain: () => Terrain | undefined,
    readonly start: ExploreStart,
    readonly from: ExploreRef['at'] = { ...start, pathM: 0 },
  ) {
    this.terrain()?.elevationAt(this.from);
  }

  get startAltitudeM(): number | undefined {
    return this.terrain()?.elevationAt(this.start);
  }

  gradePercentAt(distanceM: number): number | undefined {
    const { explorer } = this;
    const terrain = this.terrain();
    if (!explorer || !terrain) {
      return undefined;
    }
    const road = { fromM: explorer.uTurn?.atM ?? this.from.pathM, toM: explorer.previewM };
    return gradePercentAt((m) => terrain.elevationAt(explorer.previewPositionAt(m)), distanceM, road);
  }

  elevationProfile(ridden: ProfilePoint[]): ProfilePoint[] {
    return extendedProfile(ridden, (m) => this.gradePercentAt(m), this.explorer?.previewM ?? 0);
  }

  at(distanceM: number): CoursePoint {
    const { lat, lon } = this.explorer?.positionAt(distanceM) ?? this.from;
    return { latDeg: lat, lonDeg: lon };
  }

  exploreRef(distanceM: number): ExploreRef {
    return { start: this.start, at: this.explorer?.roadPointAt(distanceM) ?? this.from };
  }
}
