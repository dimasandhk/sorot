import { ArrowSquareOutIcon, BookmarkSimpleIcon, CheckIcon, PlayIcon, ShareNetworkIcon, StarIcon, YoutubeLogoIcon } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import type { Card, Episode, Kind, Title } from '../../shared/types.ts';
import { Art, Rail, TitleCard, watchPath } from '../components/Cards.tsx';
import { TrailerDialog } from '../components/Dialog.tsx';
import { ErrorState, Skeleton } from '../components/States.tsx';
import { api } from '../lib/api.ts';
import { episodeName, runtimeText, useI18n } from '../lib/i18n.ts';
import { episodeKey, resumeTime, titleKey } from '../lib/progress.ts';
import { history, isSaved, list, toggleSaved, useStore } from '../lib/store.ts';

export const useTitle = (kind: Kind, id: string) => {
  const { lang } = useI18n();
  return useQuery({ queryKey: ['title', kind, id, lang], queryFn: ({ signal }) => api.title(kind, id, lang, signal) });
};
export const toCard = (d: Title): Card => ({ kind: d.kind, id: d.id, title: d.title, year: d.year, poster: d.poster, backdrop: d.backdrop, rating: d.rating, playable: d.playable });

/** Episodes come with the title for free films and anime, and per season for TMDB series. */
export function useEpisodes(d: Title | undefined, season: number) {
  const { lang } = useI18n();
  const remote = d?.kind === 'tv' && d.seasons.length > 0;
  const q = useQuery({ queryKey: ['season', d?.id, season, lang], queryFn: ({ signal }) => api.season(d!.id, season, lang, signal), enabled: remote });
  const episodes: Episode[] | undefined = remote ? q.data : d?.episodes?.filter((e) => e.season === season);
  return { episodes, error: remote ? q.error : null, loading: remote && q.isPending, refetch: q.refetch };
}

