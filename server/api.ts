// The whole HTTP API. createApi() returns a plain (req, res) handler, so the
// same code runs inside the Vite dev server and in production.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Card, Home, Kind, Lang, Page, Playback, Rail, Title } from '../shared/types.ts';
import { KINDS } from '../shared/types.ts';
import { AniList, ANIME_CATEGORIES, ANIME_GENRES } from './anilist.ts';
import { Cache, type Ttl } from './cache.ts';
import catalog from './data/catalog.json' with { type: 'json' };
import { DEFAULT_EMBED, embedSource, type EmbedOptions } from './embed.ts';
import { embedProxyOrigins, fetchEmbedPage, injectEmbed, isAllowedEmbedUrl, isProxyableUrl } from './embedProxy.ts';
import { FreeCatalog, type FreeTitle } from './free.ts';
import { Library } from './library.ts';
import { RateLimiter } from './ratelimit.ts';
import { CATEGORIES, Tmdb } from './tmdb.ts';
import { HttpError } from './upstream.ts';

export interface ApiOptions {
  tmdbKey?: string;
  tmdbBase?: string;
  /** Public TMDB proxy, used when no key is set. Empty means no film data without a key. */
  tmdbProxy?: string;
  /** iframe player for titles without their own source. Null turns it off. */
  embed?: EmbedOptions | null;
  anilistUrl?: string;
  region?: string;
  libraryPath: string;
  catalog?: FreeTitle[];
  limiter?: RateLimiter;
  /** Set only when a trusted reverse proxy sits in front and sets x-forwarded-for. */
  trustProxy?: boolean;
}

const MINUTE = 60;
const HOUR = 3600;
const HERO = ['charade', 'sintel', 'the-general', 'tears-of-steel', 'cosmos-laundromat'];

/** A result with a failed service in it is only kept briefly. */
const unlessFailed = (ttl: number) => (v: { failed: unknown[] }): number => (v.failed.length ? 20 : ttl);

interface Reply { body: unknown; maxAge: number; state?: string }
type Params = URLSearchParams;

const bad = (what: string): never => { throw new HttpError(400, 'bad_request', `Invalid ${what}`); };
const langOf = (q: Params): Lang => (q.get('lang') === 'en' ? 'en' : 'id');
function int(value: string | null, name: string, min: number, max: number, fallback?: number): number {
  if (value === null && fallback !== undefined) return fallback;
  const n = Number(value);
  return value !== null && Number.isInteger(n) && n >= min && n <= max ? n : bad(name);
}
function match(q: Params, name: string, shape: RegExp): string | undefined {
  const v = q.get(name);
  if (!v) return undefined;
  return shape.test(v) ? v : bad(name);
}
const kindOf = (v: string | undefined): Kind => (KINDS.includes(v as Kind) ? (v as Kind) : bad('kind'));
function idOf(kind: Kind, v: string | undefined): string {
  return v && (kind === 'free' ? /^[a-z0-9-]{1,80}$/ : /^\d{1,9}$/).test(v) ? v : bad('id');
}

