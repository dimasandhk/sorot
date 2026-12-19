import type { Airing, Card, Episode, Filters, Home, Kind, Lang, Page, Playback, Status, Title, Trailer } from '../../shared/types.ts';

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function get<T>(path: string, params: Record<string, string | number | undefined>, signal?: AbortSignal): Promise<T> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v));
  let res: Response;
  try {
    res = await fetch(`/api/${path}${q.size ? `?${q}` : ''}`, { signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new ApiError(0, 'offline', 'Cannot reach the server');
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const b = (body ?? {}) as { error?: string; message?: string };
    throw new ApiError(res.status, b.error ?? 'unknown', b.message ?? `Server answered ${res.status}`);
  }
  return body as T;
}

export interface SearchResult { free: Card[]; screen: Card[]; anime: Card[]; failed: string[] }
export interface PlaybackOptions { color?: string; progress?: number; autoplay?: boolean }

export const api = {
  status: (s?: AbortSignal) => get<Status>('status', {}, s),
  home: (lang: Lang, s?: AbortSignal) => get<Home>('home', { lang }, s),
  browse: (kind: Kind, filters: Record<string, string>, page: number, lang: Lang, s?: AbortSignal) => get<Page>(`browse/${kind}`, { ...filters, page, lang }, s),
  filters: (kind: Kind, lang: Lang, s?: AbortSignal) => get<Filters>(`filters/${kind}`, { lang }, s),
  title: (kind: Kind, id: string, lang: Lang, s?: AbortSignal) => get<Title>(`title/${kind}/${id}`, { lang }, s),
  season: (id: string, season: number, lang: Lang, s?: AbortSignal) => get<Episode[]>(`season/${id}/${season}`, { lang }, s),
  playback: (kind: Kind, id: string, season?: number, episode?: number, opts: PlaybackOptions = {}, s?: AbortSignal) => get<Playback>(`playback/${kind}/${id}`, {
    s: season,
    e: episode,
    color: opts.color,
    progress: opts.progress && opts.progress > 0 ? Math.floor(opts.progress) : undefined,
    autoplay: opts.autoplay === undefined ? undefined : opts.autoplay ? '1' : '0',
  }, s),
  search: (q: string, lang: Lang, s?: AbortSignal) => get<SearchResult>('search', { q, lang }, s),
  calendar: (from: number, s?: AbortSignal) => get<Airing[]>('calendar', { from }, s),
  trailers: (page: number, lang: Lang, s?: AbortSignal) => get<Trailer[]>('trailers', { page, lang }, s),
};
