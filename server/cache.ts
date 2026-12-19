// In-memory cache with three useful properties:
//  - identical requests in flight share one upstream call
//  - stale entries are served immediately while they refresh in the background
//  - if a refresh fails, the stale copy keeps working

interface Entry {
  value: unknown;
  freshUntil: number;
  staleUntil: number;
}

/** Seconds, or a function of the result (incomplete results should expire sooner). */
export type Ttl<T> = number | ((value: T) => number);
export type CacheState = 'HIT' | 'STALE' | 'MISS';

export class Cache {
  #entries = new Map<string, Entry>();
  #inflight = new Map<string, Promise<unknown>>();
  #max: number;
  #now: () => number;

  constructor(max = 500, now: () => number = Date.now) {
    this.#max = max;
    this.#now = now;
  }

  async get<T>(key: string, ttlSec: Ttl<T>, load: () => Promise<T>): Promise<{ value: T; state: CacheState }> {
    const now = this.#now();
    const hit = this.#entries.get(key);
    if (hit && now < hit.freshUntil) {
      this.#touch(key, hit);
      return { value: hit.value as T, state: 'HIT' };
    }
    if (hit && now < hit.staleUntil) {
      this.#touch(key, hit);
      this.#load(key, ttlSec, load).catch(() => {});
      return { value: hit.value as T, state: 'STALE' };
    }
    return { value: await this.#load(key, ttlSec, load), state: 'MISS' };
  }

  get size(): number {
    return this.#entries.size;
  }

  #touch(key: string, entry: Entry): void {
    this.#entries.delete(key);
    this.#entries.set(key, entry);
  }

  #load<T>(key: string, ttlSec: Ttl<T>, load: () => Promise<T>): Promise<T> {
    const running = this.#inflight.get(key);
    if (running) return running as Promise<T>;
    const job = load()
      .then((value) => {
        const now = this.#now();
        const ttl = typeof ttlSec === 'function' ? ttlSec(value) : ttlSec;
        this.#entries.delete(key);
        this.#entries.set(key, { value, freshUntil: now + ttl * 1000, staleUntil: now + ttl * 12_000 });
        while (this.#entries.size > this.#max) this.#entries.delete(this.#entries.keys().next().value!);
        return value;
      })
      .finally(() => this.#inflight.delete(key));
    this.#inflight.set(key, job);
    return job;
  }
}
