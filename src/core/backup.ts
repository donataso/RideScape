// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

export type ImportMode = 'replace' | 'merge' | 'skip';

export interface Entry {
  key: IDBValidKey;
  value: unknown;
}

/** Entries per object store. */
export type Dataset = Record<string, Entry[]>;

const APP = 'ridescape';
const VERSION = 1;

interface BackupFile {
  app: typeof APP;
  version: number;
  database: string;
  stores: Dataset;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
}
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
bytes[i] = binary.charCodeAt(i);
}
  return bytes;
}

const isBytes = (v: unknown): v is { $bytes: string } =>
  typeof v === 'object' && v !== null && Object.keys(v).length === 1 && typeof (v as { $bytes?: unknown }).$bytes === 'string';

export function encodeBackup(database: string, stores: Dataset): string {
  const file: BackupFile = { app: APP, version: VERSION, database, stores };
  return JSON.stringify(file, (_, v) => (v instanceof Uint8Array ? { $bytes: toBase64(v) } : v));
}

/** Throws when the text is not a backup of `database`. */
export function decodeBackup(database: string, text: string): Dataset {
  let file: Partial<BackupFile>;
  try {
    file = JSON.parse(text, (_, v) => (isBytes(v) ? fromBase64(v.$bytes) : v));
  } catch {
    throw new Error('Backup file is not valid JSON');
  }
  if (file?.app !== APP || typeof file.stores !== 'object' || file.stores === null) {
throw new Error('Not a RideScape backup file');
}
  if (file.version !== VERSION) {
throw new Error(`Unsupported backup version ${file.version}`);
}
  if (file.database !== database) {
throw new Error(`This is a ${file.database} backup, not ${database}`);
}
  for (const [name, entries] of Object.entries(file.stores)) {
    if (!Array.isArray(entries) || entries.some((e) => typeof e !== 'object' || e === null || !('key' in e) || !('value' in e))) {
throw new Error(`Backup data for ${name} is broken`);
}
  }
  return file.stores;
}

export const backupFileName = (database: string, nowMs: number) =>
  `${APP}-${database}-${new Date(nowMs).toISOString().slice(0, 10)}.json`;
