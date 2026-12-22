// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Connectable } from '../slot';
import { SimConnection } from './connection';

/** Simulated device that provides several simulated parts over one connection. */
export class SimHub<P extends { [K in keyof P]: Connectable }> implements Connectable {
  readonly connection: SimConnection;

  constructor(
    kind: string,
    readonly parts: P,
  ) {
    const all = () => (Object.values(parts) as Connectable[]).map((p) => p.connection);
    this.connection = new SimConnection(
      kind,
      () => all().forEach((c) => void c.connect()),
      () => all().forEach((c) => c.disconnect()),
    );
  }
}
