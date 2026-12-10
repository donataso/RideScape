// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Keeps the screen on while wanted. The browser drops the lock when the page is hidden; it is taken again on return. */
export class ScreenWakeLock {
  #wanted = false;
  #busy = false;
  #sentinel?: WakeLockSentinel;

  constructor() {
    document.addEventListener('visibilitychange', () => void this.#sync());
  }

  get held(): boolean {
    return !!this.#sentinel;
  }

  set(wanted: boolean): Promise<void> {
    this.#wanted = wanted;
    return this.#sync();
  }

  async #sync(): Promise<void> {
    if (this.#busy) {
return;
}
    this.#busy = true;
    try {
      while (true) {
        const want = this.#wanted && document.visibilityState === 'visible';
        if (want && !this.#sentinel && navigator.wakeLock) {
          const sentinel = await navigator.wakeLock.request('screen');
          sentinel.addEventListener('release', () => {
            if (this.#sentinel === sentinel) {
this.#sentinel = undefined;
}
          });
          this.#sentinel = sentinel;
        } else if (!this.#wanted && this.#sentinel) {
          const sentinel = this.#sentinel;
          this.#sentinel = undefined;
          await sentinel.release();
        } else {
          return;
        }
      }
    } catch {
      // not allowed (e.g. battery saver)
    } finally {
      this.#busy = false;
    }
  }
}
