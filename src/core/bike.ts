// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Drivetrain, type ShiftMode, type Shifter } from './gearing';
import { DEFAULT_RATIOS, Gearbox, type ShiftingSetup } from './shifting';

export interface Bike {
  id: string;
  name: string;
  chainrings: number[];
  cassette: number[];
  wheelCircumferenceMm: number;
  /** Trainer's real chainring and cog. */
  realChainring: number;
  realCog: number;
  shiftMode: ShiftMode;
}

export interface BikeRef {
  id: string;
  name: string;
}

export const DEFAULT_BIKE_ID = 'default';
export const DEFAULT_BIKE_NAME = 'Default';
const DEFAULT_REAL_RATIO = 2;
const DEFAULT_WHEEL_MM = 2105;

export function newBike(id: string): Bike {
  return {
    id,
    name: 'My bike',
    chainrings: [50, 34],
    cassette: [11, 12, 13, 14, 15, 17, 19, 21, 23, 25, 28],
    wheelCircumferenceMm: DEFAULT_WHEEL_MM,
    realChainring: 34,
    realCog: 17,
    shiftMode: 'incremental',
  };
}

const teethValid = (t: unknown, max: number) =>
  Array.isArray(t) && t.length >= 1 && t.length <= max && t.every((x) => Number.isInteger(x) && x > 0);

const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;

export function isValidBike(b: unknown): b is Bike {
  const x = b as Partial<Bike>;
  return (
    typeof x === 'object' &&
    x !== null &&
    typeof x.id === 'string' &&
    x.id !== DEFAULT_BIKE_ID &&
    typeof x.name === 'string' &&
    teethValid(x.chainrings, 3) &&
    teethValid(x.cassette, 13) &&
    positive(x.wheelCircumferenceMm) &&
    positive(x.realChainring) &&
    positive(x.realCog) &&
    (x.shiftMode === 'separate' || x.shiftMode === 'incremental')
  );
}

export function shiftingSetup(bike: Bike | undefined): ShiftingSetup {
  return bike
    ? { realRatio: bike.realChainring / bike.realCog, wheelCircumferenceMm: bike.wheelCircumferenceMm }
    : { realRatio: DEFAULT_REAL_RATIO, wheelCircumferenceMm: DEFAULT_WHEEL_MM };
}

/** Undefined bike = built-in default. */
export function createShifter(bike: Bike | undefined): Shifter {
  return bike ? new Drivetrain(bike.chainrings, bike.cassette, bike.shiftMode) : new Gearbox(DEFAULT_RATIOS);
}
