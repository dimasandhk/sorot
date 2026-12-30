# Sorot

A film, series and anime guide with its own player. Out of the box it lists trending, popular, top-rated and upcoming films, series and anime: film data comes through a public TMDB proxy, and titles without a video source of their own play in the Vidy embed player. Free films and videos in `library.json` play in the built-in player first.

## Run it

Needs Node 22.18 or newer.

```
npm install
npm run dev        # http://localhost:5173
```

For a production build:

```
npm run build
npm start          # http://localhost:4173
```

`npm test` runs the tests. `npm run typecheck` checks the types.

## Deploy on Vercel

The repo deploys as one Vercel project. `vercel.json` serves the app for every non-API path, so deep links such as `/movie` and `/title/movie/1396` work on reload, and rewrites `/api/*` to the Vercel Function in `api/index.ts`. Add the variables you use in `.env` (`VITE_APP_PASSWORD_*`, `TMDB_API_KEY`, `TMDB_PROXY_URL`) to the project's environment variables, then deploy with `vercel --prod` or connect the Git repository.

Changing a `VITE_*` variable (such as the password) requires a new deployment because Vite inlines them at build time.

## Film data, key and proxy

Nothing needs to be configured. Without a key, film and series lookups go through a public TMDB proxy (`https://layarku-nine.vercel.app/api/tmdb`), so the trending, popular and top-rated rows are filled automatically. Set `TMDB_PROXY_URL` in `.env` to point at your own copy, or leave it empty to turn the proxy off.

To call TMDB directly instead:

1. Create a free account at https://www.themoviedb.org and request an API key under Settings, API.
2. Copy `.env.example` to `.env` and set `TMDB_API_KEY`. Both the short v3 key and the long v4 token work.
3. Restart the server.

The key stays on the server. The browser only talks to `/api`.

## Optional password gate (client-side)

To put a password screen in front of the app:

```
npm run gate -- "your long password" ["a second password" ...]
```

Pass as many passwords as you like: `VITE_APP_PASSWORD_HASH` holds a comma-separated list of hashes sharing one salt, and any listed password unlocks the site. Copy the three printed lines into `.env` (or the Vercel project's build environment variables) and rebuild or redeploy. Vite inlines them at build time, so changing the passwords means rebuilding. Leaving the variables empty turns the gate off.

The password itself is never stored: the browser derives a PBKDF2 hash and compares it with `VITE_APP_PASSWORD_HASH`. This is a casual UI lock, not real security. The JS bundles and `/api` routes remain public, and the unlock flag in `sessionStorage`/`localStorage` can be set by hand. Use a long password, and use server-side protection if the content needs real privacy.

Wrong passwords are rate-limited in the browser (a small built-in fail2ban, `src/lib/fail2ban.ts`): after 5 wrong tries within 10 minutes, the gate locks that browser for 10 minutes. The countdown survives reloads and new tabs through `localStorage`; clearing site data resets it. Tune the numbers in `FAIL2BAN` if needed.

## Playback

- Your `library.json` videos and the free public-domain films play in the built-in player.
- Other films, series and anime play in the provider's iframe (Vidy by default), with the same resume, history and auto-next handling. Set `EMBED_PLAYER=off` to turn it off, or replace the templates with `EMBED_TV_URL`, `EMBED_MOVIE_URL` and `EMBED_ANIME_URL`. The iframe is served through `/api/embed` without a `sandbox` attribute, so Vidy does not show its sandbox warning while its click-through ad script is skipped.

These titles come from third-party players and may not be licensed in your country.

## Add your own videos

Copy `library.example.json` to `library.json`. Each entry links a title to files that you own or have licensed:

- Keys are `kind:id`, where kind is `free`, `movie`, `tv` or `anime`. The ID is in the address of the title page.
- `url` is either a web address, or `/media/...` for a file in the `media` folder.
- Series use `episodes` with keys such as `1x3` (season 1, episode 3).
- `subtitles` and `segments` (for skip intro, recap and credits) are optional.

Your sources are tried first. Changes show up without a restart.

## Features

| Feature | How it works |
| --- | --- |
| API key hidden behind a proxy | Only fixed lookups are possible, with a cache and a rate limit |
| Indonesian and English | Missing Indonesian text falls back to English |
| Filters | Stored in the address, so a filtered page can be shared |
| Several sources with automatic failover | Sources are open films and your own files |
| Own player with resume per episode | One `<video>` per attempt, so a failed source leaves nothing behind |
| Embed player with postMessage | Builder page with a live test at `/embed-builder` |
| Backup file for history and list | Restoring merges, and the newest entry wins |
| TMDB catalogue and iframe player | TMDB through the proxy and the Vidy iframe whenever a title has no source of its own |

Out of scope: external stream providers and video proxies, ads, and blocking of the browser's developer tools. Watch parties are also missing, because they need a WebSocket server.

## Embed API

```html
<iframe src="http://localhost:4173/embed/free/sintel?autoplay=1&t=30" allow="autoplay; fullscreen; picture-in-picture"></iframe>
```

```js
frame.contentWindow.postMessage({ target: 'sorot', action: 'seek', value: 90 }, '*');
addEventListener('message', (e) => {
  if (e.source === frame.contentWindow && e.data?.source === 'sorot') console.log(e.data.event, e.data.state);
});
```

Actions: `play`, `pause`, `togglePlay`, `restart`, `seek`, `seekBy`, `setVolume`, `mute`, `unmute`, `setSpeed`, `setSource`, `setSubtitle`, `setEpisode`, `nextEpisode`, `prevEpisode`, `getState`.

Events: `ready`, `play`, `pause`, `seeked`, `timeupdate`, `ended`, `sourcefailed`, `state`.

## Where things are

```
server/    API, cache, rate limit, TMDB and AniList clients, file serving
api/       Vercel Function that serves the /api routes in a Vercel deployment
shared/    types used on both sides
src/       the app: pages, components, player, saved data
scripts/   builds server/data/catalog.json (npm run catalog)
tests/     server and player logic
```

## Free films and licences

The 28 free titles come from the Internet Archive, plus two public HLS test streams. The catalogue script only accepts items tagged as public domain or Creative Commons. Those tags are set by whoever uploaded the item, and public domain status differs per country, so check each title before you publish this anywhere.

Film descriptions come from Wikipedia (CC BY-SA 4.0). Posters come from Wikimedia Commons, and stills were taken from the films. Subtitles marked "(auto)" were generated by speech recognition and contain mistakes.

This product uses the TMDB API but is not endorsed or certified by TMDB.
