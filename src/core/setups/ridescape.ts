// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BleConnection } from '../ble';
import type { Controller, HeartRateSource, Trainer } from '../device';
import { FtmsTrainer } from '../ftms';
import { HeartRateMonitor } from '../hrs';
import { LinkedConnection, partOf, type SetupDevice, type SetupType } from '../setup';
import { Signal } from '../signal';
import { SimHub } from '../sim/hub';
import { DeviceSlot, type Connectable } from '../slot';
import { BUTTON_BITS, KeypadEvents, type Keypad, type RideSide } from '../zwift-ride';
import { RideScapeRides } from './ridescape-rides';

const proxyUuid = (n: number) => `8560000${n}-594e-4c38-812c-69ca458fbf03`;
export const PROXY_SERVICE = proxyUuid(1);
export const STATUS_CHAR = proxyUuid(2);
export const KEYPAD_CHAR = proxyUuid(3);
export const SETTINGS_CHAR = proxyUuid(4);
export const PAIRED_CHAR = proxyUuid(5);
export const PAIRING_CHAR = proxyUuid(6);
export const RIDES_CHAR = proxyUuid(7);

export const LINK_BITS = { trainer: 0x01, hrm: 0x02, left: 0x04, right: 0x08 } as const;
export type Link = keyof typeof LINK_BITS;

/** Firmware slot order. */
export const PAIR_SLOTS: readonly Link[] = ['trainer', 'hrm', 'left', 'right'];
export const SETTINGS_AUTOCONNECT = 0x01;
export const ANT_ANY_STRAP = 0;
export const PAIRING_OP = { scan: 0x01, stop: 0x02, select: 0x03, forget: 0x04, scanEnded: 0xff } as const;
const ADDR_SIZE = 6;

export const KEYPAD_SIDES: readonly RideSide[] = ['left', 'right'];
const ALL_BUTTONS = Object.values(BUTTON_BITS).reduce((m, b) => m | b, 0);

export function parseLinks(v: DataView): Record<Link, boolean> {
  const bits = v.byteLength ? v.getUint8(0) : 0;
  return {
    trainer: !!(bits & LINK_BITS.trainer),
    hrm: !!(bits & LINK_BITS.hrm),
    left: !!(bits & LINK_BITS.left),
    right: !!(bits & LINK_BITS.right),
  };
}

/** Side, button bits (1 = pressed), left and right brake. Undefined if malformed. */
export function parseProxyKeypad(v: DataView): { side: RideSide; keypad: Keypad } | undefined {
  const side = v.byteLength >= 7 ? KEYPAD_SIDES[v.getUint8(0)] : undefined;
  if (!side) {
    return undefined;
  }
  const clamp = (n: number) => Math.max(-100, Math.min(100, n));
  return {
    side,
    keypad: {
      buttons: v.getUint32(1, true) & ALL_BUTTONS,
      brakes: { left: clamp(v.getInt8(5)), right: clamp(v.getInt8(6)) },
    },
  };
}

export interface DeviceSettings {
  autoConnect: boolean;
  /** ANT+ HR device number, ANT_ANY_STRAP for any. */
  antHr: number;
  /** Device number of the strap in use, 0 for none. */
  antHrInUse: number;
  /** In mAh, 0 for unknown. */
  batteryCapacity: number;
}

type WritableSettings = Omit<DeviceSettings, 'antHrInUse'>;

export interface BleAddress {
  type: number;
  /** Most significant byte first, e.g. "C1:02:03:04:05:06". */
  address: string;
}

export interface PairedDevice {
  slot: Link;
  device?: BleAddress & { name: string };
}

export interface ScanResult extends BleAddress {
  slot: Link;
  rssi: number;
  name: string;
}

const utf8 = new TextDecoder();

function readAddress(v: DataView, offset: number): BleAddress {
  const bytes: string[] = [];
  for (let i = ADDR_SIZE - 1; i >= 0; i--) {
    bytes.push(v.getUint8(offset + 1 + i).toString(16).padStart(2, '0').toUpperCase());
  }
  return { type: v.getUint8(offset), address: bytes.join(':') };
}

function writeAddress({ type, address }: BleAddress): number[] {
  const bytes = address.split(':').map((b) => parseInt(b, 16));
  if (bytes.length !== ADDR_SIZE || bytes.some((b) => !(b >= 0 && b <= 0xff))) {
    throw new Error(`Bad address ${address}`);
  }
  return [type, ...bytes.reverse()];
}

const readText = (v: DataView, offset: number, length: number) =>
  utf8.decode(new Uint8Array(v.buffer, v.byteOffset + offset, Math.max(0, Math.min(length, v.byteLength - offset))));

export function parseSettings(v: DataView): DeviceSettings | undefined {
  if (v.byteLength < 7) {
    return undefined;
  }
  return {
    autoConnect: !!(v.getUint8(0) & SETTINGS_AUTOCONNECT),
    antHr: v.getUint16(1, true),
    antHrInUse: v.getUint16(3, true),
    batteryCapacity: v.getUint16(5, true),
  };
}

