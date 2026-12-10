// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import FIXTURE from '../../../assets/test_route.gpx?raw';
import { Settings } from '../settings';
import { parseGpx, type GeoPoint } from './gpx';
import { RouteRide } from './ride';
import { Route, haversineM } from './route';
import { DEFAULT_SMOOTHING_M, ROUTE_SETTINGS_DEFAULTS, type RouteSettings } from './settings';

const M_PER_DEG_LAT = haversineM({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });

/** Points due north from the equator, spaced in metres. */
function line(elevations: number[], spacingM: number): GeoPoint[] {
  return elevations.map((ele, i) => ({ lat: (i * spacingM) / M_PER_DEG_LAT, lon: 0, ele }));
}

const gpx = (body: string) => `<?xml version="1.0"?><gpx version="1.1">${body}</gpx>`;

describe('parseGpx', () => {
  it('reads the fixture track', () => {
    const points = parseGpx(FIXTURE);
    expect(points).toHaveLength(48);
    expect(points[0]).toEqual({ lat: 46.360442, lon: 7.623213, ele: 1544.22 });
  });

  it('reads route points', () => {
    const points = parseGpx(
      gpx(`<rte><name>r</name><rtept lon="7.1" lat="46.1"><ele>100</ele></rtept><rtept lat='46.2' lon='7.2'><ele>110.5</ele></rtept></rte>`),
    );
    expect(points).toEqual([
      { lat: 46.1, lon: 7.1, ele: 100 },
      { lat: 46.2, lon: 7.2, ele: 110.5 },
    ]);
  });

  it('prefers track points over route points', () => {
    const points = parseGpx(
      gpx(
        `<rte><rtept lat="1" lon="1"><ele>1</ele></rtept><rtept lat="2" lon="2"><ele>2</ele></rtept></rte>` +
          `<trk><trkseg><trkpt lat="3" lon="3"><ele>3</ele></trkpt><trkpt lat="4" lon="4"><ele>4</ele></trkpt></trkseg></trk>`,
      ),
    );
    expect(points.map((p) => p.ele)).toEqual([3, 4]);
  });

  it('reads points without elevation', () => {
    const text = gpx(`<trk><trkseg><trkpt lat="1" lon="1"><ele>1</ele></trkpt><trkpt lat="2" lon="2"></trkpt><trkpt lat="3" lon="3"/></trkseg></trk>`);
    expect(parseGpx(text)).toEqual([{ lat: 1, lon: 1, ele: 1 }, { lat: 2, lon: 2 }, { lat: 3, lon: 3 }]);
    expect(new Route(parseGpx(text)).hasElevation).toBe(false);
  });

  it('rejects a file without points', () => {
    expect(() => parseGpx(gpx('<wpt lat="1" lon="1"><ele>1</ele></wpt>'))).toThrow('no track or route points');
  });
});