function Episodes({ d }: { d: Title }) {
  const { t, locale } = useI18n();
  const entry = useStore(history)[titleKey(d)];
  const [season, setSeason] = useState(() => (d.seasons.some((s) => s.number === entry?.season) ? entry!.season! : (d.seasons[0]?.number ?? 1)));
  const { episodes, error, loading, refetch } = useEpisodes(d, season);
  const date = (iso: string): string => new Date(`${iso}T00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <section className="section">
      <header className="section-head">
        <h2>{t('episodes')}</h2>
        {d.seasons.length > 1 && <select aria-label={t('episodes')} value={season} onChange={(e) => setSeason(Number(e.target.value))}>{d.seasons.map((s) => <option key={s.number} value={s.number}>{s.name || t('seasonN', { n: s.number })} ({s.episodeCount})</option>)}</select>}
      </header>
      {error ? <ErrorState error={error} retry={() => void refetch()} /> : loading ? <div className="episodes" aria-hidden>{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton episode-skeleton" />)}</div> : (
        <div className="episodes">
          {(episodes ?? []).map((e) => {
            const mark = entry?.episodes?.[episodeKey(e.season, e.number)];
            const facts = [mark?.done && t('watched'), e.runtime && t('min', { n: e.runtime }), e.airDate && date(e.airDate)].filter(Boolean).join(', ');
            const body = (
              <>
                <span className="card-art">
                  <Art src={e.still ?? d.backdrop ?? d.poster} title={String(e.number)} wide />
                  {mark && <span className="card-progress" style={{ width: `${mark.done ? 100 : (mark.time / mark.duration) * 100}%` }} />}
                </span>
                <span className="episode-text">
                  <strong>{episodeName(t, e.number, e.title)}</strong>
                  {facts && <small>{facts}</small>}
                  {e.overview && <span className="clamp">{e.overview}</span>}
                </span>
              </>
            );
            return d.playable ? <Link key={e.number} className="episode" to={watchPath(d, e.season, e.number)}>{body}</Link> : <div key={e.number} className="episode">{body}</div>;
          })}
        </div>
      )}
    </section>
  );
}

function WhereToWatch({ d }: { d: Title }) {
  const { t } = useI18n();
  const groups = (['stream', 'free', 'rent'] as const).map((type) => ({ type, links: d.watchLinks.filter((l) => l.type === type) })).filter((g) => g.links.length);
  return (
    <section className="section">
      <h2>{t('whereToWatch')}</h2>
      {groups.length === 0 && <p className="muted">{t('noWatch')}</p>}
      {groups.map(({ type, links }) => (
        <div key={type} className="watch-group">
          <h3>{t(`watch.${type}`)}</h3>
          <div className="watch-links">{links.map((l, i) => <a key={i} href={l.url} target="_blank" rel="noreferrer">{l.logo && <img src={l.logo} alt="" width={32} height={32} loading="lazy" />}{l.name}<ArrowSquareOutIcon size={14} aria-hidden /></a>)}</div>
        </div>
      ))}
      {d.kind !== 'anime' && groups.length > 0 && <p className="muted small">{t('justwatch')}</p>}
    </section>
  );
}

export function TitlePage() {
  const { kind, id } = useParams() as { kind: Kind; id: string };
  return <TitleView key={`${kind}:${id}`} kind={kind} id={id} />;
}

function TitleView({ kind, id }: { kind: Kind; id: string }) {
  const { t, locale } = useI18n();
  const { data: d, error, refetch } = useTitle(kind, id);
  const saved = useStore(list);
  const entry = useStore(history)[`${kind}:${id}`];
  const [trailer, setTrailer] = useState(false);
  const [copied, setCopied] = useState(false);
  if (error && !d) return <div className="page"><ErrorState error={error} retry={() => void refetch()} /></div>;
  if (!d) return <Skeleton />;

  const inList = isSaved(saved, d);
  const series = d.seasons.length > 0;
  const target = series ? { s: entry?.season ?? d.seasons[0]!.number, e: entry?.episode ?? 1 } : undefined;
  const resuming = !!entry && !entry.done && (series || resumeTime(entry) > 0);
  const share = async (): Promise<void> => {
    try {
      if ('share' in navigator && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: d.title, url: location.href });
      await navigator.clipboard.writeText(location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* the share sheet was closed */ }
  };
  const countries = new Intl.DisplayNames([locale], { type: 'region' });
  const image = d.backdrop ?? d.poster;
  return (
    <>
      <title>{`${d.title}${d.year ? ` (${d.year})` : ''} | Sorot`}</title>
      <div className="title-top">
        {image && <img className="title-backdrop" src={image} alt="" />}
        <div className="title-head">
          <Art src={d.poster} title={d.title} eager />
          <div>
            <h1>{d.title}</h1>
            <p className="title-meta">
              {d.year && <span>{d.year}</span>}
              {d.runtime && <span>{runtimeText(t, d.runtime)}</span>}
              {d.rating ? <span className="rating"><StarIcon weight="fill" size={14} aria-hidden />{d.rating.toFixed(1)}</span> : null}
              {d.countries.length > 0 && <span>{d.countries.map((c) => countries.of(c) ?? c).join(', ')}</span>}
              {d.genres.length > 0 && <span>{d.genres.join(', ')}</span>}
            </p>
            <div className="actions">
              {d.playable && <Link className="btn btn-primary" to={watchPath(d, target?.s, target?.e)}><PlayIcon weight="fill" size={18} />{t(resuming ? 'resume' : 'play')}{target && `, ${t('episodeN', { n: target.e }).toLowerCase()}`}</Link>}
              {d.trailer && <button className={d.playable ? 'btn' : 'btn btn-primary'} onClick={() => setTrailer(true)}><YoutubeLogoIcon size={18} />{t('trailer')}</button>}
              <button className="btn" aria-pressed={inList} onClick={() => toggleSaved(toCard(d))}>{inList ? <CheckIcon size={18} /> : <BookmarkSimpleIcon size={18} />}{t(inList ? 'added' : 'add')}</button>
              <button className="btn" onClick={() => void share()}><ShareNetworkIcon size={18} /><span aria-live="polite">{t(copied ? 'copied' : 'share')}</span></button>
            </div>
            {d.tagline && <p className="tagline">{d.tagline}</p>}
            {d.overview && <p className="overview">{d.overview}</p>}
            {d.originalTitle && <p className="muted">{t('originalTitle')}: {d.originalTitle}</p>}
          </div>
        </div>
      </div>
      <div className="page page-tight">
        {series && <Episodes d={d} />}
        {kind !== 'free' && <WhereToWatch d={d} />}
        {d.cast.length > 0 && (
          <section className="section"><h2>{t('cast')}</h2>
            <div className="cast">{d.cast.map((c, i) => <div key={i}>{c.photo ? <img src={c.photo} alt="" loading="lazy" /> : <span className="cast-empty">{c.name[0]}</span>}<strong>{c.name}</strong>{c.role && <small>{c.role}</small>}</div>)}</div>
          </section>
        )}
        {d.recommendations.length > 0 && <Rail title={t('related')} wide={kind === 'free'}>{d.recommendations.map((c) => <TitleCard key={titleKey(c)} card={c} wide={kind === 'free'} />)}</Rail>}
        {d.credit && <p className="muted small">{t('credit', { x: '' })}<a href={d.credit.url} target="_blank" rel="noreferrer">{d.credit.label}</a>{d.credit.licence && <>. <a href={d.credit.licence} target="_blank" rel="noreferrer">{t('licence')}</a></>}</p>}
      </div>
      {trailer && d.trailer && <TrailerDialog youtube={d.trailer} title={`${t('trailer')}: ${d.title}`} onClose={() => setTrailer(false)} />}
    </>
  );
}
