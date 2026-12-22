// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Decoder, Stream } from '@garmin/fitsdk';
import { describe, expect, it } from 'vitest';
import FIXTURE from '../../../assets/test_route.gpx?raw';
import { parseGpx } from '../route/gpx';
import { RouteRide } from '../route/ride';
import { Route } from '../route/route';
import { activityFileName, encodeFit, MAX_TITLE_LENGTH } from './fit';
import { Recorder, type ActivityData, type ActivityRecord } from './recorder';

const START = Date.UTC(2026, 0, 1, 10, 0, 0);

function record(second: number, over: Partial<ActivityRecord> = {}): ActivityRecord {
  return {
    timeMs: START + second * 1000,
    speedMs: 10,
    powerW: 200,
    cadenceRpm: 90,
    gradePercent: 5,
    distanceM: second * 10,
    altitudeM: second * 0.5,
    ...over,
  };
}

type Mesg = Record<string, unknown>;
type Messages = Record<string, Mesg[]>;

function decode(activity: ActivityData): Messages {
  const bytes = encodeFit(activity);
  const decoder = new Decoder(Stream.fromByteArray(bytes));
  expect(decoder.isFIT()).toBe(true);
  expect(decoder.checkIntegrity()).toBe(true);
  const { messages, errors } = decoder.read();
  expect(errors).toEqual([]);
  return messages as Messages;
}

const withPause: ActivityData = {
  startMs: START,
  stopMs: START + 30_000,
  records: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29].map((s) => record(s)),
  pauses: [{ startMs: START + 10_000, endMs: START + 20_000, auto: false }],
};

describe('encodeFit', () => {
  it('writes a cycling virtual activity file', () => {
    const m = decode(withPause);
    expect(m.fileIdMesgs[0].type).toBe('activity');
    expect(m.sessionMesgs).toHaveLength(1);
    expect(m.sessionMesgs[0].sport).toBe('cycling');
    expect(m.sessionMesgs[0].subSport).toBe('virtualActivity');
    expect(m.lapMesgs).toHaveLength(1);
    expect(m.activityMesgs[0].numSessions).toBe(1);
  });

  it('writes a long non-ASCII title', () => {
    const title = 'Ž'.repeat(MAX_TITLE_LENGTH);
    const decoder = new Decoder(Stream.fromByteArray(encodeFit(withPause, title)));
    expect(decoder.checkIntegrity()).toBe(true);
    expect((decoder.read().messages as Messages).sessionMesgs[0].sportProfileName).toBe(title);
  });

  it('writes every record with grade and altitude', () => {
    const m = decode(withPause);
    expect(m.recordMesgs).toHaveLength(20);
    expect(m.recordMesgs[0].grade).toBeCloseTo(5);
    expect(m.recordMesgs[10].enhancedAltitude).toBeCloseTo(10, 0);
    expect(m.recordMesgs[10].power).toBe(200);
    expect(m.recordMesgs[10].cadence).toBe(90);
  });

  it('omits heart rate when absent and writes it when present', () => {
    const without = decode(withPause);
    expect(without.recordMesgs.every((r) => !('heartRate' in r))).toBe(true);
    expect(without.sessionMesgs[0]).not.toHaveProperty('avgHeartRate');

    const withHr = decode({ ...withPause, records: withPause.records.map((r, i) => ({ ...r, heartRate: 100 + i })) });
    expect(withHr.recordMesgs[0].heartRate).toBe(100);
    expect(withHr.sessionMesgs[0].avgHeartRate).toBe(110);
    expect(withHr.sessionMesgs[0].maxHeartRate).toBe(119);
  });

  it('separates timer time from elapsed time with a pause', () => {
    const [session] = decode(withPause).sessionMesgs;
    expect(session.totalElapsedTime).toBeCloseTo(30);
    expect(session.totalTimerTime).toBeCloseTo(20);
    expect(session.totalDistance).toBeCloseTo(290);
  });

  it('writes timer start and stop events for every pause', () => {
    const events = decode(withPause).eventMesgs.filter((e) => e.event === 'timer');
    expect(events.map((e) => e.eventType)).toEqual(['start', 'stopAll', 'start', 'stopAll']);
  });

  it('writes totals', () => {
    const [session] = decode(withPause).sessionMesgs;
    expect(session.avgPower).toBe(200);
    expect(session.maxPower).toBe(200);
    expect(session.avgCadence).toBe(90);
    expect(session.maxCadence).toBe(90);
    expect(session.enhancedMaxSpeed).toBeCloseTo(10);
    expect(session.totalAscent).toBe(15);
    expect(session.totalDescent).toBe(0);
  });

  it('writes work and calories from power', () => {
    const records = [record(0), record(1), record(2, { powerW: 500 })];
    const [session] = decode({ startMs: START, stopMs: START + 2000, records, pauses: [] }).sessionMesgs;
    expect(session.totalWork).toBe(700);
    expect(session.totalCalories).toBe(1);
  });

  it('counts descent', () => {
    const records = [record(0), record(1, { altitudeM: 10 }), record(2, { altitudeM: 4 })];
    const [session] = decode({ startMs: START, stopMs: START + 2000, records, pauses: [] }).sessionMesgs;
    expect(session.totalAscent).toBe(10);
    expect(session.totalDescent).toBe(6);
  });

  it('writes only enhanced altitude, also deep below sea level', () => {
    const records = [record(0, { altitudeM: -300 })];
    const [r] = decode({ startMs: START, stopMs: START + 1000, records, pauses: [] }).recordMesgs;
    expect(r.enhancedAltitude).toBeCloseTo(-300, 0);
    expect(r.altitude).toBeUndefined();
  });

  it('writes positions in semicircles and start and end positions', () => {
    const toSemi = (deg: number) => Math.round((deg * 2 ** 31) / 180);
    const located = withPause.records.map((r, i) => ({ ...r, latDeg: 46.36 + i * 1e-4, lonDeg: 7.62 - i * 1e-4 }));
    const m = decode({ ...withPause, records: located });
    expect(m.recordMesgs[3].positionLat).toBe(toSemi(46.36 + 3e-4));
    expect(m.recordMesgs[3].positionLong).toBe(toSemi(7.62 - 3e-4));
    for (const summary of [m.sessionMesgs[0], m.lapMesgs[0]]) {
      expect(summary.startPositionLat).toBe(toSemi(46.36));
      expect(summary.startPositionLong).toBe(toSemi(7.62));
      expect(summary.endPositionLat).toBe(toSemi(46.36 + 19e-4));
      expect(summary.endPositionLong).toBe(toSemi(7.62 - 19e-4));
    }
  });

  it('omits positions without a route', () => {
    const m = decode(withPause);
    expect(m.recordMesgs.every((r) => !('positionLat' in r))).toBe(true);
    expect(m.sessionMesgs[0]).not.toHaveProperty('startPositionLat');
  });

  it('encodes an activity without records', () => {
    const m = decode({ startMs: START, stopMs: START + 5000, records: [], pauses: [] });
    expect(m.recordMesgs ?? []).toHaveLength(0);
    expect(m.sessionMesgs[0].totalElapsedTime).toBeCloseTo(5);
  });
});

