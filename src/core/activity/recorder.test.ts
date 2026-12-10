// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FIXTURE from '../../../assets/test_route.gpx?raw';
import { parseGpx } from '../route/gpx';
import { RouteRide } from '../route/ride';
import { Route } from '../route/route';
import { AUTO_PAUSE_DELAY_S, PROFILE_STEP_M, Recorder, type Sample } from './recorder';

const MOVING: Sample = { speedKmh: 36, powerW: 200, cadenceRpm: 90, gradePercent: 0 };
const IDLE: Sample = { speedKmh: 0, powerW: 0, cadenceRpm: 0, gradePercent: 0 };

let recorder: Recorder;
let odometerM: number;

function tick(seconds: number, sample: Sample = MOVING) {
  for (let i = 0; i < seconds; i++) {
    vi.advanceTimersByTime(1000);
    odometerM += (sample.speedKmh ?? 0) / 3.6;
    recorder.sample({ ...sample, distanceM: odometerM });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T10:00:00Z'));
  recorder = new Recorder();
  odometerM = 5000;
});

afterEach(() => vi.useRealTimers());

describe('Recorder state machine', () => {
  it('ignores samples until started', () => {
    tick(3);
    expect(recorder.state).toBe('idle');
    expect(recorder.recordCount).toBe(0);
  });

  it('records one record per sample while recording', () => {
    recorder.start();
    tick(5);
    expect(recorder.state).toBe('recording');
    expect(recorder.recordCount).toBe(5);
    expect(recorder.timerMs()).toBe(5000);
  });

  it('starts distance at zero', () => {
    recorder.start();
    tick(11);
    expect(recorder.distanceM).toBeCloseTo(100);
  });

  it('does not record while manually paused and excludes the time', () => {
    recorder.start();
    tick(5);
    recorder.pause();
    tick(10);
    expect(recorder.state).toBe('paused');
    expect(recorder.recordCount).toBe(5);
    recorder.resume();
    tick(5);
    expect(recorder.recordCount).toBe(10);
    expect(recorder.timerMs()).toBe(10_000);
  });

  it('does not count distance covered while paused', () => {
    recorder.start();
    tick(6);
    recorder.pause();
    tick(10);
    recorder.resume();
    tick(6);
    expect(recorder.distanceM).toBeCloseTo(100);
  });

  it('stops while paused at the pause start', () => {
    recorder.start();
    tick(5);
    recorder.pause();
    tick(10);
    recorder.stop();
    expect(recorder.state).toBe('stopped');
    expect(recorder.timerMs()).toBe(5000);
    const data = recorder.data()!;
    expect(data.stopMs - data.startMs).toBe(5000);
    expect(data.pauses).toEqual([]);
  });

  it('exposes data only when stopped', () => {
    recorder.start();
    tick(2);
    expect(recorder.data()).toBeUndefined();
    recorder.stop();
    expect(recorder.data()?.records).toHaveLength(2);
  });

  it('discards back to idle', () => {
    recorder.start();
    tick(2);
    recorder.stop();
    recorder.discard();
    expect(recorder.state).toBe('idle');
    expect(recorder.recordCount).toBe(0);
  });
});

