// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useId, useMemo, useState } from 'react';
import { HoverChart } from '@/components/charts';
import type { ProfilePoint as ElevationPoint } from '@/core/activity/recorder';
import type { Route } from '@/core/route/route';
import { elevationProfile } from '@/core/route/stats';
import { cn } from '@/lib/utils';
import { useUnits } from '@/app/hooks';
import type { UnitSystem } from '@/core/format';
import { MAPTERHORN_ATTRIBUTION } from '@/lib/mapterhorn';
import { RouteMap, type LatLon } from './route-map';

interface ProfilePoint {
  /** Distance, display units. */
  x: number;
  /** Chart value. */
  y: number;
  /** Elevation, display units. */
  ele: number;
  grade: number;
  distanceM: number;
}

interface Props {
  route: Route;
  className?: string;
  mapClassName?: string;
  chartClassName?: string;
  /** Adds a gradient chart below the elevation chart. */
  gradient?: boolean;
}

export const routeAttribution = (route: Route) => (route.terrainElevation ? MAPTERHORN_ATTRIBUTION : undefined);

/** Route map with linked profile charts: hovering a chart marks the point on the map and the other chart. */
export function RoutePreview({ route, className, mapClassName, chartClassName, gradient = false }: Props) {
  const elevation = useElevationHover(route);
  const syncId = useId();
  const track = useMemo(() => route.points.map((p): [number, number] => [p.lat, p.lon]), [route]);

  return (
    <div className={cn('flex flex-col', className)}>
      <RouteMap
        key={routeAttribution(route)}
        track={track}
        hover={elevation.hover}
        attribution={routeAttribution(route)}
        className={cn('min-h-0', mapClassName)}
      />
      {route.hasElevation && <ProfileChart {...elevation.chart} syncId={syncId} className={chartClassName} />}
      {route.hasElevation && gradient && <ProfileChart {...elevation.chart} metric="gradient" syncId={syncId} className={chartClassName} />}
    </div>
  );
}

export function useElevationHover(route: Route) {
  const points = useMemo(
    () => elevationProfile(route).map((p) => ({ distanceM: p.distanceM, altitudeM: p.elevationM, gradePercent: route.gradeAt(p.distanceM) })),
    [route],
  );
  const positionAt = useCallback((distanceM: number) => route.positionAt(distanceM), [route]);
  return useProfileHover(points, positionAt);
}

/** Elevation chart data plus the map point hovered on it. */
export function useProfileHover(points: ElevationPoint[], positionAt: (distanceM: number) => LatLon | undefined) {
  const u = useUnits();
  const profile = useMemo<ProfilePoint[]>(
    () =>
      points.map((p) => ({
        x: u.distance.fromMetric(p.distanceM),
        y: u.elevation.fromMetric(p.altitudeM),
        ele: u.elevation.fromMetric(p.altitudeM),
        grade: p.gradePercent,
        distanceM: p.distanceM,
      })),
    [points, u],
  );
  const [hoverM, setHoverM] = useState<number>();
  const hover = useMemo(() => (hoverM === undefined ? undefined : positionAt(hoverM)), [positionAt, hoverM]);
  return { hover, chart: { u, profile, onHover: setHoverM } };
}

type ProfileMetric = 'elevation' | 'gradient';

/** `rider`: position marker. `compact`: no axes or grid. */
export function ProfileChart({
  u,
  profile,
  onHover,
  metric = 'elevation',
  syncId,
  rider,
  compact = false,
  className,
}: {
  u: UnitSystem;
  profile: ProfilePoint[];
  onHover: (distanceM: number | undefined) => void;
  metric?: ProfileMetric;
  syncId?: string;
  rider?: { distanceM: number; altitudeM: number };
  compact?: boolean;
  className?: string;
}) {
  const gradient = metric === 'gradient';
  const points = useMemo(() => (gradient ? profile.map((p) => ({ ...p, y: p.grade })) : profile), [profile, gradient]);
  const hoverIndex = useCallback((i: number | undefined) => onHover(i === undefined ? undefined : profile[i].distanceM), [onHover, profile]);
  const tooltip = useCallback(
    (p: ProfilePoint) => {
      const lines = [`Elevation: ${p.ele.toFixed(0)} ${u.elevation.unit}`, `Distance: ${p.x.toFixed(2)} ${u.distance.unit}`, `Gradient: ${p.grade.toFixed(1)} %`];
      return gradient ? [lines[2], lines[0], lines[1]] : lines;
    },
    [u, gradient],
  );
  const xTick = useCallback((v: number) => `${Number(v.toFixed(1))} ${u.distance.unit}`, [u]);
  const marker =
    !gradient && rider ? { x: u.distance.fromMetric(rider.distanceM), y: u.elevation.fromMetric(rider.altitudeM) } : undefined;
  return (
    <HoverChart
      points={points}
      label={gradient ? 'Gradient' : 'Elevation'}
      color={gradient ? 'var(--primary)' : undefined}
      xTick={xTick}
      tooltip={tooltip}
      onHover={hoverIndex}
      syncId={syncId}
      yDomain={gradient ? ['auto', 'auto'] : ['dataMin - 10', 'dataMax + 10']}
      baseValue={gradient ? 0 : undefined}
      compact={compact}
      marker={marker}
      className={className}
    />
  );
}
