// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Brakes, Button, ButtonEvent, Controller } from '../device';
import { Signal } from '../signal';
import { SimConnection } from './connection';

export type KeyMap = Readonly<Record<string, Button>>;

export const LEFT_KEYS: KeyMap = {
  KeyA: 'left',
  KeyW: 'up',
  KeyD: 'right',
  KeyS: 'down',
  KeyE: 'shiftUpLeft',
  KeyQ: 'shiftDownLeft',
  KeyR: 'powerUpLeft',
  KeyF: 'onOffLeft',
};

export const RIGHT_KEYS: KeyMap = {
  KeyJ: 'a',
  KeyK: 'b',
  KeyL: 'y',
  Semicolon: 'z',
  KeyO: 'shiftUpRight',
  KeyU: 'shiftDownRight',
  KeyP: 'powerUpRight',
  KeyH: 'onOffRight',
};

/** Keyboard as a controller. `KeyboardEvent.code`, so layout-independent. */
export class SimController implements Controller {
  readonly connection: SimConnection;
  readonly buttons = new Signal<ButtonEvent>();
  readonly brakes = new Signal<Brakes>();
  #held = new Set<Button>();

  constructor(
    kind: string,
    private readonly keys: KeyMap,
  ) {
    this.connection = new SimConnection(kind, () => this.#start(), () => this.#stop());
  }

  handleKey(code: string, pressed: boolean): void {
    const button = this.keys[code];
    if (!button || this.#held.has(button) === pressed) {
return;
}
    if (pressed) {
this.#held.add(button);
} else {
this.#held.delete(button);
}
    this.buttons.emit({ button, pressed });
  }

  #onKey = (e: KeyboardEvent) => this.handleKey(e.code, e.type === 'keydown');

  #start(): void {
    window.addEventListener('keydown', this.#onKey);
    window.addEventListener('keyup', this.#onKey);
  }

  #stop(): void {
    window.removeEventListener('keydown', this.#onKey);
    window.removeEventListener('keyup', this.#onKey);
    const held = [...this.#held];
    this.#held.clear();
    for (const button of held) {
this.buttons.emit({ button, pressed: false });
}
  }
}
