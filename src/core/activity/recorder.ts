// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { BikeRef } from '../bike';
import type { HrZones } from '../hr-zones';

export const AUTO_PAUSE_DELAY_S = 60;
export const AUTO_PAUSE_DELAYS_S = [0, 5, 10, 30, 60];
/** Distance between course profile points. */
export const PROFILE_STEP_M = 5;

export interface AutoPauseSettings {
  enabled: boolean;
  delayS: number;
}

export type RecorderState = 'idle' | 'recording' | 'paused' | 'stopped';

export interface Sample {
  speedKmh?: number;
  powerW?: number;
  cadenceRpm?: number;
  distanceM?: number;
  heartRate?: number;
  gradePercent: number;
}

export interface ActivityRecord {
  timeMs: number;
  speedMs: number;
  powerW?: number;
  cadenceRpm?: number;
  heartRate?: number;
  gradePercent: number;
  distanceM: number;
  altitudeM: number;
  latDeg?: number;
  lonDeg?: number;
}

/** Course elevation and grade at a fixed distance step; app-only, not in the FIT file. */
export interface ProfilePoint {
  distanceM: number;
  altitudeM: number;
  gradePercent: number;
}

export interface CoursePoint {
  latDeg: number;
  lonDeg: number;
  altitudeM?: number;
  gradePercent?: number;
}

/** A Street View panorama and the riding direction there. */
export interface RoadPoint {
  panoId: string;
  lat: number;
  lon: number;
  headingDeg: number;
}

/** Where an exploration started, and the road point behind the rider with its activity distance. */
export interface ExploreRef {
  start: RoadPoint;
  at: RoadPoint & { pathM: number };
}

/** Gives position, altitude and grade by activity distance. Without altitude or grade, they follow the input grade. */
export interface Course {
  at(distanceM: number): CoursePoint;
  exploreRef?(distanceM: number): ExploreRef;
  /** Used when `at` gives no altitude. */
  readonly startAltitudeM?: number;
  /** Recording stops when the distance reaches it. */
  readonly endM?: number;
}

export interface Pause {
  startMs: number;
  endMs: number;
  auto: boolean;
}

export interface OpenPause {
  startMs: number;
  auto: boolean;
}

export interface ActivityData {
  startMs: number;
  stopMs: number;
  records: ActivityRecord[];
  pauses: Pause[];
  profile?: ProfilePoint[];
  hrZones?: HrZones;
}

export interface RouteRef {
  id: string;
  name: string;
}

export interface ActivitySnapshot {
  state: RecorderState;
  startMs: number;
  stopMs?: number;
  records: ActivityRecord[];
  pauses: Pause[];
  profile?: ProfilePoint[];
  openPause?: OpenPause;
  distanceM: number;
  altitudeM: number;
  startAltitudeM?: number;
  routeRef?: RouteRef;
  exploreRef?: ExploreRef;
  bikeRef?: BikeRef;
  hrZones?: HrZones;
}

export class Recorder {
  autoPause: AutoPauseSettings = { enabled: true, delayS: AUTO_PAUSE_DELAY_S };
  /** Ends an auto pause when speed returns. */
  autoResume = true;
  /** Stops after a pause of this length; 0 = off. */
  autoStopMin = 0;
  startAltitudeM = 0;
  course?: Course;
  /** Taken at start. Later changes do not affect a running activity. */
  routeRef?: RouteRef;
  /** Taken at start. */
  bikeRef?: BikeRef;
  /** Taken at start. */
  hrZones?: HrZones;

  #state: RecorderState = 'idle';
  #startMs = 0;
  #stopMs?: number;
  #records: ActivityRecord[] = [];
  #pauses: Pause[] = [];
  #profile: ProfilePoint[] = [];
  #openPause?: OpenPause;
  #distanceM = 0;
  #altitudeM = 0;
  #baseAltitudeM = 0;
  #routeRef?: RouteRef;
  #loadedExploreRef?: ExploreRef;
  #bikeRef?: BikeRef;
  #hrZones?: HrZones;
  #lastOdometerM?: number;
  #idleSinceMs?: number;

  constructor(private readonly now: () => number = Date.now) {}

  get state(): RecorderState {
    return this.#state;
  }

  get recordCount(): number {
    return this.#records.length;
  }

  get activityRoute(): RouteRef | undefined {
    return this.#routeRef;
  }

