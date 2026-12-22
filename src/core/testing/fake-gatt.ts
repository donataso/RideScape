// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { vi } from 'vitest';

export class FakeCharacteristic {
  value?: DataView;
  oncharacteristicvaluechanged: ((ev: Event) => void) | null = null;
  onWrite?: (bytes: Uint8Array) => void;
  properties = { write: true, writeWithoutResponse: true };

  onRead?: () => void;

  async readValue(): Promise<DataView> {
    this.onRead?.();
    return this.value ?? new DataView(new ArrayBuffer(0));
  }

  async startNotifications(): Promise<this> {
    return this;
  }

  async writeValueWithResponse(data: BufferSource): Promise<void> {
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
      : new Uint8Array(data).slice();
    this.onWrite?.(bytes);
  }

  writeValueWithoutResponse(data: BufferSource): Promise<void> {
    return this.writeValueWithResponse(data);
  }

  notify(bytes: number[]): void {
    this.value = new DataView(Uint8Array.from(bytes).buffer);
    this.oncharacteristicvaluechanged?.(new Event('characteristicvaluechanged'));
  }
}

export type FakeServices = Record<string, Record<string, FakeCharacteristic>>;

let nextId = 1;

export function fakeDevice(services: FakeServices, id = `fake-${nextId++}`, name = 'Fake') {
  const server = {
    connected: true,
    async getPrimaryService(uuid: string) {
      const chars = services[uuid];
      if (!chars) {
throw new Error(`No service ${uuid}`);
}
      return {
        async getCharacteristic(c: string) {
          const ch = chars[c];
          if (!ch) {
throw new Error(`No characteristic ${c}`);
}
          return ch;
        },
      };
    },
  };
  const listeners = new Set<() => void>();
  const device = {
    id,
    name,
    addEventListener: (_type: string, l: () => void) => listeners.add(l),
    removeEventListener: (_type: string, l: () => void) => listeners.delete(l),
    gatt: {
      async connect() {
        return server;
      },
      disconnect() {
        for (const l of [...listeners]) {
l();
}
      },
    },
  };
  return device;
}

export function stubBluetooth(...devices: ReturnType<typeof fakeDevice>[]): void {
  vi.stubGlobal('navigator', {
    bluetooth: {
      requestDevice: async () => devices[0],
      getDevices: async () => devices,
    },
  });
}

export const view = (...bytes: number[]) => new DataView(Uint8Array.from(bytes).buffer);