describe('auto-pause', () => {
  it('pauses after the delay and trims the idle records', () => {
    recorder.start();
    tick(10);
    tick(AUTO_PAUSE_DELAY_S, IDLE);
    expect(recorder.state).toBe('recording');
    tick(1, IDLE);
    expect(recorder.state).toBe('paused');
    expect(recorder.autoPaused).toBe(true);
    expect(recorder.recordCount).toBe(10);
    expect(recorder.timerMs()).toBe(11_000);
  });

  it('resumes when speed returns', () => {
    recorder.start();
    tick(10);
    tick(AUTO_PAUSE_DELAY_S + 20, IDLE);
    tick(5);
    expect(recorder.state).toBe('recording');
    expect(recorder.recordCount).toBe(15);
    recorder.stop();
    const data = recorder.data()!;
    expect(data.pauses).toHaveLength(1);
    expect(data.pauses[0]).toMatchObject({ startMs: data.startMs + 11_000, auto: true });
    expect(recorder.timerMs()).toBe(data.stopMs - data.startMs - (data.pauses[0].endMs - data.pauses[0].startMs));
  });

  it('restarts the idle count when movement interrupts it', () => {
    recorder.start();
    tick(AUTO_PAUSE_DELAY_S, IDLE);
    tick(1);
    tick(AUTO_PAUSE_DELAY_S, IDLE);
    expect(recorder.state).toBe('recording');
  });

  it('does not auto-resume a manual pause', () => {
    recorder.start();
    tick(5);
    recorder.pause();
    tick(5);
    expect(recorder.state).toBe('paused');
  });

  it('turns an auto pause into a manual one', () => {
    recorder.start();
    tick(AUTO_PAUSE_DELAY_S + 1, IDLE);
    recorder.pause();
    tick(5);
    expect(recorder.state).toBe('paused');
    recorder.resume();
    expect(recorder.state).toBe('recording');
  });

  it('can be disabled', () => {
    recorder.autoPause = { enabled: false, delayS: AUTO_PAUSE_DELAY_S };
    recorder.start();
    tick(AUTO_PAUSE_DELAY_S * 2, IDLE);
    expect(recorder.state).toBe('recording');
    expect(recorder.recordCount).toBe(AUTO_PAUSE_DELAY_S * 2);
  });

  it('uses a custom delay', () => {
    recorder.autoPause = { enabled: true, delayS: 5 };
    recorder.start();
    tick(3);
    tick(6, IDLE);
    expect(recorder.state).toBe('paused');
    expect(recorder.recordCount).toBe(3);
  });

  it('resets altitude and distance to the last kept record', () => {
    recorder.start();
    tick(10, { ...MOVING, gradePercent: 10 });
    const kept = recorder.snapshot().records.at(-1)!;
    tick(AUTO_PAUSE_DELAY_S + 1, { ...IDLE, gradePercent: 10 });
    expect(recorder.snapshot().altitudeM).toBe(kept.altitudeM);
    expect(recorder.distanceM).toBe(kept.distanceM);
  });
});

describe('resume setting', () => {
  it('stays auto-paused with manual resume', () => {
    recorder.autoResume = false;
    recorder.start();
    tick(5);
    tick(AUTO_PAUSE_DELAY_S + 1, IDLE);
    expect(recorder.autoPaused).toBe(true);
    tick(5);
    expect(recorder.state).toBe('paused');
    recorder.resume();
    expect(recorder.state).toBe('recording');
  });

  it('pauses at once with a zero delay', () => {
    recorder.autoPause = { enabled: true, delayS: 0 };
    recorder.start();
    tick(5);
    tick(1, IDLE);
    expect(recorder.autoPaused).toBe(true);
    expect(recorder.recordCount).toBe(5);
  });
});

describe('auto-stop', () => {
  it('stops after the pause lasts the set minutes, at the pause start', () => {
    recorder.autoStopMin = 2;
    recorder.start();
    tick(10);
    recorder.pause();
    const pausedMs = Date.now();
    tick(119, IDLE);
    expect(recorder.state).toBe('paused');
    tick(1, IDLE);
    expect(recorder.state).toBe('stopped');
    expect(recorder.data()!.stopMs).toBe(pausedMs);
  });

  it('counts an auto pause from its start', () => {
    recorder.autoStopMin = 1;
    recorder.autoPause = { enabled: true, delayS: 10 };
    recorder.start();
    tick(5);
    tick(11, IDLE);
    expect(recorder.autoPaused).toBe(true);
    tick(49, IDLE);
    expect(recorder.state).toBe('paused');
    tick(1, IDLE);
    expect(recorder.state).toBe('stopped');
  });

  it('is off at zero', () => {
    recorder.start();
    tick(5);
    recorder.pause();
    tick(3600, IDLE);
    expect(recorder.state).toBe('paused');
  });
});

