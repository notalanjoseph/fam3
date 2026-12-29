/** Photos kept on this device: ones not yet saved, and copies of ones already downloaded. */
export interface PhotoCache {
  get(path: string): Promise<Blob | undefined>;
  set(path: string, photo: Blob): Promise<void>;
  clear(): Promise<void>;
}

const DATABASE = 'fam3.photos';
const STORE = 'photos';

function finish<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Uses the browser's database, or only memory where the database is unavailable. */
export class BrowserPhotoCache implements PhotoCache {
  readonly #memory = new Map<string, Blob>();
  #database: Promise<IDBDatabase> | undefined;

  async #store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
    if (!this.#database) {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      this.#database = finish(request);
    }
    return (await this.#database).transaction(STORE, mode).objectStore(STORE);
  }

  async get(path: string): Promise<Blob | undefined> {
    const held = this.#memory.get(path);
    if (held) return held;
    try {
      return await finish<Blob | undefined>((await this.#store('readonly')).get(path));
    } catch {
      return undefined;
    }
  }

  async set(path: string, photo: Blob): Promise<void> {
    this.#memory.set(path, photo);
    try {
      await finish((await this.#store('readwrite')).put(photo, path));
    } catch {
      // The copy in memory still works until the page closes.
    }
  }

  async clear(): Promise<void> {
    this.#memory.clear();
    try {
      await finish((await this.#store('readwrite')).clear());
    } catch {
      // Without a database there is nothing else to clear.
    }
  }
}