describe('Route', () => {
  it('measures the fixture', () => {
    const route = new Route(parseGpx(FIXTURE));
    expect(route.lengthM).toBeGreaterThan(1580);
    expect(route.lengthM).toBeLessThan(1600);
    expect(route.distancesM).toHaveLength(48);
  });

  it('interpolates position and elevation along a segment', () => {
    const route = new Route(line([100, 120], 100), 0);
    expect(route.lengthM).toBeCloseTo(100, 6);
    expect(route.positionAt(25).lat).toBeCloseTo(25 / M_PER_DEG_LAT, 9);
    expect(route.rawElevationAt(25)).toBeCloseTo(105);
    expect(route.positionAt(-10).lat).toBe(0);
    expect(route.rawElevationAt(500)).toBeCloseTo(120);
  });

  it('follows the raw profile when the window is smaller than the point spacing', () => {
    const route = new Route(line([100, 110, 100], 100), 10);
    expect(route.elevationAt(50)).toBeCloseTo(105);
    expect(route.gradeAt(50)).toBeCloseTo(10);
    expect(route.gradeAt(150)).toBeCloseTo(-10);
    expect(route.elevationAt(100)).toBeCloseTo(109.75, 6);
    expect(route.gradeAt(100)).toBeCloseTo(0);
    expect(route.gradeAt(97)).toBeCloseTo(6);
  });

  it('flattens a peak when the window is larger than the point spacing', () => {
    const route = new Route(line([100, 100, 120, 100, 100], 10), 20);
    expect(route.rawElevationAt(20)).toBeCloseTo(120);
    expect(route.elevationAt(20)).toBeCloseTo(110);
    expect(route.gradeAt(20)).toBeCloseTo(0);
    expect(route.gradeAt(15)).toBeCloseTo(50);
    expect(route.gradeAt(0)).toBeCloseTo(0);
  });

  it('smooths the fixture grades', () => {
    const points = parseGpx(FIXTURE);
    const raw = new Route(points, 0);
    const smooth = new Route(points, 200);
    const maxGrade = (r: Route) =>
      Math.max(...Array.from({ length: 160 }, (_, i) => Math.abs(r.gradeAt((i * r.lengthM) / 159))));
    expect(maxGrade(raw)).toBeGreaterThan(16);
    expect(maxGrade(smooth)).toBeLessThan(maxGrade(raw));
  });

  it('defaults the smoothing window', () => {
    expect(new Route(line([0, 1], 100)).smoothingM).toBe(DEFAULT_SMOOTHING_M);
  });

  it('sums ascent and descent', () => {
    const route = new Route(line([100, 110, 105, 120, 90], 100), 0);
    expect(route.ascentM).toBeCloseTo(25);
    expect(route.descentM).toBeCloseTo(35);
  });
});

describe('RouteRide', () => {
  const route = new Route(line([100, 110], 100), 0);

  it('gives no grade and altitude for a route without elevation', () => {
    const flat = new Route(line([0, 0], 100).map(({ lat, lon }) => ({ lat, lon })));
    expect(new RouteRide(flat, 'rideBack').at(130)).toMatchObject({ direction: 'back', gradePercent: undefined, altitudeM: undefined });
  });

  it('climbs out and descends back with the grade inverted', () => {
    const ride = new RouteRide(route, 'rideBack');
    expect(ride.endM).toBeUndefined();
    expect(ride.at(0)).toMatchObject({ routeM: 0, direction: 'out', gradePercent: 10, altitudeM: 100, remainingM: 100 });
    expect(ride.at(30)).toMatchObject({ direction: 'out', gradePercent: 10 });
    expect(ride.at(130).routeM).toBeCloseTo(70);
    expect(ride.at(130)).toMatchObject({ direction: 'back', gradePercent: -10 });
    expect(ride.at(130).remainingM).toBeCloseTo(70);
  });

  it('turns around at both ends', () => {
    const ride = new RouteRide(route, 'rideBack');
    expect(ride.at(100)).toMatchObject({ direction: 'back' });
    expect(ride.at(100).routeM).toBeCloseTo(100);
    expect(ride.at(199).routeM).toBeCloseTo(1);
    expect(ride.at(200)).toMatchObject({ direction: 'out', gradePercent: 10 });
    expect(ride.at(200).routeM).toBeCloseTo(0);
    expect(ride.at(250).routeM).toBeCloseTo(50);
    expect(ride.at(350)).toMatchObject({ direction: 'back' });
  });

  it('holds at the end when auto-stopping', () => {
    const ride = new RouteRide(route, 'autoStop');
    expect(ride.endM).toBeCloseTo(100);
    expect(ride.at(150)).toMatchObject({ direction: 'out', remainingM: 0 });
    expect(ride.at(150).routeM).toBeCloseTo(100);
  });

  it('positions on the route', () => {
    const ride = new RouteRide(route, 'rideBack');
    const p = ride.at(150);
    expect(p.latDeg).toBeCloseTo(50 / M_PER_DEG_LAT, 9);
    expect(p.lonDeg).toBe(0);
    expect(p.altitudeM).toBeCloseTo(105);
  });
});

describe('route settings', () => {
  it('defaults to ride back with the default smoothing window', async () => {
    const empty = { load: async () => undefined, save: async () => {} };
    expect(await new Settings<RouteSettings>(empty, ROUTE_SETTINGS_DEFAULTS).load()).toEqual({
      routeSmoothingM: DEFAULT_SMOOTHING_M,
      routeEnd: 'rideBack',
    });
  });
});