  get activityExplore(): ExploreRef | undefined {
    return this.course?.exploreRef?.(this.#distanceM) ?? this.#loadedExploreRef;
  }

  get activityBike(): BikeRef | undefined {
    return this.#bikeRef;
  }

  get activityHrZones(): HrZones | undefined {
    return this.#hrZones;
  }

  get distanceM(): number {
    return this.#distanceM;
  }

  get autoPaused(): boolean {
    return this.#openPause?.auto ?? false;
  }

  timerMs(nowMs = this.now()): number {
    if (this.#state === 'idle') {
return 0;
}
    const end = this.#stopMs ?? this.#openPause?.startMs ?? nowMs;
    const paused = this.#pauses.reduce((sum, p) => sum + p.endMs - p.startMs, 0);
    return end - this.#startMs - paused;
  }

  start(): void {
    this.#reset();
    this.#state = 'recording';
    this.#routeRef = this.routeRef && { ...this.routeRef };
    this.#bikeRef = this.bikeRef && { ...this.bikeRef };
    this.#hrZones = this.hrZones && [...this.hrZones];
    this.#startMs = this.now();
    this.#baseAltitudeM = this.course?.at(0).altitudeM ?? this.course?.startAltitudeM ?? this.startAltitudeM;
    this.#altitudeM = this.#baseAltitudeM;
  }

  /** Moves all altitudes so that the activity starts at `altitudeM`. */
  correctStartAltitude(altitudeM: number): void {
    const shiftM = altitudeM - this.#baseAltitudeM;
    if (this.#state === 'idle' || shiftM === 0) {
      return;
    }
    const shifted = <T extends { altitudeM: number }>(point: T): T => ({ ...point, altitudeM: point.altitudeM + shiftM });
    this.#records = this.#records.map(shifted);
    this.#profile = this.#profile.map(shifted);
    this.#altitudeM += shiftM;
    this.#baseAltitudeM = altitudeM;
  }

  pause(): void {
    if (this.#state === 'recording') {
      this.#openPause = { startMs: this.now(), auto: false };
      this.#idleSinceMs = undefined;
      this.#state = 'paused';
    } else if (this.#state === 'paused' && this.#openPause) {
      this.#openPause.auto = false;
    }
  }

  resume(): void {
    if (this.#state === 'paused') {
this.#endPause(this.now());
}
  }

  stop(): void {
    if (this.#state !== 'recording' && this.#state !== 'paused') {
return;
}
    this.#stopMs = this.#openPause?.startMs ?? this.now();
    this.#openPause = undefined;
    this.#idleSinceMs = undefined;
    this.#state = 'stopped';
  }

  discard(): void {
    this.#reset();
  }

  sample(input: Sample): void {
    const nowMs = this.now();
    const moving = (input.speedKmh ?? 0) > 0;
    if (this.#state === 'paused') {
      if (this.#autoStopDue(nowMs)) {
return this.stop();
}
      if (!this.autoResume || !this.#openPause?.auto || !moving) {
return;
}
      this.#endPause(nowMs);
    }
    if (this.#state !== 'recording') {
return;
}
    if (this.autoPause.enabled && this.#idleExpired(moving, nowMs)) {
return;
}
    this.#append(input, nowMs);
  }

  /** Extends the course profile between samples, from a fresher odometer reading. */
  track(input: Sample): void {
    if (this.#state !== 'recording' || input.distanceM === undefined || this.#lastOdometerM === undefined) {
return;
}
    const distanceM = Math.min(this.#distanceM + Math.max(0, input.distanceM - this.#lastOdometerM), this.course?.endM ?? Infinity);
    this.#extendProfile(distanceM, input.gradePercent);
  }

  data(): ActivityData | undefined {
    if (this.#state !== 'stopped' || this.#stopMs === undefined) {
return undefined;
}
    return { startMs: this.#startMs, stopMs: this.#stopMs, records: this.#records, pauses: this.#pauses, profile: this.#profile, hrZones: this.#hrZones };
  }

  snapshot(): ActivitySnapshot {
    return {
      state: this.#state,
      startMs: this.#startMs,
      stopMs: this.#stopMs,
      records: this.#records,
      pauses: this.#pauses,
      profile: this.#profile,
      openPause: this.#openPause,
      distanceM: this.#distanceM,
      altitudeM: this.#altitudeM,
      startAltitudeM: this.#baseAltitudeM,
      routeRef: this.#routeRef,
      exploreRef: this.activityExplore,
      bikeRef: this.#bikeRef,
      hrZones: this.#hrZones,
    };
  }

  /** A recording that was cut off continues as a manual pause at its last record. */
  load(snapshot: ActivitySnapshot): void {
    this.#reset();
    this.#state = snapshot.state;
    this.#startMs = snapshot.startMs;
    this.#stopMs = snapshot.stopMs;
    this.#records = [...snapshot.records];
    this.#pauses = [...snapshot.pauses];
    this.#profile = [...(snapshot.profile ?? [])];
    this.#openPause = snapshot.openPause && { ...snapshot.openPause };
    this.#distanceM = snapshot.distanceM;
    this.#altitudeM = snapshot.altitudeM;
    this.#baseAltitudeM = snapshot.startAltitudeM ?? 0;
    this.#routeRef = snapshot.routeRef && { ...snapshot.routeRef };
    this.#loadedExploreRef = snapshot.exploreRef;
    this.#bikeRef = snapshot.bikeRef && { ...snapshot.bikeRef };
    this.#hrZones = snapshot.hrZones && [...snapshot.hrZones];
    if (this.#state === 'recording') {
      this.#openPause = { startMs: this.#records.at(-1)?.timeMs ?? this.#startMs, auto: false };
      this.#state = 'paused';
    }
  }

  #reset(): void {
    this.#state = 'idle';
    this.#startMs = 0;
    this.#stopMs = undefined;
    this.#records = [];
    this.#pauses = [];
    this.#profile = [];
    this.#openPause = undefined;
    this.#distanceM = 0;
    this.#altitudeM = 0;
    this.#baseAltitudeM = 0;
    this.#routeRef = undefined;
    this.#loadedExploreRef = undefined;
    this.#bikeRef = undefined;
    this.#hrZones = undefined;
    this.#lastOdometerM = undefined;
    this.#idleSinceMs = undefined;
  }

  #endPause(nowMs: number): void {
    if (this.#openPause) {
this.#pauses.push({ ...this.#openPause, endMs: nowMs });
}
    this.#openPause = undefined;
    this.#idleSinceMs = undefined;
    this.#lastOdometerM = undefined;
    this.#state = 'recording';
  }

  #autoStopDue(nowMs: number): boolean {
    return !!this.#openPause && this.autoStopMin > 0 && nowMs - this.#openPause.startMs >= this.autoStopMin * 60_000;
  }

