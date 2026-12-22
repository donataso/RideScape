// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Encoder, Profile, Utils } from '@garmin/fitsdk';
import { caloriesKcal, workJ } from './energy';
import type { ActivityData, ActivityRecord } from './recorder';

export const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : undefined);
export const max = (values: number[]) => (values.length ? Math.max(...values) : undefined);
export const defined = (values: (number | undefined)[]) => values.filter((v): v is number => v !== undefined);
const rounded = (v: number | undefined) => (v === undefined ? undefined : Math.round(v));

export function elevationChange(records: ActivityRecord[]) {
  let ascent = 0;
  let descent = 0;
  for (let i = 1; i < records.length; i++) {
    const delta = records[i].altitudeM - records[i - 1].altitudeM;
    if (delta > 0) {
ascent += delta;
} else {
descent -= delta;
}
  }
  return { ascent: Math.round(ascent), descent: Math.round(descent) };
}

/** FIT strings hold up to 255 bytes, a UTF-16 unit takes up to 3. */
export const MAX_TITLE_LENGTH = 80;

const SPORT = { sport: 'cycling', subSport: 'virtualActivity' };

const semicircles = (deg: number | undefined) => (deg === undefined ? undefined : Math.round((deg * 2 ** 31) / 180));

function endPositions(records: ActivityRecord[]) {
  const located = records.filter((r) => r.latDeg !== undefined && r.lonDeg !== undefined);
  const first = located[0];
  const last = located.at(-1);
  return {
    startPositionLat: semicircles(first?.latDeg),
    startPositionLong: semicircles(first?.lonDeg),
    endPositionLat: semicircles(last?.latDeg),
    endPositionLong: semicircles(last?.lonDeg),
  };
}

function localTimestamp(ms: number): number {
  const date = new Date(ms);
  return Utils.convertDateToDateTime(date) - date.getTimezoneOffset() * 60;
}

export function encodeFit(activity: ActivityData, title?: string): Uint8Array {
  const { startMs, stopMs, records, pauses } = activity;
  const encoder = new Encoder();
  const date = (ms: number) => new Date(ms);
  const write = (mesgNum: number, fields: Record<string, unknown>) => encoder.writeMesg({ mesgNum, ...fields } as never);

  write(Profile.MesgNum.FILE_ID, {
    type: 'activity',
    manufacturer: 'development',
    product: 1,
    serialNumber: Math.floor(startMs / 1000),
    timeCreated: date(startMs),
  });

  if (title) {
    write(Profile.MesgNum.SPORT, { ...SPORT, name: title });
  }

  const timerEvent = (eventType: 'start' | 'stopAll', ms: number) =>
    write(Profile.MesgNum.EVENT, { timestamp: date(ms), event: 'timer', eventType, eventGroup: 0 });

  timerEvent('start', startMs);
  let nextRecord = 0;
  const writeRecordsBefore = (ms: number) => {
    while (nextRecord < records.length && records[nextRecord].timeMs < ms) {
      writeRecord(records[nextRecord++]);
    }
  };
  const writeRecord = (r: ActivityRecord) => {
    write(Profile.MesgNum.RECORD, {
      timestamp: date(r.timeMs),
      positionLat: semicircles(r.latDeg),
      positionLong: semicircles(r.lonDeg),
      distance: r.distanceM,
      speed: r.speedMs,
      enhancedSpeed: r.speedMs,
      enhancedAltitude: r.altitudeM,
      grade: r.gradePercent,
      power: rounded(r.powerW),
      cadence: rounded(r.cadenceRpm),
      heartRate: rounded(r.heartRate),
    });
  };
  for (const pause of pauses) {
    writeRecordsBefore(pause.startMs);
    timerEvent('stopAll', pause.startMs);
    writeRecordsBefore(pause.endMs);
    timerEvent('start', pause.endMs);
  }
  writeRecordsBefore(Infinity);
  timerEvent('stopAll', stopMs);

  const elapsedS = (stopMs - startMs) / 1000;
  const timerS = elapsedS - pauses.reduce((sum, p) => sum + (p.endMs - p.startMs) / 1000, 0);
  const distanceM = records.at(-1)?.distanceM ?? 0;
  const speeds = records.map((r) => r.speedMs);
  const heartRates = defined(records.map((r) => r.heartRate));
  const cadences = defined(records.map((r) => r.cadenceRpm));
  const powers = defined(records.map((r) => r.powerW));
  const avgSpeed = timerS > 0 ? distanceM / timerS : undefined;
  const { ascent, descent } = elevationChange(records);
  const work = workJ(activity);

  const summary = {
    timestamp: date(stopMs),
    startTime: date(startMs),
    totalElapsedTime: elapsedS,
    totalTimerTime: timerS,
    totalDistance: distanceM,
    avgSpeed,
    enhancedAvgSpeed: avgSpeed,
    maxSpeed: max(speeds),
    enhancedMaxSpeed: max(speeds),
    avgPower: rounded(mean(powers)),
    maxPower: max(powers),
    avgHeartRate: rounded(mean(heartRates)),
    maxHeartRate: max(heartRates),
    avgCadence: rounded(mean(cadences)),
    maxCadence: max(cadences),
    totalAscent: ascent,
    totalDescent: descent,
    totalWork: rounded(work),
    totalCalories: rounded(caloriesKcal(work)),
    ...endPositions(records),
    ...SPORT,
    eventType: 'stop',
  };

  write(Profile.MesgNum.LAP, { ...summary, messageIndex: 0, event: 'lap', lapTrigger: 'sessionEnd' });
  write(Profile.MesgNum.SESSION, {
    ...summary,
    messageIndex: 0,
    event: 'session',
    trigger: 'activityEnd',
    firstLapIndex: 0,
    numLaps: 1,
    sportProfileName: title,
  });
  write(Profile.MesgNum.ACTIVITY, {
    timestamp: date(stopMs),
    totalTimerTime: timerS,
    numSessions: 1,
    type: 'manual',
    event: 'activity',
    eventType: 'stop',
    localTimestamp: localTimestamp(stopMs),
  });

  return encoder.close();
}

export function activityFileName(startMs: number): string {
  const d = new Date(startMs);
  const p = (n: number) => String(n).padStart(2, '0');
  return `ridescape-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.fit`;
}
