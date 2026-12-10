// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Signal } from './signal';

export type ShiftMode = 'separate' | 'incremental';
export type ShiftSide = 'left' | 'right';

export interface GearingPreset {
  name: string;
  teeth: number[];
}

export const CHAINRING_PRESETS: readonly GearingPreset[] = [
  { name: '40', teeth: [40] },
  { name: '42', teeth: [42] },
  { name: '44', teeth: [44] },
  { name: '50/34', teeth: [50, 34] },
  { name: '52/36', teeth: [52, 36] },
  { name: '53/39', teeth: [53, 39] },
  { name: '50/39/30', teeth: [50, 39, 30] },
];

export const CASSETTE_PRESETS: readonly GearingPreset[] = [
  { name: '11-28 (11)', teeth: [11, 12, 13, 14, 15, 17, 19, 21, 23, 25, 28] },
  { name: '11-28 (12)', teeth: [11, 12, 13, 14, 15, 16, 17, 19, 21, 23, 25, 28] },
  { name: '11-30 (11)', teeth: [11, 12, 13, 14, 15, 17, 19, 21, 24, 27, 30] },
  { name: '11-30 (12)', teeth: [11, 12, 13, 14, 15, 16, 17, 19, 21, 24, 27, 30] },
  { name: '11-32 (11)', teeth: [11, 12, 13, 14, 16, 18, 20, 22, 25, 28, 32] },
  { name: '11-34 (11)', teeth: [11, 13, 15, 17, 19, 21, 23, 25, 27, 30, 34] },
  { name: '11-34 (12)', teeth: [11, 12, 13, 14, 15, 17, 19, 21, 24, 27, 30, 34] },
  { name: '11-48 (10)', teeth: [11, 13, 15, 18, 21, 24, 28, 32, 38, 48] },
  { name: '10-44 (12)', teeth: [10, 11, 13, 15, 17, 19, 21, 24, 28, 32, 38, 44] },
  { name: '10-52 (12)', teeth: [10, 12, 14, 16, 18, 21, 24, 28, 32, 36, 42, 52] },
];

export const MAX_CHAINRINGS = 3;
export const MAX_COGS = 13;

export function defaultChainrings(count: number): number[] {
  return [[42], [50, 34], [50, 39, 30]][count - 1] ?? [];
}

export function defaultCassette(count: number): number[] {
  const preset = CASSETTE_PRESETS.find((p) => p.teeth.length === count);
  if (preset) {
return [...preset.teeth];
}
  if (count < 1) {
return [];
}
  if (count === 1) {
return [16];
}
  const hardest = 11;
  const easiest = Math.round(hardest + 2.2 * (count - 1));
  const teeth: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = Math.round(hardest * (easiest / hardest) ** (i / (count - 1)));
    teeth.push(Math.max(t, (teeth.at(-1) ?? 0) + 1));
  }
  return teeth;
}

/** Undefined when the text is not a list of positive whole numbers. */
export function parseTeeth(text: string): number[] | undefined {
  const parts = text.split(',').map((s) => s.trim()).filter(Boolean);
  const teeth = parts.map(Number);
  return teeth.length && teeth.every((t) => Number.isInteger(t) && t > 0) ? teeth : undefined;
}

export const formatTeeth = (teeth: readonly number[]) => teeth.join(', ');

export interface GearView {
  value: string;
  unit?: string;
}

export interface Shifter {
  readonly changed: Signal<number>;
  readonly ratio: number;
  readonly view: GearView;
  /** steps > 0 = harder. */
  shift(side: ShiftSide, steps: number): void;
}

export interface SynchroPoints {
  /** Rear index (easiest first) where the next harder shift on a smaller ring moves to the larger ring. */
  up: number;
  /** Rear index where the next easier shift on a larger ring moves to the smaller ring. */
  down: number;
  /** Rear cogs moved after a front shift to soften the jump. */
  compensation: number;
}

export function synchroPoints(cogCount: number): SynchroPoints {
  const compensation = cogCount >= 8 ? 2 : 1;
  const up = Math.floor((cogCount - 1) / 2) + 1;
  const down = Math.max(0, up - compensation - 2);
  return { up: Math.min(up, cogCount - 1), down, compensation };
}

export interface Gear {
  front: number;
  rear: number;
}

/**
 * Chainrings and cassette. Indexes run easiest first.
 * Incremental mode works like Di2 Full Synchronized Shift: the rear steps, and at the
 * synchro points the front shifts and the rear compensates.
 */
export class Drivetrain implements Shifter {
  readonly changed = new Signal<number>();
  readonly rings: readonly number[];
  readonly cogs: readonly number[];
  readonly points: SynchroPoints;
  #gear: Gear;

  constructor(
    chainrings: readonly number[],
    cassette: readonly number[],
    readonly mode: ShiftMode,
  ) {
    this.rings = [...chainrings].sort((a, b) => a - b);
    this.cogs = [...cassette].sort((a, b) => b - a);
    this.points = synchroPoints(this.cogs.length);
    this.#gear = { front: 0, rear: Math.max(0, Math.min(this.points.up - 1, this.cogs.length - 1)) };
  }

  get gear(): Gear {
    return { ...this.#gear };
  }

  get ratio(): number {
    return this.ratioAt(this.#gear);
  }

  ratioAt(g: Gear): number {
    return this.rings[g.front] / this.cogs[g.rear];
  }

  get view(): GearView {
    return { value: `${this.rings[this.#gear.front]}×${this.cogs[this.#gear.rear]}` };
  }

  shift(side: ShiftSide, steps: number): void {
    let gear = this.#gear;
    for (let i = 0; i < Math.abs(steps); i++) {
gear = this.#step(gear, side, Math.sign(steps));
}
    if (gear.front === this.#gear.front && gear.rear === this.#gear.rear) {
return;
}
    this.#gear = gear;
    this.changed.emit(this.ratio);
  }

  #step(g: Gear, side: ShiftSide, dir: number): Gear {
    const lastCog = this.cogs.length - 1;
    const clampRear = (r: number) => Math.max(0, Math.min(lastCog, r));
    if (this.mode === 'separate' && this.rings.length > 1) {
      return side === 'left'
        ? { ...g, front: Math.max(0, Math.min(this.rings.length - 1, g.front + dir)) }
        : { ...g, rear: clampRear(g.rear + dir) };
    }
    const next = { ...g, rear: clampRear(g.rear + dir) };
    if (next.rear === g.rear && !this.#canChangeRing(g.front + dir)) {
return g;
}
    const { up, down } = this.points;
    if (dir > 0 && this.#canChangeRing(g.front + 1) && (next.rear >= up || next.rear === g.rear)) {
return this.#synchro(g, g.front + 1);
}
    if (dir < 0 && this.#canChangeRing(g.front - 1) && (next.rear <= down || next.rear === g.rear)) {
return this.#synchro(g, g.front - 1);
}
    return next;
  }

  #canChangeRing(front: number): boolean {
    return front >= 0 && front < this.rings.length;
  }

  /** Front shift with the largest rear compensation that still moves the ratio in the shift direction. */
  #synchro(g: Gear, front: number): Gear {
    const dir = front > g.front ? 1 : -1;
    const current = this.ratioAt(g);
    for (let c = this.points.compensation; c >= 0; c--) {
      const rear = Math.max(0, Math.min(this.cogs.length - 1, g.rear + dir - dir * c));
      const gear = { front, rear };
      if ((this.ratioAt(gear) - current) * dir > 0) {
return gear;
}
    }
    return { front, rear: g.rear };
  }
}
