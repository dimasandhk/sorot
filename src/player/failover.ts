// Decides which source to try next. No timers and no DOM in here: the player
// reports what happened and asks what to do.
import type { Source } from '../../shared/types.ts';

export type FailReason = 'timeout' | 'stalled' | 'network' | 'decode' | 'unsupported';

export const LIMITS = {
  /** Time allowed before the first frame shows. */
  startMs: 15_000,
  /** Time the picture may stay frozen while it should be playing. */
  stallMs: 10_000,
  /** A source that failed is skipped for this long, also on other titles' retries. */
  skipMs: 5 * 60_000,
};

export class SkipList {
  #until = new Map<string, number>();
  #now: () => number;
  constructor(now: () => number = Date.now) { this.#now = now; }
  fail(url: string): void { this.#until.set(url, this.#now() + LIMITS.skipMs); }
  has(url: string): boolean { return (this.#until.get(url) ?? 0) > this.#now(); }
  forget(url: string): void { this.#until.delete(url); }
}

/** First source worth trying. If every one is on the skip list, start over with the first. */
export function firstSource(sources: Source[], skip: SkipList, preferred?: string): string | null {
  const want = sources.find((s) => s.id === preferred && !skip.has(s.url));
  return (want ?? sources.find((s) => !skip.has(s.url)) ?? sources[0])?.id ?? null;
}

/** Next source after a failure, or null when all have been tried in this session. */
export function nextSource(sources: Source[], tried: ReadonlySet<string>, skip: SkipList): string | null {
  const left = sources.filter((s) => !tried.has(s.id));
  return (left.find((s) => !skip.has(s.url)) ?? left[0])?.id ?? null;
}
