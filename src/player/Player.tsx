import {
  ArrowLeftIcon, ClockClockwiseIcon, ClockCounterClockwiseIcon, CornersInIcon, CornersOutIcon, PauseIcon, PictureInPictureIcon, PlayIcon,
  SkipForwardIcon, SlidersHorizontalIcon, SpeakerHighIcon, SpeakerLowIcon, SpeakerXIcon, SubtitlesIcon,
} from '@phosphor-icons/react';
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref, type RefObject } from 'react';
import type { Playback } from '../../shared/types.ts';
import { clock, useI18n, type Key } from '../lib/i18n.ts';
import { setSetting, settings, useStore } from '../lib/store.ts';
import { firstSource, nextSource, SkipList, type FailReason } from './failover.ts';
import { useSubtitles } from './useSubtitles.ts';
import { VideoSurface, type Quality } from './VideoSurface.tsx';

export interface PlayerState { ready: boolean; playing: boolean; ended: boolean; time: number; duration: number; volume: number; muted: boolean; speed: number; source: string | null; subtitle: string }
export interface PlayerHandle {
  play: () => void; pause: () => void; toggle: () => void; seek: (s: number) => void; seekBy: (s: number) => void;
  setVolume: (v: number) => void; setMuted: (m: boolean) => void; setSpeed: (s: number) => void; setSource: (id: string) => void; setSubtitle: (id: string) => void; state: () => PlayerState;
}
export interface PlayerProps {
  playback: Playback;
  title: string;
  subtitle?: string;
  backdrop?: string;
  startAt: number;
  autoPlay: boolean;
  next?: { label: string; go: () => void };
  onBack?: () => void;
  onProgress?: (time: number, duration: number) => void;
  onEvent?: (event: string) => void;
  handle?: Ref<PlayerHandle>;
  frame: RefObject<HTMLDivElement | null>;
  extra?: ReactNode;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const BOOSTS = [1, 1.5, 2, 3];
const SAVE_EVERY = 5000;
const skip = new SkipList();
let sessionSpeed = 1;

export function Player({ playback, title, subtitle, backdrop, startAt, autoPlay, next, onBack, onProgress, onEvent, handle, frame, extra }: PlayerProps) {
  const { t } = useI18n();
  const prefs = useStore(settings);
  const { sources, segments } = playback;
  const video = useRef<HTMLVideoElement>(null);
  const now = useRef({ time: startAt, duration: 0 });
  const tried = useRef(new Set<string>());
  const wantsPlay = useRef(autoPlay);

  const [attempt, setAttempt] = useState(() => ({ n: 0, source: firstSource(sources, skip), at: startAt }));
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [failures, setFailures] = useState<Record<string, FailReason>>({});
  const [note, setNote] = useState('');
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [ended, setEnded] = useState(false);
  const [speed, setSpeedState] = useState(sessionSpeed);
  const [quality, setQuality] = useState<Quality | null>(null);
  const [level, setLevel] = useState(-1);
  const [boost, setBoost] = useState(1);
  const [menu, setMenu] = useState<'subtitles' | 'options' | null>(null);
  const [awake, setAwake] = useState(true);
  const [full, setFull] = useState(false);

  const source = useMemo(() => sources.find((s) => s.id === attempt.source), [sources, attempt.source]);
  const subs = useSubtitles(video, attempt.n, playback.subtitles);
  const label = (id: string | null): string => { const s = sources.find((x) => x.id === id); return s ? `${s.label}${s.height ? `, ${s.height}p` : ''}` : ''; };
  const latest = useRef({ onProgress, onEvent });
  latest.current = { onProgress, onEvent };
  const emit = useCallback((e: string): void => latest.current.onEvent?.(e), []);
  const save = useCallback((): void => { const { time, duration } = now.current; if (time > 0 && duration > 0) latest.current.onProgress?.(time, duration); }, []);

  const load = (id: string, at: number, message = ''): void => {
    setStatus('loading');
    setNote(message);
    setPlaying(false);
    setWaiting(false);
    setEnded(false);
    setLevel(-1);
    setBoost(1);
    setAttempt((a) => ({ n: a.n + 1, source: id, at }));
  };
  const onFail = (reason: FailReason, at: number): void => {
    if (!source) return;
    skip.fail(source.url);
    tried.current.add(source.id);
    setFailures((f) => ({ ...f, [source.id]: reason }));
    const following = nextSource(sources, tried.current, skip);
    emit('sourcefailed');
    if (following) load(following, at, t('switching', { x: label(source.id), y: label(following) }));
    else { setStatus('failed'); setPlaying(false); }
  };
  const pickSource = (id: string): void => {
    const s = sources.find((x) => x.id === id);
    if (!s) return;
    skip.forget(s.url);
    tried.current.clear();
    setFailures({});
    load(id, now.current.time);
  };

  const play = useCallback((): void => { wantsPlay.current = true; void video.current?.play().catch(() => {}); }, []);
  const pause = useCallback((): void => { wantsPlay.current = false; video.current?.pause(); }, []);
  const toggle = useCallback((): void => { if (video.current?.paused) play(); else pause(); }, [play, pause]);
  const seek = useCallback((s: number): void => {
    const v = video.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.min(Math.max(0, s), v.duration);
    now.current.time = v.currentTime;
  }, []);
  const seekBy = useCallback((d: number): void => { if (video.current) seek(video.current.currentTime + d); }, [seek]);
  const setSpeed = useCallback((s: number): void => { sessionSpeed = s; setSpeedState(s); }, []);
  const setVolume = useCallback((v: number): void => setSetting({ volume: Math.round(Math.min(1, Math.max(0, v)) * 100) / 100, muted: v <= 0 }), []);
  const toggleFull = useCallback((): void => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (frame.current?.requestFullscreen) void frame.current.requestFullscreen().catch(() => {});
    else (video.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null)?.webkitEnterFullscreen?.();
  }, [frame]);
  const togglePip = useCallback((): void => {
    if (document.pictureInPictureElement) void document.exitPictureInPicture();
    else void video.current?.requestPictureInPicture?.().catch(() => {});
  }, []);

