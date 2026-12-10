// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

const KEY = 'activeSims';

/** Slots that use their simulator, kept across a page reload. */
export class SimSession {
  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | undefined) {}

  active(): string[] {
    try {
      const value: unknown = JSON.parse(this.storage?.getItem(KEY) ?? '[]');
      return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  }

  set(slot: string, on: boolean): void {
    const slots = this.active().filter((s) => s !== slot);
    if (on) {
slots.push(slot);
}
    try {
      this.storage?.setItem(KEY, JSON.stringify(slots));
    } catch {
      // Storage blocked: sims are not restored.
    }
  }
}
