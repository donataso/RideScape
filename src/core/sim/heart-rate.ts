// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { HeartRateSource } from '../device';
import { Signal } from '../signal';
import { SimConnection } from './connection';

const TICK_MS = 1000;

/** First-order lag towards a target that rises with power; falls slower than it rises. */
export class SimHeartRate implements HeartRateSource {
  readonly connection = new SimConnection('heart rate', () => this.#start(), () => this.#stop());
  readonly heartRate = new Signal<number>();

  restingBpm = 60;
  maxBpm = 190;
  bpmPerWatt = 0.35;
  riseTimeConstantS = 30;
  fallTimeConstantS = 60;

  #bpm = this.restingBpm;
  #timer?: ReturnType<typeof setInterval>;

  constructor(private readonly powerW: () => number) {}

  tick(dtS: number): void {
    const target = Math.min(this.maxBpm, this.restingBpm + this.bpmPerWatt * this.powerW());
    const tau = target < this.#bpm ? this.fallTimeConstantS : this.riseTimeConstantS;
    this.#bpm += (target - this.#bpm) * Math.min(1, dtS / tau);
    this.heartRate.emit(Math.round(this.#bpm));
  }

  #start(): void {
    this.#timer = setInterval(() => this.tick(TICK_MS / 1000), TICK_MS);
  }

  #stop(): void {
    clearInterval(this.#timer);
    this.#timer = undefined;
  }
}
