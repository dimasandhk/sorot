// Saved data lives in this browser only. Each store is one localStorage key,
// checked on the way in, and kept in step across tabs.
import { useSyncExternalStore } from 'react';
import type { Card, Lang } from '../../shared/types.ts';
import { KINDS } from '../../shared/types.ts';
import { prune, record, titleKey, type History, type HistoryEntry, type Report } from './progress.ts';

export interface Store<T> { get: () => T; set: (next: T | ((old: T) => T)) => void; subscribe: (fn: () => void) => () => void }

function createStore<T>(key: string, parse: (raw: unknown) => T): Store<T> {
  const listeners = new Set<() => void>();
  const read = (): T => {
    // Storage can be blocked, for example inside a third-party iframe.
    try { return parse(JSON.parse(localStorage.getItem(key) ?? 'null')); } catch { return parse(null); }
  };
  let value = read();
  const emit = (): void => listeners.forEach((fn) => fn());
  if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === key || e.key === null) { value = read(); emit(); } });
  return {
    get: () => value,
    set: (next) => {
      value = typeof next === 'function' ? (next as (old: T) => T)(value) : next;
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* keep working from memory */ }
      emit();
    },
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, min: number, max: number, fallback: number): number => (typeof v === 'number' && v >= min && v <= max ? v : fallback);
const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);
const isCard = (v: unknown): v is Card => isDict(v) && KINDS.includes(v.kind as Card['kind']) && typeof v.id === 'string' && /^[\w-]{1,80}$/.test(v.id) && typeof v.title === 'string';

export const ACCENTS = ['amber', 'coral', 'mint', 'sky'] as const;
/** Same colours as styles.css, as six hex digits for the embed player's `color` option. */
export const ACCENT_HEX: Record<(typeof ACCENTS)[number], string> = { amber: 'f3b63f', coral: 'ff8a73', mint: '62d3a4', sky: '7bbcf5' };
export interface Settings {
  lang: Lang;
  theme: 'dark' | 'light' | 'system';
  accent: (typeof ACCENTS)[number];
  autoNext: boolean;
  volume: number;
  muted: boolean;
  subtitleSize: number;
  subtitleLang: string;
}
const browserLang = (): Lang => (typeof navigator !== 'undefined' && /^(id|ms|jv|su)/i.test(navigator.language) ? 'id' : 'en');

export function parseSettings(raw: unknown): Settings {
  const r = isDict(raw) ? raw : {};
  return {
    lang: oneOf(r.lang, ['id', 'en'] as const, browserLang()),
    theme: oneOf(r.theme, ['dark', 'light', 'system'] as const, 'dark'),
    accent: oneOf(r.accent, ACCENTS, 'amber'),
    autoNext: typeof r.autoNext === 'boolean' ? r.autoNext : true,
    volume: num(r.volume, 0, 1, 1),
    muted: r.muted === true,
    subtitleSize: num(r.subtitleSize, 0.7, 2, 1),
    subtitleLang: typeof r.subtitleLang === 'string' ? r.subtitleLang.slice(0, 20) : '',
  };
}
export function parseHistory(raw: unknown): History {
  if (!isDict(raw)) return {};
  const ok = Object.entries(raw).filter(([k, e]) => isDict(e) && isCard(e.card) && k === titleKey(e.card) && [e.time, e.duration, e.at].every(Number.isFinite));
  return prune(Object.fromEntries(ok) as unknown as Record<string, HistoryEntry>, Date.now());
}
export interface Saved { card: Card; at: number }
export function parseList(raw: unknown): Saved[] {
  return Array.isArray(raw) ? raw.filter((x): x is Saved => isDict(x) && isCard(x.card) && Number.isFinite(x.at)).slice(0, 1000) : [];
}

export const settings = createStore('sorot:settings', parseSettings);
export const history = createStore('sorot:history', parseHistory);
export const list = createStore('sorot:list', parseList);

export const useStore = <T,>(store: Store<T>): T => useSyncExternalStore(store.subscribe, store.get, store.get);
export const setSetting = (patch: Partial<Settings>): void => settings.set((s) => ({ ...s, ...patch }));
export const reportProgress = (r: Report): void => history.set((h) => record(h, r, Date.now()));
export const removeHistory = (key: string): void => history.set(({ [key]: _gone, ...rest }) => rest);
export const isSaved = (items: Saved[], card: Card): boolean => items.some((x) => titleKey(x.card) === titleKey(card));
export const toggleSaved = (card: Card): void => {
  const { overview: _unused, ...slim } = { ...card };
  list.set((items) => (isSaved(items, card) ? items.filter((x) => titleKey(x.card) !== titleKey(card)) : [{ card: { kind: slim.kind, id: slim.id, title: slim.title, year: slim.year, poster: slim.poster, backdrop: slim.backdrop, rating: slim.rating, playable: slim.playable }, at: Date.now() }, ...items]));
};

export const exportBackup = (): string => JSON.stringify({ app: 'sorot', version: 1, settings: settings.get(), history: history.get(), list: list.get() }, null, 2);
/** Merges a backup into what is already here. The newer entry wins. */
export function importBackup(text: string): { titles: number; saved: number } {
  const raw: unknown = JSON.parse(text);
  if (!isDict(raw) || raw.app !== 'sorot') throw new Error('not a Sorot backup');
  const h = parseHistory(raw.history);
  const l = parseList(raw.list);
  history.set((old) => {
    const merged = { ...old };
    for (const [k, e] of Object.entries(h)) if (!merged[k] || merged[k].at < e.at) merged[k] = e;
    return prune(merged, Date.now());
  });
  list.set((old) => [...old, ...l.filter((x) => !isSaved(old, x.card))].sort((a, b) => b.at - a.at));
  if (raw.settings) settings.set(parseSettings(raw.settings));
  return { titles: Object.keys(h).length, saved: l.length };
}
