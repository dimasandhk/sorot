import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Card, Source } from '../shared/types.ts';
import { continueWatching, MAX_TITLES, record, resumeTime, type History } from '../src/lib/progress.ts';
import { exportBackup, history, importBackup, list, parseHistory, parseSettings, toggleSaved } from '../src/lib/store.ts';
import { parseCues } from '../src/player/cues.ts';
import { attemptsLeft, banLeft, FAIL2BAN, isBanned, NO_BAN, recordFailure } from '../src/lib/fail2ban.ts';
import { checkPassword, DEFAULT_ITERATIONS, deriveHash, gateConfig, hexToBytes } from '../src/lib/gate.ts';
import { firstSource, LIMITS, nextSource, SkipList } from '../src/player/failover.ts';
import { parseCommand } from '../src/player/messages.ts';

const card = (id: string): Card => ({ kind: 'free', id, title: id, playable: true, overview: 'long text' });
const src = (id: string): Source => ({ id, label: id, type: 'mp4', url: `https://x.test/${id}`, cors: false });

test('progress: resumes mid-film, not at the start or after the end', () => {
  const at = (time: number) => resumeTime(record({}, { card: card('a'), time, duration: 1000 }, 1)['free:a']);
  assert.equal(at(5), 0);
  assert.equal(at(500), 500);
  assert.equal(at(950), 0);
});
test('progress: a finished episode points at the next one and keeps both marks', () => {
  let h: History = record({}, { card: card('s'), season: 1, episode: 2, time: 40, duration: 100 }, 1);
  h = record(h, { card: card('s'), season: 1, episode: 1, time: 99, duration: 100, next: { season: 1, episode: 2 } }, 2);
  const e = h['free:s']!;
  assert.deepEqual([e.season, e.episode, e.time, e.done], [1, 2, 40, false]);
  assert.equal(e.episodes!['1x1']!.done, true);
  assert.equal(continueWatching(h).length, 1);
  assert.equal(resumeTime(e, 1, 1), 0);
  assert.equal(resumeTime(e, 1, 2), 40);
});
test('progress: last episode finished leaves nothing to continue', () => {
  const h = record({}, { card: card('s'), season: 1, episode: 3, time: 99, duration: 100 }, 1);
  assert.equal(continueWatching(h).length, 0);
});
test('progress: ignores unknown durations, and drops the oldest past the limit', () => {
  assert.deepEqual(record({}, { card: card('a'), time: 10, duration: Number.NaN }, 1), {});
  let h: History = {};
  for (let i = 0; i <= MAX_TITLES; i++) h = record(h, { card: card(`t${i}`), time: 50, duration: 100 }, i + 1);
  assert.equal(Object.keys(h).length, MAX_TITLES);
  assert.equal(h['free:t0'], undefined);
});
test('store: rejects damaged saved data', () => {
  assert.equal(parseSettings({ volume: 9, theme: 'pink', lang: 'id' }).volume, 1);
  assert.equal(parseSettings('nonsense').theme, 'dark');
  const now = Date.now();
  assert.deepEqual(Object.keys(parseHistory({ 'free:ok': { card: card('ok'), time: 1, duration: 2, at: now }, 'free:bad': { card: card('../x'), time: 1, duration: 2, at: now }, other: 3 })), ['free:ok']);
});
test('store: a backup restores what was exported', () => {
  history.set(record({}, { card: card('a'), time: 50, duration: 100 }, Date.now()));
  toggleSaved(card('b'));
  const backup = exportBackup();
  history.set({});
  list.set([]);
  assert.deepEqual(importBackup(backup), { titles: 1, saved: 1 });
  assert.equal(history.get()['free:a']!.time, 50);
  assert.equal(list.get()[0]!.card.id, 'b');
  assert.throws(() => importBackup('{"app":"other"}'));
});
test('cues: reads SRT and VTT, strips markup', () => {
  const srt = parseCues('\uFEFF1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i>\r\nthere\r\n\r\n2\r\n01:00:04,000 --> 01:00:05,000\r\n<img src=x onerror=alert(1)>Tom &amp; Jerry\r\n');
  assert.deepEqual(srt[0], { start: 1.5, end: 3, text: 'Hello\nthere' });
  assert.deepEqual(srt[1], { start: 3604, end: 3605, text: 'Tom & Jerry' });
  assert.deepEqual(parseCues('WEBVTT\n\nNOTE hi\n\nid\n00:02.000 --> 00:04.000 align:start\nOk'), [{ start: 2, end: 4, text: 'Ok' }]);
  assert.deepEqual(parseCues('not a subtitle'), []);
});
test('failover: tries each source once and skips recent failures', () => {
  let now = 0;
  const skip = new SkipList(() => now);
  const all = [src('a'), src('b'), src('c')];
  assert.equal(firstSource(all, skip), 'a');
  assert.equal(firstSource(all, skip, 'c'), 'c');
  skip.fail(all[0]!.url);
  assert.equal(firstSource(all, skip), 'b');
  assert.equal(nextSource(all, new Set(['b']), skip), 'c');
  assert.equal(nextSource(all, new Set(['b', 'c']), skip), 'a', 'a skipped source is still better than giving up');
  assert.equal(nextSource(all, new Set(['a', 'b', 'c']), skip), null);
  now = LIMITS.skipMs + 1;
  assert.equal(firstSource(all, skip), 'a');
  assert.equal(firstSource([], skip), null);
});
test('gate: any listed password matches, others do not', async () => {
  const salt = '00112233445566778899aabbccddeeff';
  const hash = await deriveHash('correct horse battery', salt, 10_000);
  const second = await deriveHash('staple second password', salt, 10_000);
  assert.match(hash, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(hash, second);
  const cfg = { salt, hashes: [hash, second], iterations: 10_000 };
  assert.equal(await checkPassword('correct horse battery', cfg), true);
  assert.equal(await checkPassword('staple second password', cfg), true);
  assert.equal(await checkPassword('correct horse batter', cfg), false);
  assert.equal(await checkPassword('', cfg), false);
  assert.equal(await deriveHash('correct horse battery', salt, 10_000), hash, 'same input, same hash');
  assert.equal(await deriveHash('correct horse battery', 'ff'.repeat(16), 10_000) === hash, false, 'salt changes the hash');
});
test('gate: config needs a valid salt and hashes, otherwise the gate is off', () => {
  const salt = '00112233445566778899aabbccddeeff';
  const hash = 'A'.repeat(43);
  const other = 'B'.repeat(43);
  assert.deepEqual(gateConfig({ VITE_APP_PASSWORD_SALT: salt, VITE_APP_PASSWORD_HASH: hash }), { salt, hashes: [hash], iterations: DEFAULT_ITERATIONS });
  assert.deepEqual(gateConfig({ VITE_APP_PASSWORD_SALT: salt, VITE_APP_PASSWORD_HASH: `${hash}, ${other}` })?.hashes, [hash, other]);
  assert.equal(gateConfig({ VITE_APP_PASSWORD_SALT: salt, VITE_APP_PASSWORD_HASH: hash, VITE_APP_PASSWORD_ITERATIONS: '50000' })?.iterations, 50_000);
  assert.equal(gateConfig({ VITE_APP_PASSWORD_SALT: salt, VITE_APP_PASSWORD_HASH: hash, VITE_APP_PASSWORD_ITERATIONS: '10' })?.iterations, DEFAULT_ITERATIONS);
  assert.equal(gateConfig({}), null);
  assert.equal(gateConfig({ VITE_APP_PASSWORD_SALT: 'zz', VITE_APP_PASSWORD_HASH: hash }), null);
  assert.equal(gateConfig({ VITE_APP_PASSWORD_SALT: salt, VITE_APP_PASSWORD_HASH: 'short' }), null);
  assert.equal(gateConfig({ VITE_APP_PASSWORD_SALT: salt, VITE_APP_PASSWORD_HASH: `${hash},broken` }), null, 'one bad hash turns the whole gate off');
  assert.equal(gateConfig({ VITE_APP_PASSWORD_SALT: salt, VITE_APP_PASSWORD_HASH: 'A'.repeat(44) + '!' }), null);
  assert.equal(hexToBytes('00ff'), null, 'too short');
  assert.deepEqual([...hexToBytes('00ff00ff00ff00ff')!], [0, 255, 0, 255, 0, 255, 0, 255]);
});
test('fail2ban: five wrong tries inside the window ban for ten minutes', () => {
  const t0 = 1_000_000;
  let s = { ...NO_BAN };
  for (let i = 1; i <= 4; i++) {
    s = recordFailure(s, t0 + i * 1000);
    assert.equal(isBanned(s, t0 + i * 1000), false);
    assert.equal(attemptsLeft(s, t0 + i * 1000), FAIL2BAN.maxAttempts - i, 'counts down each try');
  }
  s = recordFailure(s, t0 + 5000);
  assert.equal(isBanned(s, t0 + 5000), true);
  assert.equal(attemptsLeft(s, t0 + 5000), 0);
  assert.equal(banLeft(s, t0 + 5000), FAIL2BAN.banMs);
  assert.equal(recordFailure(s, t0 + 6000), s, 'tries while banned change nothing');
  const end = t0 + 5000 + FAIL2BAN.banMs;
  assert.equal(isBanned(s, end), false, 'ban expires');
  assert.equal(banLeft(s, end - 1), 1);
  const after = recordFailure(s, end + 1);
  assert.deepEqual([after.failures, isBanned(after, end + 1)], [1, false], 'fresh count after the ban');
});
test('fail2ban: failures outside the window do not add up', () => {
  const t0 = 2_000_000;
  let s = { ...NO_BAN };
  for (let i = 0; i < 4; i++) s = recordFailure(s, t0 + i * 1000);
  assert.equal(attemptsLeft(s, t0 + FAIL2BAN.windowMs), FAIL2BAN.maxAttempts, 'old window no longer counts');
  s = recordFailure(s, t0 + FAIL2BAN.windowMs + 1);
  assert.deepEqual([s.failures, isBanned(s, t0 + FAIL2BAN.windowMs + 1)], [1, false]);
  const strict = { maxAttempts: 2, windowMs: 1000, banMs: 5000 };
  let c = recordFailure({ ...NO_BAN }, 10, strict);
  c = recordFailure(c, 20, strict);
  assert.deepEqual(c, { failures: 0, firstFailAt: 0, bannedUntil: 5020 });
});
test('messages: accepts known commands only', () => {
  assert.deepEqual(parseCommand({ target: 'sorot', action: 'seek', value: 90 }), { action: 'seek', value: 90 });
  for (const bad of [null, 'play', { action: 'play' }, { target: 'sorot', action: 'eval' }, { target: 'sorot', action: 'seek', value: '90' }, { target: 'sorot', action: 'setVolume', value: 5 }, { target: 'sorot', action: 'seek', value: Number.NaN }, { target: 'sorot', action: 'setEpisode', episode: 0 }]) assert.equal(parseCommand(bad), null);
});