describe('encodeFit with a route', () => {
  it('round-trips recorded positions, route altitude and grade', () => {
    const route = new Route(parseGpx(FIXTURE));
    const ride = new RouteRide(route, 'autoStop');
    let nowMs = START;
    const recorder = new Recorder(() => nowMs);
    recorder.course = ride;
    recorder.start();
    for (let s = 1; recorder.state === 'recording'; s++) {
      nowMs = START + s * 1000;
      recorder.sample({ speedKmh: 36, distanceM: s * 10, gradePercent: 0 });
    }
    const data = recorder.data()!;
    const m = decode(data);
    expect(m.recordMesgs).toHaveLength(data.records.length);
    const semi = 180 / 2 ** 31;
    m.recordMesgs.forEach((r, i) => {
      const p = ride.at(data.records[i].distanceM);
      expect((r.positionLat as number) * semi).toBeCloseTo(p.latDeg, 6);
      expect((r.positionLong as number) * semi).toBeCloseTo(p.lonDeg, 6);
      expect(r.enhancedAltitude).toBeCloseTo(p.altitudeM!, 0);
      expect(r.grade).toBeCloseTo(p.gradePercent!, 1);
    });
    const [session] = m.sessionMesgs;
    expect(session.subSport).toBe('virtualActivity');
    expect((session.startPositionLat as number) * semi).toBeCloseTo(route.points[0].lat, 6);
    expect((session.endPositionLat as number) * semi).toBeCloseTo(route.points.at(-1)!.lat, 6);
    expect(session.totalAscent).toBe(Math.round(route.ascentM));
  });
});

describe('activityFileName', () => {
  it('uses local date and time', () => {
    expect(activityFileName(new Date(2026, 2, 4, 5, 6).getTime())).toBe('ridescape-20260304-0506.fit');
  });
});
