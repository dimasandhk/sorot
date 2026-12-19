// The iframe player used for films, series and anime that have no video source
// of their own. The defaults point at Vidy. Set EMBED_PLAYER=off to turn it off.
import type { EmbedSource, Kind } from '../shared/types.ts';

export interface EmbedOptions {
  name: string;
  templates: Partial<Record<'movie' | 'tv' | 'anime', string>>;
}

export const VIDY_TEMPLATES = {
  movie: 'https://vidy.st/movie/{id}?color={color}&progress={progress}&autoplay={autoplay}',
  tv: 'https://vidy.st/tv/{id}/{season}/{episode}?color={color}&progress={progress}&autoplay={autoplay}',
  anime: 'https://vidy.st/anime/{id}/{episode}?color={color}&progress={progress}&autoplay={autoplay}',
} as const;

export const DEFAULT_EMBED: EmbedOptions = { name: 'Vidy', templates: VIDY_TEMPLATES };

export interface EmbedParams {
  season?: number;
  episode?: number;
  color?: string | null;
  /** Seconds to resume from. */
  progress?: number;
  autoplay?: boolean;
}

/** Fills a provider template. Free films and non-numeric ids have no embed. */
export function embedSource(kind: Kind, id: string, p: EmbedParams = {}, options: EmbedOptions = DEFAULT_EMBED): EmbedSource | undefined {
  if (kind === 'free' || !/^\d{1,9}$/.test(id)) return undefined;
  const template = options.templates[kind];
  if (!template) return undefined;
  const values: Record<string, string | number> = {
    id,
    season: p.season ?? 1,
    episode: p.episode ?? 1,
    color: /^[0-9a-fA-F]{6}$/.test(p.color ?? '') ? p.color! : 'f3b63f',
    progress: Number.isFinite(p.progress) ? Math.max(0, Math.floor(p.progress!)) : 0,
    autoplay: p.autoplay === false ? 'false' : 'true',
  };
  const url = template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? encodeURIComponent(String(values[k])) : m));
  return { provider: options.name, url };
}
