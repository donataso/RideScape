// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { DEFAULT_SIMULATION, type BikeData, type Simulation, type Trainer } from '../device';
import { Signal } from '../signal';
import { SimConnection } from './connection';
import { step, type Rider } from './physics';

const TICK_MS = 250;

export class SimTrainer implements Trainer {
  readonly connection = new SimConnection('trainer', () => this.#start(), () => this.#stop());
  readonly data = new Signal<BikeData>();
  readonly error = new Signal<Error>();
  readonly simulation: Simulation = { ...DEFAULT_SIMULATION };

  powerW = 200;
  /** Off: power, cadence and speed are 0 (no activity, manual pause, stopped). */
  riding = false;
  cadenceRpm = 90;
  readonly rider: Rider = { massKg: 85, cdaM2: 0.32 };

  #speedMs = 0;
  #distanceM = 0;
  #timer?: ReturnType<typeof setInterval>;

  setGrade(percent: number): void {
    this.simulation.gradePercent = percent;
  }

  setWheelCircumference(): void {}

  tick(dtS: number): void {
    const powerW = this.riding ? this.powerW : 0;
    this.#speedMs = this.riding ? step(this.#speedMs, powerW, this.simulation, this.rider, dtS) : 0;
    this.#distanceM += this.#speedMs * dtS;
    this.data.emit({
      speedKmh: this.#speedMs * 3.6,
      cadenceRpm: powerW > 0 ? this.cadenceRpm : 0,
      distanceM: Math.floor(this.#distanceM),
      powerW,
    });
  }

  #start(): void {
    this.#timer = setInterval(() => this.tick(TICK_MS / 1000), TICK_MS);
  }

  #stop(): void {
    clearInterval(this.#timer);
    this.#timer = undefined;
  }
}
