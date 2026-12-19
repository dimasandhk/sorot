// Token bucket per client address. Keeps one visitor (or one script) from
// spending the whole TMDB or AniList quota.

export class RateLimiter {
  #buckets = new Map<string, { tokens: number; at: number }>();
  #capacity: number;
  #perSecond: number;
  #now: () => number;

  constructor(capacity = 60, perSecond = 2, now: () => number = Date.now) {
    this.#capacity = capacity;
    this.#perSecond = perSecond;
    this.#now = now;
  }

  /** Returns 0 when allowed, otherwise the number of seconds to wait. */
  take(client: string): number {
    const now = this.#now();
    const b = this.#buckets.get(client) ?? { tokens: this.#capacity, at: now };
    b.tokens = Math.min(this.#capacity, b.tokens + ((now - b.at) / 1000) * this.#perSecond);
    b.at = now;
    this.#buckets.set(client, b);
    if (this.#buckets.size > 5000) this.#sweep(now);
    if (b.tokens < 1) return Math.ceil((1 - b.tokens) / this.#perSecond);
    b.tokens -= 1;
    return 0;
  }

  #sweep(now: number): void {
    const full = (this.#capacity / this.#perSecond) * 1000;
    for (const [k, b] of this.#buckets) if (now - b.at > full) this.#buckets.delete(k);
  }
}
