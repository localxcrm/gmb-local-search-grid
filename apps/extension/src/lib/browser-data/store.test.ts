import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import type { Snapshot } from '../messaging/browser-data-messages';
import { createBrowserDataStore, createMemoryBrowserDataStore } from './store';

const snapshot = (id: string, kind: Snapshot['kind'], placeKey: string, savedAt: number) =>
  ({
    id,
    kind,
    savedAt,
    place: { name: placeKey },
    placeKey,
    url: 'https://www.google.com/maps/place/x',
    count: 1,
    ...(kind === 'reviews' ? { reviews: [] } : { posts: [] }),
  }) as unknown as Snapshot;

const SNAPSHOTS = [
  snapshot('r1', 'reviews', 'cid:1', 10),
  snapshot('p1', 'posts', 'cid:1', 20),
  snapshot('r2', 'reviews', 'cid:2', 30),
  snapshot('p2', 'posts', 'cid:2', 40),
  snapshot('r3', 'reviews', 'cid:1', 50),
];

describe('saved sets of reviews and updates', () => {
  it.each([
    ['IndexedDB', () => createBrowserDataStore({ indexedDB: new IDBFactory(), IDBKeyRange })],
    ['memory', () => createMemoryBrowserDataStore()],
  ])('lists by kind, by place and by both, newest first, without items (%s)', async (_, make) => {
    const store = make();
    for (const s of SNAPSHOTS) await store.putSnapshot(s);
    const ids = async (filter?: Parameters<typeof store.listSnapshots>[0]) =>
      (await store.listSnapshots(filter)).map((s) => s.id);

    expect(await ids()).toEqual(['r3', 'p2', 'r2', 'p1', 'r1']);
    expect(await ids({ kind: 'reviews' })).toEqual(['r3', 'r2', 'r1']);
    expect(await ids({ kind: 'posts' })).toEqual(['p2', 'p1']);
    expect(await ids({ placeKey: 'cid:1' })).toEqual(['r3', 'p1', 'r1']);
    expect(await ids({ kind: 'reviews', placeKey: 'cid:1' })).toEqual(['r3', 'r1']);
    expect(await ids({ kind: 'posts', placeKey: 'cid:9' })).toEqual([]);
    for (const s of await store.listSnapshots({ kind: 'reviews' })) {
      expect(s).not.toHaveProperty('reviews');
      expect(s).not.toHaveProperty('posts');
    }
  });
});
