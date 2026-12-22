// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Signal } from './signal';

export type Status = 'disconnected' | 'connecting' | 'connected';

export interface Connection {
  readonly status: Signal<Status>;
  readonly state: Status;
  readonly id?: string;
  readonly name?: string;
  connect(): Promise<void>;
  reconnect(): Promise<void>;
  /** Selects a known device without user interaction; a real device stays disconnected. Returns false if not found. */
  restore(id: string): Promise<boolean>;
  disconnect(): void;
}

export interface BikeData {
  speedKmh?: number;
  cadenceRpm?: number;
  distanceM?: number;
  resistance?: number;
  powerW?: number;
  heartRate?: number;
}

export interface Simulation {
  windSpeedMs: number;
  gradePercent: number;
  crr: number;
  cwKgM: number;
}

export const DEFAULT_SIMULATION: Readonly<Simulation> = {
  windSpeedMs: 0,
  gradePercent: 0,
  crr: 0.004,
  cwKgM: 0.51,
};

export interface Trainer {
  readonly connection: Connection;
  readonly data: Signal<BikeData>;
  readonly error: Signal<Error>;
  setGrade(percent: number): void;
  setWheelCircumference(mm: number): void;
}

export interface HeartRateSource {
  readonly connection: Connection;
  readonly heartRate: Signal<number>;
}

export type Button =
  | 'left' | 'up' | 'right' | 'down'
  | 'a' | 'b' | 'y' | 'z'
  | 'shiftUpLeft' | 'shiftDownLeft' | 'powerUpLeft' | 'onOffLeft'
  | 'shiftUpRight' | 'shiftDownRight' | 'powerUpRight' | 'onOffRight';

export interface ButtonEvent {
  button: Button;
  pressed: boolean;
}

/** −100–100 per side. */
export interface Brakes {
  left: number;
  right: number;
}

export const NO_BRAKES: Readonly<Brakes> = { left: 0, right: 0 };

export interface Controller {
  readonly connection: Connection;
  readonly buttons: Signal<ButtonEvent>;
  readonly brakes: Signal<Brakes>;
}