  useImperativeHandle(handle, () => ({
    play, pause, toggle, seek, seekBy, setVolume, setSpeed, setSource: pickSource, setSubtitle: subs.choose,
    setMuted: (muted) => setSetting({ muted }),
    state: () => ({ ready: status === 'ready', playing, ended, time: Math.round(now.current.time * 10) / 10, duration: now.current.duration, volume: prefs.volume, muted: prefs.muted, speed, source: attempt.source, subtitle: subs.chosen }),
  }));

  // Follow the current <video>. A new attempt means a new element.
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    let savedAt = Date.now();
    const on: [keyof HTMLVideoElementEventMap, () => void][] = [
      ['play', () => { setPlaying(true); setEnded(false); emit('play'); }],
      ['pause', () => { setPlaying(false); save(); emit('pause'); }],
      ['playing', () => { setWaiting(false); setNote(''); }],
      ['waiting', () => setWaiting(true)],
      ['seeked', () => { setWaiting(false); emit('seeked'); }],
      ['durationchange', () => { if (Number.isFinite(v.duration)) now.current.duration = v.duration; }],
      ['timeupdate', () => {
        if (v.readyState < 2 || v.seeking) return;
        now.current.time = v.currentTime;
        emit('timeupdate');
        if (Date.now() - savedAt > SAVE_EVERY) { savedAt = Date.now(); save(); }
      }],
      ['ended', () => { now.current.time = v.duration; setEnded(true); setPlaying(false); save(); emit('ended'); }],
    ];
    for (const [e, fn] of on) v.addEventListener(e, fn);
    return () => { for (const [e, fn] of on) v.removeEventListener(e, fn); };
  }, [attempt.n, save, emit]);

  useEffect(() => { const v = video.current; if (v) { v.volume = prefs.volume; v.muted = prefs.muted; } }, [prefs.volume, prefs.muted, attempt.n]);
  useEffect(() => { if (video.current) video.current.playbackRate = speed; }, [speed, attempt.n, status]);

  // The last position must survive closing the tab or leaving the page.
  useEffect(() => {
    const hidden = (): void => { if (document.hidden) save(); };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', save);
    return () => { document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', save); save(); };
  }, [save]);

  // Volume boost needs Web Audio, which plays silence for hosts without CORS headers.
  const gain = useRef<{ node: GainNode; ctx: AudioContext } | null>(null);
  useEffect(() => {
    if (gain.current) { gain.current.node.gain.value = boost; return; }
    if (boost === 1 || !video.current || !source?.cors) return;
    const ctx = new AudioContext();
    const node = ctx.createGain();
    node.gain.value = boost;
    ctx.createMediaElementSource(video.current).connect(node).connect(ctx.createDynamicsCompressor()).connect(ctx.destination);
    gain.current = { node, ctx };
  }, [boost, source]);
  useEffect(() => () => { void gain.current?.ctx.close(); gain.current = null; }, [attempt.n]);

  useEffect(() => {
    const change = (): void => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);

  // Controls hide while the film plays untouched.
  const idle = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wake = useCallback((): void => {
    setAwake(true);
    clearTimeout(idle.current);
    idle.current = setTimeout(() => setAwake(false), 3000);
  }, []);
  useEffect(() => { wake(); return () => clearTimeout(idle.current); }, [wake]);
  const visible = awake || !playing || menu !== null;

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const el = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey || el.closest('input:not([data-seek]), select, textarea, dialog')) return;
    const onButton = !!el.closest('button, a');
    const run = (fn: () => void): void => { e.preventDefault(); fn(); wake(); };
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === 'Escape' && menu) return run(() => setMenu(null));
    if (status !== 'ready') return;
    if (k === ' ' && !onButton) return run(toggle);
    if (k === 'k') return run(toggle);
    if (k === 'ArrowLeft') return run(() => seekBy(-5));
    if (k === 'ArrowRight') return run(() => seekBy(5));
    if (k === 'j') return run(() => seekBy(-10));
    if (k === 'l') return run(() => seekBy(10));
    if (k === 'ArrowUp') return run(() => setVolume(prefs.volume + 0.05));
    if (k === 'ArrowDown') return run(() => setVolume(prefs.volume - 0.05));
    if (k === 'm') return run(() => setSetting({ muted: !prefs.muted }));
    if (k === 'f') return run(toggleFull);
    if (k === 'p') return run(togglePip);
    if (k === 'n' && next) return run(next.go);
    if (k === 'c') return run(() => subs.choose(subs.chosen ? '' : (subs.choices[0]?.id ?? '')));
    if (/^[0-9]$/.test(k)) return run(() => seek((now.current.duration * Number(k)) / 10));
  };
  useEffect(() => {
    const down = (e: KeyboardEvent): void => keys.current(e);
    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, []);

  const VolumeIcon = prefs.muted || prefs.volume === 0 ? SpeakerXIcon : prefs.volume < 0.5 ? SpeakerLowIcon : SpeakerHighIcon;

  return (
    <div className={`player ${visible ? '' : 'player-idle'}`} onPointerMove={wake} onFocusCapture={wake} style={{ '--sub-size': prefs.subtitleSize } as CSSProperties}>
      {source && status !== 'failed' && (
        <VideoSurface key={attempt.n} source={source} startAt={attempt.at} autoPlay={wantsPlay.current} videoRef={video}
          onReady={() => { setStatus('ready'); emit('ready'); }} onBlocked={() => { wantsPlay.current = false; }} onFail={onFail} onQuality={setQuality} />
      )}
      {status !== 'ready' && backdrop && <img className="player-backdrop" src={backdrop} alt="" />}
      <div className="player-hit" onClick={(e) => {
        if (menu) return setMenu(null);
        if ((e.nativeEvent as PointerEvent).pointerType === 'touch') return setAwake((a) => !a);
        if (status === 'ready') toggle();
      }} onDoubleClick={toggleFull} />
      {subs.line && <p className="player-subtitle">{subs.line}</p>}

      <p className="sr-only" role="status">{status === 'loading' ? note || t('connecting', { x: label(attempt.source) }) : ''}</p>
      {status === 'loading' && <div className="player-center" aria-hidden><span className="player-load" /><span>{note || t('connecting', { x: label(attempt.source) })}</span></div>}
      {status === 'ready' && waiting && playing && <div className="player-center" aria-hidden><span className="player-load" /></div>}
      {status === 'ready' && !playing && !ended && <button className="player-big" onClick={play} aria-label={t('play')}><PlayIcon weight="fill" size={34} /></button>}
      {status === 'failed' && (
        <div className="player-center" role="alert">
          <strong>{t('allFailed')}</strong>
          <span>{t('allFailedBody')}</span>
          <button className="btn btn-primary" onClick={() => pickSource(sources[0]!.id)}>{t('retry')}</button>
        </div>
      )}
      {ended && next && <NextUp label={next.label} auto={prefs.autoNext} go={next.go} cancel={() => setEnded(false)} />}

      <div className="player-top">
        {onBack && <button className="icon-btn" onClick={onBack} aria-label={t('back')}><ArrowLeftIcon size={22} /></button>}
        <div className="player-title"><strong>{title}</strong>{subtitle && <span>{subtitle}</span>}</div>
      </div>

      <div className="player-bar" inert={status !== 'ready' && !menu ? true : undefined}>
        <SkipSegment video={video} attempt={attempt.n} segments={segments} seek={seek} />
        <SeekBar video={video} attempt={attempt.n} seek={seek} segments={segments} />
        <div className="player-buttons">
          <button className="icon-btn" onClick={toggle} aria-label={t(playing ? 'pause' : 'play')}>{playing ? <PauseIcon weight="fill" size={24} /> : <PlayIcon weight="fill" size={24} />}</button>
          <button className="icon-btn" onClick={() => seekBy(-10)} aria-label={t('rewind')}><ClockCounterClockwiseIcon size={22} /></button>
          <button className="icon-btn" onClick={() => seekBy(10)} aria-label={t('forward')}><ClockClockwiseIcon size={22} /></button>
          <button className="icon-btn" onClick={() => setSetting({ muted: !prefs.muted })} aria-label={t(prefs.muted ? 'unmute' : 'mute')}><VolumeIcon size={22} /></button>
          <input className="player-volume" type="range" min={0} max={1} step={0.05} value={prefs.muted ? 0 : prefs.volume} onChange={(e) => setVolume(Number(e.target.value))} aria-label={t('volume')} />
          <span className="player-gap" />
          {next && <button className="icon-btn" onClick={next.go} aria-label={t('nextEpisode')}><SkipForwardIcon size={22} /></button>}
          {extra}
          <button className="icon-btn" aria-label={t('subtitles')} aria-expanded={menu === 'subtitles'} onClick={() => setMenu(menu === 'subtitles' ? null : 'subtitles')}><SubtitlesIcon size={22} weight={subs.chosen ? 'fill' : 'regular'} /></button>
          <button className="icon-btn" aria-label={t('options')} aria-expanded={menu === 'options'} onClick={() => setMenu(menu === 'options' ? null : 'options')}><SlidersHorizontalIcon size={22} /></button>
          {'pictureInPictureEnabled' in document && document.pictureInPictureEnabled && <button className="icon-btn hide-small" onClick={togglePip} aria-label={t('pip')}><PictureInPictureIcon size={22} /></button>}
          <button className="icon-btn" onClick={toggleFull} aria-label={t(full ? 'exitFullscreen' : 'fullscreen')}>{full ? <CornersInIcon size={22} /> : <CornersOutIcon size={22} />}</button>
        </div>
      </div>

      {menu === 'subtitles' && (
        <div className="player-menu" role="group" aria-label={t('subtitles')}>
          <Choice label={t('subtitles')} value={subs.chosen} onPick={subs.choose} options={[{ value: '', label: t('off') }, ...subs.choices.map((c) => ({ value: c.id, label: c.label }))]} />
          {subs.error && <p className="player-warn" role="alert">{t(subs.error === 'bad' ? 'subtitleBad' : 'subtitleFailed')}</p>}
          <label className="btn btn-small">{t('loadSubtitle')}<input className="sr-only" type="file" accept=".srt,.vtt" onChange={(e) => { const f = e.target.files?.[0]; if (f) void subs.addFile(f); e.target.value = ''; }} /></label>
          <Stepper label={t('subtitleDelay')} value={`${subs.delay > 0 ? '+' : ''}${subs.delay.toFixed(1)} s`} down={() => subs.setDelay((d) => Math.round((d - 0.5) * 10) / 10)} up={() => subs.setDelay((d) => Math.round((d + 0.5) * 10) / 10)} />
          <Stepper label={t('subtitleSize')} value={`${Math.round(prefs.subtitleSize * 100)}%`} down={() => setSetting({ subtitleSize: Math.max(0.7, Math.round((prefs.subtitleSize - 0.1) * 10) / 10) })} up={() => setSetting({ subtitleSize: Math.min(2, Math.round((prefs.subtitleSize + 0.1) * 10) / 10) })} />
        </div>
      )}
      {menu === 'options' && (
        <div className="player-menu" role="group" aria-label={t('options')}>
          <Choice label={t('speed')} value={speed} onPick={setSpeed} options={SPEEDS.map((s) => ({ value: s, label: `${s}x` }))} inline />
          {quality && <Choice label={t('quality')} value={level} onPick={(i) => { setLevel(i); quality.set(i); }} options={[{ value: -1, label: t('qualityAuto') }, ...quality.levels.map((l) => ({ value: l.index, label: `${l.height}p` }))]} inline />}
          <Choice label={t('source')} value={attempt.source ?? ''} onPick={pickSource} options={sources.map((s) => ({ value: s.id, label: label(s.id), note: failures[s.id] && t(`fail.${failures[s.id]!}` as Key) }))} />
          {source?.cors ? <Choice label={t('boost')} value={boost} onPick={setBoost} options={BOOSTS.map((b) => ({ value: b, label: `${b * 100}%` }))} inline /> : <p className="player-note">{t('boost')}: {t('boostNo')}</p>}
        </div>
      )}
    </div>
  );
}

