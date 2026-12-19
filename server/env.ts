import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ApiOptions } from './api.ts';
import { VIDY_TEMPLATES, type EmbedOptions } from './embed.ts';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));

/** Public TMDB proxy used when no API key is set. */
export const DEFAULT_TMDB_PROXY = 'https://layarku-nine.vercel.app/api/tmdb';

export function loadEnv(): void {
  if (existsSync(`${ROOT}.env`)) process.loadEnvFile(`${ROOT}.env`);
}

function embedOptions(e: NodeJS.ProcessEnv): EmbedOptions | null {
  if (/^(off|0|false)$/i.test(e.EMBED_PLAYER ?? '')) return null;
  const url = (v: string | undefined, fallback: string): string => (v && /^https?:\/\//i.test(v) ? v : fallback);
  return {
    name: e.EMBED_PLAYER_NAME || 'Vidy',
    templates: {
      movie: url(e.EMBED_MOVIE_URL, VIDY_TEMPLATES.movie),
      tv: url(e.EMBED_TV_URL, VIDY_TEMPLATES.tv),
      anime: url(e.EMBED_ANIME_URL, VIDY_TEMPLATES.anime),
    },
  };
}

export function apiOptions(): ApiOptions {
  const e = process.env;
  return {
    tmdbKey: e.TMDB_API_KEY,
    tmdbBase: e.TMDB_BASE_URL || undefined,
    // An empty TMDB_PROXY_URL turns the proxy off; unset uses the default above.
    tmdbProxy: e.TMDB_PROXY_URL === undefined ? DEFAULT_TMDB_PROXY : e.TMDB_PROXY_URL.trim(),
    embed: embedOptions(e),
    anilistUrl: e.ANILIST_URL || undefined,
    region: /^[A-Z]{2}$/.test(e.REGION ?? '') ? e.REGION : 'ID',
    libraryPath: e.LIBRARY_PATH || `${ROOT}library.json`,
    trustProxy: e.TRUST_PROXY === '1',
  };
}