  #idleExpired(moving: boolean, nowMs: number): boolean {
    if (moving) {
      this.#idleSinceMs = undefined;
      return false;
    }
    this.#idleSinceMs ??= nowMs;
    if (nowMs - this.#idleSinceMs < this.autoPause.delayS * 1000) {
return false;
}
    const idleSinceMs = this.#idleSinceMs;
    this.#records = this.#records.filter((r) => r.timeMs < idleSinceMs);
    const last = this.#records.at(-1);
    this.#distanceM = last?.distanceM ?? 0;
    this.#altitudeM = last?.altitudeM ?? this.#baseAltitudeM;
    this.#profile = this.#profile.filter((p) => p.distanceM <= this.#distanceM);
    this.#openPause = { startMs: idleSinceMs, auto: true };
    this.#idleSinceMs = undefined;
    this.#state = 'paused';
    return true;
  }

  #append(input: Sample, nowMs: number): void {
    let deltaM = 0;
    if (input.distanceM !== undefined) {
      if (this.#lastOdometerM !== undefined) {
deltaM = Math.max(0, input.distanceM - this.#lastOdometerM);
}
      this.#lastOdometerM = input.distanceM;
    }
    const endM = this.course?.endM;
    const distanceM = Math.min(this.#distanceM + deltaM, endM ?? Infinity);
    const point = this.course?.at(distanceM);
    const gradePercent = point?.gradePercent ?? input.gradePercent;
    this.#extendProfile(distanceM, gradePercent);
    this.#altitudeM = point?.altitudeM ?? this.#altitudeM + (gradePercent / 100) * (distanceM - this.#distanceM);
    this.#distanceM = distanceM;
    this.#records.push({
      timeMs: nowMs,
      speedMs: (input.speedKmh ?? 0) / 3.6,
      powerW: input.powerW,
      cadenceRpm: input.cadenceRpm,
      heartRate: input.heartRate,
      gradePercent,
      distanceM,
      altitudeM: this.#altitudeM,
      latDeg: point?.latDeg,
      lonDeg: point?.lonDeg,
    });
    if (endM !== undefined && distanceM >= endM) {
this.stop();
}
  }

  /** Adds the profile points up to `toM`. Without a course, altitude follows `gradePercent` from the last record. */
  #extendProfile(toM: number, gradePercent: number): void {
    for (let d = this.#profile.length * PROFILE_STEP_M; d <= toM; d = this.#profile.length * PROFILE_STEP_M) {
      const point = this.course?.at(d);
      this.#profile.push(
        point?.altitudeM !== undefined && point.gradePercent !== undefined
          ? { distanceM: d, altitudeM: point.altitudeM, gradePercent: point.gradePercent }
          : { distanceM: d, altitudeM: this.#altitudeM + (gradePercent / 100) * (d - this.#distanceM), gradePercent },
      );
    }
  }
}
