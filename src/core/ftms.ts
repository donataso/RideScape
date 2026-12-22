// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BleConnection } from './ble';
import { DEFAULT_SIMULATION, type BikeData, type Connection, type Simulation, type Trainer } from './device';
import { Signal } from './signal';

const OP_REQUEST_CONTROL = 0x00;
const OP_START = 0x07;
const OP_SET_SIMULATION = 0x11;
const OP_SET_WHEEL_CIRCUMFERENCE = 0x12;
const OP_RESPONSE = 0x80;
const RESULT_SUCCESS = 0x01;
const COMMAND_TIMEOUT_MS = 3000;

/** Fields can come split over several notifications ("More Data" flag); merge them. */
export function parseIndoorBikeData(v: DataView): BikeData {
  const flags = v.getUint16(0, true);
  const has = (bit: number) => (flags & (1 << bit)) !== 0;
  const d: BikeData = {};
  let o = 2;
  if (!has(0)) {
 d.speedKmh = v.getUint16(o, true) / 100; o += 2; 
}
  if (has(1)) {
o += 2;
}
  if (has(2)) {
 d.cadenceRpm = v.getUint16(o, true) / 2; o += 2; 
}
  if (has(3)) {
o += 2;
}
  if (has(4)) {
 d.distanceM = v.getUint16(o, true) | (v.getUint8(o + 2) << 16); o += 3; 
}
  if (has(5)) {
 d.resistance = v.getInt16(o, true); o += 2; 
}
  if (has(6)) {
 d.powerW = v.getInt16(o, true); o += 2; 
}
  if (has(7)) {
o += 2;
}
  if (has(8)) {
o += 5;
}
  if (has(9)) {
 d.heartRate = v.getUint8(o); o += 1; 
}
  return d;
}

export function encodeSimulation(s: Simulation): Uint8Array<ArrayBuffer> {
  const v = new DataView(new ArrayBuffer(7));
  v.setUint8(0, OP_SET_SIMULATION);
  v.setInt16(1, Math.round(s.windSpeedMs * 1000), true);
  v.setInt16(3, Math.round(s.gradePercent * 100), true);
  v.setUint8(5, Math.round(s.crr * 10000));
  v.setUint8(6, Math.round(s.cwKgM * 100));
  return new Uint8Array(v.buffer);
}

export function encodeWheelCircumference(mm: number): Uint8Array<ArrayBuffer> {
  const v = new DataView(new ArrayBuffer(3));
  v.setUint8(0, OP_SET_WHEEL_CIRCUMFERENCE);
  v.setUint16(1, Math.max(0, Math.min(0xffff, Math.round(mm * 10))), true);
  return new Uint8Array(v.buffer);
}

export class FtmsTrainer implements Trainer {
  readonly connection: Connection;
  readonly data = new Signal<BikeData>();
  readonly error = new Signal<Error>();

  readonly simulation: Simulation = { ...DEFAULT_SIMULATION };
  #wheelCircumferenceMm?: number;

  #controlPoint?: BluetoothRemoteGATTCharacteristic;
  #pending?: { opcode: number; resolve: (result: number) => void };
  #queue: Promise<unknown> = Promise.resolve();
  #latest = new Map<number, Uint8Array<ArrayBuffer>>();
  #flushing = false;

  /** With a shared connection, its setup calls `attach`. */
  constructor(connection?: Connection) {
    this.connection = connection ?? new BleConnection({ filters: [{ services: ['fitness_machine'] }] }, (server) => this.attach(server));
  }

  setGrade(percent: number): void {
    this.simulation.gradePercent = percent;
    this.#sendLatest(encodeSimulation(this.simulation));
  }

  setWheelCircumference(mm: number): void {
    this.#wheelCircumferenceMm = mm;
    this.#sendLatest(encodeWheelCircumference(mm));
  }

  async attach(server: BluetoothRemoteGATTServer): Promise<void> {
    const service = await server.getPrimaryService('fitness_machine');

    const bikeData = await service.getCharacteristic('indoor_bike_data');
    bikeData.oncharacteristicvaluechanged = () => {
      if (bikeData.value) {
this.data.emit(parseIndoorBikeData(bikeData.value));
}
    };
    await bikeData.startNotifications();

    const cp = await service.getCharacteristic('fitness_machine_control_point');
    cp.oncharacteristicvaluechanged = () => cp.value && this.#onResponse(cp.value);
    await cp.startNotifications();
    this.#controlPoint = cp;
    this.#pending = undefined;

    await this.#command(Uint8Array.of(OP_REQUEST_CONTROL));
    await this.#command(Uint8Array.of(OP_START));
    if (this.#wheelCircumferenceMm !== undefined) {
      this.#latest.set(OP_SET_WHEEL_CIRCUMFERENCE, encodeWheelCircumference(this.#wheelCircumferenceMm));
    }
    this.#latest.set(OP_SET_SIMULATION, encodeSimulation(this.simulation));
    await this.#flush();
  }

  #sendLatest(bytes: Uint8Array<ArrayBuffer>): void {
    this.#latest.set(bytes[0], bytes);
    void this.#flush();
  }

  /** Latest value per opcode wins: while a write is in flight, newer values replace older ones. */
  async #flush(): Promise<void> {
    if (this.connection.state === 'disconnected' || this.#flushing) {
return;
}
    this.#flushing = true;
    try {
      for (const [opcode, bytes] of this.#latest) {
        this.#latest.delete(opcode);
        await this.#command(bytes);
      }
    } catch (e) {
      this.error.emit(e as Error);
    } finally {
      this.#flushing = false;
    }
  }

  #onResponse(v: DataView): void {
    if (v.getUint8(0) !== OP_RESPONSE || !this.#pending) {
return;
}
    if (v.getUint8(1) !== this.#pending.opcode) {
return;
}
    this.#pending.resolve(v.getUint8(2));
  }

  #command(bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    const run = this.#queue.then(() => this.#send(bytes));
    this.#queue = run.catch(() => undefined);
    return run;
  }

  async #send(bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    const cp = this.#controlPoint;
    if (!cp) {
throw new Error('Not connected');
}
    const opcode = bytes[0];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const response = new Promise<number>((resolve, reject) => {
      this.#pending = { opcode, resolve };
      timer = setTimeout(() => reject(new Error(`FTMS opcode 0x${opcode.toString(16)}: no response`)), COMMAND_TIMEOUT_MS);
    });
    try {
      await cp.writeValueWithResponse(bytes);
      const result = await response;
      if (result !== RESULT_SUCCESS) {
throw new Error(`FTMS opcode 0x${opcode.toString(16)}: result ${result}`);
}
    } finally {
      clearTimeout(timer);
      this.#pending = undefined;
    }
  }
}
