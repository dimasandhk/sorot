// Builds server/data/catalog.json: films that may be shown freely.
// Every Internet Archive item must carry a public-domain or Creative Commons
// licence tag, otherwise it is dropped. Run with: npm run catalog
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';

interface Seed {
  id: string;
  title: string;
  year: number;
  genres: string[];
  wiki: string;
  /** Who to credit. Required by the CC BY films. */
  by?: string;
  /** The film's real licence, where the uploader tagged it loosely. */
  licence?: string;
  items?: string[];
  hls?: { label: string; url: string }[];
  episodes?: { title: string; items: string[] }[];
}

const SEEDS: Seed[] = [
  { id: 'big-buck-bunny', by: 'Blender Foundation', title: 'Big Buck Bunny', year: 2008, genres: ['Animation', 'Comedy'], wiki: 'Big_Buck_Bunny', items: ['BigBuckBunny_124', 'BigBuckBunny_328'], hls: [{ label: 'Mux', url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8' }] },
  { id: 'tears-of-steel', by: 'Blender Foundation', title: 'Tears of Steel', year: 2012, genres: ['Science Fiction'], wiki: 'Tears_of_Steel', items: ['Tears-of-Steel'], hls: [{ label: 'Unified Streaming', url: 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8' }] },
  { id: 'sintel', by: 'Blender Foundation', title: 'Sintel', year: 2010, genres: ['Animation', 'Fantasy'], wiki: 'Sintel', items: ['Sintel'] },
  { id: 'cosmos-laundromat', by: 'Blender Foundation', title: 'Cosmos Laundromat', year: 2015, genres: ['Animation', 'Fantasy'], wiki: 'Cosmos_Laundromat', items: ['CosmosLaundromatFirstCycle'] },
  { id: 'elephants-dream', by: 'Blender Foundation', title: 'Elephants Dream', year: 2006, genres: ['Animation', 'Science Fiction'], wiki: 'Elephants_Dream', items: ['ElephantsDream'] },
  { id: 'spring', by: 'Blender Foundation', licence: 'https://creativecommons.org/licenses/by/4.0/', title: 'Spring', year: 2019, genres: ['Animation', 'Fantasy'], wiki: 'Spring_(2019_film)', items: ['spring_blenderopenmovie'] },
  { id: 'sita-sings-the-blues', by: 'Nina Paley', title: 'Sita Sings the Blues', year: 2008, genres: ['Animation', 'Music'], wiki: 'Sita_Sings_the_Blues', items: ['Sita_Sings_the_Blues', 'Sita1080pFLAC'] },
  { id: 'night-of-the-living-dead', title: 'Night of the Living Dead', year: 1968, genres: ['Horror'], wiki: 'Night_of_the_Living_Dead', items: ['Night.Of.The.Living.Dead_1080p', 'night_of_the_living_dead_dvd'] },
  { id: 'his-girl-friday', title: 'His Girl Friday', year: 1940, genres: ['Comedy', 'Romance'], wiki: 'His_Girl_Friday', items: ['his_girl_friday', 'HisGirlFriday'] },
  { id: 'charade', title: 'Charade', year: 1963, genres: ['Mystery', 'Romance'], wiki: 'Charade_(1963_film)', items: ['charade-1963-cary-grant-audrey-hepburn-walter-matthau-1080p-reup', 'charade-1963-cary-grant-audrey-hepburn-comedy-mystery-romance-thriller-full-movie'] },
  { id: 'nosferatu', title: 'Nosferatu', year: 1922, genres: ['Horror', 'Silent'], wiki: 'Nosferatu', items: ['Nosferatu_DVD_quality', 'Nosferatu1922'] },
  { id: 'the-cabinet-of-dr-caligari', title: 'The Cabinet of Dr. Caligari', year: 1920, genres: ['Horror', 'Silent'], wiki: 'The_Cabinet_of_Dr._Caligari', items: ['DasKabinettdesDoktorCaligariTheCabinetofDrCaligari'] },
  { id: 'the-general', title: 'The General', year: 1926, genres: ['Comedy', 'Silent'], wiki: 'The_General_(1926_film)', items: ['The_General_Buster_Keaton', 'TheGeneral'] },
  { id: 'sherlock-jr', title: 'Sherlock Jr.', year: 1924, genres: ['Comedy', 'Silent'], wiki: 'Sherlock_Jr.', items: ['sherlockjr1924_201909'] },
  { id: 'battleship-potemkin', title: 'Battleship Potemkin', year: 1925, genres: ['Drama', 'Silent'], wiki: 'Battleship_Potemkin', items: ['BattleshipPotemkin', 'BattleshipPotemkin1925'] },
  { id: 'the-phantom-of-the-opera', title: 'The Phantom of the Opera', year: 1925, genres: ['Horror', 'Silent'], wiki: 'The_Phantom_of_the_Opera_(1925_film)', items: ['ThePhantomoftheOpera', 'ThePhantomOfTheOpera_364'] },
  { id: 'haxan', title: 'Häxan', year: 1922, genres: ['Horror', 'Silent'], wiki: 'Häxan', items: ['Haxan_tinted_and_subtitled', 'haxan-1922_202312'] },
  { id: 'house-on-haunted-hill', title: 'House on Haunted Hill', year: 1959, genres: ['Horror'], wiki: 'House_on_Haunted_Hill', items: ['The_House_On_Haunted_Hill', 'house_on_haunted_hill_ipod'] },
  { id: 'carnival-of-souls', title: 'Carnival of Souls', year: 1962, genres: ['Horror'], wiki: 'Carnival_of_Souls', items: ['CarnivalOfSoulsVideoQualityUpgrade', 'CarnivalofSouls'] },
  { id: 'the-last-man-on-earth', title: 'The Last Man on Earth', year: 1964, genres: ['Horror', 'Science Fiction'], wiki: 'The_Last_Man_on_Earth_(1964_film)', items: ['TheLastManOnEarthHD', 'TheLastManOnEarth_72'] },
  { id: 'the-little-shop-of-horrors', title: 'The Little Shop of Horrors', year: 1960, genres: ['Comedy', 'Horror'], wiki: 'The_Little_Shop_of_Horrors', items: ['TheLittleShopOfHorrors1960_765', 'The_Little_Shop_of_Horrors.mpeg'] },
  { id: 'detour', title: 'Detour', year: 1945, genres: ['Crime'], wiki: 'Detour_(1945_film)', items: ['Detour', 'Detour_66'] },
  { id: 'scarlet-street', title: 'Scarlet Street', year: 1945, genres: ['Crime'], wiki: 'Scarlet_Street', items: ['Scarlet.Street.194517', 'ScarletStreet'] },
  { id: 'the-stranger', title: 'The Stranger', year: 1946, genres: ['Crime', 'Mystery'], wiki: 'The_Stranger_(1946_film)', items: ['TheStranger720p', 'TheStranger_0'] },
  { id: 'my-man-godfrey', title: 'My Man Godfrey', year: 1936, genres: ['Comedy', 'Romance'], wiki: 'My_Man_Godfrey', items: ['MyManGodfrey1936'] },
  { id: 'a-trip-to-the-moon', title: 'A Trip to the Moon', year: 1902, genres: ['Science Fiction', 'Silent'], wiki: 'A_Trip_to_the_Moon', items: ['ATripToTheMoon20Fps'] },
  { id: 'caminandes', by: 'Blender Foundation', title: 'Caminandes', year: 2013, genres: ['Animation', 'Comedy'], wiki: 'Caminandes', episodes: [
    { title: 'Llama Drama', items: ['Caminandes1LlamaDrama'] }, { title: 'Gran Dillama', items: ['Caminandes2GranDillama'] }, { title: 'Llamigos', items: ['CaminandesLlamigos'] } ] },
  { id: 'superman-1941', title: 'Superman (Fleischer cartoons)', year: 1941, genres: ['Animation', 'Action'], wiki: 'Superman_(1940s_animated_film_series)', episodes: [] },
];

const UA = { 'User-Agent': 'SorotCatalogBuilder/0.1 (local experiment)' };
const getJson = async (url: string): Promise<any> => {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(45_000) });
      if (r.status === 404) return null;
      if (r.status === 429) { const wait = Math.min(90, Number(r.headers.get('retry-after')) || 30); if (i < 2) { console.log(`rate limited, waiting ${wait}s`); await new Promise((ok) => setTimeout(ok, wait * 1000)); continue; } }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) {
      if (i >= 2) throw new Error(`${url}: ${(e as Error).message}`);
      await new Promise((ok) => setTimeout(ok, 1500 * (i + 1)));
    }
  }
};
const FREE = /creativecommons\.org\/(publicdomain|licenses\/(publicdomain|by|by-sa|by-nd|by-nc|by-nc-sa|by-nc-nd))\b/i;
const toSec = (v: unknown) => { const s = String(v ?? ''); return s.includes(':') ? s.split(':').reduce((a, p) => a * 60 + Number(p), 0) : Number(s) || 0; };
const fileUrl = (id: string, name: string) => `https://archive.org/download/${id}/${name.split('/').map(encodeURIComponent).join('/')}`;
const notes: string[] = [];

async function archiveItem(id: string) {
  const d = await getJson(`https://archive.org/metadata/${id}`);
  if (!d?.metadata) { notes.push(`missing item ${id}`); return null; }
  const licence = String(d.metadata.licenseurl ?? '');
  if (!FREE.test(licence)) { notes.push(`no free licence on ${id}: "${licence}"`); return null; }
  const vids = (d.files as any[]).filter((f) => /\.mp4$/i.test(f.name) && toSec(f.length) > 20)
    .map((f) => ({ name: f.name as string, size: Number(f.size), height: Number(f.height) || 0, length: toSec(f.length) }));
  const subs = (d.files as any[]).filter((f) => /\.(srt|vtt)$/i.test(f.name)).map((f) => f.name as string);
  return { id, licence, vids, subs };
}
type Item = NonNullable<Awaited<ReturnType<typeof archiveItem>>>;

function sourcesFrom(item: Item, mirror: number) {
  const longest = Math.max(0, ...item.vids.map((v) => v.length));
  return item.vids.filter((v) => v.length > longest * 0.9 && v.size < 3.5e9)
    .sort((a, b) => b.height - a.height || b.size - a.size)
    .filter((v, i, all) => all.findIndex((o) => o.height === v.height) === i).slice(0, 2)
    .map((v) => ({ label: `Archive ${mirror}`, type: 'mp4', url: fileUrl(item.id, v.name), height: v.height, duration: Math.round(v.length), page: `https://archive.org/details/${item.id}`, licence: item.licence }));
}

// Wikipedia is asked for every title in a few batched calls, not one by one.
interface Wiki { en?: string; id?: string; page?: string; poster?: string }
const wikiInfo = new Map<string, Wiki>();
async function wikiBatch(lang: 'en' | 'id', titles: string[], extra: string): Promise<Map<string, any>> {
  const found = new Map<string, any>();
  for (let i = 0; i < titles.length; i += 20) {
    const chunk = titles.slice(i, i + 20);
    const d = await getJson(`https://${lang}.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&maxlag=5&prop=extracts|info${extra}&inprop=url&exintro=1&explaintext=1&exlimit=20&titles=${chunk.map(encodeURIComponent).join('|')}`);
    const alias = new Map<string, string>();
    for (const n of [...(d?.query?.normalized ?? []), ...(d?.query?.redirects ?? [])]) alias.set(n.from, n.to);
    const pages = new Map<string, any>((d?.query?.pages ?? []).map((p: any) => [p.title, p]));
    for (const t of chunk) { let k = t; for (let hop = 0; hop < 4 && alias.has(k); hop++) k = alias.get(k)!; const p = pages.get(k); if (p && !p.missing) found.set(t, p); }
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  return found;
}
const firstSentences = (t: string | undefined) => { const para = (t ?? '').split('\n')[0]!.trim(); return para.length <= 620 ? para : para.slice(0, para.lastIndexOf('. ', 620) + 1) || para.slice(0, 620); };
async function loadWiki() {
  const en = await wikiBatch('en', SEEDS.map((s) => s.wiki), '|pageimages|langlinks&piprop=thumbnail&pithumbsize=500&pilimit=50&lllang=id&lllimit=500');
  const idTitles = new Map<string, string>();
  for (const s of SEEDS) { const t = en.get(s.wiki)?.langlinks?.[0]?.title; if (t) idTitles.set(s.wiki, t); }
  const local = await wikiBatch('id', [...idTitles.values()], '');
  for (const s of SEEDS) {
    const p = en.get(s.wiki); if (!p) notes.push(`no wikipedia page: ${s.wiki}`);
    const thumb = p?.thumbnail;
    wikiInfo.set(s.wiki, { en: firstSentences(p?.extract), id: firstSentences(local.get(idTitles.get(s.wiki) ?? '')?.extract), page: p?.fullurl,
      poster: thumb && /\/wikipedia\/commons\//.test(thumb.source) && thumb.height / thumb.width > 1.15 ? thumb.source : undefined });
  }
}

const LANGS: Record<string, string> = { en: 'English', id: 'Indonesia', es: 'Español', fr: 'Français', it: 'Italiano', de: 'Deutsch', pt: 'Português' };
/** Saves subtitles next to the app: archive.org does not let other sites read them. */
async function subtitlesFor(id: string, item: Item | undefined, video: string) {
  if (!item) return [];
  const best = new Map<string, { file: string; auto: boolean; score: number }>();
  for (const file of item.subs) {
    const auto = /\.asr\.srt$/i.test(file);
    const lang = auto ? 'en' : (/\.([a-z]{2})\.(srt|vtt)$/i.exec(file)?.[1]?.toLowerCase() ?? 'en');
    let score = 0;
    while (score < file.length && file[score] === video[score]) score++;
    if (!best.has(lang) || best.get(lang)!.score < score) best.set(lang, { file, auto, score });
  }
  const out = [];
  for (const [lang, { file, auto }] of best) {
    const r = await fetch(fileUrl(item.id, file), { headers: UA, signal: AbortSignal.timeout(45_000) });
    if (!r.ok) { notes.push(`subtitle ${file}: HTTP ${r.status}`); continue; }
    const name = `${id}.${lang}.${file.split('.').pop()!.toLowerCase()}`;
    await writeFile(new URL(name, SUBS), Buffer.from(await r.arrayBuffer()));
    out.push({ lang, label: `${LANGS[lang] ?? lang}${auto ? ' (auto)' : ''}`, url: `/subs/${name}` });
  }
  return out;
}

const PUBLIC = new URL('../public/', import.meta.url);
const SUBS = new URL('subs/', PUBLIC);
const local = (dir: string, id: string) => (existsSync(new URL(`${dir}/${id}.webp`, PUBLIC)) ? `/${dir}/${id}.webp` : undefined);
// Cinema release order. The archive item lists them alphabetically.
const SUPERMAN: [RegExp, string][] = [[/^superman_\(1941\)/, 'Superman'], [/mechanical/i, 'The Mechanical Monsters'], [/billion/i, 'Billion Dollar Limited'], [/arctic/i, 'The Arctic Giant'], [/bulleteers/i, 'The Bulleteers'], [/telescope/i, 'The Magnetic Telescope'], [/earthquake/i, 'Electric Earthquake'], [/volcano/i, 'Volcano']];

async function build(seed: Seed) {
  const w = wikiInfo.get(seed.wiki) ?? {};
  const base = { id: seed.id, title: seed.title, year: seed.year, genres: seed.genres, by: seed.by, overview: { en: w.en ?? '', id: w.id ?? '' }, wiki: w.page, poster: local('posters', seed.id) ?? w.poster, backdrop: local('stills', seed.id) };
  const pack = async (key: string, ids: string[], hls: Seed['hls'] = []) => {
    const items = (await Promise.all(ids.map(archiveItem))).filter((x): x is Item => !!x);
    const mp4 = items.flatMap((it, i) => sourcesFrom(it, i + 1));
    const sources = [...hls.map((h) => ({ label: h.label, type: 'hls', url: h.url, height: 0, duration: 0, page: w.page, licence: items[0]?.licence ?? '' })), ...mp4].map((s) => ({ ...s, licence: seed.licence ?? s.licence }));
    return { duration: mp4[0]?.duration ?? 0, sources, subtitles: await subtitlesFor(key, items[0], decodeURIComponent(mp4[0]?.url.split('/').pop() ?? '')) };
  };
  if (seed.id === 'superman-1941') {
    const it = await archiveItem('Superman_cartoons');
    const episodes = SUPERMAN.flatMap(([match, title]) => {
      const v = it?.vids.find((x) => match.test(x.name));
      if (!it || !v) { notes.push(`superman: no file for ${title}`); return []; }
      return [{ title, duration: Math.round(v.length), sources: [{ label: 'Archive 1', type: 'mp4', url: fileUrl(it.id, v.name), height: v.height, duration: Math.round(v.length), page: `https://archive.org/details/${it.id}`, licence: it.licence }], subtitles: [] }];
    });
    return { ...base, episodes };
  }
  if (seed.episodes) return { ...base, episodes: await Promise.all(seed.episodes.map(async (e, i) => ({ title: e.title, ...(await pack(`${seed.id}-${i + 1}`, e.items)) }))) };
  return { ...base, ...(await pack(seed.id, seed.items ?? [], seed.hls)) };
}

await mkdir(SUBS, { recursive: true });
await loadWiki();
const out: any[] = [];
let next = 0;
await Promise.all(Array.from({ length: 3 }, async () => { while (next < SEEDS.length) { const i = next++; try { out[i] = await build(SEEDS[i]!); } catch (e) { notes.push(`FAILED ${SEEDS[i]!.id}: ${(e as Error).message}`); } } }));
const ok = out.filter((t) => t && (t.sources?.length || t.episodes?.length));
await writeFile(new URL('../server/data/catalog.json', import.meta.url), JSON.stringify(ok, null, 1) + '\n');
for (const t of ok) console.log(`${t.id.padEnd(28)} src=${t.sources?.length ?? '-'} eps=${t.episodes?.length ?? '-'} h=${(t.sources ?? t.episodes?.[0]?.sources ?? []).map((s: any) => s.type === 'hls' ? 'hls' : s.height).join('/')} subs=${t.subtitles?.length ?? 0} en=${t.overview.en.length} id=${t.overview.id.length} poster=${t.poster ?? 'NONE'} still=${t.backdrop ?? 'NONE'}`);
console.log(`\n${ok.length}/${SEEDS.length} titles\nNOTES\n` + notes.join('\n'));
