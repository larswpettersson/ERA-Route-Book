import type { CacheStore } from './era.ts';

const DB_NAME = 'era-route-book';
const STORE = 'cache';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = op(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

/** Cache files kept in this browser's IndexedDB (written by "Refresh from ERA" on static hosting). */
export const indexedDbStore: CacheStore & { clear(): Promise<void>; names(): Promise<string[]> } = {
  label: 'this browser (IndexedDB)',
  async read(name) {
    try {
      const v = await run<unknown>('readonly', (s) => s.get(name));
      return typeof v === 'string' ? v : null;
    } catch {
      return null;
    }
  },
  async write(name, text) {
    await run('readwrite', (s) => s.put(text, name));
  },
  async clear() {
    await run('readwrite', (s) => s.clear());
  },
  async names() {
    try {
      return (await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys())).map(String);
    } catch {
      return [];
    }
  },
};

/**
 * Reads the local copy first and falls back to the published files. Writes go to the published location when
 * that is writable (dev/preview server) and to the local copy otherwise (GitHub Pages).
 */
export function layeredStore(local: CacheStore, published: CacheStore): CacheStore {
  return {
    label: `${published.label} + ${local.label}`,
    async read(name) {
      return (await local.read(name)) ?? published.read(name);
    },
    async write(name, text) {
      try {
        await published.write(name, text);
      } catch {
        await local.write(name, text);
      }
    },
  };
}
