import Dexie from 'dexie';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { createMemoryHistoryStore } from '@/test/history-store-memory';
import { makeScan } from '@/test/scan-fixture';
import { createHistoryModule } from '../background/history-setup';
import { createPageModules } from '../background/modules';
import { HISTORY_DB_NAME, createHistoryStore, facetsOf } from './db';
import { keywordKey, placeKey, type ScanRecord } from './schema';

const RANKS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const JOE = { name: 'Joe Pizza', cid: '42', lat: 40.71, lng: -73.99 };
const ANA = { name: 'Ana Pasta', cid: '77', lat: 40.72, lng: -73.98 };

/** Two places, three keywords; `c` and `d` come from the same run (same time). */
const SCANS: ScanRecord[] = [
  makeScan('a', 100, RANKS),
  makeScan('b', 200, RANKS, { keyword: 'Best  Pizza' }),
  makeScan('c', 300, RANKS, { place: ANA, keyword: 'pasta' }),
  makeScan('d', 300, RANKS, { place: ANA, keyword: 'pizza' }),
  // The newest scan of a place gives the name shown for it.
  makeScan('e', 400, RANKS, { place: { ...JOE, name: 'Joe Pizza NYC' } }),
];

const open = (idb = new IDBFactory()) => createHistoryStore({ indexedDB: idb, IDBKeyRange });

describe('history store indexes', () => {
  it('builds the filter lists from index keys, the same as from the scans themselves', async () => {
    const store = open();
    await store.putScans(SCANS);
    const facets = await store.listFacets!();
    expect(facets).toEqual({
      places: [
        { key: 'cid:42', name: 'Joe Pizza NYC' },
        { key: 'cid:77', name: 'Ana Pasta' },
      ],
      keywords: [
        { key: 'pizza', keyword: 'pizza' },
        { key: 'pasta', keyword: 'pasta' },
        { key: 'best pizza', keyword: 'Best  Pizza' },
      ],
    });
    expect(facets).toEqual(facetsOf(await store.listScans()));

    await store.deleteScan('e');
    expect((await store.listFacets!()).places).toEqual([
      { key: 'cid:77', name: 'Ana Pasta' },
      { key: 'cid:42', name: 'Joe Pizza' },
    ]);
    await store.clearScans();
    expect(await store.listFacets!()).toEqual({ places: [], keywords: [] });
  });

  it('reads the scans asked for and skips the ones that are gone', async () => {
    const store = open();
    await store.putScans(SCANS);
    expect((await store.getScans!(['d', 'gone', 'a'])).map((s) => s.id)).toEqual(['d', 'a']);
    expect(await store.getScans!([])).toEqual([]);
  });

  it('opens a database made by the previous version with its scans and jobs intact', async () => {
    const idb = new IDBFactory();
    const v1 = new Dexie(HISTORY_DB_NAME, { indexedDB: idb, IDBKeyRange });
    v1.version(1).stores({
      scans: 'id, createdAt, placeKey, keywordKey, [placeKey+keywordKey]',
      jobs: 'id, status, createdAt',
    });
    await v1.table('scans').bulkPut(
      SCANS.map((scan) => ({
        id: scan.id,
        createdAt: scan.createdAt,
        placeKey: placeKey(scan.place),
        keywordKey: keywordKey(scan.keyword),
        scan,
      })),
    );
    await v1.table('jobs').put({ id: 'j1', status: 'waiting', createdAt: 5, points: [] });
    v1.close();

    const store = open(idb);
    expect(await store.getScan('a')).toEqual(SCANS[0]);
    expect((await store.listScans()).map((s) => s.id)).toEqual(['e', 'c', 'd', 'b', 'a']);
    expect(
      (await store.listScans({ placeKey: 'cid:77', keywordKey: 'pizza' })).map((s) => s.id),
    ).toEqual(['d']);
    // Rows written before the index existed are in it.
    expect(await store.listFacets!()).toEqual(facetsOf(SCANS));
    expect(await store.getJob('j1')).toMatchObject({ id: 'j1', status: 'waiting' });
    expect((await store.listJobs(['waiting'], 5)).map((j) => j.id)).toEqual(['j1']);
  });
});

describe('history routes and what they read', () => {
  type Listed = { data: { scans: Array<{ id: string }>; facets: ReturnType<typeof facetsOf> } };

  async function setup(store = open()) {
    await store.putScans(SCANS);
    const listScans = vi.spyOn(store, 'listScans');
    const route = createPageModules([createHistoryModule({ store, now: () => 42 })]);
    const send = (msg: unknown) => route(msg) as Promise<unknown>;
    return { store, listScans, send };
  }

  it('filters through the index and still offers every place and keyword', async () => {
    const t = await setup();
    const listed = (await t.send({
      type: 'history/list',
      placeKey: 'cid:77',
      keywordKey: 'pizza',
    })) as Listed;
    expect(listed.data.scans.map((s) => s.id)).toEqual(['d']);
    expect(listed.data.scans[0]).not.toHaveProperty('points');
    expect(listed.data.facets).toEqual(facetsOf(SCANS));
    // One read, of the one matching scan; no unfiltered read.
    expect(t.listScans.mock.calls).toEqual([[{ placeKey: 'cid:77', keywordKey: 'pizza' }]]);

    const byPlace = (await t.send({ type: 'history/list', placeKey: 'cid:42' })) as Listed;
    expect(byPlace.data.scans.map((s) => s.id)).toEqual(['e', 'b', 'a']);
    const everything = (await t.send({ type: 'history/list' })) as Listed;
    expect(everything.data.scans.map((s) => s.id)).toEqual(['e', 'c', 'd', 'b', 'a']);
  });

  it('exports the chosen scans without reading the others', async () => {
    const t = await setup();
    const some = (await t.send({ type: 'history/export', ids: ['a', 'd', 'a', 'gone'] })) as {
      data: { scans: ScanRecord[] };
    };
    expect(some.data.scans.map((s) => s.id)).toEqual(['a', 'd']);
    expect(t.listScans).not.toHaveBeenCalled();
    const all = (await t.send({ type: 'history/export' })) as { data: { scans: ScanRecord[] } };
    expect(all.data.scans).toHaveLength(SCANS.length);
  });

  it('answers the same from a store without the new methods', async () => {
    const dexie = await setup();
    const memory = await setup(createMemoryHistoryStore());
    for (const msg of [
      { type: 'history/list', placeKey: 'cid:42' },
      { type: 'history/list', keywordKey: 'pasta' },
      { type: 'history/export', ids: ['b', 'e'] },
    ]) {
      expect(await memory.send(msg)).toEqual(await dexie.send(msg));
    }
  });
});
