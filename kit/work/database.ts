// What is too large for `store.ts`, or not a text: pictures, models, whole works. Values
// are kept as they are, typed arrays and all. Every program has a database of its own.

export interface Store {
  /**
   * Rejects when the browser keeps nothing: switched off, or the disk is full. What is `beside`
   * it, by its keys, is kept with it or not at all.
   */
  keep: (key: string, value: unknown, beside?: Readonly<Record<string, unknown>>) => Promise<void>;
  /** Undefined when nothing was kept, or nothing can be read. */
  kept: (key: string) => Promise<unknown>;
  /** The same, but rejects when nothing can be read: so that it is not taken for nothing there. */
  read?: (key: string) => Promise<unknown>;
}

const TABLE = "work";

export function browserStore(program: string): Store {
  let opened: Promise<IDBDatabase> | undefined;
  const database = () =>
    (opened ??= new Promise<IDBDatabase>((done, failed) => {
      const ask = indexedDB.open(program, 1);
      ask.onupgradeneeded = () => {
        ask.result.createObjectStore(TABLE);
      };
      ask.onsuccess = () => {
        // The browser may take it away, for example when the user deletes the data of the site.
        ask.result.onclose = () => (opened = undefined);
        done(ask.result);
      };
      ask.onerror = () => {
        opened = undefined;
        failed(new Error("no storage"));
      };
    }).catch((e: unknown) => {
      opened = undefined;
      throw e;
    }));
  const read = async (key: string) => {
    const db = await database();
    return await new Promise<unknown>((done, failed) => {
      const ask = db.transaction(TABLE).objectStore(TABLE).get(key);
      ask.onsuccess = () => {
        done(ask.result);
      };
      ask.onerror = () => {
        failed(new Error("not read"));
      };
    });
  };
  return {
    read,
    keep: async (key, value, beside = {}) => {
      const db = await database();
      await new Promise<void>((done, failed) => {
        const t = db.transaction(TABLE, "readwrite");
        t.oncomplete = () => {
          done();
        };
        // A full disk shows only at the end, as an abort without an error before it.
        t.onerror = t.onabort = () => {
          failed(new Error("not kept"));
        };
        const table = t.objectStore(TABLE);
        table.put(value, key);
        for (const [other, its] of Object.entries(beside)) table.put(its, other);
        // At once, as the page may be closed the next moment.
        t.commit();
      });
    },
    kept: async (key) => {
      try {
        return await read(key);
      } catch {
        return undefined;
      }
    },
  };
}
