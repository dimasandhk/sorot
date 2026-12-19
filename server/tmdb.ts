// Film and TV metadata. The key stays here on the server. The browser can only
// reach the specific lookups below, never an arbitrary TMDB path.
import type { Card, Episode, Filters, Kind, Lang, Page, Season, Title, Trailer, WatchLink } from '../shared/types.ts';
import { fetchJson, HttpError } from './upstream.ts';

type TmdbKind = 'movie' | 'tv';
type Raw = Record<string, any>;

export interface TmdbOptions {
  /** Personal TMDB key (v3 or v4). Used first when present. */
  key: string;
  base?: string;
  /** Public proxy that takes `?path=/tmdb/path&...`, used when there is no key. */
  proxy?: string;
  region?: string;
}

const IMG = 'https://image.tmdb.org/t/p';
export const image = (path: string | null | undefined, size: string): string | undefined => (path ? `${IMG}/${size}${path}` : undefined);
const yearOf = (d?: string): number | undefined => (d ? Number(d.slice(0, 4)) || undefined : undefined);
const locale = (lang: Lang): string => (lang === 'id' ? 'id-ID' : 'en-US');
const day = (offset: number): string => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
const isGenericName = (name?: string): boolean => !name || /^(episode|episode ke)\s*-?\s*\d+$/i.test(name.trim());

export const CATEGORIES: Record<TmdbKind, readonly string[]> = {
  movie: ['popular', 'now', 'top', 'soon'],
  tv: ['popular', 'now', 'top', 'today'],
};

/** The plain TMDB list behind each category, used when no filter narrows it. */
const LISTS: Record<TmdbKind, Record<string, string>> = {
  movie: { popular: '/movie/popular', now: '/movie/now_playing', top: '/movie/top_rated', soon: '/movie/upcoming' },
  tv: { popular: '/tv/popular', now: '/tv/on_the_air', top: '/tv/top_rated', today: '/tv/airing_today' },
};

export interface BrowseQuery {
  cat?: string;
  country?: string;
  year?: string;
  genre?: string;
  provider?: string;
  page: number;
}

/** Every category is expressed as a discover query, so it can be combined with any filter. */
export function discoverParams(kind: TmdbKind, q: BrowseQuery, region: string): Record<string, string> {
  const p: Record<string, string> = { sort_by: 'popularity.desc', include_adult: 'false', page: String(q.page) };
  const narrowed = q.country || q.year || q.genre || q.provider;
  if (q.cat === 'top') {
    p.sort_by = 'vote_average.desc';
    p['vote_count.gte'] = narrowed ? '30' : '200';
  }
  if (kind === 'movie') {
    if (q.cat === 'now') Object.assign(p, { 'primary_release_date.gte': day(-45), 'primary_release_date.lte': day(0) });
    if (q.cat === 'soon') p['primary_release_date.gte'] = day(1);
    if (q.year) p.primary_release_year = q.year;
  } else {
    if (q.cat === 'now') Object.assign(p, { 'air_date.gte': day(0), 'air_date.lte': day(7) });
    if (q.cat === 'today') Object.assign(p, { 'air_date.gte': day(0), 'air_date.lte': day(0) });
    if (q.year) p.first_air_date_year = q.year;
  }
  if (q.country) p.with_origin_country = q.country;
  if (q.genre) p.with_genres = q.genre;
  if (q.provider) Object.assign(p, { with_watch_providers: q.provider, watch_region: region, with_watch_monetization_types: 'flatrate|free|ads|rent|buy' });
  return p;
}

export class Tmdb {
  #key: string;
  #base: string;
  #proxy: string;
  region: string;

  constructor({ key, base = 'https://api.themoviedb.org/3', proxy = '', region = 'ID' }: TmdbOptions) {
    this.#key = key.trim();
    this.#base = base;
    this.#proxy = proxy.trim();
    this.region = region;
  }

  get enabled(): boolean {
    return this.#key.length > 0 || this.#proxy.length > 0;
  }

