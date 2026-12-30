import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createApi } from '../server/api.ts';
import { Cache } from '../server/cache.ts';
import type { FreeTitle } from '../server/free.ts';
import { RateLimiter } from '../server/ratelimit.ts';
import { embedSource } from '../server/embed.ts';
import { parseRange, sendFile } from '../server/static.ts';
import { discoverParams } from '../server/tmdb.ts';

const KEY = 'test-key-never-shown';
const servers: Server[] = [];
const listen = async (fn: RequestListener): Promise<string> => {
  const s = createServer(fn);
  servers.push(s);
  await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
};
const catalog: FreeTitle[] = [{ id: 'demo', title: 'Démo Film', year: 1922, genres: ['Horror'], overview: { en: 'English', id: '' }, sources: [{ label: 'A', type: 'mp4', url: 'https://archive.org/a.mp4', height: 480, duration: 60, licence: 'x' }], subtitles: [] }];
let dir = '';
let tmdbDown = false;
const seen: string[] = [];
let withKey = '';
let noKey = '';
const proxied: string[] = [];
let viaProxy = '';
let noEmbed = '';
const get = async (url: string) => { const r = await fetch(url); const text = await r.text(); return { status: r.status, headers: r.headers, text, json: JSON.parse(text) as any }; };

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sorot-test-'));
  await mkdir(join(dir, 'media'));
  await writeFile(join(dir, 'media', 'clip.mp4'), '0123456789');
  await writeFile(join(dir, 'secret.txt'), 'secret');
  await writeFile(join(dir, 'library.json'), JSON.stringify({ 'movie:1': { sources: [{ url: '/media/clip.mp4' }, { url: 'javascript:alert(1)' }, { url: '/media/../secret.txt' }] } }));
  const tmdb = await listen((req, res) => {
    const url = new URL(req.url!, 'http://x');
    seen.push(url.pathname + url.search);
    if (tmdbDown) return void res.writeHead(500).end();
    const detail = /^\/movie\/(\d+)$/.exec(url.pathname);
    const body = detail
      ? { id: Number(detail[1]), title: 'One', overview: url.searchParams.get('language') === 'en-US' ? 'English text' : '', genres: [] }
      : { results: [{ id: 7, media_type: 'movie', title: 'Seven', release_date: '1995-09-22', vote_average: 8.37 }], total_pages: 3 };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  // A TMDB proxy in the same shape: the TMDB path travels in ?path=.
  const proxy = await listen((req, res) => {
    const url = new URL(req.url!, 'http://x');
    proxied.push(url.search);
    const path = url.searchParams.get('path') ?? '';
    const body = /^\/movie\/\d+$/.test(path) ? { id: 7, title: 'Seven', genres: [] } : { results: [{ id: 7, media_type: 'movie', title: 'Seven', release_date: '1995-09-22', vote_average: 8.37 }], total_pages: 3 };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  });
  const anilist = await listen((_req, res) => void res.writeHead(500).end());
  const common = { anilistUrl: anilist, libraryPath: join(dir, 'library.json'), catalog, limiter: new RateLimiter(1000, 1000) };
  const on = createApi({ ...common, tmdbKey: KEY, tmdbBase: tmdb });
  const off = createApi(common);
  const throughProxy = createApi({ ...common, tmdbProxy: `${proxy}/api/tmdb` });
  const bare = createApi({ ...common, tmdbKey: KEY, tmdbBase: tmdb, embed: null });
  withKey = `${await listen((q, r) => void on(q, r))}/api`;
  noKey = `${await listen((q, r) => void off(q, r))}/api`;
  viaProxy = `${await listen((q, r) => void throughProxy(q, r))}/api`;
  noEmbed = `${await listen((q, r) => void bare(q, r))}/api`;
});
after(async () => { for (const s of servers) { s.closeAllConnections(); s.close(); } await rm(dir, { recursive: true, force: true }); });