export function encodeSettings({ autoConnect, antHr, batteryCapacity }: WritableSettings): Uint8Array {
  return Uint8Array.of(autoConnect ? SETTINGS_AUTOCONNECT : 0, antHr & 0xff, antHr >> 8, 0, 0, batteryCapacity & 0xff, batteryCapacity >> 8);
}

/** Records of slot, address and name. A zero address means none. */
export function parsePaired(v: DataView): PairedDevice[] {
  const records: PairedDevice[] = [];
  let offset = 0;
  while (offset + 2 + ADDR_SIZE + 1 <= v.byteLength) {
    const slot = PAIR_SLOTS[v.getUint8(offset)];
    const address = readAddress(v, offset + 1);
    const nameLength = v.getUint8(offset + 1 + 1 + ADDR_SIZE);
    const nameOffset = offset + 2 + ADDR_SIZE + 1;
    const name = readText(v, nameOffset, nameLength);
    offset = nameOffset + nameLength;
    if (!slot) {
      continue;
    }
    const saved = address.address !== '00:00:00:00:00:00';
    records.push(saved ? { slot, device: { ...address, name } } : { slot });
  }
  return records;
}

/** A scan result, 'ended', or undefined if malformed. */
export function parsePairingEvent(v: DataView): ScanResult | 'ended' | undefined {
  if (v.byteLength === 1 && v.getUint8(0) === PAIRING_OP.scanEnded) {
    return 'ended';
  }
  const slot = v.byteLength >= 2 + 1 + ADDR_SIZE ? PAIR_SLOTS[v.getUint8(0)] : undefined;
  if (!slot) {
    return undefined;
  }
  const nameOffset = 2 + 1 + ADDR_SIZE;
  return { slot, rssi: v.getInt8(1), ...readAddress(v, 2), name: readText(v, nameOffset, v.byteLength - nameOffset) };
}

const slotIndex = (slot: Link) => PAIR_SLOTS.indexOf(slot);

export const encodeScan = (slot: Link) => Uint8Array.of(PAIRING_OP.scan, slotIndex(slot));
export const encodeStopScan = () => Uint8Array.of(PAIRING_OP.stop);
export const encodeSelect = (slot: Link, address: BleAddress) => Uint8Array.of(PAIRING_OP.select, slotIndex(slot), ...writeAddress(address));
export const encodeForget = (slot: Link) => Uint8Array.of(PAIRING_OP.forget, slotIndex(slot));

const noPaired = (): Record<Link, PairedDevice> => ({ trainer: { slot: 'trainer' }, hrm: { slot: 'hrm' }, left: { slot: 'left' }, right: { slot: 'right' } });

/** Settings, pairing and stored rides of the RideScape device. */
export class RideScapeConfig {
  readonly changed = new Signal<void>();
  readonly scanResult = new Signal<ScanResult>();
  readonly scanEnded = new Signal<void>();
  readonly rides = new RideScapeRides();
  #settings?: DeviceSettings;
  #paired = noPaired();
  #settingsChar?: BluetoothRemoteGATTCharacteristic;
  #pairingChar?: BluetoothRemoteGATTCharacteristic;

  get settings(): DeviceSettings | undefined {
    return this.#settings;
  }

  get paired(): PairedDevice[] {
    return PAIR_SLOTS.map((slot) => this.#paired[slot]);
  }

  async attach(service: BluetoothRemoteGATTService): Promise<void> {
    const settings = await service.getCharacteristic(SETTINGS_CHAR);
    const paired = await service.getCharacteristic(PAIRED_CHAR);
    const pairing = await service.getCharacteristic(PAIRING_CHAR);

    settings.oncharacteristicvaluechanged = () => settings.value && this.#applySettings(settings.value);
    await settings.startNotifications();
    this.#applySettings(await settings.readValue());

    paired.oncharacteristicvaluechanged = () => paired.value && this.#applyPaired(paired.value);
    await paired.startNotifications();
    this.#paired = noPaired();
    this.#applyPaired(await paired.readValue());

    pairing.oncharacteristicvaluechanged = () => {
      const event = pairing.value && parsePairingEvent(pairing.value);
      if (event === 'ended') {
        this.scanEnded.emit();
      } else if (event) {
        this.scanResult.emit(event);
      }
    };
    await pairing.startNotifications();
    await this.rides.attach(await service.getCharacteristic(RIDES_CHAR));

    this.#settingsChar = settings;
    this.#pairingChar = pairing;
  }

  detach(): void {
    this.rides.detach();
    this.#settingsChar = undefined;
    this.#pairingChar = undefined;
    this.#settings = undefined;
    this.#paired = noPaired();
    this.scanEnded.emit();
    this.changed.emit();
  }

  setSettings(settings: WritableSettings): Promise<void> {
    return this.#write(this.#settingsChar, encodeSettings(settings));
  }

  startScan(slot: Link): Promise<void> {
    return this.#write(this.#pairingChar, encodeScan(slot));
  }

  stopScan(): Promise<void> {
    return this.#write(this.#pairingChar, encodeStopScan());
  }

  select(slot: Link, address: BleAddress): Promise<void> {
    return this.#write(this.#pairingChar, encodeSelect(slot, address));
  }

  forget(slot: Link): Promise<void> {
    return this.#write(this.#pairingChar, encodeForget(slot));
  }

  async #write(char: BluetoothRemoteGATTCharacteristic | undefined, bytes: Uint8Array): Promise<void> {
    if (!char) {
      throw new Error('RideScape is not connected');
    }
    await char.writeValueWithResponse(bytes);
  }

