// Watch history rules, kept free of React and storage so they can be tested.
import type { Card } from '../../shared/types.ts';

export interface EpisodeMark { time: number; duration: number; done: boolean; at: number }
export interface HistoryEntry {
  card: Card;
  /** The film, or the episode to continue with. */
  season?: number;
  episode?: number;
  time: number;
  duration: number;
  done: boolean;
  at: number;
  episodes?: Record<string, EpisodeMark>;
}
export type History = Record<string, HistoryEntry>;

export const FINISHED = 0.92;
export const RESUME_AFTER = 15;
export const MAX_TITLES = 200;
export const MAX_AGE = 180 * 864e5;

export const titleKey = (c: { kind: string; id: string }): string => `${c.kind}:${c.id}`;
export const episodeKey = (season: number, episode: number): string => `${season}x${episode}`;

export interface Report { card: Card; season?: number; episode?: number; time: number; duration: number; next?: { season: number; episode: number } }

export function record(history: History, r: Report, now: number): History {
  if (!(r.duration > 0) || !Number.isFinite(r.time)) return history;
  const key = titleKey(r.card);
  const previous = history[key];
  const done = r.time / r.duration >= FINISHED;
  const { overview: _unused, ...card } = r.card;
  const entry: HistoryEntry = { card, season: r.season, episode: r.episode, time: r.time, duration: r.duration, done, at: now, episodes: previous?.episodes };
  if (r.season !== undefined && r.episode !== undefined) {
    entry.episodes = { ...previous?.episodes, [episodeKey(r.season, r.episode)]: { time: r.time, duration: r.duration, done, at: now } };
    // A finished episode moves "continue watching" on to the next one.
    if (done && r.next) {
      const mark = entry.episodes[episodeKey(r.next.season, r.next.episode)];
      Object.assign(entry, { season: r.next.season, episode: r.next.episode, time: mark && !mark.done ? mark.time : 0, duration: mark?.duration ?? 0, done: false });
    }
  }
  return prune({ ...history, [key]: entry }, now);
}

export function prune(history: History, now: number): History {
  const kept = Object.entries(history).filter(([, e]) => now - e.at < MAX_AGE).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_TITLES);
  return kept.length === Object.keys(history).length ? history : Object.fromEntries(kept);
}

/** Where to start playing: 0 when barely started or already finished. */
export function resumeTime(entry: HistoryEntry | undefined, season?: number, episode?: number): number {
  const mark = season !== undefined && episode !== undefined ? entry?.episodes?.[episodeKey(season, episode)] : entry;
  return mark && !mark.done && mark.time >= RESUME_AFTER ? mark.time : 0;
}

export function continueWatching(history: History): HistoryEntry[] {
  return Object.values(history).filter((e) => !e.done && (e.time >= RESUME_AFTER || (e.duration === 0 && e.episode !== undefined))).sort((a, b) => b.at - a.at);
}