describe('virtual altitude', () => {
  it('integrates grade over distance from zero', () => {
    recorder.start();
    tick(11, { ...MOVING, gradePercent: 5 });
    const { records } = recorder.snapshot();
    expect(records[0].altitudeM).toBe(0);
    expect(records.at(-1)!.altitudeM).toBeCloseTo(5);
  });

  it('starts at the start altitude', () => {
    recorder.startAltitudeM = 250;
    recorder.start();
    tick(11, { ...MOVING, gradePercent: 5 });
    expect(recorder.snapshot().records.at(-1)!.altitudeM).toBeCloseTo(255);
  });

  it('keeps the start altitude when auto-pause drops every record', () => {
    recorder.startAltitudeM = 250;
    recorder.start();
    tick(AUTO_PAUSE_DELAY_S + 1, IDLE);
    expect(recorder.snapshot().altitudeM).toBe(250);
  });

  it('descends on negative grade', () => {
    recorder.start();
    tick(1);
    tick(10, { ...MOVING, gradePercent: -10 });
    expect(recorder.snapshot().records.at(-1)!.altitudeM).toBeCloseTo(-10);
  });

  it('follows grade changes', () => {
    recorder.start();
    tick(1);
    tick(10, { ...MOVING, gradePercent: 10 });
    tick(10, { ...MOVING, gradePercent: -5 });
    expect(recorder.snapshot().records.at(-1)!.altitudeM).toBeCloseTo(10 - 5);
  });

  it('stores the grade on every record', () => {
    recorder.start();
    tick(2, { ...MOVING, gradePercent: 3.5 });
    expect(recorder.snapshot().records.every((r) => r.gradePercent === 3.5)).toBe(true);
  });
});

describe('course profile', () => {
  const route = new Route(parseGpx(FIXTURE));
  const distances = () => recorder.snapshot().profile!.map((p) => p.distanceM);

  it('stores course altitude and grade at each distance step', () => {
    const ride = new RouteRide(route, 'rideBack');
    recorder.course = ride;
    recorder.start();
    tick(30);
    const { profile, distanceM } = recorder.snapshot();
    expect(profile!.length).toBe(Math.floor(distanceM / PROFILE_STEP_M) + 1);
    profile!.forEach((p, i) => {
      const c = ride.at(i * PROFILE_STEP_M);
      expect(p).toEqual({ distanceM: i * PROFILE_STEP_M, altitudeM: c.altitudeM, gradePercent: c.gradePercent });
    });
  });

  it('extends between samples from trainer updates', () => {
    recorder.start();
    tick(1);
    expect(distances()).toEqual([0]);
    recorder.track({ ...MOVING, distanceM: odometerM + 12 });
    expect(distances()).toEqual([0, 5, 10]);
    expect(recorder.distanceM).toBe(0);
  });

  it('follows the set grade without a course', () => {
    recorder.start();
    tick(1);
    recorder.track({ ...MOVING, gradePercent: 10, distanceM: odometerM + 10 });
    expect(recorder.snapshot().profile!.map((p) => [p.altitudeM, p.gradePercent])).toEqual([
      [0, 0],
      [0.5, 10],
      [1, 10],
    ]);
  });

  it('ignores trainer updates unless recording', () => {
    recorder.start();
    tick(1);
    recorder.pause();
    recorder.track({ ...MOVING, distanceM: odometerM + 20 });
    expect(distances()).toEqual([0]);
  });

  it('drops steps past the distance kept after an auto-pause', () => {
    recorder.start();
    tick(1);
    recorder.track({ ...MOVING, distanceM: odometerM + 12 });
    tick(AUTO_PAUSE_DELAY_S + 1, IDLE);
    expect(distances()).toEqual([0]);
  });

  it('is part of the stopped activity data', () => {
    recorder.start();
    tick(3);
    recorder.stop();
    expect(recorder.data()!.profile!.length).toBeGreaterThan(1);
  });
});

describe('heart rate', () => {
  it('is omitted without a source', () => {
    recorder.start();
    tick(2);
    expect(recorder.snapshot().records.every((r) => r.heartRate === undefined)).toBe(true);
  });

  it('is kept when provided', () => {
    recorder.start();
    tick(2, { ...MOVING, heartRate: 140 });
    expect(recorder.snapshot().records.map((r) => r.heartRate)).toEqual([140, 140]);
  });
});

