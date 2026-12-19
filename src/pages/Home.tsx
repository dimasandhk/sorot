import { InfoIcon, PlayIcon } from '@phosphor-icons/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Card } from '../../shared/types.ts';
import { Art, Rail, TitleCard, titlePath, watchPath } from '../components/Cards.tsx';
import { ErrorState, Skeleton } from '../components/States.tsx';
import { api } from '../lib/api.ts';
import { useI18n, type Key } from '../lib/i18n.ts';
import { continueWatching, titleKey, type HistoryEntry } from '../lib/progress.ts';
import { history, useStore } from '../lib/store.ts';

function Hero({ cards }: { cards: Card[] }) {
  const { t } = useI18n();
  const [pick, setPick] = useState(0);
  const card = cards[pick] ?? cards[0];
  if (!card) return null;
  const image = card.backdrop ?? card.poster;
  return (
    <section className="hero" aria-label={card.title}>
      {image && <img key={card.id} className="hero-img" src={image} alt="" fetchPriority="high" />}
      <div className="hero-text">
        <h1>{card.title}</h1>
        <p>{card.overview}</p>
        <div className="actions">
          {card.playable && <Link className="btn btn-primary" to={watchPath(card)}><PlayIcon weight="fill" size={18} />{t('play')}</Link>}
          <Link className={card.playable ? 'btn' : 'btn btn-primary'} to={titlePath(card)}><InfoIcon size={18} />{t('details')}</Link>
        </div>
      </div>
      <div className="hero-picks">
        {cards.map((c, i) => <button key={titleKey(c)} aria-pressed={i === pick} aria-label={c.title} title={c.title} onClick={() => setPick(i)}><Art src={c.backdrop ?? c.poster} title={c.title} wide eager /></button>)}
      </div>
    </section>
  );
}

export function ContinueCard({ entry, action }: { entry: HistoryEntry; action?: ReactNode }) {
  const { t } = useI18n();
  const left = Math.max(1, Math.round((entry.duration - entry.time) / 60));
  const parts = [entry.episode !== undefined && t('episodeN', { n: entry.episode }), entry.done ? t('finished') : entry.time > 0 && t('minLeft', { n: left })].filter(Boolean);
  const progress = entry.done ? 1 : entry.duration > 0 ? entry.time / entry.duration : undefined;
  return <TitleCard wide card={entry.card} to={watchPath(entry.card, entry.season, entry.episode)} note={parts.join(', ')} progress={progress} action={action} />;
}

export function Home() {
  const { t, lang } = useI18n();
  const client = useQueryClient();
  const started = continueWatching(useStore(history));
  const { data, error, refetch } = useQuery({ queryKey: ['home', lang], queryFn: ({ signal }) => api.home(lang, signal) });
  const { data: status } = useQuery({ queryKey: ['status'], queryFn: ({ signal }) => api.status(signal) });

  // The rows double as the first page of each browse view, so opening one is instant.
  useEffect(() => {
    for (const r of data?.rails ?? []) {
      if (!r.more || r.id === 'free') continue;
      const at = new URL(r.more, location.origin);
      const key = ['browse', at.pathname.slice(1), Object.fromEntries(at.searchParams), lang];
      if (!client.getQueryData(key)) client.setQueryData(key, { pages: [{ items: r.items, page: 1, hasMore: true }], pageParams: [1] });
    }
  }, [data, lang, client]);

  if (error && !data) return <div className="page"><ErrorState error={error} retry={() => void refetch()} /></div>;
  if (!data) return <Skeleton />;
  return (
    <>
      <title>Sorot</title>
      <Hero cards={data.hero} />
      <div className="page">
        {data.failed.length > 0 && <p className="notice" role="status">{t('failed', { x: data.failed.join(', ') })} <button className="text-link" onClick={() => void refetch()}>{t('retry')}</button></p>}
        {started.length > 0 && <Rail title={t('rail.continue')} more="/history" wide>{started.slice(0, 12).map((e) => <ContinueCard key={titleKey(e.card)} entry={e} />)}</Rail>}
        {data.rails.map((r) => (
          <div key={r.id}>
            <Rail title={t(`rail.${r.id}` as Key)} more={r.more} wide={r.id === 'free'}>{r.items.map((c) => <TitleCard key={titleKey(c)} card={c} wide={r.id === 'free'} />)}</Rail>
            {r.id === 'free' && status?.tmdb === false && (
              <aside className="key-aside"><div><strong>{t('noKeyTitle')}</strong><p>{t('noKeyBody')}</p></div><Link className="btn" to="/settings#tmdb">{t('noKeyAction')}</Link></aside>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