export function createApi(options: ApiOptions) {
  const cache = new Cache(600);
  const limiter = options.limiter ?? new RateLimiter();
  const tmdb = new Tmdb({ key: options.tmdbKey ?? '', base: options.tmdbBase, proxy: options.tmdbProxy, region: options.region });
  const embed = options.embed === undefined ? DEFAULT_EMBED : options.embed;
  const embedOrigins = embedProxyOrigins(embed);
  const anilist = new AniList(options.anilistUrl);
  // With the embed player on, every film, series and anime can be watched.
  const canPlay = (c: Card): Card => (embed && c.kind !== 'free' && !c.playable ? { ...c, playable: true } : c);
  const free = new FreeCatalog(options.catalog ?? (catalog as unknown as FreeTitle[]));
  const library = new Library(options.libraryPath);

  async function cached<T>(key: string, ttl: Ttl<T>, load: () => Promise<T>): Promise<Reply> {
    const { value, state } = await cache.get(key, ttl, load);
    return { body: value, maxAge: Math.min(typeof ttl === 'function' ? ttl(value) : ttl, 5 * MINUTE), state };
  }

  async function home(lang: Lang): Promise<Home> {
    const jobs: { id: string; service: string; more?: string; load: () => Promise<Card[]> }[] = [
      ...(tmdb.enabled ? [
        { id: 'trending', service: 'TMDB', load: () => tmdb.trending(lang) },
        { id: 'movies', service: 'TMDB', more: '/movie', load: async () => (await tmdb.browse('movie', { cat: 'popular', page: 1 }, lang)).items },
        { id: 'series', service: 'TMDB', more: '/tv', load: async () => (await tmdb.browse('tv', { cat: 'popular', page: 1 }, lang)).items },
        { id: 'top', service: 'TMDB', more: '/movie?cat=top', load: async () => (await tmdb.browse('movie', { cat: 'top', page: 1 }, lang)).items },
      ] : []),
      { id: 'anime', service: 'AniList', more: '/anime', load: async () => (await anilist.browse({ cat: 'trending', page: 1 })).items },
      { id: 'anime-top', service: 'AniList', more: '/anime?cat=top', load: async () => (await anilist.browse({ cat: 'top', page: 1 })).items },
    ];
    // One slow or broken service must never take the other rows down with it.
    const done = await Promise.allSettled(jobs.map((j) => j.load()));
    const loaded: Rail[] = [];
    const failed = new Set<string>();
    done.forEach((r, i) => {
      const job = jobs[i]!;
      if (r.status === 'fulfilled') { if (r.value.length) loaded.push({ id: job.id, more: job.more, items: r.value.map(canPlay) }); }
      else { failed.add(job.service); console.warn(`[home] ${job.id}: ${(r.reason as Error).message}`); }
    });
    const all = free.browse({ page: 1 }, lang).items;
    const freeRail: Rail = { id: 'free', more: '/free', items: all };
    const trending = loaded.find((r) => r.id === 'trending')?.items.filter((c) => c.backdrop && c.overview).slice(0, 2) ?? [];
    return {
      // Trending titles lead the hero; free films fill the rest.
      hero: [...trending, ...free.pick(HERO, lang).slice(0, 5 - trending.length)],
      rails: [freeRail, ...loaded],
      failed: [...failed],
    };
  }

  async function browse(kind: Kind, q: Params, lang: Lang): Promise<Reply> {
    const page = int(q.get('page'), 'page', 1, 500, 1);
    const f = { cat: match(q, 'cat', /^[a-z]{1,12}$/), country: match(q, 'country', /^[A-Z]{2}$/), year: match(q, 'year', /^\d{4}$/), genre: match(q, 'genre', /^[A-Za-z0-9 -]{1,20}$/), provider: match(q, 'provider', /^\d{1,6}$/), page };
    if (kind === 'free') return { body: free.browse(f, lang), maxAge: 5 * MINUTE };
    const known = kind === 'anime' ? ANIME_CATEGORIES : CATEGORIES[kind];
    if (f.cat && !known.includes(f.cat)) bad('cat');
    const key = `browse:${kind}:${kind === 'anime' ? '' : lang}:${JSON.stringify(f)}`;
    return cached<Page>(key, 10 * MINUTE, async () => {
      const page = kind === 'anime' ? await anilist.browse(f) : await tmdb.browse(kind, f, lang);
      return { ...page, items: page.items.map(canPlay) };
    });
  }

  async function title(kind: Kind, id: string, lang: Lang): Promise<Reply> {
    const base = kind === 'free'
      ? { body: free.title(id, lang), maxAge: 5 * MINUTE }
      : await cached<Title>(`title:${kind}:${id}:${kind === 'anime' ? '' : lang}`, HOUR, () => (kind === 'anime' ? anilist.title(id) : tmdb.title(kind, id, lang)));
    // Checked outside the cache, so a new library.json entry shows up at once.
    const playable = kind === 'free' || (await library.has(kind, id)) || !!embed;
    return { ...base, body: { ...(base.body as Title), playable } };
  }

  async function playback(kind: Kind, id: string, q: Params): Promise<Reply> {
    const season = q.has('s') ? int(q.get('s'), 's', 0, 200) : undefined;
    const episode = q.has('e') ? int(q.get('e'), 'e', 1, 5000) : undefined;
    const own = await library.find(kind, id, season, episode);
    const base: Playback = kind === 'free' ? free.playback(id, episode) : { sources: [], subtitles: [], segments: [] };
    const seconds = Number(q.get('progress'));
    const embedded = embed ? embedSource(kind, id, {
      season,
      episode,
      color: q.get('color'),
      progress: Number.isFinite(seconds) && seconds > 0 ? seconds : 0,
      autoplay: q.get('autoplay') !== '0',
    }, embed) : undefined;
    const body: Playback = {
      sources: [...own.sources, ...base.sources],
      subtitles: [...own.subtitles, ...base.subtitles],
      segments: own.segments,
      ...(embedded ? { embed: embedded } : {}),
    };
    return { body, maxAge: 0 };
  }

  async function search(q: Params, lang: Lang): Promise<Reply> {
    const query = (q.get('q') ?? '').trim().replace(/\s+/g, ' ');
    if (!query || query.length > 100) bad('q');
    return cached(`search:${lang}:${query.toLowerCase()}`, unlessFailed(10 * MINUTE), async () => {
      const [screen, anime] = await Promise.allSettled([tmdb.enabled ? tmdb.search(query, lang) : Promise.resolve([]), anilist.search(query)]);
      const failed = [screen.status === 'rejected' && 'TMDB', anime.status === 'rejected' && 'AniList'].filter(Boolean);
      const body = { free: free.search(query, lang), screen: screen.status === 'fulfilled' ? screen.value.map(canPlay) : [], anime: anime.status === 'fulfilled' ? anime.value.map(canPlay) : [], failed };
      return body;
    });
  }

  async function route(path: string[], q: Params): Promise<Reply> {
    const lang = langOf(q);
    const [name, a, b, ...extra] = path;
    if (extra.length) throw new HttpError(404, 'not_found');
    switch (name) {
      case 'status': return { body: { tmdb: tmdb.enabled, tmdbMode: tmdb.mode, embed: !!embed }, maxAge: 0 };
      case 'home': return cached(`home:${lang}`, unlessFailed(10 * MINUTE), () => home(lang));
      case 'browse': return browse(kindOf(a), q, lang);
      case 'filters': {
        const kind = kindOf(a);
        if (kind === 'free') return { body: { genres: free.genres(lang), providers: [] }, maxAge: HOUR };
        if (kind === 'anime') return { body: { genres: ANIME_GENRES.map((g) => ({ id: g, name: g })), providers: [] }, maxAge: HOUR };
        return cached(`filters:${kind}:${lang}`, 24 * HOUR, () => tmdb.filters(kind, lang));
      }
      case 'title': { const kind = kindOf(a); return title(kind, idOf(kind, b), lang); }
      case 'season': { const id = idOf('tv', a); const n = int(b ?? null, 'season', 0, 200); return cached(`season:${id}:${n}:${lang}`, HOUR, () => tmdb.season(id, n, lang)); }
      case 'playback': { const kind = kindOf(a); return playback(kind, idOf(kind, b), q); }
      case 'search': return search(q, lang);
      case 'calendar': {
        const from = int(q.get('from'), 'from', 1_000_000_000, 9_999_999_999);
        const start = from - (from % HOUR);
        return cached(`calendar:${start}`, 30 * MINUTE, () => anilist.calendar(start, start + 7 * 86_400));
      }
      case 'trailers': {
        const page = int(q.get('page'), 'page', 1, 20, 1);
        return cached(`trailers:${lang}:${page}`, HOUR, async () => {
          const [screen, anime] = await Promise.allSettled([tmdb.enabled ? tmdb.trailers(lang, page) : Promise.resolve([]), anilist.trailers(page)]);
          const x = screen.status === 'fulfilled' ? screen.value : [];
          const y = anime.status === 'fulfilled' ? anime.value : [];
          if (!x.length && !y.length) throw new HttpError(502, 'upstream_error', 'No trailers available');
          return Array.from({ length: Math.max(x.length, y.length) }, (_, i) => [x[i], y[i]]).flat().filter(Boolean);
        });
      }
      default: throw new HttpError(404, 'not_found');
    }
  }

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (!url.pathname.startsWith('/api/')) return false;
    const send = (status: number, body: unknown, headers: Record<string, string> = {}): true => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff', ...headers });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify(body));
      return true;
    };
    try {
      const method = (req.method ?? 'GET').toUpperCase();
      const forwarded = options.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim() : '';
      const wait = limiter.take(forwarded || req.socket.remoteAddress || 'unknown');
      if (wait) return send(429, { error: 'too_many_requests' }, { 'retry-after': String(wait) });
      let parts: string[];
      try { parts = url.pathname.slice(5).split('/').filter(Boolean).map(decodeURIComponent); } catch { return send(400, { error: 'bad_request' }); }
      if (parts.length === 2 && parts[0] === 'embed' && parts[1] === 'request') {
        if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') return send(405, { error: 'method_not_allowed' }, { allow: 'GET, HEAD, POST' });
        const target = url.searchParams.get('url') ?? '';
        const ref = url.searchParams.get('ref') ?? '';
        if (!(isProxyableUrl(target) || isAllowedEmbedUrl(target, embedOrigins)) || !isAllowedEmbedUrl(ref, embedOrigins)) return send(400, { error: 'bad_request', message: 'Invalid embed request' });
        const headers: Record<string, string> = {
          accept: String(req.headers.accept || '*/*'),
          referer: `${ref.replace(/\/+$/, '')}/`,
          'user-agent': String(req.headers['user-agent'] || 'Mozilla/5.0'),
        };
        if (typeof req.headers.range === 'string') headers.range = req.headers.range;
        if (typeof req.headers['content-type'] === 'string') headers['content-type'] = req.headers['content-type'];
        const init: RequestInit = { method, redirect: 'follow', headers, signal: AbortSignal.timeout(12_000) };
        if (method === 'POST') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          init.body = new Uint8Array(Buffer.concat(chunks));
        }
        let upstream: Response | null = null;
        for (let attempt = 0; attempt < 2 && !upstream; attempt++) {
          if (attempt) await new Promise((resolve) => setTimeout(resolve, 250));
          try { upstream = await fetch(target, init); } catch { /* retry once */ }
        }
        if (!upstream) return send(504, { error: 'upstream_unreachable', message: 'Embed provider did not respond' });
        const body = Buffer.from(await upstream.arrayBuffer());
        const extra: Record<string, string> = {};
        for (const h of ['accept-ranges', 'content-range', 'etag', 'last-modified']) {
          const v = upstream.headers.get(h);
          if (v) extra[h] = v;
        }
        res.writeHead(upstream.status, {
          'content-type': upstream.headers.get('content-type') ?? 'application/octet-stream',
          'cache-control': upstream.headers.get('cache-control') ?? 'no-store',
          'x-content-type-options': 'nosniff',
          ...extra,
        });
        res.end(req.method === 'HEAD' ? undefined : body);
        return true;
      }
      if (parts.length === 1 && parts[0] === 'embed') {
        const target = url.searchParams.get('url') ?? '';
        if (!isAllowedEmbedUrl(target, embedOrigins)) return send(400, { error: 'bad_request', message: 'Invalid embed url' });
        let page: Awaited<ReturnType<typeof fetchEmbedPage>>;
        try {
          page = await fetchEmbedPage(target);
        } catch (e) {
          // Last resort: let the browser load the provider directly instead of showing JSON.
          if (e instanceof HttpError) {
            res.writeHead(302, { location: target, 'cache-control': 'no-store' });
            res.end();
            return true;
          }
          throw e;
        }
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        res.end(req.method === 'HEAD' ? undefined : injectEmbed(page.html, page.origin));
        return true;
      }
      if (method !== 'GET' && method !== 'HEAD') return send(405, { error: 'method_not_allowed' }, { allow: 'GET, HEAD' });
      const reply = await route(parts, url.searchParams);
      return send(200, reply.body, { 'cache-control': reply.maxAge ? `public, max-age=${reply.maxAge}` : 'no-store', ...(reply.state ? { 'x-cache': reply.state } : {}) });
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, { error: e.code, message: e.message });
      console.error('[api]', e);
      return send(500, { error: 'internal' });
    }
  };
}
