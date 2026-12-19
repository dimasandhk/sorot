// Your own videos. library.json maps a title to files you own or have
// licensed, and those sources are tried before any other.
import { readFile, stat } from 'node:fs/promises';
import type { Playback, Segment, Source, Subtitle } from '../shared/types.ts';

interface RawSource { label?: string; url: string; type?: 'hls' | 'mp4'; height?: number; cors?: boolean }
interface RawPlayback { sources?: RawSource[]; subtitles?: Subtitle[]; segments?: Segment[] }
interface RawTitle extends RawPlayback { episodes?: Record<string, RawPlayback> }

const isSafeUrl = (u: unknown): u is string => typeof u === 'string' && (/^https?:\/\//i.test(u) || (u.startsWith('/media/') && !u.includes('..')));

function clean(raw: RawPlayback | undefined, key: string): Playback {
  const sources: Source[] = (raw?.sources ?? []).filter((s) => isSafeUrl(s?.url)).map((s, i) => ({
    id: `library-${i}`,
    label: s.label ?? `Library ${i + 1}`,
    url: s.url,
    type: s.type ?? (/\.m3u8(\?|$)/i.test(s.url) ? 'hls' : 'mp4'),
    height: s.height,
    cors: s.cors ?? s.url.startsWith('/'),
  }));
  if (raw?.sources && sources.length < raw.sources.length) console.warn(`[library] ${key}: skipped ${raw.sources.length - sources.length} source(s) with an unsupported url`);
  return {
    sources,
    subtitles: (raw?.subtitles ?? []).filter((s) => isSafeUrl(s?.url)),
    segments: (raw?.segments ?? []).filter((s) => Number.isFinite(s?.start) && s.end > s.start),
  };
}

export class Library {
  #path: string;
  #data: Record<string, RawTitle> = {};
  #mtime = -1;

  constructor(path: string) {
    this.#path = path;
  }

  /** Re-reads the file when it changes, so edits show up without a restart. */
  async #refresh(): Promise<void> {
    const info = await stat(this.#path).catch(() => null);
    if (!info) { this.#data = {}; this.#mtime = -1; return; }
    if (info.mtimeMs === this.#mtime) return;
    this.#mtime = info.mtimeMs;
    try {
      const parsed: unknown = JSON.parse(await readFile(this.#path, 'utf8'));
      this.#data = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, RawTitle>) : {};
    } catch (e) {
      console.error(`[library] ${this.#path} is not valid JSON, keeping the previous version: ${(e as Error).message}`);
    }
  }

  async find(kind: string, id: string, season?: number, episode?: number): Promise<Playback> {
    await this.#refresh();
    const key = `${kind}:${id}`;
    const title = Object.hasOwn(this.#data, key) ? this.#data[key] : undefined;
    return clean(episode ? title?.episodes?.[`${season ?? 1}x${episode}`] : title, key);
  }

  async has(kind: string, id: string): Promise<boolean> {
    await this.#refresh();
    const t = Object.hasOwn(this.#data, `${kind}:${id}`) ? this.#data[`${kind}:${id}`] : undefined;
    return !!(t?.sources?.length || (t?.episodes && Object.keys(t.episodes).length));
  }
}