test('home still works when AniList is down, and says so', async () => {
  const { status, json } = await get(`${withKey}/home?lang=en`);
  assert.equal(status, 200);
  assert.deepEqual(json.failed, ['AniList']);
  assert.deepEqual(json.rails.map((r: any) => r.id), ['free', 'trending', 'movies', 'series', 'top']);
});
test('home works with no key at all', async () => {
  const { json } = await get(`${noKey}/home?lang=en`);
  assert.deepEqual(json.rails.map((r: any) => r.id), ['free']);
});
test('a missing key gives a clear error', async () => {
  const { status, json } = await get(`${noKey}/browse/movie`);
  assert.deepEqual([status, json.error], [503, 'tmdb_key_missing']);
});
test('without a key, the public TMDB proxy fills the film rows', async () => {
  const home = await get(`${viaProxy}/home?lang=en`);
  assert.deepEqual(home.json.rails.map((r: any) => r.id), ['free', 'trending', 'movies', 'series', 'top']);
  assert.equal(home.json.failed.includes('TMDB'), false);
  assert.equal(home.json.rails.find((r: any) => r.id === 'trending').items[0].playable, true, 'the embed player makes it playable');
  const status = await get(`${viaProxy}/status`);
  assert.deepEqual(status.json, { tmdb: true, tmdbMode: 'proxy', embed: true });
  await get(`${viaProxy}/browse/movie?cat=top`);
  assert.ok(proxied.some((u) => u.includes('path=%2Fmovie%2Ftop_rated')), 'unfiltered categories use the plain TMDB list');
  await get(`${viaProxy}/browse/tv?country=ID`);
  assert.ok(proxied.some((u) => u.includes('path=%2Fdiscover%2Ftv') && u.includes('with_origin_country=ID')), 'filters still go through discover');
  assert.ok(proxied.every((u) => !u.includes('api_key')), 'the proxy gets no key');
});
test('titles without their own source play in the Vidy embed player', async () => {
  const movie = await get(`${viaProxy}/playback/movie/7?color=ff8a73&progress=42.9&autoplay=0`);
  assert.deepEqual(movie.json.embed, { provider: 'Vidy', url: 'https://vidy.st/movie/7?color=ff8a73&progress=42&autoplay=false' });
  const tv = await get(`${viaProxy}/playback/tv/7?s=2&e=3`);
  assert.equal(tv.json.embed.url, 'https://vidy.st/tv/7/2/3?color=f3b63f&progress=0&autoplay=true');
  const anime = await get(`${viaProxy}/playback/anime/7?e=5`);
  assert.equal(anime.json.embed.url, 'https://vidy.st/anime/7/5?color=f3b63f&progress=0&autoplay=true');
  const title = await get(`${viaProxy}/title/movie/7?lang=en`);
  assert.equal(title.json.playable, true);
});
test('the embed player can be turned off', async () => {
  const status = await get(`${noEmbed}/status`);
  assert.equal(status.json.embed, false);
  assert.equal((await get(`${noEmbed}/title/movie/2?lang=en`)).json.playable, false);
  const playback = await get(`${noEmbed}/playback/movie/2`);
  assert.deepEqual([playback.json.sources, playback.json.embed], [[], undefined]);
});
test('embed templates: valid values only', () => {
  assert.equal(embedSource('free', 'sintel')?.url, undefined);
  assert.equal(embedSource('movie', 'abc')?.url, undefined);
  assert.equal(embedSource('movie', '42', { color: 'red', progress: -5 })?.url, 'https://vidy.st/movie/42?color=f3b63f&progress=0&autoplay=true');
  assert.equal(embedSource('tv', '42', { season: 3, episode: 9 }, { name: 'X', templates: { tv: 'https://p.test/t/{id}/{season}/{episode}' } })?.url, 'https://p.test/t/42/3/9');
  assert.equal(embedSource('anime', '42', {}, { name: 'X', templates: {} }), undefined);
});
test('embed pages are proxied on our origin and skip the provider ad script', async () => {
  const upstream = await listen((req, res) => {
    const url = new URL(req.url!, 'http://x');
    if (url.pathname === '/movie/7') return void res.writeHead(200, { 'content-type': 'text/html' }).end('<html><head><title>V</title></head><body>ok</body></html>');
    res.writeHead(404).end();
  });
  const handler = createApi({
    libraryPath: join(dir, 'library.json'), catalog, limiter: new RateLimiter(1000, 1000),
    embed: { name: 'X', templates: { movie: `${upstream}/movie/{id}` } },
  });
  const root = await listen((q, r) => void handler(q, r));
  const page = await fetch(`${root}/api/embed?url=${encodeURIComponent(`${upstream}/movie/7`)}`);
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type') ?? '', /text\/html/);
  assert.ok(html.includes(`<base href="${upstream}/"><script>`));
  assert.ok(html.includes('adpfton') && html.includes('vidy\\.js'));
  assert.ok(!html.includes('sandbox='));
  const bad = await fetch(`${root}/api/embed?url=${encodeURIComponent('http://example.invalid/movie/7')}`);
  assert.equal(bad.status, 400);
  const request = await fetch(`${root}/api/embed/request?url=${encodeURIComponent(`${upstream}/movie/7`)}&ref=${encodeURIComponent(upstream)}`);
  assert.equal(request.status, 200);
  assert.ok((await request.text()).includes('ok'));
  const privateUrl = await fetch(`${root}/api/embed/request?url=${encodeURIComponent('http://127.0.0.1/x')}&ref=${encodeURIComponent(upstream)}`);
  assert.equal(privateUrl.status, 400);
});
test('missing Indonesian text falls back to English', async () => {
  const { json } = await get(`${withKey}/title/movie/1?lang=id`);
  assert.equal(json.overview, 'English text');
  assert.equal(json.playable, true, 'library.json makes it playable');
});
test('the key never reaches the browser, even when TMDB fails', async () => {
  tmdbDown = true;
  const { status, text } = await get(`${withKey}/browse/tv?page=2`);
  tmdbDown = false;
  assert.equal(status, 502);
  assert.ok(!text.includes(KEY));
  assert.ok(seen.some((u) => u.includes(KEY)), 'but it is sent to TMDB');
});
test('repeated requests come from the cache', async () => {
  await get(`${withKey}/browse/movie?cat=top`);
  const before = seen.length;
  const { headers } = await get(`${withKey}/browse/movie?cat=top`);
  assert.equal(headers.get('x-cache'), 'HIT');
  assert.equal(seen.length, before);
});
test('bad input is refused before it reaches TMDB', async () => {
  const before = seen.length;
  for (const p of ['browse/movie?year=19', 'browse/movie?cat=hack', 'browse/movie?page=0', 'browse/nope', 'title/movie/..%2faccount', 'season/1/x', 'search?q=', 'playback/movie/1?e=x']) assert.equal((await get(`${withKey}/${p}`)).status, 400, p);
  assert.equal((await get(`${withKey}/constructor`)).status, 404);
  assert.equal((await fetch(`${withKey}/home`, { method: 'POST' })).status, 405);
  assert.equal(seen.length, before);
});
test('library sources: unsafe urls are dropped', async () => {
  const { json } = await get(`${withKey}/playback/movie/1`);
  assert.deepEqual(json.sources.map((s: any) => s.url), ['/media/clip.mp4']);
  assert.deepEqual((await get(`${withKey}/playback/movie/2`)).json.sources, []);
});
test('free search ignores accents', async () => {
  assert.equal((await get(`${noKey}/search?q=demo`)).json.free.length, 1);
});
test('filters combine with a category', () => {
  const p = discoverParams('movie', { cat: 'top', country: 'ID', genre: '27', provider: '8', page: 2 }, 'ID');
  assert.deepEqual([p.sort_by, p.with_origin_country, p.with_genres, p.with_watch_providers, p.watch_region, p.page], ['vote_average.desc', 'ID', '27', '8', 'ID', '2']);
});
test('rate limiter refills over time', () => {
  let now = 0;
  const l = new RateLimiter(2, 1, () => now);
  assert.deepEqual([l.take('a'), l.take('a'), l.take('a'), l.take('b')], [0, 0, 1, 0]);
  now = 1000;
  assert.equal(l.take('a'), 0);
});
test('cache shares one request, serves stale, and survives a failed refresh', async () => {
  let now = 0;
  let calls = 0;
  const c = new Cache(2, () => now);
  const load = async () => ++calls;
  const [a, b] = await Promise.all([c.get('k', 1, load), c.get('k', 1, load)]);
  assert.deepEqual([a.value, b.value, calls], [1, 1, 1]);
  now = 2000;
  const stale = await c.get('k', 1, async () => { throw new Error('down'); });
  assert.deepEqual([stale.value, stale.state], [1, 'STALE']);
  await c.get('x', 1, load);
  await c.get('y', 1, load);
  assert.equal(c.size, 2);
});
test('files: ranges, and nothing outside the folder', async () => {
  assert.deepEqual(parseRange('bytes=2-4', 10), { start: 2, end: 4 });
  assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9 });
  assert.deepEqual(parseRange('bytes=5-', 10), { start: 5, end: 9 });
  assert.equal(parseRange('bytes=10-', 10), 'invalid');
  assert.equal(parseRange(undefined, 10), null);
  const base = await listen(async (q, r) => { if (!(await sendFile(q, r, join(dir, 'media'), q.url!))) r.writeHead(404).end('no'); });
  const part = await fetch(`${base}/clip.mp4`, { headers: { range: 'bytes=2-4' } });
  assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 2-4/10', '234']);
  for (const p of ['/..%2fsecret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/', '/nope.mp4', '/%00']) assert.equal((await fetch(base + p)).status, 404, p);
});
