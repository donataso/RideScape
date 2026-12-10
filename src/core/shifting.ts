// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { GearView, Shifter, ShiftSide } from './gearing';
import { Signal } from './signal';

/** Geometric steps, easiest first. */
export function geometricRatios(count: number, easiest: number, hardest: number): number[] {
  const step = (hardest / easiest) ** (1 / (count - 1));
  return Array.from({ length: count }, (_, i) => easiest * step ** i);
}

export const DEFAULT_RATIOS = geometricRatios(24, 0.75, 5.5);

export class Gearbox implements Shifter {
  readonly changed = new Signal<number>();
  #index: number;

  constructor(
    readonly ratios: readonly number[],
    index = Math.floor(ratios.length / 2),
  ) {
    this.#index = index;
  }

  get index(): number {
    return this.#index;
  }

  get ratio(): number {
    return this.ratios[this.#index];
  }

  get view(): GearView {
    return { value: `${this.#index + 1}`, unit: `/ ${this.ratios.length}` };
  }

  shift(_side: ShiftSide, steps: number): void {
    const index = Math.max(0, Math.min(this.ratios.length - 1, this.#index + steps));
    if (index === this.#index) {
return;
}
    this.#index = index;
    this.changed.emit(this.ratio);
  }
}

/** Turns a virtual gear ratio into trainer commands. */
export interface ShiftingModel {
  setRatio(ratio: number): void;
}

export interface WheelCircumferenceTarget {
  setWheelCircumference(mm: number): void;
}

/** Scales FTMS wheel circumference by virtual / real ratio. */
export class WheelCircumferenceShifting implements ShiftingModel {
  constructor(
    private readonly target: WheelCircumferenceTarget,
    readonly realRatio = 2,
    readonly wheelCircumferenceMm = 2105,
  ) {}

  setRatio(ratio: number): void {
    this.target.setWheelCircumference((this.wheelCircumferenceMm * ratio) / this.realRatio);
  }
}

export interface ShiftingTargets {
  wheelCircumference: WheelCircumferenceTarget;
}

export interface ShiftingSetup {
  realRatio: number;
  wheelCircumferenceMm: number;
}

export interface ShiftingModelInfo {
  id: string;
  name: string;
  create(targets: ShiftingTargets, setup: ShiftingSetup): ShiftingModel;
}

export const SHIFTING_MODELS: readonly ShiftingModelInfo[] = [
  {
    id: 'wheel-circumference',
    name: 'Wheel circumference (FTMS)',
    create: (t, s) => new WheelCircumferenceShifting(t.wheelCircumference, s.realRatio, s.wheelCircumferenceMm),
  },
];