function Choice<V extends string | number>({ label, value, options, onPick, inline }: { label: string; value: V; options: { value: V; label: string; note?: string }[]; onPick: (v: V) => void; inline?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label}>
      <p className="player-menu-label">{label}</p>
      <div className={inline ? 'choice-inline' : 'choice-list'}>
        {options.map((o) => <button key={o.value} role="radio" aria-checked={o.value === value} onClick={() => onPick(o.value)}>{o.label}{o.note && <small>{o.note}</small>}</button>)}
      </div>
    </div>
  );
}
function Stepper({ label, value, down, up }: { label: string; value: string; down: () => void; up: () => void }) {
  return <div className="stepper"><span>{label}</span><button onClick={down} aria-label={`${label} -`}>-</button><output>{value}</output><button onClick={up} aria-label={`${label} +`}>+</button></div>;
}

/** Keeps its own clock so the rest of the player does not re-render several times a second. */
function useClock(video: RefObject<HTMLVideoElement | null>, attempt: number) {
  const [c, setC] = useState({ time: 0, duration: 0, buffered: 0 });
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const read = (): void => {
      let buffered = 0;
      for (let i = 0; i < v.buffered.length; i++) if (v.buffered.start(i) <= v.currentTime + 0.5) buffered = Math.max(buffered, v.buffered.end(i));
      setC({ time: v.currentTime, duration: Number.isFinite(v.duration) ? v.duration : 0, buffered });
    };
    const names = ['timeupdate', 'durationchange', 'progress', 'seeking', 'seeked'] as const;
    for (const n of names) v.addEventListener(n, read);
    read();
    return () => { for (const n of names) v.removeEventListener(n, read); };
  }, [video, attempt]);
  return c;
}