describe('load', () => {
  it('continues a cut-off recording as a manual pause at the last record', () => {
    recorder.start();
    tick(5);
    const snapshot = structuredClone(recorder.snapshot());
    const restored = new Recorder();
    restored.load(snapshot);
    expect(restored.state).toBe('paused');
    expect(restored.autoPaused).toBe(false);
    expect(restored.recordCount).toBe(5);
    expect(restored.timerMs()).toBe(5000);
    tick(30);
    restored.resume();
    expect(restored.state).toBe('recording');
    expect(restored.timerMs()).toBe(5000);
  });

  it('keeps a stopped activity stopped', () => {
    recorder.start();
    tick(5);
    recorder.stop();
    const restored = new Recorder();
    restored.load(structuredClone(recorder.snapshot()));
    expect(restored.state).toBe('stopped');
    expect(restored.data()?.records).toHaveLength(5);
  });
});

describe('course', () => {
  const route = new Route(parseGpx(FIXTURE));

  it('takes position, altitude and grade from the course at each record distance', () => {
    const ride = new RouteRide(route, 'rideBack');
    recorder.course = ride;
    recorder.startAltitudeM = 9999;
    recorder.start();
    tick(200, { ...MOVING, gradePercent: 50 });
    const { records } = recorder.snapshot();
    expect(records).toHaveLength(200);
    expect(records.at(-1)!.distanceM).toBeGreaterThan(route.lengthM);
    for (const r of records) {
      const p = ride.at(r.distanceM);
      expect(r).toMatchObject({ latDeg: p.latDeg, lonDeg: p.lonDeg, altitudeM: p.altitudeM, gradePercent: p.gradePercent });
    }
    expect(records.some((r) => r.gradePercent !== records[0].gradePercent)).toBe(true);
  });

  it('starts at the route start altitude', () => {
    recorder.course = new RouteRide(route, 'rideBack');
    recorder.start();
    tick(AUTO_PAUSE_DELAY_S + 1, IDLE);
    expect(recorder.snapshot().altitudeM).toBeCloseTo(route.elevationAt(0));
  });

  it('stops at the route end when auto-stopping', () => {
    recorder.course = new RouteRide(route, 'autoStop');
    recorder.start();
    tick(200);
    expect(recorder.state).toBe('stopped');
    const { records } = recorder.data()!;
    expect(records.at(-1)!.distanceM).toBe(route.lengthM);
    expect(records.at(-1)!.latDeg).toBeCloseTo(route.points.at(-1)!.lat, 9);
    expect(records.length).toBe(Math.ceil(route.lengthM / 10) + 1);
  });

  it('continues on the route after load', () => {
    const ride = new RouteRide(route, 'rideBack');
    recorder.course = ride;
    recorder.start();
    tick(50);
    const restored = new Recorder();
    restored.course = ride;
    restored.load(structuredClone(recorder.snapshot()));
    restored.resume();
    recorder = restored;
    tick(5);
    const last = restored.snapshot().records.at(-1)!;
    expect(last.distanceM).toBeCloseTo(530);
    expect(last.latDeg).toBe(ride.at(last.distanceM).latDeg);
  });
});

describe('Recorder.correctStartAltitude', () => {
  it('moves the whole activity to the new start altitude without a step', () => {
    const climb: Sample = { ...MOVING, gradePercent: 10 };
    recorder.startAltitudeM = 20;
    recorder.start();
    tick(5, climb);
    const before = recorder.snapshot();
    recorder.correctStartAltitude(560);
    recorder.correctStartAltitude(560);
    tick(5, climb);
    const { records, profile, startAltitudeM } = recorder.snapshot();
    expect(startAltitudeM).toBe(560);
    before.records.forEach((r, i) => expect(records[i].altitudeM).toBeCloseTo(r.altitudeM + 540, 8));
    expect(profile![0].altitudeM).toBeCloseTo(560, 8);
    for (let i = 2; i < records.length; i++) {
      expect(records[i].altitudeM - records[i - 1].altitudeM).toBeCloseTo(1, 8);
    }
  });

  it('does nothing while idle', () => {
    recorder.correctStartAltitude(560);
    expect(recorder.snapshot().altitudeM).toBe(0);
  });
});
