// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Dataset, ImportMode } from './backup';
import type { Keyed, KeyedStore } from './keyed-store';

export interface StoreSpec {
  name: string;
  keyPath?: string;
  indexes?: string[];
}

const KEY = 'current';

const settle = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
  });

export class Database {
  #db?: Promise<IDBDatabase | undefined>;

  constructor(
    readonly name: string,
    readonly stores: readonly StoreSpec[],
    private readonly version = 1,
  ) {}

  /** Resolves undefined when IndexedDB is missing or fails. */
  open(): Promise<IDBDatabase | undefined> {
    this.#db ??= new Promise((resolve) => {
      try {
        const request = indexedDB.open(this.name, this.version);
        request.onupgradeneeded = () => {
          const db = request.result;
          for (const spec of this.stores) {
            const store = db.objectStoreNames.contains(spec.name)
              ? request.transaction!.objectStore(spec.name)
              : db.createObjectStore(spec.name, spec.keyPath ? { keyPath: spec.keyPath } : undefined);
            for (const index of spec.indexes ?? []) {
if (!store.indexNames.contains(index)) {
store.createIndex(index, index);
}
}
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => resolve(undefined);
        request.onblocked = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
    return this.#db;
  }

  async #require(): Promise<IDBDatabase> {
    const db = await this.open();
    if (!db) {
throw new Error('Storage is not available');
}
    return db;
  }

  async dump(): Promise<Dataset> {
    const db = await this.#require();
    const tx = db.transaction(this.stores.map((s) => s.name));
    const entries = await Promise.all(
      this.stores.map(async ({ name }) => {
        const store = tx.objectStore(name);
        const [keys, values] = await Promise.all([settle(store.getAllKeys()), settle(store.getAll())]);
        return [name, keys.map((key, i) => ({ key, value: values[i] }))] as const;
      }),
    );
    return Object.fromEntries(entries);
  }

  /** All stores change in one transaction; on failure nothing changes. */
  async load(data: Dataset, mode: ImportMode): Promise<void> {
    const unknown = Object.keys(data).filter((name) => !this.stores.some((s) => s.name === name));
    if (unknown.length) {
throw new Error(`Unknown data: ${unknown.join(', ')}`);
}
    const db = await this.#require();
    const tx = db.transaction(this.stores.map((s) => s.name), 'readwrite');
    const finished = done(tx);
    finished.catch(() => {});
    try {
      for (const spec of this.stores) {
        const store = tx.objectStore(spec.name);
        if (mode === 'replace') {
store.clear();
}
        for (const { key, value } of data[spec.name] ?? []) {
          const outOfLineKey = spec.keyPath ? undefined : key;
          if (mode !== 'skip') {
            store.put(value, outOfLineKey);
            continue;
          }
          store.add(value, outOfLineKey).onerror = (e) => {
            if ((e.target as IDBRequest).error?.name !== 'ConstraintError') {
return;
}
            e.preventDefault();
            e.stopPropagation();
          };
        }
      }
    } catch (e) {
      tx.abort();
      throw e;
    }
    await finished;
  }
}

/** One value per object store. Missing or failing IndexedDB behaves as an empty store. */
export class IndexedDbStore<T> {
  constructor(
    private readonly db: Database,
    private readonly storeName: string,
  ) {}

  async #run<R>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<R>): Promise<R | undefined> {
    try {
      const db = await this.db.open();
      if (!db) {
return undefined;
}
      return await settle(op(db.transaction(this.storeName, mode).objectStore(this.storeName)));
    } catch {
      return undefined;
    }
  }

  load(): Promise<T | undefined> {
    return this.#run('readonly', (s) => s.get(KEY));
  }

  async save(value: T): Promise<void> {
    await this.#run('readwrite', (s) => s.put(value, KEY));
  }

  async clear(): Promise<void> {
    await this.#run('readwrite', (s) => s.delete(KEY));
  }
}

/** Values keyed by id. Reads fail as empty; writes throw so a failed save is not silent. */
export class KeyedIndexedDbStore<T extends Keyed> implements KeyedStore<T> {
  constructor(
    private readonly db: Database,
    private readonly storeName: string,
  ) {}

  async #run<R>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<R>): Promise<R> {
    const db = await this.db.open();
    if (!db) {
throw new Error('Storage is not available');
}
    return settle(op(db.transaction(this.storeName, mode).objectStore(this.storeName)));
  }

  async put(value: T): Promise<void> {
    await this.#run('readwrite', (s) => s.put(value));
  }

  async get(id: string): Promise<T | undefined> {
    try {
      return await this.#run('readonly', (s) => s.get(id));
    } catch {
      return undefined;
    }
  }

  async delete(id: string): Promise<void> {
    await this.#run('readwrite', (s) => s.delete(id));
  }

  async list(): Promise<T[]> {
    try {
      return await this.#run('readonly', (s) => s.getAll());
    } catch {
      return [];
    }
  }

  async pageDescending(field: keyof T & string, before: number | undefined, limit: number): Promise<T[]> {
    const db = await this.db.open();
    if (!db) {
return [];
}
    return new Promise((resolve) => {
      const values: T[] = [];
      try {
        const index = db.transaction(this.storeName).objectStore(this.storeName).index(field);
        const range = before === undefined ? undefined : IDBKeyRange.upperBound(before, true);
        const request = index.openCursor(range, 'prev');
        request.onsuccess = () => {
          const cursor = request.result;
          if (cursor && values.length < limit) {
            values.push(cursor.value);
            cursor.continue();
          } else {
resolve(values);
}
        };
        request.onerror = () => resolve(values);
      } catch {
        resolve(values);
      }
    });
  }
}
