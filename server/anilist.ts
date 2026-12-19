// Anime metadata. AniList needs no key, and lists each show's official trailer
// and the services that legally stream it.
import type { Airing, Card, Page, Title, Trailer, WatchLink } from '../shared/types.ts';
import { fetchJson, HttpError } from './upstream.ts';

type Raw = Record<string, any>;

const CARD = 'id title{romaji english} coverImage{large extraLarge} bannerImage seasonYear averageScore';
const SORT: Record<string, string> = { trending: 'TRENDING_DESC', popular: 'POPULARITY_DESC', top: 'SCORE_DESC', loved: 'FAVOURITES_DESC' };
export const ANIME_CATEGORIES: readonly string[] = Object.keys(SORT);
export const ANIME_GENRES = ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Mecha', 'Music', 'Mystery', 'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'];

const plain = (html?: string | null): string | undefined =>
  html?.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim() || undefined;

export class AniList {
  #url: string;
  constructor(url = 'https://graphql.anilist.co') {
    this.#url = url;
  }

  async #query<T = Raw>(query: string, variables: Record<string, unknown>): Promise<T> {
    const r = await fetchJson<{ data?: T; errors?: { message: string }[] }>('AniList', this.#url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    if (r.errors?.length || !r.data) throw new HttpError(502, 'upstream_error', `AniList: ${r.errors?.[0]?.message ?? 'empty response'}`);
    return r.data;
  }

  card(m: Raw): Card {
    return {
      kind: 'anime',
      id: String(m.id),
      title: m.title.english || m.title.romaji,
      year: m.seasonYear ?? undefined,
      poster: m.coverImage?.extraLarge ?? m.coverImage?.large ?? undefined,
      backdrop: m.bannerImage ?? undefined,
      rating: m.averageScore ? m.averageScore / 10 : undefined,
      overview: plain(m.description),
      playable: false,
    };
  }

  async browse(q: { cat?: string; country?: string; year?: string; genre?: string; page: number }): Promise<Page> {
    // Only declare the variables in use: AniList treats an explicit null as a filter.
    const vars: Record<string, unknown> = { page: q.page, sort: [SORT[q.cat ?? ''] ?? SORT.trending] };
    const defs = ['$page:Int', '$sort:[MediaSort]'];
    const args = ['type:ANIME', 'isAdult:false', 'sort:$sort'];
    if (q.country) { defs.push('$country:CountryCode'); args.push('countryOfOrigin:$country'); vars.country = q.country; }
    if (q.year) { defs.push('$year:Int'); args.push('seasonYear:$year'); vars.year = Number(q.year); }
    if (q.genre) { defs.push('$genre:String'); args.push('genre:$genre'); vars.genre = q.genre; }
    const d = await this.#query(`query(${defs.join(',')}){Page(page:$page,perPage:24){pageInfo{hasNextPage} media(${args.join(',')}){${CARD} description(asHtml:false)}}}`, vars);
    return { items: d.Page.media.map((m: Raw) => this.card(m)), page: q.page, hasMore: d.Page.pageInfo.hasNextPage };
  }

  async search(search: string): Promise<Card[]> {
    const d = await this.#query(`query($search:String){Page(perPage:18){media(type:ANIME,isAdult:false,search:$search,sort:SEARCH_MATCH){${CARD}}}}`, { search });
    return d.Page.media.map((m: Raw) => this.card(m));
  }

  async title(id: string): Promise<Title> {
    const d = await this.#query(
      `query($id:Int){Media(id:$id,type:ANIME){${CARD} description(asHtml:false) genres duration episodes countryOfOrigin siteUrl trailer{id site} nextAiringEpisode{episode}
       externalLinks{site url type} streamingEpisodes{title thumbnail}
       characters(sort:[ROLE,RELEVANCE],perPage:12){edges{node{name{full} image{medium}} voiceActors(language:JAPANESE){name{full}}}}
       recommendations(sort:RATING_DESC,perPage:12){nodes{mediaRecommendation{${CARD}}}}}}`,
      { id: Number(id) },
    );
    const m = d.Media as Raw;
    const count: number = m.episodes ?? (m.nextAiringEpisode ? m.nextAiringEpisode.episode - 1 : 0);
    const names = new Map<number, Raw>();
    for (const e of (m.streamingEpisodes ?? []) as Raw[]) {
      const n = /^Episode (\d+)\s*-?\s*(.*)$/.exec(e.title ?? '');
      if (n) names.set(Number(n[1]), { title: n[2], still: e.thumbnail });
    }
    const watchLinks: WatchLink[] = ((m.externalLinks ?? []) as Raw[]).filter((l) => l.type === 'STREAMING').map((l) => ({ name: l.site, url: l.url, type: 'stream' }));
    return {
      ...this.card(m),
      originalTitle: m.title.english && m.title.romaji !== m.title.english ? m.title.romaji : undefined,
      genres: m.genres ?? [],
      runtime: m.duration ?? undefined,
      countries: m.countryOfOrigin ? [m.countryOfOrigin] : [],
      cast: ((m.characters?.edges ?? []) as Raw[]).map((e) => ({ name: e.node.name.full, role: e.voiceActors?.[0]?.name.full, photo: e.node.image?.medium })),
      trailer: m.trailer?.site === 'youtube' ? m.trailer.id : undefined,
      watchLinks,
      seasons: count > 1 ? [{ number: 1, name: '', episodeCount: count }] : [],
      episodes: count > 1 ? Array.from({ length: count }, (_, i) => ({ season: 1, number: i + 1, title: names.get(i + 1)?.title ?? '', still: names.get(i + 1)?.still })) : undefined,
      recommendations: ((m.recommendations?.nodes ?? []) as Raw[]).map((n) => n.mediaRecommendation).filter(Boolean).map((x: Raw) => this.card(x)),
      credit: { label: 'AniList', url: m.siteUrl },
    };
  }

  async calendar(from: number, to: number): Promise<Airing[]> {
    const out: Airing[] = [];
    for (let page = 1; page <= 4; page++) {
      const d = await this.#query(
        `query($page:Int,$from:Int,$to:Int){Page(page:$page,perPage:50){pageInfo{hasNextPage} airingSchedules(airingAt_greater:$from,airingAt_lesser:$to,sort:TIME){airingAt episode media{${CARD} isAdult popularity}}}}`,
        { page, from, to },
      );
      for (const a of d.Page.airingSchedules as Raw[]) if (!a.media.isAdult && a.media.popularity > 500) out.push({ at: a.airingAt, episode: a.episode, card: this.card(a.media) });
      if (!d.Page.pageInfo.hasNextPage) break;
    }
    return out;
  }

  async trailers(page: number): Promise<Trailer[]> {
    const d = await this.#query(`query($page:Int){Page(page:$page,perPage:20){media(type:ANIME,isAdult:false,sort:TRENDING_DESC){${CARD} description(asHtml:false) trailer{id site}}}}`, { page });
    return (d.Page.media as Raw[]).filter((m) => m.trailer?.site === 'youtube').map((m) => ({ card: this.card(m), youtube: m.trailer.id }));
  }
}