interface TimeProps { video: RefObject<HTMLVideoElement | null>; attempt: number; seek: (s: number) => void; segments: Playback['segments'] }
function SeekBar({ video, attempt, seek }: TimeProps) {
  const { t } = useI18n();
  const { time, duration, buffered } = useClock(video, attempt);
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? time;
  const pct = (v: number): string => `${duration ? Math.min(100, (v / duration) * 100) : 0}%`;
  const commit = (): void => { if (drag !== null) { seek(drag); setDrag(null); } };
  return (
    <div className="player-seek">
      <span className="tabular">{clock(shown)}</span>
      <input data-seek type="range" min={0} max={duration || 1} step="any" value={shown} disabled={!duration} aria-label={t('seek')} aria-valuetext={`${clock(shown)} / ${clock(duration)}`}
        style={{ '--at': pct(shown), '--buf': pct(buffered) } as CSSProperties} onChange={(e) => setDrag(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      <span className="tabular">{clock(duration)}</span>
    </div>
  );
}
function SkipSegment({ video, attempt, segments, seek }: TimeProps) {
  const { t } = useI18n();
  const { time } = useClock(video, attempt);
  const s = segments.find((x) => time >= x.start && time < x.end - 1);
  return s ? <button className="btn player-skip" onClick={() => seek(s.end)}>{t(s.kind === 'intro' ? 'skipIntro' : s.kind === 'recap' ? 'skipRecap' : 'skipOutro')}</button> : null;
}

function NextUp({ label, auto, go, cancel }: { label: string; auto: boolean; go: () => void; cancel: () => void }) {
  const { t } = useI18n();
  const [left, setLeft] = useState(10);
  const jump = useRef(go);
  jump.current = go;
  useEffect(() => {
    if (!auto) return;
    if (left <= 0) { jump.current(); return; }
    const id = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(id);
  }, [auto, left]);
  return (
    <div className="player-next" role="dialog" aria-label={t('nextEpisode')}>
      <span>{auto ? t('nextIn', { n: left }) : t('nextEpisode')}</span>
      <strong>{label}</strong>
      <div><button className="btn btn-primary" onClick={go}>{t('playNow')}</button><button className="btn" onClick={cancel}>{t('cancel')}</button></div>
    </div>
  );
}