  #applySettings(v: DataView): void {
    const settings = parseSettings(v);
    if (settings) {
      this.#settings = settings;
      this.changed.emit();
    }
  }

  #applyPaired(v: DataView): void {
    for (const record of parsePaired(v)) {
      this.#paired[record.slot] = record;
    }
    this.changed.emit();
  }
}

export interface RideScapeParts {
  trainer: Trainer;
  hrm: HeartRateSource;
  left: Controller;
  right: Controller;
}

interface Hub extends Connectable {
  readonly parts: RideScapeParts;
  /** Undefined for the simulator. */
  readonly config?: RideScapeConfig;
}

class ProxyController implements Controller {
  readonly #keypad = new KeypadEvents();
  readonly buttons = this.#keypad.buttons;
  readonly brakes = this.#keypad.brakes;

  constructor(readonly connection: LinkedConnection) {
    connection.status.on((s) => s === 'disconnected' && this.#keypad.release());
  }

  update(keypad: Keypad): void {
    this.#keypad.update(keypad);
  }
}

/** RideScape device as a proxy: FTMS, HRS and the controllers over one connection. */
export class RideScapeDevice implements Hub {
  readonly connection = new BleConnection(
    { filters: [{ services: [PROXY_SERVICE] }], optionalServices: ['fitness_machine', 'heart_rate'] },
    (server) => this.#setup(server),
  );
  readonly #links: Record<Link, LinkedConnection> = {
    trainer: new LinkedConnection(this.connection),
    hrm: new LinkedConnection(this.connection),
    left: new LinkedConnection(this.connection),
    right: new LinkedConnection(this.connection),
  };
  readonly config = new RideScapeConfig();
  readonly #ftms = new FtmsTrainer(this.connection);
  readonly #hrs = new HeartRateMonitor(this.connection);
  readonly #controllers = { left: new ProxyController(this.#links.left), right: new ProxyController(this.#links.right) };
  readonly parts: RideScapeParts = {
    trainer: {
      connection: this.#links.trainer,
      data: this.#ftms.data,
      error: this.#ftms.error,
      setGrade: (percent) => this.#ftms.setGrade(percent),
      setWheelCircumference: (mm) => this.#ftms.setWheelCircumference(mm),
    },
    hrm: { connection: this.#links.hrm, heartRate: this.#hrs.heartRate },
    left: this.#controllers.left,
    right: this.#controllers.right,
  };

  constructor() {
    this.connection.status.on((s) => s === 'disconnected' && this.config.detach());
  }

  async #setup(server: BluetoothRemoteGATTServer): Promise<void> {
    const service = await server.getPrimaryService(PROXY_SERVICE);
    const status = await service.getCharacteristic(STATUS_CHAR);
    this.#applyLinks(await status.readValue());
    status.oncharacteristicvaluechanged = () => status.value && this.#applyLinks(status.value);
    await status.startNotifications();

    const keypad = await service.getCharacteristic(KEYPAD_CHAR);
    keypad.oncharacteristicvaluechanged = () => {
      const message = keypad.value && parseProxyKeypad(keypad.value);
      if (message) {
        this.#controllers[message.side].update(message.keypad);
      }
    };
    await keypad.startNotifications();

    await this.config.attach(service);
    await this.#ftms.attach(server);
    await this.#hrs.attach(server);
  }

  #applyLinks(v: DataView): void {
    const links = parseLinks(v);
    for (const link of Object.keys(links) as Link[]) {
      this.#links[link].linked = links[link];
    }
  }
}

/** The real device's config if the device is a RideScape. */
export function rideScapeConfigOf(device: SetupDevice): RideScapeConfig | undefined {
  const real = device.slot.real;
  return real instanceof RideScapeDevice ? real.config : undefined;
}

export const rideScape: SetupType = {
  id: 'ridescape',
  name: 'RideScape device',
  create(sims) {
    const sim = new SimHub('RideScape', { trainer: sims.trainer, hrm: sims.heartRate, left: sims.left, right: sims.right });
    const device = {
      key: 'ridescape',
      title: 'RideScape',
      kind: 'hub',
      hasSettings: true,
      slot: new DeviceSlot<Hub>(new RideScapeDevice(), sim),
    } as const;
    return {
      devices: [device],
      trainer: partOf('Trainer', device, (d) => d.parts.trainer),
      hrm: partOf('Heart rate', device, (d) => d.parts.hrm),
      controllers: [partOf('Ride left', device, (d) => d.parts.left), partOf('Ride right', device, (d) => d.parts.right)],
    };
  },
};
