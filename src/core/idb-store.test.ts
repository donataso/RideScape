// RideScape - indoor bike trainer
// Copyright (C) 2026 Donatas Olsevičius
// SPDX-License-Identifier: AGPL-3.0-or-later

import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { Dataset } from './backup';
import { Database, IndexedDbStore, KeyedIndexedDbStore } from './idb-store';

let nextDb = 0;

const makeDatabase = () =>
  new Database(`test-${++nextDb}`, [
    { name: 'single' },
    { name: 'items', keyPath: 'id', indexes: ['n'] },
  ]);

const fill = async (db: Database) => {
  await new IndexedDbStore<{ v: number }>(db, 'single').save({ v: 1 });
  const items = new KeyedIndexedDbStore<{ id: string; n: number; bytes?: Uint8Array }>(db, 'items');
  await items.put({ id: 'a', n: 1, bytes: new Uint8Array([1, 2, 3]) });
  await items.put({ id: 'b', n: 2 });
};

const items = (data: Dataset) => data.items.map((e) => e.value as { id: string; n: number });

describe('Database', () => {
  it('dumps all stores with keys', async () => {
    const db = makeDatabase();
    await fill(db);
    const data = await db.dump();
    expect(data.single).toEqual([{ key: 'current', value: { v: 1 } }]);
    expect(data.items.map((e) => e.key)).toEqual(['a', 'b']);
    expect(items(data)[0]).toEqual({ id: 'a', n: 1, bytes: new Uint8Array([1, 2, 3]) });
  });

  it('replace clears every store first', async () => {
    const db = makeDatabase();
    await fill(db);
    await db.load({ items: [{ key: 'c', value: { id: 'c', n: 3 } }] }, 'replace');
    const data = await db.dump();
    expect(data.single).toEqual([]);
    expect(items(data)).toEqual([{ id: 'c', n: 3 }]);
  });

  it('merge overwrites items with the same id', async () => {
    const db = makeDatabase();
    await fill(db);
    await db.load(
      {
        single: [{ key: 'current', value: { v: 9 } }],
        items: [
          { key: 'a', value: { id: 'a', n: 10 } },
          { key: 'c', value: { id: 'c', n: 3 } },
        ],
      },
      'merge',
    );
    const data = await db.dump();
    expect(data.single[0].value).toEqual({ v: 9 });
    expect(items(data)).toEqual([{ id: 'a', n: 10 }, { id: 'b', n: 2 }, { id: 'c', n: 3 }]);
  });

  it('skip keeps items with an existing id', async () => {
    const db = makeDatabase();
    await fill(db);
    await db.load(
      {
        single: [{ key: 'current', value: { v: 9 } }],
        items: [
          { key: 'a', value: { id: 'a', n: 10 } },
          { key: 'c', value: { id: 'c', n: 3 } },
        ],
      },
      'skip',
    );
    const data = await db.dump();
    expect(data.single[0].value).toEqual({ v: 1 });
    expect(items(data).map((v) => v.id)).toEqual(['a', 'b', 'c']);
    expect(items(data)[0]).toMatchObject({ n: 1 });
  });

  it('round-trips a dump into another database', async () => {
    const source = makeDatabase();
    await fill(source);
    const target = makeDatabase();
    await target.load(await source.dump(), 'replace');
    expect(await target.dump()).toEqual(await source.dump());
  });

  it('rejects unknown stores and changes nothing', async () => {
    const db = makeDatabase();
    await fill(db);
    const before = await db.dump();
    await expect(db.load({ other: [] }, 'replace')).rejects.toThrow(/Unknown data: other/);
    expect(await db.dump()).toEqual(before);
  });

  it('changes nothing when a write fails', async () => {
    const db = makeDatabase();
    await fill(db);
    const before = await db.dump();
    await expect(db.load({ items: [{ key: 'x', value: { n: 5 } }] }, 'replace')).rejects.toBeDefined();
    expect(await db.dump()).toEqual(before);
  });

  it('keeps the index usable after import', async () => {
    const db = makeDatabase();
    await db.load({ items: [1, 3, 2].map((n) => ({ key: `i${n}`, value: { id: `i${n}`, n } })) }, 'replace');
    const page = await new KeyedIndexedDbStore<{ id: string; n: number }>(db, 'items').pageDescending('n', 3, 5);
    expect(page.map((v) => v.n)).toEqual([2, 1]);
  });
});
