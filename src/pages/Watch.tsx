import { ArrowLeftIcon, QueueIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import type { EmbedSource, Kind, Playback, Title } from '../../shared/types.ts';
import { Art, titlePath, watchPath } from '../components/Cards.tsx';
import { Dialog } from '../components/Dialog.tsx';
import { ErrorState, Message } from '../components/States.tsx';
import { api } from '../lib/api.ts';
import { episodeName, useI18n } from '../lib/i18n.ts';
import { resumeTime, titleKey } from '../lib/progress.ts';
import { ACCENT_HEX, history, reportProgress, settings, useStore } from '../lib/store.ts';
import { useAppearance } from '../lib/theme.ts';
import { parseCommand, type Command } from '../player/messages.ts';
import { Player, type PlayerHandle } from '../player/Player.tsx';
import { toCard, useEpisodes, useTitle } from './Title.tsx';

export const Watch = () => <Screen embed={false} />;
export const Embed = () => <Screen embed />;

const whole = (v: string | undefined, fallback: number): number => (v !== undefined && /^\d{1,4}$/.test(v) ? Number(v) : fallback);

function Screen({ embed }: { embed: boolean }) {
  useAppearance();
  const { t } = useI18n();
  const prefs = useStore(settings);
  const p = useParams() as { kind: Kind; id: string; season?: string; episode?: string };
  const [params] = useSearchParams();
  const { data: d, error, refetch } = useTitle(p.kind, p.id);
  const series = (d?.seasons.length ?? 0) > 0;
  const season = series ? whole(p.season, d?.seasons[0]?.number ?? 1) : undefined;
  const episode = series ? whole(p.episode, 1) : undefined;
  const asked = Number(params.get('t'));
  const startAt = params.has('t') && asked >= 0 ? asked : embed ? 0 : resumeTime(history.get()[titleKey({ kind: p.kind, id: p.id })], season, episode);
  const autoPlay = !embed || params.get('autoplay') === '1';
  const color = ACCENT_HEX[prefs.accent];
  const q = useQuery({
    queryKey: ['playback', p.kind, p.id, season, episode, color, Math.floor(startAt), autoPlay],
    queryFn: ({ signal }) => api.playback(p.kind, p.id, season, episode, { color, progress: startAt, autoplay: autoPlay }, signal),
    enabled: !!d,
    staleTime: 60_000,
  });
  // The frame stays mounted between episodes, so full screen survives the switch.
  const frame = useRef<HTMLDivElement>(null);
  const problem = error ?? q.error;
  const hasVideo = !!q.data && (q.data.sources.length > 0 || !!q.data.embed);
  return (
    <div ref={frame} className={`watch ${embed ? 'watch-embed' : ''}`}>
      <title>{d ? `${d.title} | Sorot` : 'Sorot'}</title>
      {problem ? <ErrorState error={problem} retry={() => void (error ? refetch() : q.refetch())} />
        : !d || !q.data ? <div className="player-center" aria-busy="true"><span className="player-load" /></div>
        : !hasVideo ? (
          <Message title={t('noSource')} body={`${t('noSourceBody')} ${t('addOwn')}`}><Link className="btn btn-primary" to={titlePath(d)} target={embed ? '_blank' : undefined}>{t('details')}</Link></Message>
        ) : <Stage key={`${d.kind}:${d.id}:${season}:${episode}`} d={d} season={season} episode={episode} playback={q.data} frame={frame} embed={embed} startAt={startAt} autoPlay={autoPlay} />}
    </div>
  );
}

interface StageProps { d: Title; season?: number; episode?: number; playback: Playback; frame: RefObject<HTMLDivElement | null>; embed: boolean; startAt: number; autoPlay: boolean }
function Stage({ d, season, episode, playback, frame, embed, startAt, autoPlay }: StageProps) {
  const { t } = useI18n();
  const prefs = useStore(settings);
  const navigate = useNavigate();
  const handle = useRef<PlayerHandle>(null);
  const { episodes } = useEpisodes(d, season ?? 1);
  const current = episodes?.find((e) => e.number === episode);
  const [picker, setPicker] = useState(false);

  const neighbour = (step: 1 | -1): { season: number; episode: number; title?: string } | undefined => {
    if (season === undefined || episode === undefined) return undefined;
    const near = episodes?.find((e) => e.number === episode + step);
    if (near) return { season, episode: near.number, title: near.title };
    const at = d.seasons.findIndex((s) => s.number === season);
    const other = d.seasons[at + step];
    const atEdge = step === 1 ? episode >= (d.seasons[at]?.episodeCount ?? 0) : episode <= 1;
    return other && atEdge ? { season: other.number, episode: step === 1 ? 1 : other.episodeCount } : undefined;
  };
  const next = neighbour(1);
  const open = (s: number, e: number): void => void navigate(embed ? `/embed/${d.kind}/${d.id}/${s}/${e}?autoplay=1` : watchPath(d, s, e), { replace: true });
  const name = (n: number, title?: string): string => episodeName(t, n, title);

  // Embed mode: commands in, events out. Only the page that frames us is listened to.
  const send = (event: string): void => {
    if (embed && window.parent !== window) window.parent.postMessage({ source: 'sorot', event, state: { ...handle.current?.state(), season, episode } }, '*');
  };
  const run = useRef<(c: Command) => void>(() => {});
  run.current = (c) => {
    const h = handle.current;
    if (!h) return;
    const n = Number(c.value);
    switch (c.action) {
      case 'play': return h.play();
      case 'pause': return h.pause();
      case 'togglePlay': return h.toggle();
      case 'restart': h.seek(0); return h.play();
      case 'seek': return h.seek(n);
      case 'seekBy': return h.seekBy(n);
      case 'setVolume': return h.setVolume(n);
      case 'mute': return h.setMuted(true);
      case 'unmute': return h.setMuted(false);
      case 'setSpeed': return h.setSpeed(n);
      case 'setSource': return h.setSource(String(c.value));
      case 'setSubtitle': return h.setSubtitle(String(c.value));
      case 'setEpisode': if (episodes?.some((e) => e.season === c.season && e.number === c.episode)) open(c.season!, c.episode!); return;
      case 'nextEpisode': if (next) open(next.season, next.episode); return;
      case 'prevEpisode': { const prev = neighbour(-1); if (prev) open(prev.season, prev.episode); return; }
      case 'getState': return send('state');
    }
  };
  useEffect(() => {
    if (!embed) return;
    const listen = (e: MessageEvent): void => {
      if (e.source !== window.parent) return;
      const c = parseCommand(e.data);
      if (c) run.current(c);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [embed]);

  const progress = embed ? undefined : (time: number, duration: number): void => reportProgress({ card: toCard(d), season, episode, time, duration, next: next && { season: next.season, episode: next.episode } });
  const subtitle = episode !== undefined ? name(episode, current?.title) : undefined;
  const following = next && { label: name(next.episode, next.title), go: () => open(next.season, next.episode) };
  const pickerButton = episodes && episodes.length > 1 ? <button className="icon-btn" onClick={() => setPicker(true)} aria-label={t('episodes')}><QueueIcon size={22} /></button> : undefined;

  return (
    <>
      {playback.sources.length === 0 && playback.embed ? (
        <EmbedStage embed={playback.embed} title={d.title} subtitle={subtitle} next={following} autoNext={prefs.autoNext} embedded={embed}
          onBack={embed ? undefined : () => void navigate(titlePath(d))} onProgress={progress} onEvent={embed ? send : undefined} extra={pickerButton} />
      ) : (
        <Player handle={handle} frame={frame} playback={playback} title={d.title} subtitle={subtitle} backdrop={d.backdrop ?? d.poster}
          startAt={startAt} autoPlay={autoPlay} onEvent={embed ? send : undefined} next={following}
          onBack={embed ? undefined : () => void navigate(titlePath(d))} onProgress={progress} extra={pickerButton} />
      )}
      {picker && (
        <Dialog label={t('episodes')} className="drawer" onClose={() => setPicker(false)}>
          <h2>{t('episodes')}</h2>
          {(episodes ?? []).map((e) => (
            <button key={e.number} className="episode" aria-current={e.number === episode} onClick={() => { setPicker(false); open(e.season, e.number); }}>
              <span className="card-art"><Art src={e.still ?? d.backdrop ?? d.poster} title={String(e.number)} wide /></span>
              <span className="episode-text"><strong>{name(e.number, e.title)}</strong>{e.runtime && <small>{t('min', { n: e.runtime })}</small>}</span>
            </button>
          ))}
        </Dialog>
      )}
    </>
  );
}

interface EmbedStageProps {
  embed: EmbedSource;
  title: string;
  subtitle?: string;
  next?: { label: string; go: () => void };
  onBack?: () => void;
  onProgress?: (time: number, duration: number) => void;
  onEvent?: (event: string) => void;
  extra?: ReactNode;
  /** True on /embed pages, where the iframe fills the frame on its own. */
  embedded: boolean;
  autoNext: boolean;
}

/**
 * Plays titles that have no video source of their own in the provider's iframe.
 * The player reports its position with postMessage, so resume, history and
 * auto-next keep working.
 */
function EmbedStage({ embed, title, subtitle, next, onBack, onProgress, onEvent, extra, embedded, autoNext }: EmbedStageProps) {
  const { t } = useI18n();
  const iframe = useRef<HTMLIFrameElement>(null);
  const now = useRef({ time: 0, duration: 0, savedAt: 0 });
  const latest = useRef({ onProgress, onEvent, next, autoNext });
  latest.current = { onProgress, onEvent, next, autoNext };
  const save = useCallback((): void => { const { time, duration } = now.current; if (time > 0 && duration > 0) latest.current.onProgress?.(time, duration); }, []);
  const emit = useCallback((event: string): void => { latest.current.onEvent?.(event); }, []);

  useEffect(() => {
    const listen = (e: MessageEvent): void => {
      const win = iframe.current?.contentWindow;
      if (!win || e.source !== win) return;
      let p: unknown = e.data;
      if (typeof p === 'string') { try { p = JSON.parse(p); } catch { return; } }
      if (!p || typeof p !== 'object') return;
      const raw = p as { data?: unknown; event?: unknown; currentTime?: unknown; time?: unknown; duration?: unknown };
      const d = (raw.data && typeof raw.data === 'object' ? raw.data : raw) as { event?: unknown; currentTime?: unknown; time?: unknown; duration?: unknown };
      const event = typeof d.event === 'string' ? d.event : '';
      const time = Number(d.currentTime ?? d.time);
      const duration = Number(d.duration);
      if (Number.isFinite(time) && time >= 0) now.current.time = time;
      if (Number.isFinite(duration) && duration > 0) now.current.duration = duration;
      if (event === 'timeupdate') {
        const at = Date.now();
        if (at - now.current.savedAt >= 5000) { now.current.savedAt = at; save(); }
        emit('timeupdate');
      } else if (event === 'pause') {
        now.current.savedAt = Date.now();
        save();
        emit('pause');
      } else if (event === 'play' || event === 'seeked') {
        emit(event);
      } else if (event === 'ended') {
        now.current.time = now.current.duration || now.current.time;
        now.current.savedAt = Date.now();
        save();
        emit('ended');
        const following = latest.current.next;
        if (following && latest.current.autoNext) following.go();
      }
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [emit, save]);

  // The last position must survive closing the tab or leaving the page.
  useEffect(() => {
    const hidden = (): void => { if (document.hidden) save(); };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', save);
    return () => { document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', save); save(); };
  }, [save]);

  return (
    <div className="player embed-player">
      {!embedded && (
        <header className="embed-bar">
          {onBack && <button className="icon-btn" onClick={onBack} aria-label={t('back')}><ArrowLeftIcon size={22} /></button>}
          <div className="player-title"><strong>{title}</strong>{subtitle && <span>{subtitle}</span>}</div>
          <span className="embed-by">{embed.provider}</span>
          {extra}
        </header>
      )}
      {/* No allow-popups or allow-top-navigation: Vidy's ad script opens a tab on the first click. */}
      <iframe ref={iframe} src={embed.url} title={subtitle ? `${title} - ${subtitle}` : title}
        sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"
        allow="autoplay *; encrypted-media; fullscreen; picture-in-picture *" allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin" onLoad={() => emit('ready')} />
    </div>
  );
}
