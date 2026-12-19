// Types used by both the server and the browser app.

/** free = openly licensed film we can play. movie/tv = TMDB. anime = AniList. */
export type Kind = 'free' | 'movie' | 'tv' | 'anime';
export const KINDS: readonly Kind[] = ['free', 'movie', 'tv', 'anime'];
export type Lang = 'id' | 'en';

export interface Card {
  kind: Kind;
  id: string;
  title: string;
  year?: number;
  poster?: string;
  backdrop?: string;
  /** 0 to 10 */
  rating?: number;
  overview?: string;
  /** True when this app has a video source for the title. */
  playable: boolean;
}

export interface Rail {
  id: string;
  items: Card[];
  /** Path to the matching browse page. */
  more?: string;
}

export interface Home {
  hero: Card[];
  rails: Rail[];
  /** Upstream services that failed, so the page can say so instead of hiding it. */
  failed: string[];
}

export interface WatchLink {
  name: string;
  url?: string;
  logo?: string;
  type: 'stream' | 'free' | 'rent';
}

export interface Season {
  number: number;
  name: string;
  episodeCount: number;
}

export interface Episode {
  season: number;
  number: number;
  title: string;
  overview?: string;
  still?: string;
  airDate?: string;
  /** Minutes */
  runtime?: number;
}

export interface Title extends Card {
  tagline?: string;
  originalTitle?: string;
  genres: string[];
  /** Minutes */
  runtime?: number;
  countries: string[];
  cast: { name: string; role?: string; photo?: string }[];
  /** YouTube video id of an official trailer. */
  trailer?: string;
  watchLinks: WatchLink[];
  /** Set for series. Films have none. */
  seasons: Season[];
  /** Present when every episode is known up front (free series and anime). */
  episodes?: Episode[];
  recommendations: Card[];
  credit?: { label: string; url: string; licence?: string };
}

export interface Source {
  id: string;
  label: string;
  type: 'hls' | 'mp4';
  url: string;
  height?: number;
  /** Whether the host sends CORS headers. Web Audio needs this. */
  cors: boolean;
}

export interface Subtitle {
  lang: string;
  label: string;
  url: string;
}

export interface Segment {
  kind: 'intro' | 'recap' | 'outro';
  start: number;
  end: number;
}

/** A third-party iframe player, used when a title has no source of its own. */
export interface EmbedSource {
  provider: string;
  url: string;
}

export interface Playback {
  sources: Source[];
  subtitles: Subtitle[];
  segments: Segment[];
  /** Present when an iframe player is available for this title. */
  embed?: EmbedSource;
}

export interface Page {
  items: Card[];
  page: number;
  hasMore: boolean;
}

export interface Filters {
  genres: { id: string; name: string }[];
  providers: { id: string; name: string }[];
}

export interface Airing {
  at: number;
  episode: number;
  card: Card;
}

export interface Trailer {
  card: Card;
  youtube: string;
}

export interface Status {
  tmdb: boolean;
  /** key = own TMDB key, proxy = shared public TMDB proxy, off = no film data. */
  tmdbMode?: 'key' | 'proxy' | 'off';
  embed?: boolean;
}
