// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Brakes } from './device';

const PULLED = 50;
const RELEASED = 20;

/** Gives the side once per pull of a brake lever. */
export class BrakePulls {
  #pulled: Record<keyof Brakes, boolean> = { left: false, right: false };

  update(brakes: Brakes): (keyof Brakes)[] {
    return (['left', 'right'] as const).filter((side) => {
      const wasPulled = this.#pulled[side];
      this.#pulled[side] = Math.abs(brakes[side]) >= (wasPulled ? RELEASED : PULLED);
      return this.#pulled[side] && !wasPulled;
    });
  }
}
