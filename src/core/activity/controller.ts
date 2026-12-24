// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Signal } from '../signal';
import type { ActivityEntry, ActivityHistory } from './history';
import type { ActivityPersistence } from './persistence';
import type { Recorder, Sample } from './recorder';

export const SAMPLE_INTERVAL_MS = 1000;

export class ActivityController {
  readonly changed = new Signal<void>();
  readonly started = new Signal<void>();
  #timer?: ReturnType<typeof setInterval>;
  #recovered = false;

  constructor(
    readonly recorder: Recorder,
    private readonly persistence: ActivityPersistence,
    private readonly readSample: () => Sample,
  ) {}

  get recovered(): boolean {
    return this.#recovered;
  }

  start(): void {
    this.#recovered = false;
    this.recorder.start();
    this.#update(true);
    this.started.emit();
  }

  pause(): void {
    this.recorder.pause();
    this.#update(true);
  }

  resume(): void {
    this.#recovered = false;
    this.recorder.resume();
    this.#update(true);
  }

  /** Start, pause or resume, as the on/off button of a controller does. */
  toggle(): void {
    const { state } = this.recorder;
    if (state === 'idle') {
      this.start();
    } else if (state === 'recording') {
      this.pause();
    } else if (state === 'paused') {
      this.resume();
    }
  }

  /** Call on each trainer update. */
  track(): void {
    if (this.recorder.state === 'recording') {
this.recorder.track(this.readSample());
}
  }

  stop(): void {
    this.recorder.stop();
    this.#update(true);
  }

  discard(): void {
    this.#recovered = false;
    this.recorder.discard();
    this.#update(true);
  }

  /** Stores the stopped activity in the history, then resets to idle. */
  async save(history: ActivityHistory): Promise<ActivityEntry | undefined> {
    const data = this.recorder.data();
    if (!data) {
return undefined;
}
    const stored = await history.add(data, this.recorder.activityRoute, this.recorder.activityBike);
    this.discard();
    return stored;
  }

  async recover(): Promise<boolean> {
    const snapshot = await this.persistence.recover();
    if (!snapshot || snapshot.state === 'idle') {
return false;
}
    this.recorder.load(snapshot);
    this.#recovered = true;
    this.#update(true);
    return true;
  }

  #update(force: boolean): void {
    const { state } = this.recorder;
    const active = state === 'recording' || state === 'paused';
    if (active && !this.#timer) {
this.#timer = setInterval(() => this.#tick(), SAMPLE_INTERVAL_MS);
}
    if (!active && this.#timer) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
    if (state === 'idle') {
void this.persistence.clear();
} else {
void this.persistence.save(() => this.recorder.snapshot(), force);
}
    this.changed.emit();
  }

  #tick(): void {
    this.recorder.sample(this.readSample());
    this.#update(false);
  }
}