  get mode(): 'key' | 'proxy' | 'off' {
    return this.#key ? 'key' : this.#proxy ? 'proxy' : 'off';
  }

  async #get<T = Raw>(path: string, params: Record<string, string> = {}): Promise<T> {
    if (!this.enabled) throw new HttpError(503, 'tmdb_key_missing', 'Film and series data needs a TMDB key or proxy');
    const headers: Record<string, string> = { accept: 'application/json' };
    let url: URL;
    if (this.#key) {
      url = new URL(this.#base + path);
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
      // v4 tokens are long JWTs and go in a header. v3 keys go in the query.
      if (this.#key.length > 40) headers.authorization = `Bearer ${this.#key}`;
      else url.searchParams.set('api_key', this.#key);
      return fetchJson<T>('TMDB', url, { headers });
    }
    // Public proxy: same TMDB answers, no key here.
    url = new URL(this.#proxy);
    url.searchParams.set('path', path);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    return fetchJson<T>('TMDB', url, { headers });
  }

  card(x: Raw, hint?: TmdbKind): Card {
    const kind = (x.media_type ?? hint) as Kind;
    return {
      kind,
      id: String(x.id),
      title: x.title ?? x.name ?? '',
      year: yearOf(x.release_date ?? x.first_air_date),
      poster: image(x.poster_path, 'w342'),
      backdrop: image(x.backdrop_path, 'w1280'),
      rating: x.vote_average ? Math.round(x.vote_average * 10) / 10 : undefined,
      overview: x.overview || undefined,
      playable: false,
    };
  }

  async trending(lang: Lang): Promise<Card[]> {
    const d = await this.#get('/trending/all/week', { language: locale(lang) });
    return (d.results as Raw[]).filter((x) => x.media_type === 'movie' || x.media_type === 'tv').map((x) => this.card(x));
  }

  async browse(kind: TmdbKind, q: BrowseQuery, lang: Lang): Promise<Page> {
    // Unfiltered categories use TMDB's plain list endpoints. Any filter
    // switches to discover, where a category and a filter can be combined.
    const narrowed = !!(q.country || q.year || q.genre || q.provider);
    const d = narrowed
      ? await this.#get(`/discover/${kind}`, { ...discoverParams(kind, q, this.region), language: locale(lang) })
      : await this.#get(LISTS[kind][q.cat ?? 'popular'] ?? LISTS[kind].popular!, { language: locale(lang), page: String(q.page) });
    return { items: (d.results as Raw[]).map((x) => this.card(x, kind)), page: q.page, hasMore: q.page < Math.min(d.total_pages ?? 1, 500) };
  }

  async filters(kind: TmdbKind, lang: Lang): Promise<Filters> {
    const [genres, providers] = await Promise.all([
      this.#get(`/genre/${kind}/list`, { language: locale(lang) }),
      this.#get(`/watch/providers/${kind}`, { watch_region: this.region }).catch((): Raw => ({ results: [] })),
    ]);
    const rank = (p: Raw): number => p.display_priorities?.[this.region] ?? p.display_priority ?? 999;
    return {
      genres: (genres.genres as Raw[]).map((g) => ({ id: String(g.id), name: g.name })),
      providers: (providers.results as Raw[]).sort((a, b) => rank(a) - rank(b)).slice(0, 40).map((p) => ({ id: String(p.provider_id), name: p.provider_name })),
    };
  }

  async search(query: string, lang: Lang): Promise<Card[]> {
    const d = await this.#get('/search/multi', { query, include_adult: 'false', language: locale(lang) });
    return (d.results as Raw[]).filter((x) => x.media_type === 'movie' || x.media_type === 'tv').map((x) => this.card(x));
  }

  async title(kind: TmdbKind, id: string, lang: Lang): Promise<Title> {
    const append = 'credits,recommendations,watch/providers,videos';
    const d = await this.#get(`/${kind}/${id}`, { language: locale(lang), append_to_response: append, include_video_language: `${lang},en` });
    // TMDB often has no Indonesian synopsis. An English one beats an empty one.
    if (lang !== 'en' && (!d.overview || !d.tagline)) {
      const en = await this.#get(`/${kind}/${id}`, { language: 'en-US' }).catch((): Raw => ({}));
      d.overview ||= en.overview;
      d.tagline ||= en.tagline;
    }
    const videos = ((d.videos?.results ?? []) as Raw[]).filter((v) => v.site === 'YouTube');
    const trailer = videos.find((v) => v.type === 'Trailer' && v.official) ?? videos.find((v) => v.type === 'Trailer') ?? videos[0];
    const seasons: Season[] = ((d.seasons ?? []) as Raw[]).filter((s) => s.season_number > 0 && s.episode_count > 0)
      .map((s) => ({ number: s.season_number, name: s.name, episodeCount: s.episode_count }));
    const original = d.original_title ?? d.original_name;
    return {
      ...this.card(d, kind),
      poster: image(d.poster_path, 'w500'),
      originalTitle: original && original !== (d.title ?? d.name) ? original : undefined,
      tagline: d.tagline || undefined,
      genres: ((d.genres ?? []) as Raw[]).map((g) => g.name),
      runtime: d.runtime || d.episode_run_time?.[0] || undefined,
      countries: d.origin_country ?? [],
      cast: ((d.credits?.cast ?? []) as Raw[]).slice(0, 12).map((c) => ({ name: c.name, role: c.character || undefined, photo: image(c.profile_path, 'w185') })),
      trailer: trailer?.key,
      watchLinks: this.#watchLinks(d['watch/providers']?.results?.[this.region]),
      seasons,
      recommendations: ((d.recommendations?.results ?? []) as Raw[]).map((x) => this.card(x, kind)),
      credit: { label: 'TMDB', url: `https://www.themoviedb.org/${kind}/${id}` },
    };
  }

  #watchLinks(region: Raw | undefined): WatchLink[] {
    if (!region) return [];
    const seen = new Set<number>();
    const pick = (list: Raw[] | undefined, type: WatchLink['type']): WatchLink[] =>
      (list ?? []).filter((p) => !seen.has(p.provider_id) && seen.add(p.provider_id))
        .map((p) => ({ name: p.provider_name, logo: image(p.logo_path, 'w92'), url: region.link, type }));
    return [...pick(region.flatrate, 'stream'), ...pick(region.free, 'free'), ...pick(region.ads, 'free'), ...pick(region.rent, 'rent'), ...pick(region.buy, 'rent')];
  }

  async season(id: string, season: number, lang: Lang): Promise<Episode[]> {
    const d = await this.#get(`/tv/${id}/season/${season}`, { language: locale(lang) });
    const list = (d.episodes ?? []) as Raw[];
    let english = new Map<number, Raw>();
    if (lang !== 'en' && list.some((e) => isGenericName(e.name) || !e.overview)) {
      const en = await this.#get(`/tv/${id}/season/${season}`, { language: 'en-US' }).catch((): Raw => ({ episodes: [] }));
      english = new Map((en.episodes as Raw[]).map((e) => [e.episode_number, e]));
    }
    return list.map((e) => {
      const en = english.get(e.episode_number);
      return {
        season,
        number: e.episode_number,
        title: (isGenericName(e.name) && en?.name) || e.name,
        overview: e.overview || en?.overview || undefined,
        still: image(e.still_path, 'w300'),
        airDate: e.air_date || undefined,
        runtime: e.runtime || undefined,
      };
    });
  }

  /** Official trailers for the most popular titles, one small lookup per title. */
  async trailers(lang: Lang, page: number): Promise<Trailer[]> {
    const { items } = await this.browse('movie', { cat: 'popular', page }, lang);
    const found = await Promise.all(items.slice(0, 10).map(async (card) => {
      const d = await this.#get(`/movie/${card.id}/videos`, { language: 'en-US' }).catch((): Raw => ({ results: [] }));
      const v = (d.results as Raw[]).find((x) => x.site === 'YouTube' && x.type === 'Trailer');
      return v ? { card, youtube: v.key as string } : null;
    }));
    return found.filter((t) => t !== null);
  }
}
